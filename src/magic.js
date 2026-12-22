import {
  AdditiveBlending,
  Color,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector3,
  PlaneGeometry,
  DynamicDrawUsage,
} from 'three'
const { rules: r, duel } = window.GAME_DB
const core = new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec3 light;
    void main(){
      mat3 axes=mat3(instanceMatrix);
      vec3 n=normalize(normalMatrix*axes*(normal/vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2]))));
      float rim=pow(1.-abs(n.z),2.);
      float spec=pow(max(dot(n,normalize(vec3(.35,.65,.9))),0.),7.);
      light=instanceColor*(.74+.45*max(0.,n.y)+rim*.85)+vec3(.46,.35,.25)*spec;
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec3 light;
    void main(){
      gl_FragColor=vec4(light,.88);
      #include <colorspace_fragment>
    }`,
})
const bloom = new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: AdditiveBlending,
  vertexShader: `
    varying vec3 light;
    varying vec2 xy;
    void main(){
      vec4 p=modelViewMatrix*instanceMatrix[3];
      p.xy+=position.xy*instanceMatrix[0][0];
      xy=uv*2.-1.;light=instanceColor;
      gl_Position=projectionMatrix*p;
    }`,
  fragmentShader: `
    varying vec3 light;
    varying vec2 xy;
    void main(){
      float fade=max(1.-length(xy),0.);
      gl_FragColor=vec4(light,fade*fade*.6);
      #include <colorspace_fragment>
    }`,
})
const up = new Vector3(0, 1, 0)
const glowPlane = new PlaneGeometry(1, 1)
const pos = new Vector3(),
  rot = new Quaternion(),
  scale = new Vector3(),
  matrix = new Matrix4(),
  local = new Matrix4(),
  ink = new Color()

// One draw per shared shape, independent of the number of simultaneous casts.
export class MagicPass {
  constructor(scene, library) {
    this.scene = scene
    this.batches = new Map()
    this.forms = {}
    for (const [key, parts] of Object.entries(library)) {
      if (!key.startsWith('fx_')) continue
      this.forms[key.slice(3)] = parts.flatMap(([, geo, rows]) =>
        rows.map(([hex, ...v]) => ({
          geo,
          color: new Color(parseInt(hex, 16)),
          transform: new Matrix4().set(
            v[0],
            v[3],
            v[6],
            v[9],
            v[1],
            v[4],
            v[7],
            v[10],
            v[2],
            v[5],
            v[8],
            v[11],
            0,
            0,
            0,
            1,
          ),
        })),
      )
    }
  }
  append(geo, m, color) {
    let batch = this.batches.get(geo)
    if (!batch || batch.count === batch.instanceMatrix.count) {
      const next = new InstancedMesh(geo, geo === glowPlane ? bloom : core, batch ? batch.count * 2 : 32)
      next.frustumCulled = false
      next.renderOrder = geo === glowPlane ? 4 : 3
      next.instanceMatrix.setUsage(DynamicDrawUsage)
      next.count = batch?.count || 0
      if (batch) {
        next.instanceMatrix.array.set(batch.instanceMatrix.array)
        next.setColorAt(0, color)
        next.instanceColor.array.set(batch.instanceColor.array)
        this.scene.remove(batch)
        batch.dispose()
      }
      this.batches.set(geo, next)
      this.scene.add(next)
      batch = next
    }
    batch.setMatrixAt(batch.count, m)
    batch.setColorAt(batch.count++, color)
  }
  put(key, p, y, a, w, h = w, l = w, power = 1, hostile = false) {
    const parts = this.forms[key]
    if (!parts || w <= 0 || l <= 0 || h <= 0) return
    matrix.compose(pos.set(p.x, y, p.z), rot.setFromAxisAngle(up, Math.PI + a), scale.set(w, h, l))
    for (const part of parts) {
      local.multiplyMatrices(matrix, part.transform)
      ink.copy(part.color)
      if (hostile) ink.lerp(this.red, 0.62)
      this.append(part.geo, local, ink.multiplyScalar(power))
    }
  }
  glow(p, y, width, tint, intensity = 1) {
    local.makeScale(width, width, width).setPosition(p.x, y, p.z)
    this.append(glowPlane, local, ink.set(tint).multiplyScalar(intensity))
  }
  draw(game) {
    const t = game.time
    this.red ??= new Color(duel.rules.tint)
    for (const mesh of this.batches.values()) mesh.count = 0
    for (const q of game.bullets) {
      if (!q.skin) continue
      const w = q.skin === 'windBlade' ? 1.14 : q.skin === 'wildfire' ? 1.71 : q.skin === 'spark' ? 0.62 : 0.92
      this.put(q.skin, q, r.spellHeight, q.a, w, w, w, 1, q.hostile)
      this.glow(
        q,
        r.spellHeight,
        w * 2.25,
        q.hostile ? duel.rules.tint : q.el === 'fire' ? '#ff5915' : game.g.color,
      )
    }
    for (const zone of game.zones) {
      const w = zone.rad
      this.put(zone.skin, zone, 0.09, t * 3, w, w * (0.91 + Math.cos(t * 5) * 0.09), w, 1, zone.hostile)
      this.glow(zone, 0.24, w * 2.5, zone.hostile ? duel.rules.tint : game.g.color, 0.48)
    }
    for (const e of game.rival ? [game.p, game.rival] : game.enemies) {
      const carried = e.net || e.carried
      const cocoon = carried || ((e.web || e.shroud || e.shrouded) && e.stun)
      const enemy = e === game.p
      if (cocoon)
        this.put(
          'cocoon',
          e,
          r.spellHeight,
          -t,
          e.radius || r.heroScale,
          e.size || r.heroScale,
          e.radius || r.heroScale,
          1,
          enemy,
        )
      if (e.web) this.put('webMark', e, (e.size || r.heroScale) * 2, 0, 0.48, 0.5, 0.48, 1, enemy)
      if ((e.bind || e.bound || e.shroud || e.shrouded) && !cocoon)
        this.put('loom', e, 0.12, t * 0.45, e.radius || r.heroScale, 0.4, e.radius || r.heroScale, 1, enemy)
      if (e.brand) this.put('brand', e, (e.size || r.heroScale) * 2.76, t * 1.8, 0.6, 0.54, 0.6)
      if (e.sear) this.put('spark', e, 0.14, t * 5, 0.76, 1.6, 0.76, 1, e === game.p)
      if (e.stun && !cocoon) this.put('bolt', e, (e.size || r.heroScale) * 2.32, t * 3, 0.53, 0.47, 0.43)
    }
    for (const p of game.rival ? [game.p, game.rival] : [game.p]) {
      if (p.spirit?.orbit)
        this.put('orbit', p, 0.14, p.spirit.a, p.spirit.orbit, 1, p.spirit.orbit, 0.8, p === game.rival)
      if (p.dawn) this.put('moonfrost', p, 0.18, t, 1.1, 0.8, 1.1, 1, p === game.rival)
      if (p.gallop) this.put('gallop', p, 0.18, p.a, 0.68, 0.35, 1, 0.8, p === game.rival)
      if (!p.boost) continue
      const g = p.g || game.g
      const kit = g.kit ?? g.id
      if (kit === 'unicorn') {
        this.put('sanctuary', p, 0.6, t * 0.65, 1.35, 1.65, 1.35, 1, p === game.rival)
        continue
      }
      if (kit === 'hawk') continue
      const key = kit === 'dragon' ? 'skyfire' : kit === 'wolf' ? 'packMoon' : 'orbit'
      this.put(key, p, 0.11, -t * 1.6, 1.42, 0.5, 1.42, 1, p === game.rival)
    }
    for (const w of game.pets) {
      if ((game.rival && w.hostile ? game.rival : game.p).boost)
        this.put('lone', w, 0.09, t * 2, 0.63, 0.54, 0.63, 1, w.hostile)
    }
    for (const f of game.effects) {
      if (!this.forms[f.kind]) continue
      const fade = f.life / f.total,
        phase = 1 - fade,
        energy = Math.sqrt(fade),
        a = f.a || 0
      if (f.end) {
        const dx = f.end.x - f.x,
          dz = f.end.z - f.z
        const center = { x: f.x + dx / 2, z: f.z + dz / 2 }
        const key = f.kind === 'wildfire' ? 'link' : f.kind
        this.put(
          key,
          center,
          r.spellHeight,
          Math.atan2(dx, dz),
          0.53 * energy,
          energy,
          Math.hypot(dx, dz) * 0.67,
          energy,
          f.hostile,
        )
        this.glow(center, r.spellHeight, 1.41, f.color, energy)
      } else if (f.kind === 'horn') {
        const w = (f.hostile ? game.rival.g : game.g).tech.halfWidth
        this.put('horn', f, r.spellHeight, a, w, energy, f.rad, energy, f.hostile)
      } else if (f.kind === 'claws') {
        const w = (f.claws || game.g.claws).offsets.at(-1) / 0.31
        const center = { x: f.x + Math.sin(a) * f.rad * 0.5, z: f.z + Math.cos(a) * f.rad * 0.5 }
        this.put(f.kind, center, r.spellHeight, a, w, energy, f.rad * 0.52, energy, f.hostile)
      } else if (f.kind === 'frostSlash') {
        this.put(f.kind, f, r.spellHeight, a + (phase - 0.5) * 0.67, f.rad, 1, f.rad, energy, f.hostile)
      } else if (f.kind === 'frenzy') {
        this.put(f.kind, f, r.spellHeight, a, 1.26, 1, 1.37, energy, f.hostile)
      } else {
        const w = (f.kind === 'skyfire' ? Math.min(f.rad, r.aimRange) : f.rad) * (1 - 0.88 * fade ** 3)
        const h = Math.min(f.rad, 2) * (1.38 - 0.76 * fade)
        this.put(
          f.kind,
          f,
          0.12 + phase * 0.41,
          a + (f.kind === 'fanFire' ? 0 : phase * 1.57),
          w,
          h,
          w,
          energy,
          f.hostile,
        )
        this.glow(f, 0.6, Math.min(w * 2, 7), f.color, energy)
      }
    }
    for (const batch of this.batches.values()) {
      batch.visible = batch.count > 0
      if (!batch.visible) continue
      for (const attr of [batch.instanceMatrix, batch.instanceColor]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, batch.count * attr.itemSize)
        attr.needsUpdate = true
      }
    }
  }
}
