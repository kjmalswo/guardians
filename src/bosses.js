const { regions, rules: r, bossRules: b } = window.GAME_DB
const tau = Math.PI * 2
const offset = (p, a, d) => ({ x: p.x + Math.sin(a) * d, z: p.z + Math.cos(a) * d })
const direction = (p, q) => Math.atan2(q.x - p.x, q.z - p.z)

export function enterRegion(game) {
  const block = Math.floor((game.wave - 1) / r.bossEvery)
  game.empowered = block >= regions.length
  if (!game.empowered) game.region = block
  else if (game.region == null || (game.wave - 1) % r.bossEvery === 0)
    game.region = Math.floor(Math.random() * regions.length)
  game.hazards = []
}

export function transform(game, e) {
  const zone = regions[game.region]
  if (zone.id !== 'doom') return
  const phase = zone.thresholds.filter((limit) => e.hp <= limit * e.max).length
  if (phase <= (e.phase || 0)) return
  e.phase = phase
  e.special = 0
  game.fx('ring', e, zone.glow, e.t.range)
}

export function special(game, e) {
  const zone = regions[game.region],
    p = game.p,
    phase = e.phase || 0
  const a = direction(e, p)
  const pace = r.bossPhases[(game.wave / r.bossEvery - 1) % r.bossPhases.length]
  e.special = r.bossSkillCD / (zone.tempo?.[phase] ?? pace)
  e.technique = zone.skill
  e.lock = r.bossWindup
  function mark(kind, pos, rad, life = b.impact, extra = {}) {
    const delay = r.bossWindup + (extra.lag || 0)
    game.hazards.push({
      kind,
      x: pos.x,
      z: pos.z,
      rad,
      life,
      instant: life === b.impact,
      delay,
      warning: delay,
      tick: 0,
      ...extra,
    })
  }
  function rays(n) {
    for (let i = 0; i < n; i++)
      mark('arm', e, b.rayWidth, b.impact, { angle: a + (i * tau) / n, length: b.rayLength })
  }
  switch (zone.id) {
    case 'root':
    case 'lava':
      for (let i = 0; i < zone.count; i++)
        mark(
          zone.id,
          offset(p, a + Math.PI / 2, (i - (zone.count - 1) / 2) * b.spacing),
          zone.radius,
          zone.duration,
        )
      break
    case 'ice':
      mark('ice', p, zone.radius, zone.duration)
      break
    case 'arms':
      rays(zone.count)
      break
    case 'bolt': {
      const next = offset(p, a, zone.blink)
      const dest =
        Math.hypot(next.x, next.z) <= r.arena ? next : offset(p, direction(p, { x: 0, z: 0 }), zone.blink)
      game.fx('ring', e, zone.glow, zone.radius)
      Object.assign(e, dest)
      game.fx('ring', e, zone.glow, zone.radius)
      for (let i = 0; i < zone.count; i++)
        mark(
          'bolt',
          i ? offset(p, a + (tau * (i - 1)) / (zone.count - 1), b.spacing) : p,
          zone.radius,
          b.impact,
          { lag: i * b.stagger },
        )
      break
    }
    case 'void':
      mark('void', p, zone.radius, zone.duration, { reach: zone.reach })
      break
    case 'mirror':
      mimic(game, e, a, mark)
      break
    case 'doom':
      rays(zone.rays[phase])
      if (phase) mark('lava', p, zone.radius, zone.duration)
      if (phase === 2) mark('bolt', e, e.t.range, b.impact, { lag: b.stagger })
  }
}

