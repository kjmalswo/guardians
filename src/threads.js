import { E, R } from './damage.js'
// Sweep a projectile segment against circular hitboxes. The front edge of the
// nearest hitbox wins, independent of the order in which enemies spawned.
export function firstContact(q, travel, enemies) {
  const dx = Math.sin(q.a),
    dz = Math.cos(q.a)
  let target,
    nearest = travel
  for (const e of enemies) {
    if (q.seen?.has(e)) continue
    const x = e.x - q.x,
      z = e.z - q.z
    const along = x * dx + z * dz,
      side = x * dz - z * dx
    const radius = q.hostile ? r.enemyShotRadius + r.heroRadius : q.radius + e.radius
    const chord = radius ** 2 - side ** 2
    if (chord < 0) continue
    const half = Math.sqrt(chord)
    if (along + half < 0) continue
    const at = Math.max(0, along - half)
    if (at <= nearest) {
      target = e
      nearest = at
    }
  }
  return target && { target, distance: nearest }
}

const { rules: r } = window.GAME_DB
function mark(game, e) {
  e.web = game.g.tech.webTime + (game.b.webTime || 0)
}
export function weave(game, e, kind, damage, direction) {
  const { b, g } = game
  if (kind === 'snare') {
    e.net = { x: Math.sin(direction), z: Math.cos(direction) }
    e.wind = 0
    e.pattern = false
    return true
  }
  if (kind === 'loom') {
    mark(game, e)
    const life = g.skills[1][6] + (b.bindTime || 0)
    e.slow = Math.max(e.slow || 0, life)
    e.bind = { life, damage, tick: 0 }
    return true
  }
  if (kind === 'eclipseWeb') {
    if (!e.web) return true
    e.web = 0
    e.stun = Math.max(e.stun || 0, g.skills[2][6] + (b.webStun || 0))
    e.shroud = { life: g.skills[2][7] + (b.shroudTime || 0), damage, tick: 0 }
    return true
  }
  return false
}
export function stepThreads(game, e, dt) {
  if (e.web) e.web = Math.max(0, e.web - dt)
  if (e.net) {
    const wall = (game.wall ?? r.arena) - e.radius
    const { x, z } = e.net
    const along = e.x * x + e.z * z
    // Intersect the cast ray with the wall, including grazing shots.
    const edge = Math.sqrt(Math.max(0, wall ** 2 - (e.x * z - e.z * x) ** 2)) - along
    const travel = Math.min(Math.max(0, edge), dt * game.g.tech.pushSpeed)
    e.x += x * travel
    e.z += z * travel
    if (travel >= edge) {
      const ratio = Math.min(1, wall / (Math.hypot(e.x, e.z) || 1))
      e.x *= ratio
      e.z *= ratio
      e.net = null
      e.stun = Math.max(e.stun || 0, game.g.skills[0][6] + (game.b.stun || 0))
      mark(game, e)
      game.fx('snare', e, game.g.color, e.radius + r.spellHeight, r.spellDuration)
    }
  }
  // E and R tick independently. Pay out the fractional final tick even after
  // extending their durations with a blessing.
  for (const key of ['bind', 'shroud']) {
    const dot = e[key]
    if (!dot) continue
    const part = Math.min(dt, dot.life)
    dot.tick += part
    dot.life -= part
    if (dot.tick >= r.dotTick || !dot.life) {
      game.hit(e, dot.damage * dot.tick, '', key === 'bind' ? E : R, 1, true)
      dot.tick = 0
    }
    if (!dot.life) e[key] = null
  }
}
