import {
  CanvasTexture,
  PlaneGeometry,
  Mesh,
  InstancedMesh,
  Object3D,
  ConeGeometry,
  OctahedronGeometry,
  TorusGeometry,
  MeshBasicMaterial,
} from 'three'
const { regions, rules: r } = window.GAME_DB
const spike = new ConeGeometry(1, 1, 6),
  gem = new OctahedronGeometry(),
  halo = new TorusGeometry(1, 0.055, 6, 36)
const tau = 2 * Math.PI
const lights = regions.map((z) => new MeshBasicMaterial({ color: z.glow }))

// Repeat one facet around the seal, leaving the center clear for combat.
const facets = {
  root: 'M0 -112 Q-38 -96 0 -66 Q38 -96 0 -112 M0 -110 L0 -50 M-12 -90 L0 -79 L12 -90',
  lava: 'M0 -54 Q-42 -74 -10 -105 L-9 -81 L6 -113 Q34 -65 0 -54 L0 -76',
  ice: 'M0 -115 V-42 M-16 -103 L0 -86 L16 -103 M-15 -80 L0 -65 L15 -80',
  arms: 'M0 -42 C-53 -92 35 -116 10 -77 Q-4 -63 -6 -81',
  bolt: 'M15 -115 L-23 -78 L-6 -78 L-17 -45 L21 -87 H5 Z',
  void: 'M-34 -110 Q42 -98 17 -57 Q0 -32 -34 -43 Q30 -56 -34 -110',
  mirror: 'M0 -114 L22 -77 L0 -43 L-22 -77 Z M0 -99 L11 -77 L0 -57 L-11 -77 Z',
  doom: 'M-16 -59 L-26 -99 L-10 -84 L0 -115 L10 -84 L26 -99 L16 -59 Z M-14 -50 H14',
}
function seal(scene) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  const map = new CanvasTexture(canvas)
  const plane = new Mesh(
    new PlaneGeometry(r.arena * 2, r.arena * 2),
    new MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.26 }),
  )
  plane.rotation.x = -Math.PI / 2
  plane.position.y = 0.025
  scene.add(plane)
  ctx.setTransform(4, 0, 0, 4, 512, 512)
  return (z) => {
    plane.visible = !!z
    if (!z) return
    ctx.clearRect(-128, -128, 256, 256)
    ctx.strokeStyle = '#fff'
    plane.material.color.set(z.glow)
    for (const radius of [38, 42, 117, 120]) {
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, tau)
      ctx.stroke()
    }
    const motif = new Path2D(facets[z.id])
    ctx.save()
    for (let i = 0; i < 8; i++) {
      ctx.rotate(tau / 8)
      ctx.stroke(motif)
    }
    ctx.restore()
    map.needsUpdate = true
  }
}

// A single instanced silhouette around the arena, outside the playable circle.
export function scenery(scene, ground) {
  const drawSeal = seal(scene)
  const count = r.arenaBays
  const pillars = new InstancedMesh(gem, new MeshBasicMaterial(), count)
  const dummy = new Object3D()
  scene.add(pillars)
  let current = null
  return (index) => {
    if (current === index) return
    current = index
    const z = regions[index]
    drawSeal(z)
    ground.color.set(z?.floor ?? 0xffffff)
    pillars.visible = !!z
    if (!z) return
    pillars.material.color.set(z.glow)
    pillars.geometry = ['root', 'ice', 'lava', 'doom'].includes(z.id) ? spike : z.id === 'void' ? halo : gem
    for (let i = 0; i < count; i++) {
      const a = (tau * (i + 0.5)) / count
      const height = 1.1 + 0.55 * Math.sin(i * 13)
      dummy.position.set(Math.sin(a) * (r.arena + 1), height, Math.cos(a) * (r.arena + 1))
      dummy.rotation.set(0, a, z.id === 'bolt' ? 0.5 : 0)
      dummy.scale.set(0.27, height, 0.27)
      if (z.id === 'void') dummy.scale.setScalar(0.8)
      dummy.updateMatrix()
      pillars.setMatrixAt(i, dummy.matrix)
    }
    pillars.instanceMatrix.needsUpdate = true
    pillars.computeBoundingSphere()
  }
}

