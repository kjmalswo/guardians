import './window.js'
import '../game-db.js'

const { guardians, ranked, rules: r, foes, regions, bossRules } = window.GAME_DB
const tokenName = 'guardians_rank'
const lifetime = 24 * 60 * 60
const throttleWindow = 15 * 60 * 1000
const encoder = new TextEncoder()
const hex = (bytes) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
const digest = async (value) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))

async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits'])
  const params = { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256' }
  return hex(await crypto.subtle.deriveBits(params, key, 256))
}

// Reject impossible totals without trusting a score or a timer supplied by the browser.
// This bounds client-reported runs; it cannot verify individual inputs.
function validResult({ damage, clear, kills }, elapsed, guardian) {
  if (![damage, clear, kills].every((n) => Number.isSafeInteger(n) && n >= 0)) return false
  if (clear * r.pauseTime > elapsed + r.pauseTime) return false
  let time = 0, defeated = 0, min = 0, max = 0
  for (let wave = 1; wave <= clear + 1; wave++) {
    const w = wave - 1, boss = wave % r.bossEvery === 0
    const pool = Object.values(foes).filter((f) => wave >= f.first).map((f) => f.hp)
    const count = Math.min(r.cap, Math.floor(r.enemies + w * r.extra))
    const adds = boss ? Math.floor(count * r.bossAdds) : count
    const late = Math.max(0, wave - r.enemyPressure.start + 1)
    const hp = (1 + w * r.enemyHpGrowth + w * w * r.enemyRamp) * (1 + late * late * r.enemyPressure.hp)
    const elite = w >= r.eliteEvery ? r.eliteHp : 1
    const block = Math.floor(w / r.bossEvery)
    const bossHp = boss ? foes.boss.hp * hp * (block >= regions.length ? bossRules.repeatHp : 1) : 0
    const complete = wave <= clear
    const slain = complete ? adds + Number(boss) : kills - defeated
    if (slain < 0 || slain > adds + Number(boss)) return false
    const regular = Math.min(slain, adds)
    min += regular * Math.min(...pool) * hp + (slain > adds ? bossHp : 0)
    max += adds * Math.max(...pool) * hp * elite + bossHp
    if (boss && guardian === 'unicorn' && (!regions[block] || regions[block].id === 'mirror'))
      max += bossHp * bossRules.copy.heal * elapsed / r.bossSkillCD * Math.max(...r.bossPhases)
    defeated += slain
    const batches = Math.ceil(Math.max(0, slain - Number(boss)) / r.batch)
    if (batches) time += r.initialDelay + r.spawnTell + (batches - 1) * r.interval - r.maxStep
    if (complete && wave < clear) time += r.pauseTime - r.maxStep
  }
  return time <= elapsed + r.hardLimit && damage >= Math.floor(min) - 1 && damage <= Math.ceil(max)
}

async function body(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(1024)
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (size + value.length > bytes.length) {
      await reader.cancel()
      return null
    }
    bytes.set(value, size)
    size += value.length
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)))
}

function reply(data, cookie, status = 200) {
  const headers = { 'Cache-Control': 'no-store' }
  if (cookie) headers['Set-Cookie'] = cookie
  return Response.json(data, { status, headers })
}
const fail = (error, status = 400) => reply({ error }, null, status)
export const rankPath = '/api/ranked/'