// Mirror the last successful cast with hostile hitboxes, independent of the player's upgrades.
function mimic(game, e, a, mark) {
  const c = b.copy,
    p = game.p,
    i = e.copy ?? 0
  const [name, kind] = game.g.skills[i]
  e.technique = name
  const circle = (type, life, extra) => mark(type, p, r.warnRadius, life, extra)
  switch (kind) {
    case 'fanFire':
      for (let j = 0; j < c.volley; j++)
        mark('shot', e, b.rayWidth, b.impact, {
          angle: a + (j - (c.volley - 1) / 2) * c.spread,
          length: b.rayLength,
        })
      break
    case 'lone':
    case 'pair':
    case 'packMoon':
      for (let j = 0; j < c.pack[i]; j++)
        mark('wolf', offset(e, (tau * j) / c.pack[i], b.spacing), b.rayWidth, c.duration)
      break
    case 'bolt':
    case 'dive':
    case 'gallop':
    case 'snare':
      mark('dash', e, b.rayWidth, b.impact, {
        angle: a,
        length: Math.min(b.rayLength, Math.hypot(p.x - e.x, p.z - e.z) + b.spacing),
        move: kind !== 'snare',
        bind: kind === 'snare' || kind === 'bolt',
      })
      if (kind === 'dive')
        mark('dash', e, b.rayWidth, b.impact, { angle: a, length: b.rayLength, lag: b.pulse, back: true })
      break
    case 'sanctuary':
      e.ward = c.ward
      e.hp = Math.min(e.max, e.hp + e.max * c.heal)
      game.fx('ring', e, regions[game.region].glow, e.t.range)
      break
    case 'orbit':
      mark('orbit', offset(e, a, c.orbit), r.warnRadius, tau / c.spin, { angle: a })
      break
    case 'rush':
    case 'frenzy':
    case 'gale':
    case 'skyfire':
      for (let j = 0; j < (kind === 'frenzy' ? c.hits : c.slashes); j++)
        circle(kind === 'skyfire' ? 'lava' : 'bolt', b.impact, { lag: j * b.stagger })
      break
    case 'cyclone':
    case 'storm':
      mark('gust', e, e.t.range, c.duration, { angle: a, follow: kind === 'storm' })
      break
    case 'moonfrost':
      circle('ice', c.duration)
      break
    case 'loom':
    case 'eclipseWeb':
      circle('root', c.duration, { bind: true })
      break
    case 'rupture':
      circle('burst')
      break
    case 'mist':
    case 'mire':
    case 'wildfire':
    case 'brand':
      circle('pool', c.duration)
      break
  }
}

export function stepHazards(game, dt, clamp) {
  const p = game.p,
    e = game.enemies.find((x) => x.kind === 'boss' && x.hp > 0)
  p.sliding = false
  if (!e) {
    game.hazards = []
    p.bound = p.frozen = 0
    return
  }
  for (const h of game.hazards) {
    if (h.delay > 0 && (h.delay -= dt) > 0) continue
    const first = !h.started
    h.started = true
    h.life -= dt
    h.tick -= dt
    if (h.kind === 'wolf' || h.kind === 'gust') {
      if (h.follow) Object.assign(h, { x: e.x, z: e.z })
      else Object.assign(h, offset(h, h.angle ?? direction(h, p), dt * b.copy.chase))
    }
    if (h.kind === 'orbit') Object.assign(h, offset(e, (h.angle += dt * b.copy.spin), b.copy.orbit))
    let center = h
    if (h.length) {
      const along = (p.x - h.x) * Math.sin(h.angle) + (p.z - h.z) * Math.cos(h.angle)
      center = offset(h, h.angle, Math.max(0, Math.min(along, h.length)))
      if (first && (h.move || h.back)) clamp(Object.assign(e, offset(h, h.angle, h.back ? 0 : h.length)))
    }
    const d = Math.hypot(center.x - p.x, center.z - p.z)
    if (h.reach && d < h.reach && d && !p.immune && !p.charge)
      Object.assign(p, offset(p, direction(p, h), Math.min(d, dt * b.pull * (1 - d / h.reach))))
    if (d > h.rad) continue
    if (h.kind === 'ice') {
      p.sliding = true
      if (!first) continue
    }
    if (h.kind === 'gust' && !p.immune) clamp(Object.assign(p, offset(p, direction(h, p), dt * b.push)))
    if (h.tick > 0 || p.immune || (!first && (h.life <= 0 || h.instant))) continue
    h.tick = b.pulse
    game.hurt(e.power)
    if (h.kind === 'root' || h.bind) p.bound = b.bind
    if (h.kind === 'ice') p.frozen = b.freeze
  }
  game.hazards = game.hazards.filter((h) => h.life > 0)
}
