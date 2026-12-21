import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'
import { saveUpdate, readUpdate, consumeUpdate, watchRelease, unreadNotes } from '../src/releases.js'

const { guardians, foes, rules, releases } = window.GAME_DB
function storage() {
  const values = new Map()
  return {
    setItem: (key, value) => values.set(key, value),
    getItem: (key) => values.get(key),
    removeItem: (key) => values.delete(key),
  }
}

test('업데이트 후 일반 전투, 중첩 축복, 공격 대상과 선택 화면 복원', () => {
  const tab = storage()
  const sound = () => {}
  const index = guardians.findIndex((g) => g.id === 'cat')
  const battle = new Battle(index, sound)
  battle.wave = 14
  battle.p.hp = 42
  battle.stacks[0] = 7
  battle.spawn('boss')
  const target = battle.enemies[0]
  battle.motion = { target }
  battle.bullets = [{ seen: new Set([target]) }]
  for (const mode of ['run', 'pause', 'up']) {
    battle.mode = mode
    if (mode === 'up') battle.choices = [0, 5, 10]
    saveUpdate(tab, index, battle, 29, { sound: true })
    const { run, index: restored, best, prefs } = readUpdate(tab, sound)
    assert.equal(restored, index)
    assert.equal(best, 29)
    assert(prefs.sound)
    assert(run instanceof Battle)
    assert.equal(run.mode, mode === 'up' ? 'up' : 'pause')
    assert.equal(run.wave, 14)
    assert.equal(run.p.hp, 42)
    assert.equal(run.p.cd[2], battle.p.cd[2])
    assert.equal(run.rank(0), 7)
    assert.equal(run.g, guardians[index])
    assert.equal(run.sound, sound)
    assert.equal(run.enemies[0].t, foes.boss)
    assert.equal(run.motion.target, run.enemies[0])
    assert(run.bullets[0].seen.has(run.enemies[0]))
    assert.deepEqual(run.choices, battle.choices)
    consumeUpdate(tab)
    assert.equal(readUpdate(tab, sound), null)
  }
  saveUpdate(tab, index, { duel: true, mode: 'ended' }, 29, { sound: false })
  assert.equal(readUpdate(tab, sound).run, null)
  assert.throws(
    () =>
      saveUpdate(
        {
          setItem() {
            throw Error('full')
          },
        },
        index,
        battle,
        29,
        {},
      ),
    /full/,
  )
})

test('보이는 탭에서 새 빌드만 한 번 알림, 패치노트 읽음 기록', async (t) => {
  const restore = (key, value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old)
      else delete globalThis[key]
    })
    globalThis[key] = value
  }
  const here = 'a'.repeat(20)
  window.GUARDIANS_BUILD = here
  t.after(() => delete window.GUARDIANS_BUILD)
  restore('location', { protocol: 'https:' })
  restore('document', Object.assign(new EventTarget(), { hidden: true }))
  restore('localStorage', storage())
  assert.equal(unreadNotes(), true)
  localStorage.setItem('guardians.notes', releases.note.id)
  assert.equal(unreadNotes(), false)
  let check,
    calls = 0,
    alerts = 0,
    now = releases.pollMs
  t.mock.method(Date, 'now', () => now)
  restore('setInterval', (callback, delay) => {
    check = callback
    assert.equal(delay, releases.pollMs)
  })
  restore('fetch', async (url, options) => {
    assert.equal(url, './version.json')
    assert.equal(options.cache, 'no-store')
    calls++
    return { ok: true, json: async () => ({ buildId: calls === 1 ? here : 'b'.repeat(20) }) }
  })
  watchRelease(() => alerts++)
  await check()
  assert.equal(calls, 0)
  document.hidden = false
  await check()
  assert.equal(alerts, 0)
  now += releases.pollMs
  await check()
  now += releases.pollMs
  await check()
  assert.equal(alerts, 1)
  assert.equal(calls, 2)
})

test('신규 수호신과 패치노트 양식을 기본 데이터에 추가 가능', () => {
  const example = (name) => JSON.parse(readFileSync(new URL('../templates/' + name + '.json', import.meta.url)))
  const g = example('guardian')
  const kit = guardians.find((base) => base.id === g.kit)
  assert(kit && guardians.some((base) => base.id === g.model))
  assert(g.bodyScale > 0 && g.glyph && g.crest.box && g.crest.fill)
  assert.deepEqual(
    g.skills.map((s) => s[1]),
    kit.skills.map((s) => s[1]),
  )
  assert.equal(g.tree.length, g.branches.length * rules.treeSize)
  assert.deepEqual(
    g.tree.map((b) => b[2]),
    kit.tree.map((b) => b[2]),
  )
  assert(rules.audio.crest.layers[g.id] || rules.audio.crest.layers[g.kit])
  const index = guardians.push(g) - 1
  try {
    const battle = new Battle(index, () => {})
    assert.equal(battle.id, g.kit)
    assert.equal(battle.g.id, g.id)
  } finally {
    guardians.pop()
  }
  const note = example('patch-note')
  assert(typeof note.id === 'string' && note.title && note.changes.length)
  assert.equal(releases.notes, undefined)
  assert(typeof releases.note.id === 'string' && releases.note.title && releases.note.changes.length)
})
