import { bound, emptyInput, inputPacket, unpackPlayer, walkSpeed, safeRadius } from './duel.js'
const {
  duel: { net, rules: d },
  rules: r,
} = window.GAME_DB
const mix = (a, b, t) => a + (b - a) * t
function interpolate(dest, a, b, t) {
  dest.x = mix(a.x, b.x, t)
  dest.z = mix(a.z, b.z, t)
  if ('a' in b) dest.a = a.a + Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a)) * t
}
// Start movement once per input edge, including during replay of unacknowledged commands.
// Collisions, immunity, damage and cooldowns still come from the authoritative snapshot.
function startMove(p, i) {
  if (p.stun || p.carried || p.charge) return
  if (i.dash && !p.dash) {
    p.direction = i.x || i.z ? Math.atan2(i.x, i.z) : i.angle
    p.charge = r.dashTime
    p.velocity = r.dashSpeed
  } else if (i.chargeSkill != null && !p.cd[i.chargeSkill]) {
    p.direction = i.angle
    p.charge = r.chargeTime
    p.velocity = p.g.skills[i.chargeSkill][5] / r.chargeTime
  }
}
function predict(p, dt, i, radius) {
  if (p.stun || p.carried || dt <= 0) return
  if (p.charge) {
    const part = Math.min(p.charge, dt)
    p.x += Math.sin(p.direction) * part * p.velocity
    p.z += Math.cos(p.direction) * part * p.velocity
    p.charge -= part
    dt -= part
  }
  const mag = Math.hypot(i.x, i.z)
  if (mag) {
    const dist = (walkSpeed(p.g, p.slow, p.gallop) * dt) / mag
    p.x += i.x * dist
    p.z += i.z * dist
  }
  bound(p, radius)
}
export class OnlineBattle {
  constructor(side, choices, socket, sound) {
    this.duel = true
    this.mode = 'run'
    this.socket = socket
    this.side = side
    this.choices = choices
    this.sound = sound
    this.effects = []
    this.bullets = []
    this.zones = []
    this.pets = []
    this.enemies = []
    this.p = {}
    this.rival = {}
    this.rivalKey = {}
    this.objects = new Map()
    this.shake = this.time = this.seq = this.latency = this.lastSend = this.lastPing = 0
    this.history = []
    this.sent = emptyInput()
    this.errorX = this.errorZ = 0
  }
  receive(packet, now) {
    const tick = packet[1],
      own = packet[2 + this.side],
      other = packet[3 - this.side]
    const p = unpackPlayer(own[1], this.choices[this.side])
    const rival = unpackPlayer(other[1], this.choices[1 - this.side])
    for (const [avatar, extra] of [
      [p, own[8]],
      [rival, other[8]],
    ]) {
      ;[avatar.web, avatar.dawn, avatar.gallop, avatar.carried, avatar.bound, avatar.shrouded] = extra ?? [
        0, 0, 0, 0, 0, 0,
      ]
    }
    const prev = this.received
    this.received = now
    this.countdown = Math.max(0, -tick / net.tick)
    this.remaining = d.duration - Math.max(0, tick / net.tick)
    this.radius = safeRadius(this.remaining)
    this.g = p.g
    this.id = p.g.kit ?? p.g.id
    if (prev) {
      if (p.hp < this.p.hp) {
        this.sound('hurt')
        this.shake = r.shake
      }
      if (p.swing > this.p.swing) this.sound('hit')
      if (p.cast > this.p.cast && p.cd[2] <= this.p.cd[2]) this.sound('cast')
      if (p.dash > this.p.dash) this.sound('dash')
    }
    // Reconcile against the last processed sequence, replay only a bounded window.
    // A received state reflects input sent roughly one round trip earlier.
    let cursor = now - Math.min(net.predictionMs, this.latency)
    let command = this.applied ?? emptyInput()
    for (const entry of this.history) {
      if (entry.seq <= own[0]) {
        command = this.applied = entry
        continue
      }
      const end = Math.max(cursor, entry.at)
      predict(p, (end - cursor) / 1000, command, this.radius)
      cursor = end
      startMove(p, entry)
      command = entry
    }
    this.history = this.history.filter((i) => i.seq > own[0])
    if (!this.countdown) predict(p, (now - cursor) / 1000, command, this.radius)
    if (prev && Math.hypot(p.x - this.p.x, p.z - this.p.z) < net.snapDistance) {
      this.errorX = p.x - this.p.x
      this.errorZ = p.z - this.p.z
      p.x = this.p.x
      p.z = this.p.z
    } else this.errorX = this.errorZ = 0
    Object.assign(this.p, p)
    this.before = prev ? { ...this.rival } : rival
    this.after = rival
    Object.assign(this.rival, rival)
    interpolate(this.rival, this.before, rival, 0)
    this.notice = own[7]
    const groups = [[], [], []],
      next = new Map()
    for (const [owner, state] of [own, other].entries()) {
      const avatar = owner ? this.rival : this.p
      if (state[6]) {
        const [x, z, a, moving, orbit] = state[6],
          previous = avatar.spirit || { x, z, a }
        const pose = {
          x,
          z,
          a,
          moving,
          orbit,
          from: { x: previous.x, z: previous.z, a: previous.a },
          to: { x, z, a },
        }
        avatar.spirit = pose
        next.set('spirit' + owner, pose)
      } else avatar.spirit = null
      for (const [type, rows] of state.slice(2, 5).entries()) {
        for (const [uid, x, z, value, el, skin] of rows) {
          const id = owner + ':' + uid
          const obj = this.objects.get(id) || { x, z, a: value }
          obj.from = { x: obj.x, z: obj.z, a: obj.a }
          obj.to = { x, z, a: value }
          obj.skin = skin
          obj.el = el
          obj.rad = value
          obj.hostile = !!owner
          groups[type].push(obj)
          next.set(id, obj)
        }
      }
      for (const [kind, x, z, color, rad, life, a, arc, text, crit, end] of state[5]) {
        this.effects.push({
          kind,
          hostile: !!owner,
          x,
          z,
          color: owner && kind !== 'num' ? d.tint : color,
          rad,
          life,
          total: life,
          a,
          arc,
          text,
          crit,
          claws: (owner ? rival : p).g.claws,
          end: end ? { x: end[0], z: end[1] } : null,
        })
      }
    }
    this.objects = next
    ;[this.bullets, this.zones, this.pets] = groups
  }
  send(i, now, force = false) {
    const ws = this.socket
    if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > net.queueBytes) return
    const delay = now - this.lastSend
    const moved = i.x !== this.sent.x || i.z !== this.sent.z
    const edge =
      i.dash ||
      i.tap ||
      i.skills.length ||
      i.fire !== this.sent.fire ||
      !!(i.x || i.z) !== !!(this.sent.x || this.sent.z)
    if (!force && !edge && delay < 1000 / net.input) return
    const packet = inputPacket(i, this.seq + 1)
    if (!force && !edge && !moved && delay < net.refreshMs && packet[4] === this.aimX && packet[5] === this.aimZ)
      return
    this.aimX = packet[4]
    this.aimZ = packet[5]
    ws.send(JSON.stringify(packet))
    this.lastSend = now
    const p = this.p
    const aim = i.aim || this.rival
    this.sent = {
      seq: ++this.seq,
      x: i.x,
      z: i.z,
      fire: i.fire,
      at: now,
      dash: i.dash,
      chargeSkill: i.skills.find((k) => ['bolt', 'gallop'].includes(p.g.skills[k][1])),
      angle: Math.atan2(aim.x - p.x, aim.z - p.z),
    }
    startMove(p, this.sent)
    this.history.push(this.sent)
    if (this.history.length > net.maxHistory) this.history.shift()
    return true
  }
  step(dt, input) {
    const now = performance.now()
    this.time += dt
    this.shake = Math.max(0, this.shake - dt)
    if (now - this.received > net.deadlineMs) {
      this.socket.close()
      return
    }
    if (this.socket.readyState === WebSocket.OPEN && (!this.lastPing || now - this.lastPing >= net.pingMs)) {
      this.lastPing = now
      this.socket.send(JSON.stringify(['ping', now]))
    }
    const t = Math.min(1, (now - this.received) / net.interpolationMs)
    interpolate(this.rival, this.before, this.after, t)
    for (const o of this.objects.values()) interpolate(o, o.from, o.to, t)
    const sent = this.countdown || this.send(input, now)
    if (!this.countdown) {
      const p = this.p
      predict(p, dt, input, this.radius)
      const delta = 1 - Math.exp(-dt * net.smoothing)
      p.x += this.errorX * delta
      p.z += this.errorZ * delta
      this.errorX *= 1 - delta
      this.errorZ *= 1 - delta
      bound(p, this.radius)
      const aim = input.aim || this.rival
      p.a = Math.atan2(aim.x - p.x, aim.z - p.z)
    }
    for (const f of this.effects) f.life -= dt
    this.effects = this.effects.filter((f) => f.life > 0)
    return sent
  }
}
export function connect(kind, choice, code, sound, events) {
  const url = new URL('/duel', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(url)
  let battle,
    closed = false,
    started = false
  const timeout = setTimeout(() => fail('unavailable'), net.connectMs)
  function close() {
    closed = true
    clearTimeout(timeout)
    ws.close()
  }
  function fail(key) {
    if (closed) return
    close()
    events.error(key)
  }
  ws.onopen = () => {
    if (!closed) ws.send(JSON.stringify(['queue', kind, choice, code]))
  }
  ws.onclose = () => fail(started ? 'lost' : 'unavailable')
  ws.onerror = () => fail(started ? 'lost' : 'unavailable')
  ws.onmessage = (event) => {
    if (closed) return
    const data = JSON.parse(event.data)
    const [type, a, b] = data
    clearTimeout(timeout)
    switch (type) {
      case 'wait':
        events.wait(a)
        break
      case 'start':
        battle = new OnlineBattle(a, b, ws, sound)
        break
      case 'state':
        battle.receive(data, performance.now())
        if (!started) {
          started = true
          events.start(battle)
        }
        break
      case 'pong':
        if (battle) battle.latency = Math.round(performance.now() - a)
        break
      case 'end':
        close()
        events.end(a < 0 ? 'draw' : a === battle.side ? 'win' : 'loss', b)
        break
      case 'error':
        fail(a)
        break
    }
  }
  return {
    close,
    leave() {
      if (ws.readyState === WebSocket.OPEN) ws.send('["leave"]')
    },
  }
}
