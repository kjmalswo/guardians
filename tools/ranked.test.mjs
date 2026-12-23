import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server/index.js'

test('랭크전 인증, 서버 점수 검증, 최고 기록 및 순위', async (t) => {
  const app = await createApp()
  t.after(() => app.close())
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + app.server.address().port
  let cookie = ''
  async function request(route, data) {
    const response = await fetch(origin + '/api/ranked/' + route, {
      method: data ? 'POST' : 'GET', body: JSON.stringify(data),
      headers: { cookie, origin, 'content-type': 'application/json' },
    })
    if (response.headers.has('set-cookie')) {
      const raw = response.headers.get('set-cookie')
      assert.match(raw, /HttpOnly; SameSite=Strict/)
      cookie = raw.split(';')[0]
    }
    return response.json()
  }
  const fox = { guardian: 'fox' }
  const account = { id: '여우01', pin: '0031' }
  assert.equal((await request('start', fox)).error, 'auth')
  assert.equal((await request('register', { ...account, pin: '001' })).error, 'invalid')
  assert.deepEqual(await request('register', account), { id: account.id })
  assert.equal((await request('register', account)).error, 'taken')
  const first = await request('start', fox)
  const result = { ...first, damage: 196, clear: 1, kills: 5, score: 99999 }
  assert.equal((await request('submit', result)).error, 'result')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10000 })
  for (const bad of [{ damage: 5000 }, { kills: 4 }, { kills: 20 }, { damage: -1 }, { clear: 1.3 }])
    assert.equal((await request('submit', { ...result, ...bad })).error, 'result')
  const saved = await request('submit', result)
  assert.equal(saved.score, 1051)
  assert.deepEqual(await request('submit', { ...result, damage: 500 }), saved)
  const second = await request('start', fox)
  assert.equal((await request('submit', result)).error, 'run')
  assert.equal((await request('submit', { ...second, clear: 0, kills: 0, damage: 0 })).best.score, saved.score)
  await request('logout', {})
  assert.equal((await request('start', fox)).error, 'auth')
  await request('register', { id: 'wolf', pin: '3210' })
  const third = await request('start', { guardian: 'wolf' })
  t.mock.timers.tick(10000)
  await request('submit', { ...third, clear: 1, kills: 6, damage: 245 })
  await request('logout', {})
  assert.equal((await request('login', { ...account, pin: '3111' })).error, 'credentials')
  assert.deepEqual(await request('login', account), { id: account.id })
  const board = await request('leaderboard')
  assert.deepEqual(board.rows.map(r => [r.id, r.score]), [['wolf', 1062], [account.id, 1051]])
  assert.deepEqual(board.best, board.rows[1])
  assert.equal(board.best.rank, 2)
  t.mock.timers.tick(86401000)
  assert.equal((await request('leaderboard')).id, null)
  for (let i = 0; i < 5; i++) await request('login', { ...account, pin: '3111' })
  assert.equal((await request('login', account)).error, 'throttled')
})
