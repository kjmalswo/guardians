import { enterRegion, special, stepHazards, transform } from './bosses.js'
import { BASIC, SHIFT, E, R, creditDamage, emptyDamage } from './damage.js'
import { firstContact, weave, stepThreads } from './threads.js'
import { castSkill, stepSpirit, stepPack, stepZones, wildfire } from './skills.js'
const { rules: r, bossRules, foes, guardians } = window.GAME_DB
const tau = Math.PI * 2
export const length = (x, z) => Math.hypot(x, z)
const dist = (a, b) => length(a.x - b.x, a.z - b.z)
const clamp = (p, max = r.arena) => {
  let d = length(p.x, p.z)
  if (d > max) {
    p.x *= max / d
    p.z *= max / d
  }
  return p
}
const move = (p, a, d) => {
  p.x += Math.sin(a) * d
  p.z += Math.cos(a) * d
  return p
}
const angle = (p, q) => Math.atan2(q.x - p.x, q.z - p.z)
const point = (p) => ({ x: p.x, z: p.z })
const random = (arr) => arr[Math.floor(Math.random() * arr.length)]
const nearest = (p, arr) => arr.reduce((best, e) => (!best || dist(p, e) < dist(p, best) ? e : best), null)
const dec = (o, k, dt) => {
  o[k] = Math.max(0, (o[k] || 0) - dt)
}
// Pay out only complete ticks while active, then settle the remainder on expiry.
function dotSeconds(e, effect, timer, dt) {
  const left = (e[timer] ?? r.dotTick) - Math.min(dt, e[effect])
  dec(e, effect, dt)
  if (!e[effect]) {
    e[timer] = r.dotTick
    // Ignore frame rounding at tick boundaries so ceil() displays the true damage.
    const tolerance = Math.sqrt(Number.EPSILON)
    if (Math.abs(left) < tolerance) return r.dotTick
    const remaining = r.dotTick - left
    return remaining < tolerance ? 0 : remaining
  }
  const seconds = left > 0 ? 0 : (1 + Math.floor(-left / r.dotTick)) * r.dotTick
  e[timer] = left + seconds
  return seconds
}
// A single attack may touch several claws, but hits a given target only once.
export function touchesClaws(p, enemy, reach, claws) {
  const dx = enemy.x - p.x,
    dz = enemy.z - p.z
  const sin = Math.sin(p.a),
    cos = Math.cos(p.a)
  const along = dx * sin + dz * cos,
    side = dx * cos - dz * sin
  const endGap = Math.max(0, -along, along - reach)
  return along >= 0 && claws.offsets.some((offset) => length(side - offset, endGap) <= claws.radius + enemy.radius)
}

