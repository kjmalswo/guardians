import { scenery, adorn, warnings } from './regions.js'
import { drawUltimate } from './ultimate.js'
import { decodeGuardian, guardianMaterial, poseGuardian } from './guardian.js'
import { MagicPass } from './magic.js'
import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  Color,
  Group,
  BufferGeometry,
  BufferAttribute,
  Mesh,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  MeshBasicMaterial,
  DirectionalLight,
  HemisphereLight,
  CircleGeometry,
  PointLight,
} from 'three'
const {
  rules: r,
  guardians,
  duel: { rules: duel, ui: labels },
} = window.GAME_DB
const tau = Math.PI * 2
const stone = new MeshStandardMaterial({ vertexColors: true, roughness: 0.77, metalness: 0.17 })
const shade = new MeshBasicMaterial({ color: r.shadow, transparent: true, opacity: 0.55, depthWrite: false })
const disk = new CircleGeometry(1, 40)
const library = {}
let masters
async function inflate(base) {
  const stream = new Blob([Uint8Array.from(atob(base), (c) => c.charCodeAt(0))])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
export async function decode(name, data = window.SCULTA_MODELS[name]) {
  if (data.lod) return (library[name] = await decodeGuardian(data, inflate))
  if (data.rig) {
    // Only the master meshes are stored as vertex buffers. Shared by the player and spells.
    const shapes = await (masters ??= decode('masters').then(Object.fromEntries))
    return (library[name] = Object.entries(data.rig).flatMap(([part, batches]) =>
      Object.entries(batches).map(([kind, instances]) => [part, shapes[kind], instances]),
    ))
  }
  const [entries, base] = data
  const bytes = (await inflate(base)).buffer
  let offset = 0
  function read(Type, n) {
    const arr = new Type(bytes, offset, n)
    offset += arr.byteLength
    return arr
  }
  library[name] = entries.map(([part, n, k]) => {
    const shape = new BufferGeometry()
    shape.setAttribute(
      'position',
      new BufferAttribute(
        Float32Array.from(read(Int16Array, n * 3), (v) => v / 1024),
        3,
      ),
    )
    shape.setAttribute('normal', new BufferAttribute(read(Int8Array, n * 3), 3, true))
    shape.setAttribute('color', new BufferAttribute(read(Uint8Array, n * 3), 3, true))
    shape.setIndex(new BufferAttribute(read(Uint32Array, k), 1))
    return [part, shape]
  })
  return library[name]
}
export function model(name, material = stone) {
  const obj = new Group()
  for (const [key, geo, instances, levels] of library[name]) {
    if (levels) obj.levels = levels
    if (!instances) {
      obj[key] = new Mesh(geo, material)
      obj.add(obj[key])
      continue
    }
    if (!obj[key]) {
      obj[key] = new Group()
      if (r.pivots[key]) obj[key].position.fromArray(r.pivots[key])
      obj.add(obj[key])
    }
    const batch = new InstancedMesh(geo, material, instances.length)
    batch.position.copy(obj[key].position).negate()
    const matrix = new Matrix4(),
      color = new Color()
    instances.forEach(([hex, ...v], i) => {
      // Four three-component columns encode an affine transformation.
      matrix.set(v[0], v[3], v[6], v[9], v[1], v[4], v[7], v[10], v[2], v[5], v[8], v[11], 0, 0, 0, 1)
      batch.setMatrixAt(i, matrix)
      batch.setColorAt(i, color.setHex(parseInt(hex, 16)))
    })
    obj[key].add(batch)
  }
  return obj
}
export class View {
  async setup(canvas, overlay) {
    this.canvas = canvas
    this.overlay = overlay
    this.ctx = overlay.getContext('2d')
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(r.bg)
    this.scene = new Scene()
    this.cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 120)
    this.tracked = new Map()
    await Promise.all(
      Object.keys(window.SCULTA_MODELS)
        .filter((k) => k !== 'masters')
        .map((k) => decode(k)),
    )
    this.magic = new MagicPass(this.scene, library)
    this.scene.add(new HemisphereLight(0xd9e8ff, 0xa286ba, 1.55))
    const sun = new DirectionalLight(0xffefcf, 2.1)
    sun.position.set(-5, 12, 7)
    this.scene.add(sun)
    const rim = new DirectionalLight(0x82bbff, 1.82)
    rim.position.set(3, 5, -7)
    this.scene.add(rim)
    const field = stone.clone()
    this.scenery = scenery(this.scene, field)
    const ground = model('floor', field)
    const fieldScale = r.arena / r.floorRadius
    ground.scale.set(fieldScale, 1, fieldScale)
    this.scene.add(ground)
    for (let i = 0; i < r.arenaBays; i++) {
      const bay = model('bay', field)
      bay.scale.copy(ground.scale)
      bay.rotation.y = (i * tau) / r.arenaBays
      this.scene.add(bay)
    }
    this.fires = []
    for (let i = 0; i < r.fires; i++) {
      const post = model('brazier'),
        a = (i * tau) / r.fires
      post.position.set(Math.sin(a) * r.fireRadius * fieldScale, 0, Math.cos(a) * r.fireRadius * fieldScale)
      this.scene.add(post)
      this.fires.push(post)
    }
    this.light = new PointLight(0xff9c43, 28, 6)
    this.scene.add(this.light)
    this.resize()
  }
  resize() {
    this.w = innerWidth
    this.h = innerHeight
    // Measure fixed controls on resize, never force layout inside the render loop.
    this.pads = ['actions', 'joystick'].map((id) => document.getElementById(id).getBoundingClientRect())
    this.dpr = Math.min(r.pixelRatio, devicePixelRatio)
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.w, this.h, false)
    this.overlay.width = this.w * this.dpr
    this.overlay.height = this.h * this.dpr
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.scale = Math.min(this.w / (this.w < this.h ? r.cameraHeight : r.cameraWidth), this.h / r.cameraHeight)
    this.normalScale = this.scale
    this.projection(this.scale)
  }
  projection(scale) {
    this.scale = scale
    const cam = this.cam
    cam.right = this.w / this.scale / 2
    cam.left = -cam.right
    cam.top = this.h / this.scale / 2
    cam.bottom = -cam.top
    cam.updateProjectionMatrix()
  }
  aim(x, y) {
    return {
      x: this.cx + (x - this.w / 2) / this.scale,
      z: this.cz + (y - this.h / 2) / (this.scale * Math.sin(r.tilt)),
    }
  }
  project(p, height = 0) {
    return [
      this.w / 2 + (p.x - this.cx) * this.scale,
      this.h / 2 + ((p.z - this.cz) * Math.sin(r.tilt) - height * Math.cos(r.tilt)) * this.scale,
    ]
  }
  attach(key, name, ghost = false) {
    if (!this.tracked.has(key)) {
      const mat = window.SCULTA_MODELS[name].lod ? guardianMaterial(name, ghost) : stone.clone()
      const mesh = model(name, mat)
      mesh.mat = mat
      this.scene.add(mesh)
      if (!ghost) {
        mesh.shadow = new Mesh(disk, shade)
        mesh.shadow.rotation.x = -Math.PI / 2
        mesh.shadow.position.y = 0.04
        mesh.shadow.scale.set(0.91, 0.62, 1)
        mesh.add(mesh.shadow)
      }
      this.tracked.set(key, mesh)
    }
    const actor = this.tracked.get(key)
    actor.alive = true
    return actor
  }
  animate(key, name, p, size, t, run = 0) {
    const actor = this.attach(key, name)
    actor.position.set(p.x, 0, p.z)
    actor.scale.setScalar(size)
    if (actor.levels) {
      poseGuardian(actor, t, p.a, true, 0, !!p.hostile || p.kind === 'boss', 2 * size * this.scale * this.dpr, true)
      return
    }
    actor.rotation.y = Math.PI + p.a
    const walk = run ? Math.sin(run * 18) * 0.31 : 0
    if (actor.legL) {
      const stride = run ? Math.sin(run * r.gait) * r.stride : 0
      const progress = p.swing ? 1 - p.swing / r.weaponLife : 0
      const lift = Math.sin(progress * Math.PI)
      actor.legL.rotation.x = stride
      actor.legR.rotation.x = -stride
      actor.armL.rotation.x = -stride
      actor.armR.rotation.x = stride * (1 - lift) + lift * r.thrust
      actor.armR.rotation.y = this.g.claws
        ? lift * r.thrust
        : lift * (r.swingStart + (r.swingEnd - r.swingStart) * progress)
      actor.armR.position.z = r.pivots.armR[2] - lift * r.thrust
      actor.cape.rotation.y = Math.sin(t * 4) * 0.12 + stride * 0.3
      actor.cape.rotation.x = -Math.abs(stride) - (p.charge ? 0.35 : 0)
    }
    if (actor.left) actor.left.rotation.x = walk
    if (actor.right)
      actor.right.rotation.x = p.swing ? -Math.sin((p.swing / r.weaponLife) * Math.PI) * 1.37 : -walk
    if (actor.tail) actor.tail.rotation.y = 0.15 * Math.sin(t * 5)
    actor.body.position.y = Math.abs(walk) * 0.16 + Math.sin(t * 3) * 0.029
    actor.mat.emissive.set(
      p.flash
        ? '#ffffff'
        : p.wind
          ? r.enemyColor
          : p.elite
            ? r.eliteColor
            : p.stun
              ? '#44ccff'
              : p.immune
                ? '#ffc974'
                : '#000000',
    )
    actor.mat.emissiveIntensity = p.flash ? 0.85 : p.wind ? 0.66 : 0.28
  }
  spirit(key, p, g, t, side) {
    const spirit = this.attach(key, g.model ?? g.id, true)
    const cast = p.cast / r.spiritTime
    const pose = p.spirit
    const active = pose && pose.moving
    const size = (r.spiritScale + cast * r.spiritGlow) * (g.bodyScale ?? 1)
    spirit.position.x = pose?.x ?? p.x - r.spiritOffset * r.spiritRestX
    spirit.position.z = pose?.z ?? p.z - r.spiritOffset * r.spiritRestZ
    spirit.scale.setScalar(size)
    poseGuardian(spirit, t, pose?.a ?? p.a, active || p.run, cast, side < 0, 2 * size * this.scale * this.dpr)
  }
  render(game, motion) {
    const { p, g, time: t } = game
    this.g = g
    this.cx = p.x * r.follow
    this.cz = p.z * r.follow
    if (game.rival) {
      this.cx = (p.x + game.rival.x) / 2
      this.cz = (p.z + game.rival.z) / 2
      const scale = Math.min(
        this.normalScale,
        this.w / (Math.abs(p.x - game.rival.x) + duel.cameraPadding),
        this.h / (Math.abs(p.z - game.rival.z) * Math.sin(r.tilt) + duel.cameraPadding),
      )
      if (scale !== this.scale) this.projection(scale)
    }
    if (game.shake && motion) {
      this.cx += (Math.random() - 0.5) * game.shake * 2
      this.cz += (Math.random() - 0.5) * game.shake * 2
    }
    this.cam.position.set(this.cx, Math.sin(r.tilt) * 48, this.cz + Math.cos(r.tilt) * 48)
    this.cam.lookAt(this.cx, 0, this.cz)
    this.light.position.set(p.x, 2.9, p.z)
    this.light.color.set(g.color)
    for (const obj of this.tracked.values()) obj.alive = false
    this.animate(p, 'hero', p, r.heroScale, t, p.run)
    this.spirit(game, p, g, t, 1)
    if (game.rival) {
      const rival = game.rival
      this.g = rival.g
      this.animate(rival, 'hero', rival, r.heroScale, t, rival.run)
      this.spirit(game.rivalKey, rival, rival.g, t, -1)
      this.g = g
    }
    this.scenery(game.region)
    for (const e of game.enemies) {
      if (e.spawn) continue
      const king = e.kind === 'boss'
      const mirror = king && window.GAME_DB.regions[game.region].id === 'mirror'
      const name = mirror ? (g.model ?? g.id) : e.kind
      this.animate(e, name, e, e.size, t, e.wind || e.stun ? 0 : t)
      if (king) adorn(this.tracked.get(e), game.region, e.phase || 0, t)
    }
    for (const w of game.pets) {
      this.animate(w, 'wolf', w, r.wolfSize, t, t)
    }
    for (const [key, obj] of this.tracked)
      if (!obj.alive) {
        this.scene.remove(obj)
        obj.traverse((child) => {
          if (child.isInstancedMesh) child.dispose()
        })
        obj.mat.dispose()
        this.tracked.delete(key)
      }
    this.magic.draw(game)
    this.renderer.render(this.scene, this.cam)
    this.draw(game)
  }
  bossPin(boss) {
    const { gold, back, size } = r.bossMarker
    const { ctx, w, h } = this
    const [x, y] = this.project(boss)
    const [, head] = this.project(boss, boss.size * 2.48)
    const dx = x - w / 2, dy = y - h / 2
    const outside = x < 0 || x > w || y < 0 || y > h
    const margin = size * 2
    const top = Math.min(h * 0.32, h * 0.03 + size * 8)
    const inset = (v, max) => Math.max(margin, Math.min(v, max - margin))
    let cx = inset(x, w), cy = inset(head - margin, h)
    if (outside) {
      const d = Math.min((w / 2 - margin) / Math.abs(dx), (h / 2 - margin) / Math.abs(dy))
      cx = w / 2 + dx * d
      cy = h / 2 + dy * d
    }
    // Keep the marker clear of the wave/HP display and the lower input pads.
    const central = Math.abs(cx - w / 2) < Math.min(w * 0.3, 172)
    cy = Math.max(cy, central ? top : top * 0.7)
    for (const pad of this.pads) {
      if (!pad.width || cx < pad.left - margin || cx > pad.right + margin) continue
      const above = pad.top - margin * 2
      if (cy <= above) continue
      if (above < h / 2 && pad.left > w / 2) cx = pad.left - margin
      else cy = Math.max(margin, above)
    }
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(size, size)
    ctx.lineJoin = 'round'
    ctx.fillStyle = back
    ctx.strokeStyle = gold
    ctx.lineWidth = 0.13
    ctx.beginPath()
    ctx.arc(0, 0, 1, 0, tau)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = gold
    ctx.beginPath()
    ctx.moveTo(-0.64, -0.36)
    ctx.lineTo(-0.28, -0.08)
    ctx.lineTo(0, -0.59)
    ctx.lineTo(0.28, -0.08)
    ctx.lineTo(0.64, -0.36)
    ctx.lineTo(0.48, 0.29)
    ctx.lineTo(-0.48, 0.29)
    ctx.fill()
    ctx.fillRect(-0.46, 0.4, 0.92, 0.12)
    ctx.rotate(Math.atan2(y - cy, x - cx))
    ctx.beginPath()
    ctx.moveTo(1.86, 0)
    ctx.lineTo(1.14, -0.48)
    ctx.lineTo(1.14, 0.48)
    ctx.closePath()
    ctx.strokeStyle = back
    ctx.stroke()
    ctx.fill()
    ctx.restore()
  }
  draw(game) {
    const ctx = this.ctx,
      s = this.scale,
      t = game.time,
      c = game.g.color,
      p = game.p
    ctx.clearRect(0, 0, this.w, this.h)
    if (this.pulse) this.pulse = drawUltimate(ctx, this.pulse, this.w, this.h, performance.now())
    const ellipse = (q, radius, color, alpha = 1, width = 2, fill = 0, a = 0, arc = Math.PI) => {
      let [x, y] = this.project(q, 0.06)
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1, Math.sin(r.tilt))
      ctx.beginPath()
      ctx.arc(0, 0, radius * s, Math.PI / 2 - a - arc, Math.PI / 2 - a + arc)
      if (fill) {
        ctx.globalAlpha = fill
        ctx.fillStyle = color
        ctx.fill()
      }
      ctx.lineWidth = width
      ctx.globalAlpha = alpha
      ctx.strokeStyle = color
      ctx.stroke()
      ctx.restore()
    }
    const orb = (x, y, radius, color, alpha = 1) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius)
      grad.addColorStop(0, '#ffffed')
      grad.addColorStop(0.21, color)
      grad.addColorStop(1, color + '00')
      ctx.globalAlpha = alpha
      ctx.fillStyle = grad
      ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
      ctx.globalAlpha = 1
    }
    const line = (start, end, color, width, alpha = 1) => {
      ctx.globalAlpha = alpha
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(...start)
      ctx.lineTo(...end)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    const label = (x, y, text, color, sz, alpha = 1) => {
      ctx.save()
      ctx.fillStyle = color
      ctx.globalAlpha = alpha
      ctx.textAlign = 'center'
      ctx.font = 'bold ' + sz + 'px sans-serif'
      ctx.lineWidth = 3
      ctx.strokeStyle = '#100c1c'
      ctx.strokeText(text, x, y)
      ctx.fillText(text, x, y)
      ctx.restore()
    }
    for (const { position: q } of this.fires) {
      const [x, y] = this.project(q, 3.75)
      orb(x, y, s * (1.65 + Math.sin(q.x + t * 6) * 0.25), '#ff6229', 0.8)
      for (let j = 0; j < 7; j++) {
        const f = (j / 7 + t * 1.12) % 1
        orb(x + Math.sin(t * 3 + j) * 0.23 * s, y - f * s, s * (1 - f) * 0.65, '#ffb330')
      }
    }
    warnings(this, game, ellipse)
    ellipse(p, 0.87, c, 0.99, 2.2, 0, p.a, 2.6)
    ellipse(p, 1.07, r.heroColor, 0.99, 4, 0, p.a, 0.18)
    if (p.immune) ellipse(p, 1.21, r.heroColor, 0.74, 1.5, 0.07)
    if (game.rival) {
      const rival = game.rival
      const [x, y] = this.project(rival, 3.5)
      ellipse({ x: 0, z: 0 }, game.radius, game.remaining <= duel.closingTime ? duel.tint : duel.boundary, 0.95, 3)
      ellipse(rival, 1.02, duel.tint, 1, 3, 0.14)
      if (rival.immune) ellipse(rival, 1.21, r.heroColor, 0.86, 2, 0.09)
      label(x, y, labels.rival, duel.tint, 13)
      const width = s * 1.8
      ctx.fillStyle = r.shadow
      ctx.fillRect(x - width / 2 - 1, y + 4, width + 2, 6)
      ctx.fillStyle = duel.tint
      ctx.fillRect(x - width / 2, y + 5, (width * rival.hp) / rival.max, 4)
      for (const pet of game.pets) ellipse(pet, 0.58, pet.hostile ? duel.tint : c)
    }
    for (const z of game.zones) {
      if (z.skin) continue
      const zoneColor = z.hostile ? duel.tint : c
      ellipse(z, z.rad, zoneColor, 0.86, 2, 0.14)
      for (let j = 0; j < 4; j++)
        ellipse(z, z.rad * (0.74 + 0.22 * Math.sin(t * 4 + j)), zoneColor, 0.73, 2, 0, t * 3 + j * 1.57, 0.54)
    }
    let boss
    for (const e of game.enemies) {
      if (e.kind === 'boss' && e.hp > 0) {
        boss = e
        const { ring, gold, back } = r.bossMarker
        ellipse(e, e.radius * ring, back, 0.95, 5)
        ellipse(e, e.radius * ring, gold, 1, 2.5)
      }
      if (e.spawn) {
        ellipse(e, e.radius * 1.35, r.enemyColor, 0.86, 2, 0.17)
        ellipse(e, (e.radius * 1.35 * e.spawn) / r.spawnTell, r.enemyColor)
        continue
      }
      if (e.wind) {
        const q = e, range = e.t.range
        if (e.kind === 'seer') {
          const end = { x: q.x + Math.sin(q.a) * r.shotRange, z: q.z + Math.cos(q.a) * r.shotRange }
          line(this.project(q), this.project(end), r.enemyColor, 3, 0.69)
        } else {
          ellipse(q, range, r.enemyColor, 0.94, 2, 0.15)
          ellipse(q, range * (1 - e.wind / e.t.wind), r.enemyColor, 0.85, 2, 0.17)
        }
      }
      const [x, y] = this.project(e, e.size * 2.48)
      if (e.kind !== 'boss' && (e.hp < e.max || e.elite)) {
        let width = s * e.size * 1.34
        ctx.fillStyle = '#180c18'
        ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, 5)
        ctx.fillStyle = e.elite ? r.eliteColor : r.enemyBar
        ctx.fillRect(x - width / 2, y, (width * e.hp) / e.max, 3)
      }
      if (e.stacks && game.id === 'snake') label(x, y - 4, '×' + e.stacks, c, 14)
      else if (e.dot > 0 || e.slow > 0) orb(x, y + 10, s * 0.36, e.slow ? '#61d6ff' : guardians[0].color)
    }
    for (const q of game.bullets) {
      if (q.skin) continue
      const color = r.enemyColor
      const [x, y] = this.project(q, r.spellHeight)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(-q.a)
      orb(0, -s * 0.33, s * 0.37, color, 0.62)
      orb(0, 0, s * (q.hostile ? 0.57 : 0.51), color)
      ctx.restore()
    }
    for (const f of game.effects) {
      const a = f.life / f.total,
        h = 1 - a,
        [x, y] = this.project(f, 1)
      if (f.kind === 'ring') ellipse(f, f.rad * (1 - a * a), f.color, a, 1 + a * 5, a * 0.17)
      if (f.kind === 'num')
        label(x + h * 15, y - s * (0.93 + h), f.text, f.color, f.crit ? 22 : f.raw ? 12 : 16, Math.min(1, a * 3))

      if (f.kind === 'hit')
        for (let i = 0; i < r.sparkCount; i++) {
          const theta = (i * tau) / r.sparkCount
          orb(x + Math.sin(theta) * s * h * f.rad, y + Math.cos(theta) * s * h * f.rad, s * 0.19, f.color, a)
        }
    }
    const vignette = ctx.createRadialGradient(
      this.w / 2,
      this.h / 2,
      this.h * 0.23,
      this.w / 2,
      this.h / 2,
      Math.max(this.h, this.w) * 0.61,
    )
    vignette.addColorStop(0, '#05071a00')
    vignette.addColorStop(1, p.hp < p.max * 0.25 ? '#8b132992' : '#05091caa')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, this.w, this.h)
    for (const e of game.enemies) {
      if (e.kind === 'boss') continue
      const [x, y] = this.project(e)
      if (x >= 0 && y >= 0 && x <= this.w && y <= this.h) continue
      let a = Math.atan2(y - this.h / 2, x - this.w / 2)
      const d = Math.min((this.w / 2 - 17) / Math.abs(Math.cos(a)), (this.h / 2 - 17) / Math.abs(Math.sin(a)))
      ctx.save()
      ctx.translate(this.w / 2 + Math.cos(a) * d, this.h / 2 + Math.sin(a) * d)
      ctx.rotate(a)
      ctx.fillStyle = r.enemyColor
      ctx.beginPath()
      ctx.moveTo(7, 0)
      ctx.lineTo(-5, 5)
      ctx.lineTo(-5, -5)
      ctx.fill()
      ctx.restore()
    }
    if (boss) this.bossPin(boss)
  }
}
