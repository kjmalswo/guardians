import { SHIFT, E, R } from './damage.js'
// The same world-space choreography drives combat and the rendered guardian.
const { rules: r, ui } = window.GAME_DB
const tau = 2 * Math.PI
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const angle = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
const pos = ({ x, z }) => ({ x, z })
const offset = (p, a, d) => ({ x: p.x + Math.sin(a) * d, z: p.z + Math.cos(a) * d })
const mix = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t })
function closest(arr, p) {
  let best = null,
    distance = Infinity
  for (const e of arr) {
    if (e.hp <= 0) continue
    const d = (p.x - e.x) ** 2 + (p.z - e.z) ** 2
    if (d < distance) {
      best = e
      distance = d
    }
  }
  return best
}
const face = (p, a) => ({ ...pos(p), a })
function notify(game, text) {
  game.notice = text
  game.noticeTime = r.noticeTime
}
export function spiritHome(p) {
  return face({ x: p.x - r.spiritOffset * r.spiritRestX, z: p.z - r.spiritOffset * r.spiritRestZ }, p.a)
}
function send(game, action) {
  if (!game.motion || ['cast', 'home'].includes(game.motion.type)) game.motion = action
  else if (['rush', 'frenzy', 'dive', 'orbit'].includes(action.type)) game.orders.push(action)
}
function summon(game, slot, n, life, power) {
  const echo = slot === R
  const start = game.pets.length
  for (let k = 0; k < n; k++) {
    const source = echo && game.pets[k]
    const a = source ? source.a : game.p.a + (tau * k) / n + (tau * start) / (n + start)
    const pet = {
      ...(source ? pos(source) : offset(game.p, a, r.wolfRange)),
      a,
      life,
      slot,
      power: source ? source.power * power : power,
      cd: 0,
    }
    if (source) {
      const { splitDistance, splitTime } = game.g.tech
      // Split perpendicular to the wolf's heading, choosing the inner side near a wall.
      const side = a + (k % 2 ? -1 : 1) * Math.PI / 2
      let end = offset(source, side, splitDistance)
      if (Math.hypot(end.x, end.z) > r.arena) end = offset(source, side, -splitDistance)
      const scale = Math.max(1, Math.hypot(end.x, end.z) / r.arena)
      pet.split = { start: pos(source), end: { x: end.x / scale, z: end.z / scale }, left: splitTime }
    }
    game.pets.push(pet)
    game.fx('lone', pet, game.g.color, r.wolfRange, r.spellDuration)
  }
}
export function castSkill(game, i, aim) {
  const { p, b, g } = game
  if (p.cd[i] || p.charge) return false
  const [, type, , , base, range, time, mod] = g.skills[i]
  const power = base * (1 + ([b.first, b.second, b.ult][i] || 0))
  const tech = g.tech
  const radius = range * (1 + ([b.mistRange || b.brandRange, b.zone, b.ultRange || b.lockRange][i] || 0))
  const origin = face(p, p.a)
  const enemies = game.targets()
  const inRange = enemies.filter((e) => dist(p, e) <= radius + e.radius)
  const target = closest(inRange, aim)
  const cone =
    type === 'rush'
      ? inRange
          .filter((e) => Math.cos(angle(p, e) - p.a) >= Math.cos(Math.min(Math.PI, tech.halfAngle * (1 + (b.fanAngle || 0)))))
          .sort((a, b) => angle(p, a) - angle(p, b))
      : []
  if ((type === 'rush' && !cone.length) || (type === 'frenzy' && !target)) {
    notify(game, ui.noTarget)
    return false
  }
  if (type === 'eclipseWeb' && !enemies.some((e) => e.web)) {
    notify(game, ui.noWeb)
    return false
  }
  if (type === 'packMoon' && !game.pets.length) {
    notify(game, ui.noPack)
    return false
  }
  p.cd[i] = game.cd(i)
  p.cast = r.spiritTime
  if (i !== 2) game.sound('cast')
  if (i === 2) game.shake = r.shake
  const pulse = (size = radius) => game.fx(type, p, g.color, size, r.spellDuration, { a: p.a })
  const action = { type, power, radius, time, mod, origin, elapsed: 0 }
  switch (type) {
    case 'moonfrost':
      p.dawn = time + (b.dawnTime || 0)
      pulse()
      break
    case 'sanctuary':
      game.heal(p.max * power)
      p.boost = time + (b.extend || 0)
      pulse()
      break
    case 'snare':
      game.shoot(p.a, power, type, { skin: type, radius: tech.netRadius, life: range / r.shotSpeed, pierce: 0 })
      break
    case 'loom':
      for (const e of inRange) game.hit(e, power, type, E)
      pulse()
      break
    case 'eclipseWeb':
      for (const e of enemies)
        if (e.web) {
          game.hit(e, power, type, R)
          game.fx(type, e, g.color, e.radius + range, r.spellDuration)
        }
      break
    case 'fanFire': {
      const count = mod + (b.fans || 0)
      for (let j = 0; j < count; j++) {
        game.shoot(p.a, power, 'fire', {
          skin: 'spark',
          lead: tech.fanLead,
          fanAngle: p.a + tech.halfAngle * ((2 * j) / (count - 1) - 1),
          pierce: b.fanPierce || 0,
          life: range / r.shotSpeed,
        })
      }
      pulse(r.clawSpan)
      break
    }
    case 'orbit':
    case 'dive':
      send(game, { ...action, seen: new Set(), phase: 0 })
      return true
    case 'wildfire':
      p.boost = time + (b.extend || 0)
      pulse(r.clawSpan)
      break
    case 'gallop':
    case 'bolt':
      p.charge = r.chargeTime
      p.velocity = (range * (1 + (b.stride || 0))) / r.chargeTime
      p.direction = p.a
      p.strike = power
      p.crossed = new Set()
      p.immune = Math.max(p.immune, r.grace + r.chargeTime)
      send(game, { ...action, time: r.chargeTime })
      return true
    case 'rush':
      send(game, {
        ...action,
        sequence: Array.from({ length: mod + (b.passes || 0) }, () => cone).flat(),
        index: 0,
        interval: Math.min(time, r.spiritTime / cone.length),
      })
      return true
    case 'frenzy':
      send(game, { ...action, target, next: 0, swipes: 0 })
      return true
    case 'lone':
    case 'pair':
      summon(
        game,
        i === 0 ? SHIFT : E,
        base,
        time + ((i === 0 ? b.scoutTime : b.twinTime) || 0),
        1 + ((i === 0 ? b.vanguard : b.twins) || 0),
      )
      pulse(r.clawSpan)
      break
    case 'packMoon':
      p.boost = time + (b.extend || 0)
      // Only the wolves already present when R was pressed have a matching echo.
      summon(game, R, game.pets.length, p.boost, 1 + (b.echoPower || 0))
      pulse(r.clawSpan)
      break
    case 'cyclone':
      game.zones.push({
        ...origin,
        skin: type,
        life: time,
        rad: radius,
        dmg: power,
        tick: 0,
        speed: mod,
        el: 'wind',
      })
      break
    case 'storm':
      p.boost = time + (b.extend || 0)
      game.zones.push({
        ...origin,
        skin: type,
        life: p.boost,
        rad: radius,
        dmg: power,
        tick: 0,
        follow: true,
        el: 'wind',
      })
      break
    case 'mist':
      game.heal(p.max * (b.heal || 0))
      game.area(p, radius, power, 'poison', {
        quiet: true,
        push: r.push,
        slow: true,
        source: SHIFT,
        dose: mod + (b.mistDose || 0),
      })
      pulse()
      break
    case 'mire': {
      const spot = offset(p, p.a, Math.min(r.aimRange, dist(p, aim)))
      const ratio = Math.max(1, Math.hypot(spot.x, spot.z) / r.arena)
      game.zones.push({
        x: spot.x / ratio,
        z: spot.z / ratio,
        skin: type,
        rad: radius,
        life: time + (b.poolTime || 0),
        tick: 0,
        dmg: power,
        el: 'poison',
      })
      action.destination = spot
      break
    }
    case 'rupture':
      game.area(p, radius, power, 'poison', { quiet: true, source: R, push: r.push, burst: mod + (b.burst || 0) })
      pulse()
      break
    case 'brand':
    case 'skyfire': {
      const global = type === 'skyfire'
      if (global) {
        p.boost = time + (b.extend || 0)
        p.cd[1] *= 1 - mod - (b.surge || 0)
      }
      for (const enemy of global ? enemies : inRange) game.hit(enemy, 0, 'brand', global ? R : SHIFT)
      pulse(global ? r.arena : radius)
      break
    }
    case 'gale':
      for (const enemy of inRange) game.hit(enemy, power, 'gale', E)
      pulse()
      break
  }
  send(game, { ...action, type: 'cast', time: r.spiritTime })
  return true
}
function flightHit(game, a, b, m) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    len = dx * dx + dz * dz
  for (const e of game.targets()) {
    if (m.seen.has(e)) continue
    const t = len ? Math.min(1, Math.max(0, ((e.x - a.x) * dx + (e.z - a.z) * dz) / len)) : 0
    if (dist(e, mix(a, b, t)) > e.radius + game.g.tech.width * (1 + (game.b.flightWidth || 0))) continue
    m.seen.add(e)
    game.hit(e, m.power * (m.phase ? 1 + (game.b.returnPower || 0) : 1), 'wind', SHIFT)
  }
}
function trail(game, kind, from, to) {
  if (dist(from, to) > 0) game.fx(kind, from, game.g.color, r.trailWidth, r.spiritTrail, { end: pos(to) })
}
export function stepSpirit(game, dt) {
  const { p, b, g } = game
  const m = game.motion
  if (!m) {
    p.spirit = null
    if (p.swing && g.tech?.lunge) {
      const f = Math.sin((Math.PI * p.swing) / r.weaponLife)
      const tip = offset(p, p.a, g.tech.lunge)
      p.spirit = { ...face(mix(spiritHome(p), tip, f), p.a), moving: true, orbit: 0 }
    }
    return
  }
  const home = spiritHome(p),
    prev = p.spirit || home
  m.elapsed += dt
  let done = false,
    pose
  if (m.type === 'home') {
    pose = face(mix(m.from, home, Math.min(1, m.elapsed / r.spiritReturn)), angle(m.from, home))
    done = m.elapsed >= r.spiritReturn
  } else if (m.type === 'cast') {
    const f = Math.min(1, m.elapsed / m.time)
    const q = m.destination || offset(p, m.origin.a, r.spiritOffset)
    pose = face(mix(home, q, Math.sin(f * Math.PI)), m.origin.a)
    done = f >= 1
  } else if (m.type === 'gallop') {
    pose = face(offset(p, m.origin.a, g.tech.width), m.origin.a)
    done = !p.charge
  } else if (m.type === 'bolt') {
    pose = face(p, m.origin.a)
    done = !p.charge
  } else if (m.type === 'orbit') {
    const start = m.origin.a,
      full = 1 + (b.laps || 0)
    const spin = Math.max(0, (m.elapsed - r.spiritApproach) / m.time)
    const a = start + tau * spin
    const edge = offset(p, a, m.radius * g.tech.orbitRatio)
    pose = face(mix(home, edge, Math.min(1, m.elapsed / r.spiritApproach)), a + Math.PI / 2)
    if (m.elapsed >= r.spiritApproach) {
      const reach = Math.min(1, spin - m.phase)
      for (const e of game.targets()) {
        const phase = ((angle(p, e) - start + tau * 2) % tau) / tau
        if (m.seen.has(e) || dist(p, e) > m.radius + e.radius || phase > reach) continue
        m.seen.add(e)
        game.hit(e, m.power, 'fire', E)
        game.heal(b.orbitHeal || 0)
        game.fx('spark', e, g.color, r.wolfRange, r.spiritTrail)
      }
      trail(game, 'link', prev, pose)
      if (reach >= 1) {
        m.phase++
        m.seen.clear()
      }
      done = spin >= full
    }
  } else if (m.type === 'dive') {
    const tip = offset(m.origin, m.origin.a, m.radius)
    const f = Math.min(2, m.elapsed / m.time)
    const from = m.last || m.origin
    if (f >= 1 && !m.phase) {
      flightHit(game, from, tip, m)
      m.phase = 1
      m.seen.clear()
    }
    const q = f < 1 ? mix(m.origin, tip, f) : mix(tip, p, f - 1)
    flightHit(game, m.phase && m.lastPhase !== m.phase ? tip : from, q, m)
    pose = face(q, m.phase ? angle(tip, p) : m.origin.a)
    m.last = pos(q)
    m.lastPhase = m.phase
    trail(game, 'dive', from, pose)
    done = f >= 2
  } else if (m.type === 'rush') {
    m.from ??= pos(prev)
    while (m.index < m.sequence.length) {
      const target = m.sequence[m.index]
      if (target.hp <= 0) {
        m.index++
        continue
      }
      const t = Math.min(1, m.elapsed / m.interval)
      const dir = m.origin.a + (m.index * tau) / m.mod
      const end = offset(target, dir, r.clawSpan / 2)
      pose = face(mix(m.from, end, t), angle(m.from, end))
      if (t < 1) break
      trail(game, 'rush', m.from, end)
      game.fx('claws', offset(target, dir, -r.clawSpan / 2), g.color, r.clawSpan, r.weaponLife, { a: dir })
      game.hit(target, m.power, '', E)
      m.elapsed -= m.interval
      m.index++
      m.from = end
    }
    done = m.index >= m.sequence.length
  } else if (m.type === 'frenzy') {
    const e = m.target
    const t = Math.max(0, m.elapsed - g.tech.pounce)
    const a = t * tau
    const q = offset(e, a, g.tech.orbit)
    m.from ??= pos(prev)
    pose = face(mix(m.from, q, Math.min(1, m.elapsed / g.tech.pounce)), a + Math.PI)
    if (m.elapsed >= g.tech.pounce && m.next < m.time && t >= m.next && e.hp > 0) {
      game.hit(e, m.power, '', R)
      m.next += m.mod / (1 + (b.furious || 0))
      m.swipes++
      game.fx('frenzy', e, g.color, r.clawSpan, r.weaponLife, { a: a + (m.swipes % 2 ? Math.PI / 2 : 0) })
    }
    done = e.hp <= 0 || t >= m.time
    if (e.hp <= 0 && b.refund) p.cd[2] *= 1 - b.refund
  }
  p.spirit = { ...(pose || prev), moving: m.type !== 'home', orbit: m.type === 'orbit' ? m.radius : 0 }
  if (m.type !== 'home') p.cast = r.spiritTime
  if (done)
    game.motion = game.orders.shift() || (m.type === 'home' ? null : { type: 'home', from: p.spirit, elapsed: 0 })
}
export function wildfire(game, victim, dmg) {
  const { g, b } = game
  const [, , , , , radius, , count] = g.skills[2]
  let last = victim
  const seen = new Set([victim])
  for (let i = 0; i < count + (b.jumps || 0); i++) {
    const next = closest(
      game.targets().filter((e) => !seen.has(e)),
      last,
    )
    if (!next || dist(last, next) > radius * (1 + (b.spreadRange || 0))) break
    game.hit(next, dmg * g.tech.jumpPower, 'fire', R)
    trail(game, 'wildfire', last, next)
    game.fx('spark', next, g.color, r.wolfRange, r.spellDuration)
    seen.add(next)
    last = next
  }
}
export function stepZones(game, dt) {
  const { p, b } = game
  for (const z of game.zones) {
    if (z.follow) Object.assign(z, pos(p))
    if (z.speed) Object.assign(z, offset(z, z.a, z.speed * dt))
    z.life -= dt
    z.tick -= dt
    if (z.tick <= 0) {
      z.tick += r.zoneTick
      if (z.speed) {
        for (const e of game.targets())
          if (dist(e, z) <= z.rad + e.radius) {
            game.hit(e, z.dmg, 'wind', E)
            const q = offset(
              e,
              z.a,
              game.g.tech.knock * (1 + (b.push || 0)) * (e.kind === 'boss' ? r.bossResist : 1),
            )
            const ratio = Math.max(1, Math.hypot(q.x, q.z) / r.arena)
            e.x = q.x / ratio
            e.z = q.z / ratio
          }
      } else
        game.area(z, z.rad, z.dmg, z.el, {
          quiet: true,
          source: z.follow ? R : E,
          push: z.follow ? r.push : 0,
          dose: 1 + (b.poolDose || 0),
        })
    }
  }
  game.zones = game.zones.filter((z) => z.life > 0)
}
export function stepPack(game, dt) {
  const { p, b, g } = game
  const enemies = game.targets()
  const speed = r.wolfSpeed * (1 + (b.petRun || 0))
  for (const [i, w] of game.pets.entries()) {
    w.life -= dt
    if (w.life <= 0) continue
    w.cd = Math.max(0, w.cd - dt)
    let chase = dt
    if (w.split) {
      const split = w.split
      chase = Math.max(0, dt - split.left)
      split.left = Math.max(0, split.left - dt)
      Object.assign(w, mix(split.start, split.end, 1 - (split.left / g.tech.splitTime) ** 2))
      if (!split.left) delete w.split
    }
    const target = closest(enemies, w) || p
    if (chase > 0) {
      const dest = offset(target, (tau * i) / game.pets.length, g.tech.flank)
      const d = dist(dest, w)
      w.a = angle(w, target)
      if (d > 0) Object.assign(w, mix(w, dest, Math.min(1, (chase * speed) / d)))
    }
    if (target !== p && target.hp > 0 && !w.cd && dist(w, target) <= r.wolfRange + target.radius) {
      game.hit(target, r.wolfDmg * w.power, 'bite', w.slot ?? SHIFT)
      w.cd = r.wolfRate / (1 + (p.boost ? b.petSpeed || 0 : 0))
      game.fx('frostSlash', w, g.color, r.wolfRange, r.weaponLife, { a: w.a })
    }
  }
  game.pets = game.pets.filter((w) => w.life > 0)
}
