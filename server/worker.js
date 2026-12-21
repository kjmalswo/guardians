import { createLobby } from './lobby.js'

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/duel') return new Response(null, { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 426, headers: { Upgrade: 'websocket' } })
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response(null, { status: 403 })
    // Route both players to the same authority even across different edge locations.
    return env.DUELS.getByName('arena').fetch(request)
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
