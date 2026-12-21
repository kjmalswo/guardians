import assert from 'node:assert/strict'
import test from 'node:test'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'

const { guardians, rules } = window.GAME_DB

test('계열별 축복 재선택과 중첩, 누적 경험치, 높은 단계의 안전한 감소율', () => {
  const game = new Battle(
    guardians.findIndex((g) => g.id === 'fox'),
    () => {},
  )
  function pick(i) {
    game.xp = game.need
    game.offer()
    game.choose(i ?? game.choices[0])
  }
  for (let k = 0; k < rules.treeSize; k++) pick()
  assert(game.canStack(0))
  assert(!game.canStack(1))
  const blessing = (key) => game.g.tree.findIndex((row) => row[2] === key)
  const fans = blessing('fans'),
    pierce = blessing('fanPierce')
  game.xp = game.need * 3
  game.offer()
  game.choices[0] = fans
  const before = game.choices
  game.offer(true)
  assert.equal(game.choices[0], fans)
  assert.notEqual(game.choices[1], before[1])
  assert.notEqual(game.choices[2], before[2])
  game.choose(game.choices[1] + rules.treeSize * 3)
  assert.equal(game.rank(1), 0)
  game.choose(fans)
  assert.equal(game.mode, 'up')
  game.choose(pierce)
  assert.equal(game.owned.length, rules.treeSize)
  assert.equal(game.rank(0), rules.treeSize + 2)
  assert.equal(game.stacks[fans], 2)
  assert.equal(game.stacks[pierce], 2)
  assert.equal(game.stacks[blessing('basic')], 1)
  game.cast(0, game.p)
  assert.equal(game.bullets.length, game.g.skills[0][7] + 2 * game.g.tree[fans][3])
  assert.equal(game.bullets[0].pierce, 2 * game.g.tree[pierce][3])
  for (const [index, g] of guardians.entries()) {
    const battle = new Battle(index, () => {})
    g.tree.forEach(([, , key, value], i) => {
      assert.equal(battle.blessingValue(i, 1), value)
      const high = battle.blessingValue(i, 1000)
      assert(high > battle.blessingValue(i, 2))
      assert(Number.isFinite(high))
      battle.b[key] = high
    })
    battle.p.boost = 1
    g.skills.forEach((_, i) => assert(battle.cd(i) > 0))
  }
})