// Both the Durable Object and the standalone Node server provide synchronous SQLite.
export function createRanked(sql) {
  sql(`CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY COLLATE NOCASE, salt TEXT NOT NULL, hash TEXT NOT NULL,
    session TEXT UNIQUE, expires INTEGER, runId TEXT, started INTEGER, guardian TEXT, submitted INTEGER
  )`)
  sql(`CREATE TABLE IF NOT EXISTS scores (
    id TEXT PRIMARY KEY, score INTEGER, damage INTEGER, clear INTEGER, kills INTEGER, guardian TEXT
  )`)
  sql('CREATE INDEX IF NOT EXISTS leaderboard ON scores(score DESC, id ASC)')
  sql('CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER, expires INTEGER)')
  sql('CREATE INDEX IF NOT EXISTS cleanup ON attempts(expires)')
  function limited(key, limit, now) {
    sql(`INSERT INTO attempts VALUES (?,1,?)
      ON CONFLICT(key) DO UPDATE SET count=count+1`, key, now + throttleWindow)
    return sql('SELECT count FROM attempts WHERE key=?', key)[0].count > limit
  }
  function best(id) {
    if (!id) return null
    const row = sql('SELECT * FROM scores WHERE id=?', id)[0]
    if (!row) return null
    row.rank = sql('SELECT count(*)+1 AS place FROM scores WHERE score>? OR (score=? AND id<?)',
      row.score, row.score, id)[0].place
    return row
  }
  async function handle(request, ip) {
    const url = new URL(request.url)
    const action = url.pathname.slice(rankPath.length)
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return fail('invalid', 403)
    const cookie = (value) => tokenName + '=' + value + '; Path=' + rankPath +
      '; HttpOnly; SameSite=Strict; Max-Age=' + (value ? lifetime : 0) + (url.protocol === 'https:' ? '; Secure' : '')
    const data = request.method === 'POST' ? await body(request).catch(() => null) : null
    const token = request.headers.get('Cookie')?.split(/;\s*/).find(k => k.startsWith(tokenName + '='))?.slice(tokenName.length + 1)
    const session = token && await digest(token)
    const now = Date.now()
    const user = session && sql('SELECT * FROM accounts WHERE session=? AND expires>?', session, now)[0]
    if (action === 'leaderboard' && request.method === 'GET') {
      const rows = sql('SELECT * FROM scores ORDER BY score DESC, id ASC LIMIT ?', ranked.leaderboardSize)
      return reply({ id: user?.id ?? null, rows: rows.map((row, i) => ({ ...row, rank: i + 1 })), best: best(user?.id) })
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('invalid')
    if (action === 'register' || action === 'login') {
      const { id, pin } = data
      if (typeof id !== 'string' || typeof pin !== 'string' ||
        !new RegExp(ranked.idPattern).test(id) || !new RegExp(ranked.pinPattern).test(pin)) return fail('invalid')
      sql('DELETE FROM attempts WHERE expires<=?', now)
      if (limited('ip:' + ip, 25, now)) return fail('throttled', 429)
      const account = sql('SELECT id,salt,hash FROM accounts WHERE id=?', id)[0]
      if (action === 'register' && account) return fail('taken', 409)
      const key = 'id:' + id.toLowerCase()
      if (action === 'login' && limited(key, 5, now)) return fail('throttled', 429)
      const salt = account?.salt || random()
      const hash = await pinHash(pin, salt)
      if (action === 'login' && account?.hash !== hash) return fail('credentials', 401)
      const value = random(), hashed = await digest(value), expires = now + lifetime * 1000
      if (action === 'register') {
        if (!sql('INSERT OR IGNORE INTO accounts(id,salt,hash,session,expires) VALUES (?,?,?,?,?) RETURNING id',
          id, salt, hash, hashed, expires).length) return fail('taken', 409)
      } else sql('UPDATE accounts SET session=?, expires=? WHERE id=?', hashed, expires, id)
      sql('DELETE FROM attempts WHERE key=?', key)
      return reply({ id: account?.id ?? id }, cookie(value))
    }
    if (action === 'logout') {
      if (user) sql('UPDATE accounts SET session=NULL,runId=NULL WHERE id=?', user.id)
      return reply({}, cookie(''))
    }
    if (!user) return fail('auth', 401)
    if (action === 'start') {
      if (!guardians.some(g => g.id === data.guardian)) return fail('invalid')
      const runId = random()
      sql('UPDATE accounts SET runId=?,started=?,guardian=?,submitted=NULL WHERE id=?', runId, now, data.guardian, user.id)
      return reply({ runId })
    }
    if (action !== 'submit') return fail('invalid', 404)
    if (!user.runId || user.runId !== data.runId || now - user.started > lifetime * 1000) return fail('run', 409)
    if (user.submitted !== null) return reply({ score: user.submitted, best: best(user.id) })
    if (!validResult(data, (now - user.started) / 1000, user.guardian)) return fail('result')
    const { damage, clear, kills } = data
    const score = Math.floor(damage / ranked.damageUnit) + clear * ranked.wavePoints + kills * ranked.killPoints
    if (!Number.isSafeInteger(score)) return fail('result')
    sql(`INSERT INTO scores VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET score=excluded.score, damage=excluded.damage, clear=excluded.clear,
      kills=excluded.kills, guardian=excluded.guardian WHERE excluded.score > scores.score`,
      user.id, score, damage, clear, kills, user.guardian)
    sql('UPDATE accounts SET submitted=? WHERE id=?', score, user.id)
    return reply({ score, best: best(user.id) })
  }
  return (request, ip) => handle(request, ip).catch(() => fail('server', 500))
}
