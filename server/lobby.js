import './window.js'
import '../game-db.js'
import { Match } from './match.js'
import { readInput } from '../src/duel.js'
const {
  guardians,
  duel: { net },
} = window.GAME_DB
const encoder = new TextEncoder()

// One lobby per Node server or Durable Object. Neither transport owns combat state.
export function createLobby() {
  const clients = new Set()
  let watchdog = null
  const matches = new Set(),
    rooms = new Map()
  let queued = null,
    clock = null,
    previous = 0,
    lag = 0
  const send = (ws, data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data))
  }
  const newCode = () =>
    Array.from(
      crypto.getRandomValues(new Uint32Array(net.codeSize)),
      (v) => net.codeAlphabet[v % net.codeAlphabet.length],
    ).join('')
  function unlink(ws) {
    if (queued === ws) queued = null
    if (ws.code) rooms.delete(ws.code)
    ws.code = null
  }
  function finish(room, winner, reason) {
    if (!matches.delete(room)) return
    for (const ws of room.clients) {
      ws.room = null
      if (ws.skippedState) send(ws, room.game.snapshot())
      send(ws, ['end', winner, reason])
      clients.delete(ws)
      ws.close()
    }
    if (!matches.size) {
      clearTimeout(clock)
      clock = null
    }
    stopIfIdle()
  }
  function broadcast(room) {
    const urgent = room.urgent
    room.urgent = false
    room.lastSent = room.game.tick
    const includeDamage = room.game.players.some((f) => f.damageChanged) || room.clients.some((ws) => ws.skippedState)
    let data
    for (const ws of room.clients) {
      // Skip periodic positions behind a pending frame. Keep room for input ACKs and hits.
      const pending = ws.bufferedAmount ?? 0
      ws.skippedState = pending >= net.queueBytes || (pending > 0 && !urgent)
      if (ws.readyState !== WebSocket.OPEN || ws.skippedState) continue
      data ??= JSON.stringify(room.game.snapshot(includeDamage))
      ws.send(data)
    }
    // Expire transient effects even when both sockets are congested.
    for (const fighter of room.game.players) {
      if (!data) fighter.effects.length = 0
      fighter.damageChanged = false
    }
  }
  function tick() {
    const now = performance.now(),
      interval = 1000 / net.tick
    lag = Math.min(lag + now - previous, interval * net.maxCatchUp)
    previous = now
    // Keep the fixed simulation clock, but never enqueue stale catch-up frames.
    const steps = Math.floor(lag / interval)
    lag -= steps * interval
    if (steps) {
      for (const room of matches) {
        const [a, b] = room.game.players
        const hpA = a.p.hp, hpB = b.p.hp
        let result
        for (let n = 0; n < steps && !result; n++) result = room.game.step()
        if (result || a.p.hp !== hpA || b.p.hp !== hpB) room.urgent = true
        if (room.urgent || room.game.tick - room.lastSent >= net.tick / net.snapshot) broadcast(room)
        if (result) finish(room, ...result)
      }
    }
    if (matches.size) {
      const wait = interval - lag - (performance.now() - now)
      clock = setTimeout(tick, Math.max(0, Math.ceil(wait)))
    }
  }
  function pair(first, second) {
    unlink(first)
    const clients = [first, second],
      choices = clients.map((ws) => ws.choice)
    const room = { clients, game: new Match(choices), urgent: true }
    matches.add(room)
    clients.forEach((ws, i) => {
      ws.room = room
      ws.side = i
      send(ws, ['start', i, choices])
    })
    broadcast(room)
    if (!clock) {
      previous = performance.now()
      lag = 0
      clock = setTimeout(tick, Math.ceil(1000 / net.tick))
    }
  }
  function reject(ws, code) {
    unlink(ws)
    clients.delete(ws)
    send(ws, ['error', code])
    ws.close()
    stopIfIdle()
  }
  function join(ws, [, kind, choice, code]) {
    if (!Number.isInteger(choice) || !guardians[choice] || !['quick', 'create', 'join'].includes(kind))
      return reject(ws, 'invalid')
    ws.choice = choice
    if (kind === 'join') {
      const host = rooms.get(code)
      if (!host || host.readyState !== WebSocket.OPEN) return reject(ws, 'missing')
      return pair(host, ws)
    }
    if (kind === 'quick') {
      if (queued?.readyState === WebSocket.OPEN) return pair(queued, ws)
      queued = ws
    } else {
      do {
        ws.code = newCode()
      } while (rooms.has(ws.code))
      rooms.set(ws.code, ws)
    }
    send(ws, ['wait', ws.code || ''])
  }

  function disconnect(ws) {
    if (!clients.delete(ws)) return
    unlink(ws)
    if (ws.room) finish(ws.room, 1 - ws.side, 'left')
    if (ws.readyState === WebSocket.OPEN) ws.close()
    stopIfIdle()
  }
  function receive(ws, msg) {
    if (!clients.has(ws) || ws.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    if (now - ws.windowStart >= 1000) {
      ws.windowStart = now
      ws.count = 0
    }
    if (
      typeof msg !== 'string' ||
      msg.length > net.maxBytes ||
      (/[^\x00-\x7f]/.test(msg) && encoder.encode(msg).length > net.maxBytes) ||
      ++ws.count > net.maxRate
    )
      return disconnect(ws)
    let m
    try {
      m = JSON.parse(msg)
    } catch {
      return disconnect(ws)
    }
    if (!Array.isArray(m)) return disconnect(ws)
    if (m[0] === 'ping' && Number.isFinite(m[1])) return send(ws, ['pong', m[1]])
    if (m[0] === 'queue' && ws.choice === undefined) return join(ws, m)
    if (!ws.room) return
    if (m[0] === 'leave') return finish(ws.room, 1 - ws.side, 'forfeit')
    if (m[0] !== 'i' || ws.room.game.tick < 0) return
    const i = readInput(m)
    if (i && ws.room.game.players[ws.side].control(i)) ws.room.urgent = true
  }
  function stopIfIdle() {
    if (!clients.size && watchdog) {
      clearInterval(watchdog)
      watchdog = null
    }
  }
  function check() {
    const now = performance.now()
    for (const ws of clients) {
      if (!ws.room && now - ws.born > net.matchMs) reject(ws, 'timeout')
    }
    stopIfIdle()
  }
  return {
    get full() {
      return clients.size >= net.maxClients
    },
    connect(ws) {
      clients.add(ws)
      ws.born = ws.windowStart = performance.now()
      ws.count = 0
      watchdog ??= setInterval(check, net.heartbeatMs)
    },
    receive,
    disconnect,
    close() {
      clearInterval(watchdog)
      clearTimeout(clock)
      clients.clear()
    },
  }
}
