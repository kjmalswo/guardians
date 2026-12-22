import assert from 'node:assert/strict'
import test from 'node:test'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'
import { blessingPreview, rankDisplay } from '../src/blessings.js'
import { Match } from '../server/match.js'
import { emptyInput, unpackPlayer } from '../src/duel.js'

const { guardians, rules } = window.GAME_DB

test('계열별 무작위 중첩과 다시 뽑기, 누적 경험치, 감소율', (t) => {
  const game = new Battle(
    guardians.findIndex((g) => g.id === 'fox'),
    () => {},
  )
  for (let k = 0; k < rules.treeSize; k++) {
    game.xp = game.need
    game.offer()
    game.choose(game.choices[0])
  }
  assert(game.canStack(0))
  assert(!game.canStack(1))
  const fans = game.g.tree.findIndex((row) => row[2] === 'fans')
  const pierce = game.g.tree.findIndex((row) => row[2] === 'fanPierce')
  let sample = 0
  t.mock.method(Math, 'random', () => sample)
  game.xp = game.need * 3
  game.offer()
  assert.equal(game.choices[0], fans)
  const before = game.choices
  game.offer(true)
  for (const [j, choice] of game.choices.entries()) assert.notEqual(choice, before[j])
  const rolled = game.choices
  game.offer(true)
  assert.equal(game.choices, rolled)
  game.choose(fans)
  assert.equal(game.rank(0), rules.treeSize)
  assert.equal(game.mode, 'up')
  sample = (pierce + 0.5) / rules.treeSize
  game.choose(rolled[0])
  assert.equal(game.choices[0], pierce)
  game.choose(pierce)
  assert.equal(game.owned.length, rules.treeSize)
  assert.equal(game.rank(0), rules.treeSize + 2)
  assert.equal(game.stacks[fans], 1)
  assert.equal(game.stacks[pierce], 2)
  assert.equal(game.stacks[rolled[0]], 2)
  game.cast(0, game.p)
  assert.equal(game.bullets.length, game.g.skills[0][7] + game.g.tree[fans][3])
  assert.equal(game.bullets[0].pierce, 2 * game.g.tree[pierce][3])
  for (const [index, g] of guardians.entries()) {
    const battle = new Battle(index, () => {})
    g.tree.forEach(([, , key, value], i) => {
      assert.equal(battle.blessingValue(i, 1), value)
      assert(!/undefined|NaN/.test(blessingPreview(battle, i).gain))
      const high = battle.blessingValue(i, 1000)
      assert(high > battle.blessingValue(i, 2))
      assert(Number.isFinite(high))
      battle.b[key] = high
    })
    battle.p.boost = 1
    g.skills.forEach((_, i) => assert(battle.cd(i) > 0))
  }
})

const indexOf = (id) => guardians.findIndex((g) => g.id === id)
const battleFor = (id) => new Battle(indexOf(id), () => {})

test('강화 표시 · 5단계마다 색상 전환, 36부터 검은 원 다섯 개와 총 단계', () => {
  assert.equal(rankDisplay(0).filled, 0)
  const colors = ['#ffffff', '#4fe486', '#4a9dff', '#bf79ff', '#ffdf47', '#ff4b54', '#000000']
  for (const [j, color] of colors.entries()) {
    assert.deepEqual(rankDisplay(j * 5 + 1), { color, filled: 1, number: null })
    assert.deepEqual(rankDisplay(j * 5 + 5), { color, filled: 5, number: null })
  }
  for (const rank of [36, 50, 1000])
    assert.deepEqual(rankDisplay(rank), { color: '#000000', filled: 5, number: rank })
  const fox = battleFor('fox')
  assert.equal(blessingPreview(fox, 0).gain, '+4개')
  assert.equal(blessingPreview(fox, 1).gain, '+25%')
  fox.stacks[4] = 1
  const { from, to, gain } = blessingPreview(fox, 4)
  assert.equal(from, '−35%')
  assert.equal(to, '−48.7%')
  assert.equal(gain, '−13.7%')
})

test('화염 표식은 풍화진에 맞은 대상만 소모하며 재발동에는 새 표식 필요', () => {
  const g = battleFor('dragon')
  const target = (z) => ({ x: 0, z, radius: 0.45, hp: 3000, duelist: true })
  const near = target(-2),
    far = target(-15)
  g.enemies = [near, far]
  g.b.branded = 0.22
  g.cast(2, near)
  assert(near.brand && far.brand)
  g.cast(1, near)
  assert(!near.brand && near.sear && far.brand)
  assert.equal(near.hp, 3000 - g.g.skills[1][4] * 1.22)
  g.status(near, 1)
  const remaining = near.sear
  g.p.cd[1] = 0
  g.cast(1, near)
  assert.equal(near.sear, remaining)
  g.cast(0, near)
  assert(near.brand)
})

test('대전 양쪽 모두 수호신 기본 체력의 8배, 일반 전투는 기존 체력', () => {
  for (const [i, g] of guardians.entries()) {
    const m = new Match([i, i])
    for (const slot of m.snapshot().slice(2)) {
      const p = unpackPlayer(slot[1], i)
      assert.equal(p.hp, g.hp * 8)
      assert.equal(p.max, p.hp)
    }
    assert.equal(battleFor(g.id).p.max, g.hp)
  }
})

test('늑대 · 재사용 시 누적 소환, 무리 전체 복제와 개별 만료', () => {
  const wolf = battleFor('wolf')
  for (const key of ['scoutTime', 'twinTime', 'quick', 'secondCD']) {
    const i = wolf.g.tree.findIndex((row) => row[2] === key)
    wolf.b[key] = wolf.blessingValue(i, 20)
  }
  assert(wolf.b.scoutTime > 22 && wolf.b.twinTime > 22)
  const dt = Math.max(wolf.cd(0), wolf.cd(1))
  for (let n = 0; n < 12; n++) {
    wolf.player(dt, emptyInput())
    wolf.ordnance(dt)
    wolf.cast(0, wolf.p)
    wolf.cast(1, wolf.p)
    assert.equal(wolf.pets.length, 3 * (n + 1))
  }
  const first = wolf.pets[0]
  assert(first.life < wolf.pets.at(-3).life)
  Object.assign(first, { x: 8, z: -4, a: 0 })
  wolf.cast(2, wolf.p)
  assert.equal(wolf.pets.length, 72)
  const echoes = wolf.pets.slice(36)
  for (const [i, { x, z, a }] of echoes.entries()) {
    const source = wolf.pets[i]
    assert.deepEqual([x, z, a], [source.x, source.z, source.a])
  }
  const { splitTime, splitDistance } = wolf.g.tech
  wolf.ordnance(splitTime / 2)
  assert(echoes[0].x > 8 && echoes[0].x < 8 + splitDistance)
  assert.equal(echoes[0].z, -4)
  wolf.ordnance(splitTime / 2)
  assert.equal(echoes[0].x, 8 + splitDistance)
  assert.equal(echoes[0].z, -4)
  wolf.ordnance(wolf.p.boost)
  assert.equal(wolf.pets.length, 36)
  assert.equal(wolf.pets[0], first)
})