// Point-in-triangle plus the distance to the two sloped edges. Enemies
// whose hitboxes just touch the tip or an edge are hit only once.
export function touchesHorn(p, e, reach, width) {
  const dx = e.x - p.x,
    dz = e.z - p.z,
    s = Math.sin(p.a),
    c = Math.cos(p.a)
  const along = dx * s + dz * c,
    side = Math.abs(dx * c - dz * s)
  if (along < 0) return false
  if (along <= reach && side <= width * (1 - along / reach)) return true
  const t = Math.min(1, Math.max(0, (along * reach + (width - side) * width) / (reach ** 2 + width ** 2)))
  return Math.hypot(along - t * reach, side - (1 - t) * width) <= e.radius
}
export class Battle {
  constructor(index, sound) {
    this.g = guardians[index]
    this.id = this.g.kit ?? this.g.id
    this.sound = sound
    this.p = {
      x: 0,
      z: 0,
      a: Math.PI,
      hp: this.g.hp,
      max: this.g.hp,
      cd: [0, 0, 0],
      dash: 0,
      immune: 0,
      attack: 0,
      cast: 0,
      run: 0,
      charge: 0,
    }
    this.damageBySkill = emptyDamage()
    this.b = {}
    this.owned = []
    this.stacks = this.g.tree.map(() => 0)
    this.enemies = []
    this.bullets = []
    this.pets = []
    this.orders = []
    this.p.boost = 0
    this.zones = []
    this.effects = []
    this.time = this.kills = this.clear = this.xp = this.wave = this.rest = this.attackCount = this.shake = 0
    this.level = 1
    this.mode = 'run'
    this.begin()
  }
  rank(branch) {
    const start = branch * r.treeSize
    return this.stacks.slice(start, start + r.treeSize).reduce((a, b) => a + b, 0)
  }
  get mult() {
    const bonus = Math.max(0, this.level - 1 - this.g.tree.length) * r.globalGrowth
    return (1 + r.levelPower * (this.level - 1)) * (1 + bonus)
  }
  blessingValue(i, count = this.stacks[i]) {
    if (!count) return 0
    const [, , key, value] = this.g.tree[i]
    const limit = this.g.stackLimits?.[key] ?? r.stackLimits[key]
    // The first pick retains its advertised value. Rate effects approach a safe limit.
    if (!limit || count === 1) return count * value
    return (limit * value * count) / (limit + value * (count - 1))
  }
  canStack(branch) {
    return this.rank(branch) >= r.treeSize
  }
  get need() {
    return Math.floor(r.exp + (this.level - 1) * r.expRate)
  }
  get speed() {
    return (
      this.g.speed *
      (1 + (this.b.speed || 0)) *
      (this.p.gallop ? 1 + this.g.skills[1][7] + (this.b.strideBuff || 0) : 1)
    )
  }
  get delay() {
    return this.g.delay / (1 + (this.b.haste || 0) + (this.p.dawn ? this.b.dawnHaste || 0 : 0))
  }
  get dashCD() {
    return r.dashCD
  }
  cd(i, boosted = this.p.boost) {
    const { b, g } = this
    const reduction = [b.quick, b.secondCD, b.ultCD][i] || 0
    const surge = i === 1 && this.id === 'dragon' && boosted ? g.skills[2][7] + (b.surge || 0) : 0
    return g.skills[i][3] * (1 - reduction) * (1 - surge)
  }
  get basicPower() {
    return this.g.power * (1 + (this.b.basic || 0)) * (this.p.boost ? 1 + (this.b.radiance || 0) : 1)
  }
  begin() {
    this.wave++
    enterRegion(this)
    this.boss = this.wave % r.bossEvery === 0
    this.rest = 0
    this.pending = Math.min(r.cap, Math.floor(r.enemies + (this.wave - 1) * r.extra))
    if (this.boss) {
      this.pending = Math.floor(this.pending * r.bossAdds)
      this.spawn('boss')
      this.sound('boss')
    }
    this.timer = r.initialDelay
    this.banner = r.pauseTime
  }
  spawn(kind) {
    const w = this.wave - 1,
      t = foes[kind],
      boss = kind === 'boss',
      elite = !boss && w >= r.eliteEvery && Math.random() < 1 / r.eliteEvery
    let a = Math.random() * tau
    const pos = () => move({ x: 0, z: 0 }, a, r.spawnRadius)
    if (dist(pos(), this.p) < r.spawnRange) a += Math.PI
    const pressure = r.enemyPressure
    const late = Math.max(0, this.wave - pressure.start + 1)
    const growth = 1 + w * r.enemyHpGrowth + w * w * r.enemyRamp
    const hp = (boss && this.empowered ? bossRules.repeatHp : 1) * t.hp * growth * (1 + late * late * pressure.hp) * (elite ? r.eliteHp : 1)
    const pace = Math.min(r.speedCap, 1 + w * r.speedGrowth) + late * pressure.speed
    this.enemies.push({
      ...pos(),
      kind,
      t,
      hp,
      max: hp,
      elite,
      size: t.size * (elite ? r.eliteScale : 1),
      radius: t.radius * (elite ? r.eliteScale : 1),
      speed: t.speed * Math.min(pressure.speedCap, pace),
      power: (boss && this.empowered ? bossRules.repeatPower : 1) * t.power * (1 + w * r.attackGrowth) * (1 + late * late * pressure.power),
      cd: 0,
      wind: 0,
      spawn: r.spawnTell,
      a: a + Math.PI,
      stun: 0,
      slow: 0,
      flash: 0,
      dot: 0,
      stacks: 0,
      dotTimer: r.dotTick,
      special: r.bossSkillCD,
      mark: 0,
    })
  }
  fullDuration(i) {
    const key = this.g.tree[i][2]
    if (!r.stackSeconds.includes(key)) return false
    const branch = Math.floor(i / r.treeSize)
    const skill = this.g.skills[branch]
    let base = skill[6]
    if (key === 'stun' && this.id === 'cat') base = r.stun
    if (key === 'webTime') base = this.g.tech.webTime
    if (key === 'shroudTime') base = skill[7]
    // A temporary skyfire buff cannot sustain a shorter gale cooldown on its own.
    const sustained = this.id === 'dragon' && this.g.skills[2][6] + (this.b.extend || 0) >= this.cd(2)
    return base + (this.b[key] || 0) >= this.cd(branch, sustained) * (1 - Number.EPSILON)
  }
  unlocked(i) {
    if (this.owned.includes(i)) return false
    const start = i - (i % r.treeSize)
    let progress = 0
    for (let n = start; n < i; n++) {
      if (this.owned.includes(n) || this.fullDuration(n)) progress++
    }
    return progress >= r.unlock[i - start]
  }
  blessingPool(branch) {
    const start = branch * r.treeSize
    const eligible = Array.from({ length: r.treeSize }, (_, k) => start + k).filter(
      (i) => !this.fullDuration(i),
    )
    if (this.canStack(branch)) return eligible
    // A branch may run out of unique picks before rank five.
    const fresh = eligible.filter((i) => this.unlocked(i))
    return fresh.length ? fresh : eligible
  }
  refreshChoices() {
    this.choices = this.choices.map((i, branch) =>
      this.fullDuration(i) ? random(this.blessingPool(branch)) : i,
    )
  }
  offer(reroll = false) {
    if (reroll && (this.mode !== 'up' || !this.rolls)) return
    let canReroll = false
    this.choices = this.g.skills.map((_, branch) => {
      const pool = this.blessingPool(branch)
      if (pool.length === 1) return pool[0]
      canReroll = true
      return random(reroll ? pool.filter((i) => i !== this.choices[branch]) : pool)
    })
    if (!reroll) {
      this.rolls = canReroll ? r.rerolls : 0
      this.sound('level')
    } else this.rolls--
    this.mode = 'up'
  }
  choose(i) {
    if (this.mode !== 'up' || !Number.isInteger(i) || !this.g.tree[i]) return
    if (!this.choices.includes(i) || this.fullDuration(i)) return
    this.xp -= this.need
    this.level++
    this.p.max += r.levelHp
    const [, , key, value] = this.g.tree[i]
    if (!this.stacks[i]) this.owned.push(i)
    this.stacks[i]++
    this.b[key] = this.blessingValue(i)
    if (key === 'health') {
      this.p.max += value
      this.p.hp += value
    }
    this.heal(this.p.max * r.levelHeal)
    this.mode = 'run'
    if (this.xp >= this.need) this.offer()
  }
  heal(amount) {
    this.p.hp = Math.min(this.p.max, this.p.hp + amount)
  }
  fx(kind, p, color = this.g.color, rad = 1, life = r.ringTime, other = {}) {
    this.effects.push({ kind, ...point(p), color, rad, life, total: life, ...other })
  }
  get mitigation() {
    if (this.id === 'unicorn' && this.p.boost) return this.g.skills[2][7] + (this.b.ward || 0)
    return this.pets.length ? this.b.bond || 0 : this.p.boost ? this.b.shelter || 0 : 0
  }
  hurt(power) {
    const p = this.p
    if (p.immune || p.hp <= 0) return
    p.hp = Math.max(0, p.hp - power * (1 - this.mitigation))
    p.immune = r.immune
    this.shake = r.shake
    this.sound('hurt')
    this.fx('hit', p, r.enemyColor)
    if (!p.hp) {
      this.mode = 'over'
      this.sound('end')
    }
  }
  recordDamage(e, damage, source) {
    creditDamage(this.damageBySkill, source, Math.min(e.hp, damage))
  }
  hit(e, damage, element = '', source = BASIC, dose = 1, raw = false) {
    if (e.hp <= 0 || e.spawn) return
    const b = this.b,
      id = this.id
    const bonusCrit = source === BASIC ? this.g.basicCrit || 0 : 0
    const crit = !raw && !e.duelist && Math.random() < r.crit + (b.crit || 0) + bonusCrit
    if (!raw) {
      if (id === 'spider') {
        if (weave(this, e, element, damage, dose) && element !== 'snare') return
        if (element === 'silk' && e.web) damage *= 1 + (b.prey || 0)
      }
      if (element === 'moonfrost') {
        e.slow = this.g.skills[0][7]
        e.chill = this.g.tech.chill + (b.chill || 0)
      }
      if (element === 'brand') {
        e.brand = this.g.skills[0][6] + (b.markTime || 0)
        if (this.p.boost) e.brand = Math.max(e.brand, this.p.boost + (b.markTime || 0))
        return
      }
      // The triggering hit still benefits from the mark it consumes.
      if (e.brand) damage *= 1 + (b.branded || 0)
      if (element === 'gale' && e.brand) {
        e.brand = 0
        if (!e.sear) e.searTick = r.dotTick
        e.sear = this.g.skills[1][6] + (b.searTime || 0)
      }
      if (element === 'bite') {
        element = 'frost'
        if (this.p.boost) this.heal(this.g.skills[2][7] + (b.siphon || 0))
      }
      if (id === 'dragon' && (element === 'fire' || element === 'wind')) {
        if (e.mark && e.element !== element) {
          damage *= r.dragonBonus + (b.combo || 0)
          this.fx('dual', e, this.g.color, r.wolfRange, r.ringTime)
        }
        e.mark = r.dragonMark
        e.element = element
      }
      if (crit) damage *= r.critRatio
      if (element === 'fire') {
        e.dotSource = source
        e.dot = r.burnTime
        e.stacks = 1
      }
      if (element === 'poison') {
        e.dot = r.poisonTime
        const previous = e.stacks
        e.stacks = Math.min(r.poisonCap + (b.cap || 0), previous + dose)
        e.poisonSources ??= [previous, 0, 0, 0]
        e.poisonSources[source] += e.stacks - previous
      }
      if (element === 'frost') e.slow = r.slowTime
      if (element === 'jolt') {
        e.stun = (r.stun + (b.stun || 0)) * (e.kind === 'boss' ? r.bossResist : 1)
      }
      e.flash = r.flash
    }
    damage *= this.mult
    if (e.ward) damage *= bossRules.copy.guard
    this.recordDamage(e, damage, source)
    e.hp -= damage
    const color = element === 'fire' ? guardians[0].color : element === 'wind' ? guardians[3].color : this.g.color
    this.fx('num', e, crit ? r.heroColor : raw ? color : '#ffffff', 1, r.damageTime, {
      text: Math.ceil(damage),
      crit,
      raw,
    })
    if (e.hp > 0 || e.duelist) return
    this.kills++
    this.xp += e.t.xp || r.expBoss
    this.fx('hit', e, color, e.size, r.sparkTime)

    if (e.kind === 'boss') {
      this.heal(this.p.max * r.bossHeal)
      this.shake = r.shake
    }
    if (b.corpse && e.dot)
      this.area(e, r.dashArea, this.g.power * b.corpse, id === 'snake' ? 'poison' : 'fire', { source: R })
  }
  targets() {
    return this.enemies.filter((e) => e.hp > 0 && !e.spawn)
  }
  area(p, radius, power, el = '', opts = {}) {
    if (!opts.quiet)
      this.fx(
        el === 'fire' ? 'spark' : 'venomHit',
        p,
        el === 'fire' ? guardians[0].color : el === 'wind' ? guardians[3].color : this.g.color,
        radius,
      )
    for (const e of this.targets()) {
      if (dist(e, p) > radius + e.radius) continue
      if (opts.arc && Math.cos(angle(p, e) - p.a) < Math.cos(opts.arc)) continue
      if (opts.slow) e.slow = r.slowTime
      if (opts.push) clamp(move(e, angle(p, e), opts.push * (e.kind === 'boss' ? r.bossResist : 1)))
      this.hit(e, power * (1 + (opts.burst || 0) * e.stacks), el, opts.source, opts.dose)
    }
  }
  fire() {
    const { p, g, b, id } = this
    p.attack = this.delay
    p.swing = r.weaponLife
    this.attackCount++
    const dmg = this.basicPower
    this.sound('hit')
    if (id === 'spider') {
      this.shoot(p.a, dmg, 'silk', {
        skin: g.basicFX,
        radius: g.tech.threadRadius,
        life: (g.tech.threadRange * (1 + (b.threadRange || 0))) / r.shotSpeed,
        pierce: 0,
      })
    } else if (g.reach) {
      const range = g.reach * (1 + (b.reach || 0))
      this.fx(g.basicFX, p, g.color, range, r.weaponLife, { a: p.a })
      const victims = this.targets().filter((e) =>
        id === 'unicorn'
          ? touchesHorn(p, e, range, g.tech.halfWidth)
          : g.claws
            ? touchesClaws(p, e, range, g.claws)
            : dist(e, p) < range + e.radius && Math.cos(angle(p, e) - p.a) > Math.cos(r.meleeArc),
      )
      for (const e of victims) this.hit(e, dmg, id === 'wolf' ? 'frost' : p.dawn ? 'moonfrost' : '')
      if (id === 'cat') {
        const struck = new Set(victims)
        let last = nearest(p, victims)
        for (let i = 0; last && i < 1 + (b.chains || 0); i++) {
          const next = nearest(
            last,
            this.targets().filter((e) => !struck.has(e)),
          )
          if (!next || dist(last, next) > r.chainRange) break
          this.hit(next, dmg * r.chainDamage)
          struck.add(next)
          this.fx('rush', last, g.color, 1, r.weaponLife, { end: point(next) })
          last = next
        }
      }
    } else {
      const wind = id === 'hawk' || (id === 'dragon' && this.attackCount % 2 === 0)
      const el = wind ? 'wind' : id === 'snake' ? 'poison' : 'fire'
      const evolved = id === 'fox' && p.boost > 0
      const skin = evolved ? 'wildfire' : wind ? 'windBlade' : el === 'fire' ? 'ember' : 'fang'
      const multiplier = evolved ? g.skills[2][4] * (1 + (b.ult || 0)) : 1
      this.shoot(p.a, dmg * multiplier, el, {
        skin,
        evolved,
        radius: r.shotRadius * (1 + (wind ? b.width || 0 : 0)),
        pierce: (wind ? g.pierce : 0) + (b.pierce || 0),
        blast: el === 'fire' && g.blast ? g.blast * (1 + (b.blast || 0)) : 0,
      })
    }
  }
  shoot(a, dmg, el, opts) {
    this.bullets.push({
      ...point(this.p),
      a,
      dmg,
      el,
      life: r.shotRange / r.shotSpeed,
      radius: r.shotRadius,
      seen: new Set(),
      ...opts,
    })
  }
  dash(direction) {
    const { p } = this
    if (p.dash || p.charge) return
    p.dash = this.dashCD
    p.charge = r.dashTime
    p.velocity = r.dashSpeed
    p.direction = direction
    p.strike = 0
    p.immune = Math.max(p.immune, r.dashTime + r.grace)
    this.sound('dash')
  }
  cast(i, aim) {
    const used = castSkill(this, i, aim)
    if (used && this.boss) {
      const king = this.enemies.find(e => e.kind === 'boss')
      if (king) king.copy = i
    }
    return used
  }
  player(dt, input) {
    const { p } = this
    for (const key of ['dash', 'immune', 'swing', 'cast', 'boost', 'dawn', 'gallop']) dec(p, key, dt)
    dec(p, 'attack', dt * (1 - (p.chill || 0)))
    p.cd = p.cd.map((t) => Math.max(0, t - dt))
    if (p.frozen) return
    const dir = input.x || input.z ? Math.atan2(input.x, input.z) : null
    let aim = input.aim
    if (!aim) aim = nearest(p, this.targets()) || move(point(p), dir ?? p.a, r.aimRange)
    if (dist(p, aim)) p.a = angle(p, aim)
    if (!p.bound && input.dash) this.dash(dir ?? p.a)
    if (!p.bound) for (const i of input.skills) this.cast(i, aim)
    if (p.charge) {
      const before = point(p)
      clamp(move(p, p.direction, p.velocity * Math.min(dt, p.charge)))
      const ride = p.strike && this.id === 'unicorn'
      this.fx(ride ? 'gallop' : p.strike ? 'bolt' : 'dashTrail', before, this.g.color, 1, r.step, {
        end: point(p),
      })
      if (p.strike)
        for (const e of this.targets()) {
          const width = ride ? this.g.tech.width * (1 + (this.b.flightWidth || 0)) : r.boltWidth
          const dx = p.x - before.x,
            dz = p.z - before.z
          const t = Math.min(
            1,
            Math.max(0, ((e.x - before.x) * dx + (e.z - before.z) * dz) / (dx * dx + dz * dz || 1)),
          )
          if (
            Math.hypot(e.x - before.x - t * dx, e.z - before.z - t * dz) <= e.radius + width &&
            !p.crossed.has(e)
          ) {
            this.hit(e, p.strike, ride ? 'gallop' : 'jolt', ride ? E : SHIFT)
            p.crossed.add(e)
          }
        }
      dec(p, 'charge', dt)
      if (ride && !p.charge) p.gallop = this.g.skills[1][6] + (this.b.gallopTime || 0)
    } else {
      if (p.sliding && !p.bound) {
        const blend = 1 - Math.exp(-bossRules.iceInertia * dt)
        for (const axis of ['x','z']) {
          const key = 'slide' + axis
          p[key] = (p[key] || 0) * (1 - blend) + input[axis] * blend
          p[axis] += p[key] * this.speed * dt * bossRules.slip
        }
        clamp(p)
      } else if (dir !== null && !p.bound) {
        clamp(move(p, dir, this.speed * dt))
        p.run += dt
      } else p.run = 0
      if ((input.fire || input.tap) && !p.attack) this.fire()
    }
  }
  projectile(q, dt) {
    const travel = Math.min(dt, q.life) * (q.hostile ? r.enemyBullet : r.shotSpeed)
    const targets = q.hostile ? [this.p] : this.targets()
    if (q.fanAngle !== undefined && q.lead > 0) {
      const lead = Math.min(travel, q.lead)
      this.projectileSegment(q, lead, targets)
      q.lead -= lead
      if (!q.lead) q.a = q.fanAngle
      if (q.life > 0 && travel > lead) this.projectileSegment(q, travel - lead, targets)
    } else this.projectileSegment(q, travel, targets)
    q.life = Math.max(0, q.life - dt)
  }
  projectileSegment(q, distance, targets) {
    // Resolve impacts in travel order and center splash damage on the point of contact.
    let contact
    while ((contact = firstContact(q, distance, targets))) {
      move(q, q.a, contact.distance)
      distance -= contact.distance
      const e = contact.target
      if (q.hostile) {
        this.hurt(q.dmg)
        q.life = 0
        return
      }
      if (q.el === 'silk' || q.el === 'snare') {
        this.hit(e, q.dmg, q.el, q.el === 'snare' ? SHIFT : BASIC, q.a)
        this.fx('silk', e, this.g.color, r.spellHeight, r.spiritTrail, { a: q.a })
        q.life = 0
        return
      }
      if (!this.projectileHit(q, e)) return
    }
    move(q, q.a, distance)
  }
  projectileHit(q, e) {
    q.seen.add(e)
    const source = q.evolved ? R : q.fanAngle !== undefined ? SHIFT : BASIC
    if (q.blast) this.area(q, q.blast, q.dmg, q.el, { source })
    else this.hit(e, q.dmg, q.el, source)
    this.fx(
      q.el === 'fire' ? 'spark' : q.el === 'poison' ? 'venomHit' : 'windHit',
      e,
      this.g.color,
      r.spellHeight,
      r.spiritTrail,
    )
    if (q.evolved) wildfire(this, e, q.dmg)
    if (q.pierce-- <= 0) {
      q.life = 0
      return false
    }
    return true
  }
  status(e, dt) {
    const b = this.b
    const pace = 1 - (e.chill || 0)
    for (const key of ['flash', 'slow', 'stun', 'mark', 'brand']) dec(e, key, dt)
    for (const key of ['cd', 'special']) dec(e, key, dt * pace)
    if (!e.slow) e.chill = 0
    if (this.id === 'spider') stepThreads(this, e, dt)
    if (e.sear) {
      const seconds = dotSeconds(e, 'sear', 'searTick', dt)
      if (seconds) this.hit(e, seconds * this.g.skills[1][7] * (1 + (b.sear || 0)), '', E, 1, true)
    }
    if (e.dot) {
      const seconds = dotSeconds(e, 'dot', 'dotTimer', dt)
      if (seconds) {
        const dps = this.id === 'snake' ? this.g.power * r.poisonRate * e.stacks * (1 + (b.tox || 0)) : r.fireDPS
        this.hit(e, seconds * dps, '', e.poisonSources ?? e.dotSource, 1, true)
      }
      if (!e.dot) {
        e.stacks = 0
        e.poisonSources = null
      }
    }
  }
  monster(e, dt) {
    const { p } = this,
      t = e.t,
      boss = e.kind === 'boss'
    if (e.spawn) {
      dec(e, 'spawn', dt)
      return
    }
    this.status(e, dt)
    if (e.net || e.stun || e.hp <= 0) return
    if (boss) {
      transform(this, e)
      dec(e, 'ward', dt)
      dec(e, 'lock', dt)
      if (e.lock) return
    }
    if (e.wind) {
      dec(e, 'wind', dt * (1 - (e.chill || 0)))
      if (!e.wind) {
        if (e.kind === 'seer') {
          this.bullets.push({
            ...point(e), a: e.a, life: r.shotRange / r.enemyBullet, dmg: e.power, hostile: true,
          })
        } else {
          if (dist(e, p) < t.range + r.heroRadius) this.hurt(e.power)
          this.fx('ring', e, r.enemyColor, t.range)
        }
        e.cd = t.cd
      }
      return
    }
    e.a = angle(e, p)
    if (boss && !e.special) {
      special(this, e)
    } else if (!e.cd && dist(p, e) <= t.range) e.wind = t.wind
    else if (dist(p, e) > t.range * r.avoid) move(e, e.a, dt * e.speed * (e.slow ? r.slow : 1))
    for (const other of this.enemies) {
      if (e === other || other.spawn || other.hp <= 0) continue
      const overlap = e.radius + other.radius - dist(e, other)
      if (overlap > 0) move(e, angle(other, e), overlap * r.recoil)
    }
    clamp(e)
  }
  ordnance(dt) {
    for (const q of this.bullets) this.projectile(q, dt)
    this.bullets = this.bullets.filter((q) => q.life > 0)
    stepSpirit(this, dt)
    if (this.zones.length) stepZones(this, dt)
    if (this.pets.length) stepPack(this, dt)
    if (this.noticeTime) dec(this, 'noticeTime', dt)
  }
  step(dt, input) {
    if (this.mode !== 'run') return
    this.time += dt
    dec(this, 'shake', dt)
    dec(this, 'banner', dt)
    for (const f of this.effects) f.life -= dt
    this.effects = this.effects.filter((f) => f.life > 0)
    if (this.rest) {
      dec(this, 'rest', dt)
      if (!this.rest) this.begin()
    }
    if (this.pending && (this.timer -= dt) <= 0) {
      const pool = Object.keys(foes).filter((k) => this.wave >= foes[k].first)
      for (let i = 0; i < r.batch && this.pending; i++, this.pending--) this.spawn(random(pool))
      this.timer = r.interval
    }
    if (this.boss) {
      dec(this.p, 'bound', dt)
      dec(this.p, 'frozen', dt)
      if (!this.p.sliding) this.p.slidex = this.p.slidez = 0
    }
    this.player(dt, input)
    this.ordnance(dt)
    for (const e of this.enemies) if (e.hp > 0) this.monster(e, dt)
    this.enemies = this.enemies.filter((e) => e.hp > 0)
    if (this.boss) stepHazards(this, dt, clamp)
    if (this.mode === 'over') return
    if (!this.enemies.length && !this.pending && !this.rest) {
      this.clear = this.wave
      this.rest = r.pauseTime
      this.heal(this.p.max * r.waveHeal)
      this.bullets = []
    }
    if (this.xp >= this.need) this.offer()
  }
}
