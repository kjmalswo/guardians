import assert from 'node:assert/strict'
import test from 'node:test'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'

const { guardians, rules } = window.GAME_DB

test('계열별 무한 숙련 · 집중 투자, 재선택, 누적 경험치와 소환 위력', () => {
  const game = new Battle(
    guardians.findIndex((g) => g.id === 'wolf'),
    () => {},
  )
  function upgrade(branch) {
    game.xp = game.need
    game.offer()
    const rank = game.rank(branch)
    game.choose(game.choices[branch])
    assert.equal(game.rank(branch), rank + 1)
  }
  for (let k = 0; k < rules.treeSize; k++) upgrade(0)
  game.offer()
  const before = game.choices
  game.offer(true)
  assert.equal(game.choices[0], before[0])
  assert.notEqual(game.choices[1], before[1])
  assert.notEqual(game.choices[2], before[2])
  upgrade(0)
  assert.deepEqual(game.mastery, [1, 0, 0])
  assert.equal(game.rank(1), 0)
  for (const branch of [1, 2]) {
    for (let k = 0; k < rules.treeSize; k++) upgrade(branch)
  }
  assert.equal(new Set(game.owned).size, game.g.tree.length)
  game.mastery[2] = 999
  game.level = 1 + game.owned.length + game.mastery.reduce((a, b) => a + b)
  game.xp = game.need * 3
  game.offer()
  assert.equal(game.rolls, 0)
  const previous = game.mult * game.skillScale(2)
  game.choose(game.choices[2])
  assert.equal(game.mode, 'up')
  assert.equal(game.rank(2), rules.treeSize + 1000)
  assert(game.mult * game.skillScale(2) > previous)
  game.choose(game.choices[1])
  assert.equal(game.owned.length, game.g.tree.length)
  assert.deepEqual(game.mastery, [1, 1, 1000])
  game.cast(0, game.p)
  game.cast(1, game.p)
  game.cast(2, game.p)
  assert.equal(game.pets.length, 2 * (game.g.skills[0][4] + game.g.skills[1][4]))
  assert(game.pets[0].power > 1 + game.b.vanguard)
  assert(game.pets[1].power > 1 + game.b.twins)
  assert(game.pets.at(-1).power > game.pets[1].power * (1 + game.b.echoPower))
})
