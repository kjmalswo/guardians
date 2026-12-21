import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { WebSocketServer } from 'ws'

import { createLobby } from './lobby.js'
const {
  duel: { net },
} = window.GAME_DB
const files = [
  'index.html',
  'theme.css',
  'game.js',
  'game-db.js',
  'version.json',
  'art/models.js',
  'art/moon.woff',
  'art/night.webp',
  'art/OFL.txt',
  'art/THREE-LICENSE.txt',
  'art/MESHOPT-LICENSE.txt',
]
const types = {
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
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
  const lobby = createLobby()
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
    lobby.connect(ws)
    ws.alive = true
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => lobby.disconnect(ws))
    ws.on('message', (msg, binary) => lobby.receive(ws, binary ? null : msg.toString()))
  })
  const watchdog = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) {
        ws.terminate()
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
      lobby.close()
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
