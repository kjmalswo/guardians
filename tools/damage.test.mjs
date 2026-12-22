import test from 'node:test'
import assert from 'node:assert/strict'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'
import { BASIC, SHIFT, E, R } from '../src/damage.js'
import { damageChart } from '../src/damage-chart.js'
import { Match } from '../server/match.js'
import { OnlineBattle } from '../src/online.js'
import { readUpdate, saveUpdate } from '../src/releases.js'

const { guardians, rules, ui } = window.GAME_DB
const index = id => guardians.findIndex(g => g.id === id)
const actor = id => new Battle(index(id), () => {})
const close = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
const total = a => a.reduce((x, y) => x + y, 0)
const target = () => ({ x: 0, z: -1, radius: 0.5, hp: 10000, stacks: 0, duelist: true })

test('여우 · 시전 시점의 공격 출처, 화상, 실제 남은 체력과 재시작', () => {
  const g = actor('fox'), e = target()
  g.enemies = [e]
  g.fire()
  g.cast(0, e)
  g.cast(2, e)
  g.ordnance(0.2)
  close(g.damageBySkill[BASIC], g.basicPower)
  close(g.damageBySkill[SHIFT], g.g.skills[0][4] * g.g.skills[0][7])
  g.status(e, rules.dotTick)
  close(g.damageBySkill[SHIFT], g.g.skills[0][4] * g.g.skills[0][7] + rules.fireDPS * rules.dotTick)
  g.fire()
  g.ordnance(0.2)
  close(g.damageBySkill[R], g.basicPower * g.g.skills[2][4])
  close(total(g.damageBySkill), 10000 - e.hp)
  e.hp = 3
  g.hit(e, 50, 'fire', E)
  assert.equal(g.damageBySkill[E], 3)
  const fresh = actor('fox')
  assert.equal(total(fresh.damageBySkill), 0)
  assert.equal(damageChart(fresh).match(/width:0%/g).length, 4)
})

test('뱀 · 중독 중첩 기여도와 저장 후 복원', () => {
  const g = actor('snake'), e = target()
  e.kind = 'boss'
  g.enemies = [e]
  g.hit(e, 0, 'poison', BASIC)
  g.hit(e, 0, 'poison', SHIFT, 3)
  g.status(e, rules.dotTick)
  assert(g.damageBySkill[BASIC] > 0)
  close(g.damageBySkill[SHIFT], 3 * g.damageBySkill[BASIC])
  close(total(g.damageBySkill), 10000 - e.hp)
  const store = new Map()
  const storage = { setItem: store.set.bind(store), getItem: store.get.bind(store) }
  saveUpdate(storage, index('snake'), g, 0, {})
  const { run } = readUpdate(storage, () => {})
  assert.deepEqual(run.damageBySkill, g.damageBySkill)
  run.status(run.enemies[0], rules.dotTick)
  close(total(run.damageBySkill), 10000 - run.enemies[0].hp)
})

test('늑대 · 원본과 복제 소환수의 피해 구분', () => {
  const g = actor('wolf'), e = target()
  g.enemies = [e]
  for (const i of [0, 1, 2]) g.cast(i, e)
  for (const w of g.pets) {
    w.x = e.x
    w.z = e.z
    delete w.split
  }
  g.ordnance(1/60)
  for (const slot of [SHIFT, E, R]) assert(g.damageBySkill[slot] > 0)
  close(total(g.damageBySkill), 10000 - e.hp)
})

test('대전 · 양측 피해 감소, 마지막 일격, 화면별 정렬과 공통 눈금', () => {
  const choices = [index('cat'), index('unicorn')]
  const match = new Match(choices)
  match.tick = 0
  const [a, b] = match.players
  b.cast(2, a.p)
  const hp = b.p.hp
  a.hit(a.target, 100, '', E)
  b.hit(b.target, 50, '', BASIC)
  match.step()
  close(a.damageBySkill[E], 30)
  close(hp - b.p.hp, total(a.damageBySkill))
  const views = [0, 1].map(i => new OnlineBattle(i, choices, null, () => {}))
  const state = match.snapshot()
  for (const v of views) {
    v.receive(state, 1)
    v.receive(match.snapshot(false), 2)
    assert(v.damageChanged)
    assert.deepEqual(v.damageBySkill, match.players[v.side].damageBySkill.map(Math.round))
    const html = damageChart(v)
    assert.equal(html.match(/<li>/g).length, 8)
    assert.match(html, /width:60%/)
    assert.match(html, /width:100%/)
    assert.equal(html.indexOf(ui.passive) < html.indexOf(a.g.skills[1][0]), v.side === 1)
  }
  assert.deepEqual(views[0].damageBySkill, views[1].rivalDamage)
  b.p.immune = 1
  a.hit(a.target, 99, '', R)
  match.step()
  assert.equal(a.damageBySkill[R], 0)
  b.p.immune = 0
  a.hit(a.target, hp * 10, '', SHIFT)
  match.step()
  close(total(a.damageBySkill), hp)
})
