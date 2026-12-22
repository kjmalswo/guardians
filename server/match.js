import { Battle } from '../src/combat.js'
import { creditDamage } from '../src/damage.js'
import { bound, emptyInput, packPlayer, quantize as q, safeRadius, walkSpeed } from '../src/duel.js'
const {
  rules: r,
  duel: { rules: d, net },
} = window.GAME_DB

// Reuse every guardian's actual attack, dash, status, projectile and summon logic.
class Fighter extends Battle {
  begin() {} // No waves or XP in the arena.
  constructor(choice, side) {
    super(choice, () => {})
    const sign = side === 0 ? 1 : -1
    Object.assign(this.p, {
      x: -sign * d.startDistance,
      a: (sign * Math.PI) / 2,
      hp: this.g.hp * d.hpScale,
      max: this.g.hp * d.hpScale,
      stun: 0,
      slow: 0,
    })
    this.seq = 0
    this.input = emptyInput()
    this.hits = []
    this.uid = 0
    // A stable collision object preserves per-projectile and dash hit sets.
    this.target = { duelist: true, radius: d.bodyRadius, stacks: 0, dotTimer: r.dotTick }
    this.enemies = [this.target]
  }
  get speed() {
    return walkSpeed(this.g, this.p.slow, this.p.gallop)
  }
  control(i) {
    if (i.seq <= this.seq) return
    const urgent =
      i.tap ||
      i.dash ||
      i.skills.length ||
      i.fire !== this.input.fire ||
      i.x !== this.input.x ||
      i.z !== this.input.z
    this.seq = i.seq
    i.tap ||= this.input.tap
    i.dash ||= this.input.dash
    if (this.input.skills.length) i.skills = [...new Set([...this.input.skills, ...i.skills])]
    this.input = i
    this.age = 0
    return urgent
  }
  hit(...args) {
    this.hits.push(args)
  }
  recordDamage(e, damage, source) {
    const dealt = Math.min(this.remainingHp, damage * this.damageScale)
    if (dealt <= 0) return
    this.remainingHp -= dealt
    creditDamage(this.damageBySkill, source, dealt)
    this.damageChanged = true
  }
  advance(dt, opponent) {
    const e = this.target
    Object.assign(e, { x: opponent.x, z: opponent.z, hp: opponent.hp })
    this.status(e, dt)
    this.age = (this.age || 0) + dt
    if (this.age > net.inputTimeoutMs / 1000) this.input = emptyInput()
    this.player(dt, this.p.stun || this.p.carried ? emptyInput() : this.input)
    this.input.tap = this.input.dash = false
    this.input.skills = []
    this.ordnance(dt)
  }
  resolve(opponent, initial, mitigation) {
    const e = this.target
    // Resolve after BOTH moves. Same-tick dodges and lethal trades are symmetric.
    if (!opponent.immune) {
      this.remainingHp = opponent.hp
      this.damageScale = 1 - mitigation
      for (const args of this.hits) super.hit(...args)
      opponent.hp = Math.max(0, opponent.hp - (initial.hp - e.hp) * (1 - mitigation))
      opponent.x += e.x - initial.x
      opponent.z += e.z - initial.z
    }
    this.hits.length = 0
    if (this.id !== 'spider') e.stun = Math.min(d.stunLimit, e.stun || 0)
    opponent.carried = !!e.net
    if (e.net || (this.id === 'spider' && e.stun)) opponent.charge = 0
    opponent.bound = !!e.bind
    opponent.shrouded = !!e.shroud
    for (const k of ['slow', 'stun', 'flash', 'dot', 'stacks', 'brand', 'sear', 'web', 'chill'])
      opponent[k] = e[k] || 0
  }
  packet(includeDamage) {
    const xy = (o) => [(o.uid ??= ++this.uid), q(o.x), q(o.z)]
    const effects = this.effects
      .splice(0)
      .map((f) => [
        f.kind,
        q(f.x),
        q(f.z),
        f.color,
        q(f.rad),
        q(f.life),
        q(f.a || 0),
        f.arc || 0,
        f.text || 0,
        f.crit ? 1 : 0,
        f.end ? [q(f.end.x), q(f.end.z)] : null,
      ])
    const data = [
      this.seq,
      packPlayer(this.p),
      this.bullets.map((b) => [...xy(b), q(b.a), b.el, b.skin]),
      this.zones.map((z) => [...xy(z), q(z.rad), z.el, z.skin]),
      this.pets.map((w) => [...xy(w), q(w.a)]),
      effects,
      this.p.spirit
        ? [
            q(this.p.spirit.x),
            q(this.p.spirit.z),
            q(this.p.spirit.a),
            +this.p.spirit.moving,
            q(this.p.spirit.orbit),
          ]
        : null,
      this.noticeTime ? this.notice : null,
      // Slot 8 stays reserved for auras. Cumulative counters survive skipped frames.
      this.p.web || this.p.dawn || this.p.gallop || this.p.carried || this.p.shrouded || this.p.bound
        ? [
            q(this.p.web || 0),
            q(this.p.dawn || 0),
            q(this.p.gallop || 0),
            +this.p.carried,
            +this.p.bound,
            +this.p.shrouded,
          ]
        : null,
    ]
    if (includeDamage) data.push(this.damageBySkill.map(q))
    return data
  }
}
export class Match {
  constructor(choices) {
    this.players = choices.map((k, i) => new Fighter(k, i))
    this.tick = -Math.round(d.countdown * net.tick)
    this.time = d.duration
    this.radius = d.radius
  }
  step() {
    this.tick++
    if (this.tick <= 0) return
    const dt = 1 / net.tick
    this.time = Math.max(0, d.duration - this.tick * dt)
    this.radius = safeRadius(this.time)
    const prior = this.players.map(({ p }) => ({ x: p.x, z: p.z, hp: p.hp }))
    this.players.forEach((f, i) => {
      f.wall = this.radius
      f.advance(dt, prior[1 - i])
    })
    this.players.forEach((f, i) => f.resolve(this.players[1 - i].p, prior[1 - i], this.players[1 - i].mitigation))
    const [a, b] = this.players.map(({ p }) => p)
    const dx = a.x - b.x,
      dz = a.z - b.z,
      dist = Math.hypot(dx, dz)
    if (dist < d.bodyRadius * 2 && !a.charge && !b.charge) {
      const gap = d.bodyRadius - dist / 2
      const x = dist ? dx / dist : -1,
        z = dist ? dz / dist : 0
      a.x += x * gap
      a.z += z * gap
      b.x -= x * gap
      b.z -= z * gap
    }
    bound(a, this.radius)
    bound(b, this.radius)
    if (!a.hp || !b.hp || !this.time) {
      const delta = a.hp / a.max - b.hp / b.max
      return [delta === 0 ? -1 : delta > 0 ? 0 : 1, this.time ? 'knockout' : 'time']
    }
  }
  snapshot(includeDamage = true) {
    return ['state', this.tick, ...this.players.map((f) => f.packet(includeDamage))]
  }
}
