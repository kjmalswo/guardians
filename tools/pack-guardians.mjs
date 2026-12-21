// Usage: node tools/pack-guardians.mjs /path/to/glbs [directory-for-painted-glbs]
import { MeshoptSimplifier as simplify, MeshoptEncoder as encode } from 'meshoptimizer'
import { execFileSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TorusGeometry } from 'three'
import '../server/window.js'
import '../game-db.js'
import '../art/models.js'

await Promise.all([simplify.ready, encode.ready])
const {
  guardians,
  rules: { modelLod },
} = window.GAME_DB
const output = process.argv[3]
const work = mkdtempSync(join(tmpdir(), 'guardians-'))
if (output) mkdirSync(output, { recursive: true })
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)
const compress = (a) => gzipSync(a, { level: 9 }).toString('base64')
const halos = {
  unicorn: [-0.106, 0.57, 0.525, 0.29],
  fox: [-0.16, 0.436, 0.65, 0.254],
  cat: [-0.15, 0.52, 0.66, 0.236],
  wolf: [-0.128, 0.338, 0.62, 0.221],
  dragon: [0, 0.46, 0.29, 0.184],
}
function readModel(id) {
  const buf = readFileSync(join(process.argv[2], id + '.glb')),
    n = buf.readUInt32LE(12)
  const gltf = JSON.parse(buf.subarray(20, n + 20)),
    prim = gltf.meshes[0].primitives[0]
  function array(Type, i) {
    const a = gltf.accessors[i],
      v = gltf.bufferViews[a.bufferView]
    return new Type(
      buf.buffer,
      buf.byteOffset + n + 28 + (v.byteOffset || 0) + (a.byteOffset || 0),
      a.count * (a.type === 'VEC3' ? 3 : 1),
    )
  }
  const pos = array(Float32Array, prim.attributes.POSITION),
    idx = array(Uint32Array, prim.indices)
  const [faces] = simplify.simplify(idx, pos, 3, 3 * modelLod.triangles.at(-1), 0.005)
  const [remap, count] = encode.reorderMesh(faces, true, true),
    p = new Float32Array(count * 3)
  for (let i = 0; i < remap.length; ++i)
    if (remap[i] !== 0xffffffff) p.set(pos.subarray(3 * i, 3 * i + 3), remap[i] * 3)
  const target = join(work, id + '.tri')
  writeFileSync(target, Buffer.concat([bytes(new Uint32Array([count])), bytes(p), bytes(faces)]))
  return { id, p, faces, target }
}
function addHalo(m) {
  if (!halos[m.id]) return
  const [x, y, z, r] = halos[m.id]
  const torus = new TorusGeometry(r, 0.0037, 6, 112).translate(x, y, z)
  const append = (a, b) => {
    const v = new a.constructor(a.length + b.length)
    v.set(a)
    v.set(b, a.length)
    return v
  }
  m.faces = append(
    m.faces,
    Uint32Array.from(torus.index.array, (i) => i + m.p.length / 3),
  )
  m.p = append(m.p, torus.attributes.position.array)
  m.normal = append(
    m.normal,
    Int8Array.from(torus.attributes.normal.array, (v) => Math.round(v * 127)),
  )
  m.color = append(
    m.color,
    Uint8Array.from(torus.attributes.position.array, (_, i) => [255, 183, 68][i % 3]),
  )
}
function exportGlb(id, p, normal, color, faces) {
  const mins = [Infinity, Infinity, Infinity],
    maxs = mins.map((n) => -n)
  p.forEach((v, i) => {
    mins[i % 3] = Math.min(mins[i % 3], v)
    maxs[i % 3] = Math.max(maxs[i % 3], v)
  })
  const buffers = [
    p,
    Float32Array.from(normal, (n) => n / 127),
    Float32Array.from(color, (b) => Math.pow((b / 255 + 0.055) / 1.055, 2.4)),
    faces,
  ]
  let length = 0
  const bufferViews = buffers.map((a) => {
    const v = { buffer: 0, byteOffset: length, byteLength: a.byteLength }
    length += v.byteLength
    return v
  })
  const meta = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: id, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.68 } }],
    accessors: buffers.map((a, i) =>
      i === 3
        ? { bufferView: i, componentType: 5125, count: faces.length, type: 'SCALAR' }
        : {
            bufferView: i,
            componentType: 5126,
            count: p.length / 3,
            type: 'VEC3',
            ...(!i ? { min: mins, max: maxs } : {}),
          },
    ),
    buffers: [{ byteLength: length }],
    bufferViews,
  }
  const json = JSON.stringify(meta),
    header = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  writeFileSync(
    join(output, id + '.glb'),
    Buffer.concat([
      bytes(new Uint32Array([0x46546c67, 2, 28 + length + header.length, header.length, 0x4e4f534a])),
      header,
      bytes(new Uint32Array([length, 0x004e4942])),
      ...buffers.map(bytes),
    ]),
  )
}
function pack(m) {
  const paint = readFileSync(m.target.replace('.tri', '.paint'))
  m.normal = new Int8Array(paint.buffer, paint.byteOffset + m.p.length, m.p.length)
  m.color = new Uint8Array(paint.buffer, paint.byteOffset, m.p.length)
  addHalo(m)
  const { id, p, faces, color, normal } = m
  // Uniform scaling preserves the authored proportions. Feet are anchored at y=0 for pets.
  let span = 0
  const min = [Infinity, Infinity, Infinity],
    max = min.map((v) => -v)
  p.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v)
    max[i % 3] = Math.max(max[i % 3], v)
  })
  span = Math.max(...max.map((v, i) => v - min[i]))
  p.forEach((v, i) => (p[i] = ((v - (min[i % 3] + max[i % 3]) / 2) * 2) / span))
  if (output) exportGlb(id, p, normal, color, faces)
  const count = p.length / 3,
    vertices = new Uint8Array(count * 12),
    view = new DataView(vertices.buffer)
  const attributes = new Float32Array(p.length)
  for (let i = 0; i < p.length; i++) {
    const off = Math.floor(i / 3) * 12,
      c = i % 3
    view.setInt16(off + c * 2, Math.round(p[i] * 16384), true)
    vertices[off + 6 + c] = normal[i]
    vertices[off + 9 + c] = color[i]
    attributes[i] = color[i] / 255
  }
  const lod = modelLod.triangles.map((target, i) => {
    const ix =
      i === modelLod.triangles.length - 1
        ? faces
        : simplify.simplifyWithAttributes(
            faces,
            p,
            3,
            attributes,
            3,
            [0.014, 0.014, 0.014],
            null,
            target * 3,
            0.1,
          )[0]
    return [ix.length, compress(encode.encodeIndexBuffer(bytes(ix), ix.length, 4))]
  })
  console.log(id, ...lod.map(([n]) => n / 3))
  window.SCULTA_MODELS[id] = { lod, count, vertices: compress(encode.encodeVertexBuffer(vertices, count, 12)) }
}
try {
  // A release may supply just the new GLB. Keep previously packed LODs intact.
  const ids = new Set(guardians.map((g) => g.model ?? g.id))
  const meshes = [...ids]
    .filter((id) => !window.SCULTA_MODELS[id]?.lod || existsSync(join(process.argv[2], id + '.glb')))
    .map(readModel)
  if (!meshes.length) throw new Error('No matching GLB files')
  execFileSync('python', ['tools/paint-guardians.py', ...meshes.map((m) => m.target)])
  meshes.forEach(pack)
  writeFileSync('art/models.js', 'window.SCULTA_MODELS=' + JSON.stringify(window.SCULTA_MODELS) + ';\n')
} finally {
  rmSync(work, { recursive: true, force: true })
}
