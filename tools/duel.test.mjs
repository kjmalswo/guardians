import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/index.js'
const { OnlineBattle } = await import('../src/online.js')
const { emptyInput, inputPacket } = await import('../src/duel.js')
const { duel, guardians } = window.GAME_DB

test('PvP · 초대 및 빠른 매칭 격리, 서버 판정, 기권과 연결 종료', { timeout: 15000 }, async (t) => {
  let root = process.env.DUEL_TEST_HOST
  if (!root) {
    const app = await createApp()
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    t.after(() => app.close())
    root = '127.0.0.1:' + app.server.address().port
  }
  const client = async (kind, choice, code) => {
    const ws = new WebSocket('ws://' + root + '/duel')
    const backlog = [],
      waiters = []
    ws.onmessage = (e) => {
      const data = JSON.parse(e.data)
      const index = waiters.findIndex((w) => w.predicate(data))
      if (index >= 0) waiters.splice(index, 1)[0].resolve(data)
      else backlog.push(data)
    }
    await once(ws, 'open')
    const send = (data) => ws.send(JSON.stringify(data))
    send(['queue', kind, choice, code])
    return {
      ws,
      send,
      next(type, when = () => true) {
        const predicate = (m) => m[0] === type && when(m)
        const index = backlog.findIndex(predicate)
        return index >= 0
          ? Promise.resolve(backlog.splice(index, 1)[0])
          : new Promise((resolve) => waiters.push({ resolve, predicate }))
      },
    }
  }
  const [page, host, quick] = await Promise.all([
    fetch('http://' + root + '/'),
    client('create', 0),
    client('quick', 2),
  ])
  assert.equal(page.status, 200)
  assert.match(await page.text(), /id="duel"/)
  const [, code] = await host.next('wait')
  assert.equal(code.length, duel.net.codeSize)
  assert.equal((await quick.next('wait'))[1], '')
  const [guest, random] = await Promise.all([client('join', 1, code), client('quick', 4)])
  const [startA, startB, publicStart] = await Promise.all([
    host.next('start'),
    guest.next('start'),
    quick.next('start'),
  ])
  assert.deepEqual(startA, ['start', 0, [0, 1]])
  assert.deepEqual(startB, ['start', 1, [0, 1]])
  assert.deepEqual(publicStart, ['start', 0, [2, 4]])
  random.ws.close()
  assert.deepEqual(await quick.next('end'), ['end', 0, 'left'])
  const a = new OnlineBattle(0, startA[2], host.ws, () => {})
  const b = new OnlineBattle(1, startB[2], guest.ws, () => {})
  const begin = await host.next('state', (m) => m[1] >= 0)
  a.receive(begin, performance.now())
  assert.equal(a.g.id, guardians[0].id)
  const now = performance.now()
  host.send(inputPacket({ ...emptyInput(), x: 999 }, 999))
  a.step(1 / duel.net.tick, {
    ...emptyInput(),
    aim: { x: duel.rules.startDistance, z: 0 },
    x: 1,
    tap: true,
    skills: [1],
  })
  const ack = await host.next('state', (m) => m[2][0] > 0)
  const ackMs = Math.ceil(performance.now() - now)
  assert.equal(ack[2][0], 1)
  a.receive(ack, performance.now())
  assert(a.p.cd[1] > 0)
  const hit = await host.next('state', (m) => m[3][1][3] < m[3][1][4])
  const same = await guest.next('state', (m) => m[1] === hit[1])
  a.receive(hit, performance.now())
  b.receive(same, performance.now())
  assert.deepEqual(hit, same)
  assert(a.rival.hp < a.rival.max)
  assert.equal(a.rival.hp, b.p.hp)
  assert.deepEqual(a.damageBySkill, b.rivalDamage)
  assert.deepEqual(b.damageBySkill, a.rivalDamage)
  assert(Math.abs(a.damageBySkill.reduce((sum, n) => sum + n, 0) - (a.rival.max - a.rival.hp)) < 0.01)
  assert(a.p.hp === b.rival.hp)
  assert(b.rival.x > -duel.rules.startDistance)
  t.diagnostic(
    'Local input ACK ' +
      ackMs +
      ' ms, tick ' +
      ack[1] +
      ', state ' +
      Buffer.byteLength(JSON.stringify(hit)) +
      ' bytes',
  )
  // An older snapshot arriving before the dash ACK must not cancel the local dash.
  const dashAt = performance.now()
  a.latency = duel.net.predictionMs
  assert(a.send({ ...emptyInput(), z: 1, dash: true }, dashAt, true))
  assert(a.p.charge > 0)
  a.receive(hit, dashAt + 1000 / duel.net.tick)
  assert(a.p.charge > 0)
  const confirmed = await host.next('state', (m) => m[2][0] === a.seq)
  a.receive(confirmed, performance.now())
  assert(a.p.dash > 0)
  assert.equal(a.history.length, 0)
  guest.send(['leave'])
  const results = await Promise.all([host.next('end'), guest.next('end')])
  for (const result of results) assert.deepEqual(result, ['end', 0, 'forfeit'])
})