export function adorn(actor, index, phase, time) {
  const z = regions[index]
  if (!actor.crown) {
    actor.crown = []
    const add = (geo, x, y, w, h, tilt, stage = 0) => {
      const m = new Mesh(geo, lights[index])
      m.scale.set(w, h, w)
      m.position.set(x, y, 0)
      m.rotation.z = tilt
      actor.add(m)
      actor.crown.push({ m, stage, tilt })
      return m
    }
    if (z.id === 'void' || z.id === 'mirror') {
      const ring = add(halo, 0, 1.35, 1.12, 1.12, 0)
      ring.rotation.x = 0.65
    }
    if (z.id === 'arms') {
      for (let i = 0; i < 8; i++) {
        const a = (tau * i) / 8
        const arm = add(spike, Math.sin(a) * 0.87, 0.55, 0.21, 1.6, 0)
        arm.position.z = Math.cos(a) * 0.87
        arm.rotation.order = 'YXZ'
        arm.rotation.y = a
      }
    }
    for (const sign of [-1, 1]) {
      switch (z.id) {
        case 'root':
          add(spike, sign * 0.78, 1.94, 0.15, 1.48, -sign * 0.54)
          add(spike, sign * 1.09, 2.15, 0.12, 0.77, -sign * 1.21)
          add(gem, sign * 0.92, 2.47, 0.33, 0.31, 0)
          break
        case 'lava':
          add(gem, sign * 0.85, 1.39, 0.46, 0.51, 0)
          add(spike, sign * 0.84, 1.98, 0.25, 0.86, -sign * 0.22)
          break
        case 'ice':
          for (let i = 1; i < 4; i++) add(gem, sign * 0.32 * i, 2.2 - 0.2 * i, 0.16, 0.76, -sign * i * 0.32)
          break
        case 'bolt':
          add(spike, sign * 0.96, 1.72, 0.18, 1.42, -sign * 0.47)
          add(spike, sign * 1.15, 2.47, 0.14, 1.23, sign * 2.8)
          break
        case 'doom':
          add(spike, sign * 0.4, 2.06, 0.21, 1.13, -sign * 0.36)
          for (let i = 0; i < 4; i++)
            add(spike, sign * (1.22 - i * 0.09), 1.63 - i * 0.3, 0.22, 1.8, -sign * (0.83 + i * 0.26), 1)
          add(halo, 0, 1.52, 1.42, 1.42, sign * 0.3, 2).rotation.x = sign * 0.7
      }
    }
  }
  for (const [i, { m, stage, tilt }] of actor.crown.entries()) {
    m.visible = stage <= phase
    if (z.id === 'arms') m.rotation.x = 1.5 + 0.37 * Math.sin(time * 4 + i)
    if (m.geometry === halo) m.rotation.y = tilt + time
  }
  if (actor.mat.color) actor.mat.color.set(z.floor)
}

export function warnings(view, game, ellipse) {
  const { ctx, scale: s } = view,
    z = regions[game.region]
  if (!z) return
  const p = game.p
  if (p.frozen || p.bound) ellipse(p, 1.18, z.glow, 1, 5, 0.34)
  for (const h of game.hazards) {
    const live = h.delay <= 0,
      progress = live ? 1 : 1 - h.delay / h.warning
    const color = live ? z.glow : r.enemyColor
    const [x, y] = view.project(h)
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(s, s * Math.sin(r.tilt))
    ctx.strokeStyle = ctx.fillStyle = color
    ctx.lineWidth = 2 / s
    if (h.length) {
      ctx.rotate(-h.angle)
      ctx.beginPath()
      ctx.roundRect(-h.rad, -h.rad, 2 * h.rad, h.length + 2 * h.rad, h.rad)
      ctx.globalAlpha = live ? 0.68 : 0.18
      ctx.fill()
      ctx.globalAlpha = 0.94
      ctx.stroke()
      ctx.fillRect(-h.rad, 0, 0.09, progress * h.length)
      ctx.fillRect(h.rad - 0.09, 0, 0.09, progress * h.length)
      if (live) {
        ctx.fillStyle = '#fff'
        for (let i = 0; i < h.length; i++) {
          ctx.beginPath()
          ctx.arc(0, i, 0.36 * (1 - i / h.length), 0, tau)
          ctx.fill()
        }
      }
    } else {
      ctx.restore()
      ellipse(h, h.rad, color, 0.98, 2, live ? 0.32 : 0.14)
      if (!live) ellipse(h, h.rad * progress, z.glow, 0.94, 2, 0.09)
      if (h.reach) ellipse(h, h.reach, z.glow, 0.6, 1, 0.06)
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(s, s * Math.sin(r.tilt))
      ctx.strokeStyle = z.glow
      ctx.lineWidth = 2 / s
      if (live) {
        if (h.kind === 'bolt') {
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 0.28
          ctx.beginPath()
          ctx.moveTo(0, 0)
          for (let j = 1; j < 12; j++) ctx.lineTo(Math.sin(j * 8 + game.time * 14), -j * 1.3)
          ctx.stroke()
        } else if (h.kind === 'void') {
          ctx.fillStyle = '#120a22'
          ctx.beginPath()
          ctx.arc(0, 0, h.rad, 0, tau)
          ctx.fill()
          for (let j = 0; j < 4; j++) {
            ctx.rotate(tau / 4)
            ctx.beginPath()
            const a = game.time * 3
            ctx.arc(0, 0, h.rad + ((game.time + j) % 4), a, a + 1.4)
            ctx.stroke()
          }
        } else {
          for (let j = 0; j < 6; j++) {
            ctx.rotate(tau / 6)
            ctx.beginPath()
            ctx.moveTo(0, h.rad)
            ctx.lineTo(0.35 * h.rad, 0.58 * h.rad)
            ctx.lineTo(0, 0.22 * h.rad)
            ctx.stroke()
          }
        }
      }
    }
    ctx.restore()
  }
}
