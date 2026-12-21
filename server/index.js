import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { randomInt, createHash } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

// Load the same JSON-backed tuning table as the browser, before importing combat.
globalThis.window = {}
await import('../game-db.js')
const { Match } = await import('./match.js')
const { readInput } = await import('../src/duel.js')
const {
  guardians,
  duel: { net },
} = window.GAME_DB
const files = [
  'index.html',
  'theme.css',
  'game.js',
  'game-db.js',
  'art/models.js',
  'art/moon.woff',
  'art/night.webp',
  'art/OFL.txt',
  'art/THREE-LICENSE.txt',
]
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  webp: 'image/webp',
  woff: 'font/woff',
  txt: 'text/plain; charset=utf-8',
}
async function assets() {
  const resources = new Map()
  await Promise.all(
    files.map(async (name) => {
      const raw = await readFile(new URL('../' + name, import.meta.url))
      const type = types[name.split('.').at(-1)]
      const gzip = type.startsWith('text') ? gzipSync(raw) : null
      const tag = 'W/"' + createHash('sha256').update(raw).digest('hex') + '"'
      resources.set('/' + name, { raw, gzip, type, tag })
    }),
  )
  return (req, res) => {
    const path = req.url.split('?')[0]
    const entry = resources.get(path === '/' ? '/index.html' : path)
    if (!entry || !['HEAD', 'GET'].includes(req.method)) return res.writeHead(404).end()
    const zipped = entry.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    const data = zipped ? entry.gzip : entry.raw
    res.setHeader('ETag', entry.tag)
    res.setHeader('Vary', 'Accept-Encoding')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.headers['if-none-match'] === entry.tag) return res.writeHead(304).end()
    if (zipped) res.setHeader('Content-Encoding', 'gzip')
    res.writeHead(200, { 'Content-Type': entry.type, 'Content-Length': data.length })
    res.end(req.method === 'HEAD' ? undefined : data)
  }
}
export async function createApp() {
  const server = createServer(await assets())
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: net.maxBytes })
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
    Array.from({ length: net.codeSize }, () => net.codeAlphabet[randomInt(net.codeAlphabet.length)]).join('')
  function unlink(ws) {
    if (queued === ws) queued = null
    if (ws.code) rooms.delete(ws.code)
    ws.code = null
  }
  function finish(room, winner, reason) {
    if (!matches.delete(room)) return
    for (const ws of room.clients) {
      ws.room = null
      send(ws, ['end', winner, reason])
      ws.close()
    }
    if (!matches.size) {
      clearInterval(clock)
      clock = null
    }
  }
  function broadcast(room) {
    const data = JSON.stringify(room.game.snapshot())
    for (const ws of room.clients) {
      // A delayed peer gets the next full state, never an unbounded backlog.
      if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < net.queueBytes) ws.send(data)
    }
  }
  function tick() {
    const now = performance.now(),
      interval = 1000 / net.tick
    lag = Math.min(lag + now - previous, interval * net.maxCatchUp)
    previous = now
    while (lag >= interval) {
      lag -= interval
      for (const room of matches) {
        const result = room.game.step()
        if (result || room.game.tick % (net.tick / net.snapshot) === 0) broadcast(room)
        if (result) finish(room, ...result)
      }
    }
  }
  function pair(first, second) {
    unlink(first)
    const clients = [first, second],
      choices = clients.map((ws) => ws.choice)
    const room = { clients, game: new Match(choices) }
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
      clock = setInterval(tick, 1000 / net.tick)
    }
  }
  function reject(ws, code) {
    unlink(ws)
    send(ws, ['error', code])
    ws.close()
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
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin
    if (
      req.url !== '/duel' ||
      sockets.clients.size >= net.maxClients ||
      (origin && origin !== 'https://' + req.headers.host && origin !== 'http://' + req.headers.host)
    ) {
      socket.destroy()
      return
    }
    socket.setNoDelay(true)
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws))
  })
  sockets.on('connection', (ws) => {
    ws.born = ws.windowStart = performance.now()
    ws.alive = true
    ws.count = 0
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      unlink(ws)
      if (ws.room) finish(ws.room, 1 - ws.side, 'left')
    })
    ws.on('message', (msg, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      const now = performance.now()
      if (now - ws.windowStart >= 1000) {
        ws.windowStart = now
        ws.count = 0
      }
      if (binary || ++ws.count > net.maxRate) return ws.terminate()
      let m
      try {
        m = JSON.parse(msg.toString())
      } catch {
        return ws.terminate()
      }
      if (!Array.isArray(m)) return ws.terminate()
      if (m[0] === 'ping' && Number.isFinite(m[1])) return send(ws, ['pong', m[1]])
      if (m[0] === 'queue' && ws.choice === undefined) return join(ws, m)
      if (!ws.room) return
      if (m[0] === 'leave') return finish(ws.room, 1 - ws.side, 'forfeit')
      if (m[0] !== 'i' || ws.room.game.tick < 0) return
      const i = readInput(m)
      if (i) ws.room.game.players[ws.side].control(i)
    })
  })
  const watchdog = setInterval(() => {
    const now = performance.now()
    for (const ws of sockets.clients) {
      if (!ws.alive) {
        ws.terminate()
        continue
      }
      if (!ws.room && now - ws.born > net.matchMs) {
        reject(ws, 'timeout')
        continue
      }
      ws.alive = false
      ws.ping()
    }
  }, net.heartbeatMs)
  return {
    server,
    close() {
      clearInterval(watchdog)
      clearInterval(clock)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}
if (import.meta.main) {
  const app = await createApp()
  const port = Number(process.env.PORT || 3000)
  app.server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('Guardians HTTP + WebSocket ·', port))
  process.on('SIGTERM', () => app.close())
  process.on('SIGINT', () => app.close())
}
