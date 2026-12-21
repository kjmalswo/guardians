const { rules: r, foes, guardians } = window.GAME_DB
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
const shuffled = (arr) => {
  let copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
const nearest = (p, arr) => arr.reduce((best, e) => (!best || dist(p, e) < dist(p, best) ? e : best), null)
const dec = (o, k, dt) => {
  o[k] = Math.max(0, (o[k] || 0) - dt)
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

export class Battle {
  constructor(index, sound) {
    this.g = guardians[index]
    this.id = this.g.id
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
    this.b = {}
    this.owned = []
    this.enemies = []
    this.bullets = []
    this.pets = []
    this.zones = []
    this.effects = []
    this.time = this.kills = this.clear = this.xp = this.wave = this.rest = this.attackCount = this.shake = 0
    this.level = 1
    this.mode = 'run'
    this.begin()
  }
  get mult() {
    return (1 + r.levelPower * (this.level - 1)) * (1 + (this.b.master || 0))
  }
  get need() {
    return Math.floor(r.exp + (this.level - 1) * r.expRate)
  }
  get speed() {
    return this.g.speed * (1 + (this.b.speed || 0))
  }
  get delay() {
    return this.g.delay / (1 + (this.b.haste || 0))
  }
  get dashCD() {
    return r.dashCD * (1 - (this.b.dash || 0))
  }
  cd(i) {
    return this.g.skills[i][3] * (1 - (i === 0 ? this.b.quick || 0 : 0))
  }
  get basicPower() {
    return this.g.power * (1 + (this.b.basic || 0))
  }
  begin() {
    this.wave++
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
    const hp = t.hp * (1 + w * r.enemyHpGrowth + w * w * r.enemyRamp) * (elite ? r.eliteHp : 1)
    this.enemies.push({
      ...pos(),
      kind,
      t,
      hp,
      max: hp,
      elite,
      size: t.size * (elite ? r.eliteScale : 1),
      radius: t.radius * (elite ? r.eliteScale : 1),
      speed: t.speed * Math.min(r.speedCap, 1 + w * r.speedGrowth),
      power: t.power * (1 + w * r.attackGrowth),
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
  unlocked(i) {
    const start = i - (i % r.treeSize)
    return !this.owned.includes(i) && this.owned.filter((n) => n >= start && n < i).length >= r.unlock[i - start]
  }
  offer(reroll = false) {
    const available = this.g.tree.map((_, i) => i).filter((i) => this.unlocked(i))
    const fresh = shuffled(available.filter((i) => !reroll || !this.choices.includes(i)))
    this.choices = [...fresh, ...shuffled(available.filter((i) => !fresh.includes(i)))].slice(0, r.choices)
    if (!this.choices.length) this.choices = [-1]
    if (!reroll) {
      this.rolls = available.length > r.choices ? r.rerolls : 0
      this.sound('level')
    } else this.rolls--
    this.mode = 'up'
  }
  choose(i) {
    if (this.mode !== 'up' || !this.choices.includes(i)) return
    this.xp -= this.need
    this.level++
    this.p.max += r.levelHp
    if (i < 0) this.b.master = (this.b.master || 0) + r.mastery
    else {
      const [, , key, value] = this.g.tree[i]
      this.b[key] = value
      this.owned.push(i)
      if (key === 'health') {
        this.p.max += value
        this.p.hp += value
      }
      if (key === 'eternal') this.summon(1, Infinity)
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
  hurt(power) {
    const p = this.p
    if (p.immune || p.hp <= 0) return
    p.hp = Math.max(0, p.hp - power * (1 - (this.pets.length ? this.b.bond || 0 : 0)))
    p.immune = r.immune
    this.shake = r.shake
    this.sound('hurt')
    this.fx('hit', p, r.enemyColor)
    if (!p.hp) {
      if (this.b.revive) {
        this.heal(p.max * this.b.revive)
        this.b.revive = 0
        p.immune = r.reviveTime
      } else {
        this.mode = 'over'
        this.sound('end')
      }
    }
  }
  hit(e, damage, element = '', dose = 1, raw = false) {
    if (e.hp <= 0 || e.spawn) return
    const b = this.b,
      id = this.id
    const crit = !raw && !e.duelist && Math.random() < r.crit + (b.crit || 0)
    if (!raw) {
      if ((e.dot || e.slow) && b.marked) damage *= 1 + b.marked
      if (id === 'dragon' && element) {
        if (e.mark && e.element !== element) damage *= r.dragonBonus + (b.combo || 0)
        e.mark = r.dragonMark
        e.element = element
      }
      if (crit) damage *= r.critRatio + (b.critical || 0)
      if (element === 'fire') {
        e.dot = r.burnTime + (b.duration || 0)
        e.stacks = 1
      }
      if (element === 'poison') {
        e.dot = r.poisonTime + (b.duration || 0)
        e.stacks = Math.min(r.poisonCap + (b.cap || 0), e.stacks + dose)
      }
      if (element === 'frost') e.slow = r.slowTime + (b.duration || 0)
      if (element === 'freeze') {
        e.slow = r.slowTime + (b.duration || 0)
        e.stun = (r.stun + (b.stun || 0)) * (e.kind === 'boss' ? r.bossResist : 1)
      }
      e.flash = r.flash
    }
    damage *= this.mult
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
    if (b.leech) this.heal(b.leech)
    if (e.kind === 'boss') {
      this.heal(this.p.max * r.bossHeal)
      this.shake = r.shake
    }
    if (b.corpse && e.dot) this.area(e, r.dashArea, this.g.power * b.corpse, id === 'snake' ? 'poison' : 'fire')
  }
  targets() {
    return this.enemies.filter((e) => e.hp > 0 && !e.spawn)
  }
  area(p, radius, power, el = '', opts = {}) {
    if (!opts.quiet)
      this.fx(
        'ring',
        p,
        el === 'fire' ? guardians[0].color : el === 'wind' ? guardians[3].color : this.g.color,
        radius,
      )
    for (const e of this.targets()) {
      if (dist(e, p) > radius + e.radius) continue
      if (opts.arc && Math.cos(angle(p, e) - p.a) < Math.cos(opts.arc)) continue
      if (opts.slow) e.slow = r.slowTime
      if (opts.push) clamp(move(e, angle(p, e), opts.push * (e.kind === 'boss' ? r.bossResist : 1)))
      this.hit(e, power * (1 + (opts.burst || 0) * e.stacks), el, opts.dose)
    }
  }
  fire() {
    const { p, g, b, id } = this
    p.attack = this.delay
    p.swing = r.weaponLife
    this.attackCount++
    const dmg = this.basicPower
    this.sound('hit')
    if (g.reach) {
      const range = g.reach * (1 + (b.reach || 0))
      this.fx(g.claws ? 'claws' : 'slash', p, g.color, range, r.weaponLife, { a: p.a })
      const victims = this.targets().filter((e) =>
        g.claws
          ? touchesClaws(p, e, range, g.claws)
          : dist(e, p) < range + e.radius && Math.cos(angle(p, e) - p.a) > Math.cos(r.meleeArc),
      )
      for (const e of victims) this.hit(e, dmg, id === 'wolf' ? 'frost' : '')
      if (id === 'cat') {
        const struck = new Set(victims)
        let last = nearest(p, victims)
        for (let i = 0; last && i < 1 + (b.chains || 0); i++) {
          const next = nearest(
            last,
            this.targets().filter((e) => !struck.has(e)),
          )
          if (!next || dist(last, next) > r.chainRange) break
          this.hit(next, dmg * r.chainDamage * (1 + (b.chainPower || 0)))
          struck.add(next)
          this.fx('line', last, g.color, 1, r.weaponLife, { end: point(next) })
          last = next
        }
        if (b.third && this.attackCount % r.missiles === 0) this.area(p, range, dmg * b.third)
      }
    } else {
      const wind = id === 'hawk' || (id === 'dragon' && this.attackCount % 2 === 0)
      const el = wind ? 'wind' : id === 'snake' ? 'poison' : 'fire'
      const split = b.split || (wind ? b.windSplit : 0) || 0
      for (let i = -split / 2; i <= split / 2; i++) {
        this.bullets.push({
          ...point(p),
          a: p.a + i * r.spread,
          dmg: dmg * (i ? r.sideDamage : 1),
          el,
          life: r.shotRange / r.shotSpeed,
          seen: new Set(),
          radius: r.shotRadius * (1 + (wind ? b.width || 0 : 0)),
          pierce: (wind ? g.pierce : 0) + (b.pierce || 0),
          blast: el === 'fire' ? g.blast * (1 + (b.blast || 0)) : 0,
        })
      }
    }
  }
  zone(pos, rad, dmg, duration, el, follow = false) {
    this.zones.push({ ...point(pos), rad, dmg, el, life: duration, tick: 0, follow })
  }
  summon(n, time) {
    for (let i = 0; i < n; i++)
      this.pets.push({ ...move(point(this.p), (tau * i) / n, 1), life: time, a: 0, cd: 0 })
  }
  dash(direction) {
    const { p, b } = this
    if (p.dash || p.charge) return
    p.dash = this.dashCD
    p.charge = r.dashTime
    p.velocity = r.dashSpeed
    p.direction = direction
    p.strike = 0
    p.immune = Math.max(p.immune, r.dashTime + r.grace)
    this.sound('dash')
    if (b.trail)
      this.zone(p, r.dashArea, this.g.power * r.trailDamage, r.trailTime, this.id === 'snake' ? 'poison' : 'fire')
    if (b.shock) this.area(p, r.dashArea, b.shock * this.g.power, this.id === 'wolf' ? 'frost' : '')
  }
  cast(i, aim) {
    const { p, b, id, g } = this
    if (p.cd[i] || p.charge) return
    const [, type, , cd, base, rad, time, mod] = g.skills[i]
    const damage = base * (1 + (i === 2 ? b.ult || 0 : i === 1 ? b.second || 0 : 0))
    p.cd[i] = this.cd(i)
    p.cast = r.spiritTime
    this.sound('cast')
    const el =
      id === 'fox'
        ? 'fire'
        : id === 'wolf'
          ? 'freeze'
          : id === 'snake'
            ? 'poison'
            : id === 'cat'
              ? 'freeze'
              : 'wind'
    if (!i) {
      p.immune = Math.max(p.immune, b.guard || 0)
      this.heal(p.max * ((b.heal || 0) + (id === 'wolf' ? mod : 0)))
    }
    if (type === 'bolt') {
      p.charge = r.chargeTime
      p.velocity = rad / r.chargeTime
      p.direction = p.a
      p.strike = damage
      p.crossed = new Set()
      p.immune = Math.max(p.immune, r.grace + r.chargeTime)
    }
    if (type === 'pack') this.summon(base + (b.pets || 0), time + (b.petTime || 0))
    if (type === 'fan') {
      this.fx('slash', p, guardians[0].color, rad, r.ringTime, { a: p.a, arc: r.fanArc })
      this.area(p, rad, damage, 'fire', { arc: r.fanArc, quiet: true })
    }
    if (type === 'pool' || type === 'storm') {
      const follow = type === 'storm'
      const pos = follow ? p : clamp(move(point(p), p.a, Math.min(r.aimRange, dist(p, aim))))
      this.zone(
        pos,
        rad * (1 + (!follow ? b.zone || 0 : 0)),
        damage,
        time + (b.extend || 0),
        id === 'cat' ? '' : el,
        follow,
      )
    }
    if (type === 'ring' || type === 'nova') {
      this.area(p, rad, damage, el, {
        push: id === 'dragon' ? -r.push : r.push,
        slow: id === 'snake',
        dose: i === 0 ? mod : 1,
        burst: id === 'snake' && i === 2 ? mod + (b.burst || 0) : 0,
      })
      if (type === 'nova') {
        if (id === 'wolf') this.summon(1, time + (b.petTime || 0))
        if (id === 'dragon' || b.echo) this.area(p, rad, damage * (b.echo || 1), 'fire')
      }
    }
    if (i === 2) this.shake = r.shake
  }
  player(dt, input) {
    const { p } = this
    for (const key of ['dash', 'immune', 'attack', 'swing', 'cast']) dec(p, key, dt)
    p.cd = p.cd.map((t) => Math.max(0, t - dt))
    const dir = input.x || input.z ? Math.atan2(input.x, input.z) : null
    let aim = input.aim
    if (!aim) aim = nearest(p, this.targets()) || move(point(p), dir ?? p.a, r.aimRange)
    if (dist(p, aim)) p.a = angle(p, aim)
    if (input.dash) this.dash(dir ?? p.a)
    for (const i of input.skills) this.cast(i, aim)
    if (p.charge) {
      const before = point(p)
      clamp(move(p, p.direction, p.velocity * Math.min(dt, p.charge)))
      this.fx('line', before, this.g.color, 1, r.step, { end: point(p) })
      if (p.strike)
        for (const e of this.targets()) {
          if (dist(p, e) <= e.radius + r.boltWidth && !p.crossed.has(e)) {
            this.hit(e, p.strike)
            p.crossed.add(e)
          }
        }
      dec(p, 'charge', dt)
      if (!p.charge && p.strike && this.b.landing) this.area(p, r.dashArea, this.g.power * this.b.landing)
    } else {
      if (dir !== null) {
        clamp(move(p, dir, this.speed * dt))
        p.run += dt
      } else p.run = 0
      if ((input.fire || input.tap) && !p.attack) this.fire()
    }
  }
  projectile(q, dt) {
    const d = dt * (q.hostile ? r.enemyBullet : r.shotSpeed)
    move(q, q.a, d)
    q.life -= dt
    if (q.hostile) {
      if (dist(q, this.p) < r.heroRadius + r.enemyShotRadius) {
        this.hurt(q.dmg)
        q.life = 0
      }
      return
    }
    for (const e of this.targets()) {
      if (q.seen.has(e) || dist(q, e) > e.radius + q.radius) continue
      q.seen.add(e)
      if (q.blast) this.area(q, q.blast, q.dmg, q.el)
      else this.hit(e, q.dmg, q.el, 1 + (this.b.dose || 0))
      if (q.pierce-- <= 0) {
        q.life = 0
        break
      }
    }
  }
  status(e, dt) {
    const b = this.b
    for (const key of ['flash', 'slow', 'stun', 'mark', 'cd', 'special']) dec(e, key, dt)
    if (e.dot) {
      e.dotTimer -= dt
      if (e.dotTimer <= 0) {
        e.dotTimer += r.dotTick
        this.hit(
          e,
          r.dotTick *
            (this.id === 'snake'
              ? this.g.power * r.poisonRate * e.stacks * (1 + (b.tox || 0))
              : r.fireDPS * (1 + (b.burn || 0))),
          '',
          1,
          true,
        )
      }
      dec(e, 'dot', dt)
      if (!e.dot) e.stacks = 0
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
    if (e.stun || e.hp <= 0) return
    if (e.wind) {
      dec(e, 'wind', dt)
      if (!e.wind) {
        if (e.kind === 'seer' || e.pattern) {
          const count = e.pattern ? r.bossBullets : 1
          for (let i = 0; i < count; i++)
            this.bullets.push({
              ...point(e),
              a: e.a + (i * tau) / count,
              life: r.shotRange / r.enemyBullet,
              dmg: e.power,
              hostile: true,
            })
          if (e.pattern) {
            if (dist(p, e.target) <= r.warnRadius) this.hurt(e.power)
            this.fx('ring', e.target, r.enemyColor, r.warnRadius)
            e.pattern = false
          }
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
      e.special = r.bossSkillCD / r.bossPhases[(this.wave / r.bossEvery - 1) % r.bossPhases.length]
      e.wind = r.bossWindup
      e.pattern = true
      e.target = point(p)
      e.a += r.bossAngle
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
    for (const z of this.zones) {
      if (z.follow) Object.assign(z, point(this.p))
      z.life -= dt
      z.tick -= dt
      if (z.tick <= 0) {
        z.tick += r.zoneTick
        this.area(z, z.rad, z.dmg, z.el, { quiet: true, push: z.follow && this.id === 'hawk' ? r.push : 0 })
        this.fx('ring', z, this.g.color, z.rad)
      }
      if (this.id === 'hawk' && !z.follow)
        for (const e of this.targets())
          if (dist(e, z) < z.rad)
            move(e, angle(e, z), Math.min(dt * r.pull * (1 + (this.b.pull || 0)), dist(e, z)))
    }
    this.zones = this.zones.filter((z) => z.life > 0)
    for (const pet of this.pets) {
      pet.life -= dt
      dec(pet, 'cd', dt)
      const target = nearest(pet, this.targets()) || this.p
      pet.a = angle(pet, target)
      if (dist(pet, target) > r.wolfRange) move(pet, pet.a, dt * r.wolfSpeed * (1 + (this.b.petSpeed || 0)))
      else if (!pet.cd && target !== this.p) {
        this.hit(target, r.wolfDmg * (1 + (this.b.petPower || 0)), 'frost')
        pet.cd = r.wolfRate / (1 + (this.b.petSpeed || 0))
        this.fx('slash', pet, this.g.color, r.wolfRange, r.weaponLife, { a: pet.a })
      }
    }
    this.pets = this.pets.filter((p) => p.life > 0)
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
    this.player(dt, input)
    this.ordnance(dt)
    for (const e of this.enemies) if (e.hp > 0) this.monster(e, dt)
    this.enemies = this.enemies.filter((e) => e.hp > 0)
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
