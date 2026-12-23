import { createRanked, rankPath } from './ranked.js'
import { createLobby } from './lobby.js'

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith(rankPath))
      return env.RANKS.getByName('leaderboard', { locationHint: 'apac-ne' }).fetch(request)
    if (url.pathname !== '/duel') return new Response(null, { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 426, headers: { Upgrade: 'websocket' } })
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response(null, { status: 403 })
    // Placement hints only apply to new objects. Keep one shared queue for all clients.
    return env.DUELS.getByName('arena-apac-ne', { locationHint: 'apac-ne' }).fetch(request)
  },
}

export class DuelArena {
  constructor() {
    this.lobby = createLobby()
  }
  fetch() {
    const lobby = this.lobby
    if (lobby.full) return new Response(null, { status: 503 })
    const [client, socket] = Object.values(new WebSocketPair())
    socket.accept()
    lobby.connect(socket)
    socket.addEventListener('message', ({ data }) => lobby.receive(socket, data))
    const leave = () => lobby.disconnect(socket)
    socket.addEventListener('close', leave)
    socket.addEventListener('error', leave)
    return new Response(null, { status: 101, webSocket: client })
  }
}

export class RankBoard {
  constructor(state) {
    this.handle = createRanked((query, ...values) => [...state.storage.sql.exec(query, ...values)])
  }
  fetch(request) {
    return this.handle(request, request.headers.get('CF-Connecting-IP') || 'unknown')
  }
}
