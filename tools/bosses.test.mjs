import test from 'node:test'
import assert from 'node:assert/strict'
import '../server/window.js'
import '../game-db.js'
import { Battle } from '../src/combat.js'
import { special, transform, stepHazards } from '../src/bosses.js'

const { guardians, rules, regions } = window.GAME_DB
function encounter(wave, index = 0) {
  const game = new Battle(index, () => {})
  game.wave = wave - 1
  game.begin()
  const e = game.enemies[0]
  Object.assign(e, { spawn: 0, special: 0, x: 0, z: 8 })
  game.monster(e, rules.maxStep)
  return game
}
test('지역 보스 등장과 예고, 무적 회피, 처치 후 장판 해제', () => {
  for (const [index, zone] of regions.entries()) {
    const game = encounter((index + 1) * rules.bossEvery)
    const e = game.enemies[0]
    assert.equal(game.region, index)
    assert.ok(game.hazards.length && game.hazards.every(h => h.delay > 0))
    if (zone.id === 'bolt') assert.notEqual(e.z, 8)
    if (zone.id === 'arms') assert.equal(new Set(game.hazards.map(h => h.angle)).size, zone.count)
    const hp = game.p.hp
    game.p.immune = 1
    for (const h of game.hazards) h.delay = 0
    stepHazards(game, rules.maxStep, () => {})
    assert.equal(game.p.hp, hp)
    assert.ok(!game.p.frozen && !game.p.bound)
    e.hp = 0
    stepHazards(game, rules.maxStep, () => {})
    assert.deepEqual(game.hazards, [])
  }
  const next = encounter(45)
  assert.ok(next.empowered && regions[next.region])
})
test('속박, 용암, 빙판과 블랙홀 적용', () => {
  for (const wave of [5, 10, 15, 30]) {
    const game = encounter(wave)
    const { p } = game
    if (wave === 30) p.x = 4
    for (const h of game.hazards) h.delay = 0
    stepHazards(game, rules.maxStep, () => {})
    if (wave === 5) assert.ok(p.bound)
    if (wave === 10) assert.ok(p.hp < p.max && game.hazards[0].life > rules.bossSkillCD)
    if (wave === 15) assert.ok(p.frozen && p.sliding)
    if (wave === 30) assert.ok(p.x < 4)
  }
})
test('각 수호신 기술 3개 대응과 종말의 왕좌 변신', () => {
  for (const [index, g] of guardians.entries()) {
    const game = encounter(35, index)
    const e = game.enemies[0]
    for (const [slot, skill] of g.skills.entries()) {
      game.hazards = []
      e.copy = slot
      special(game, e)
      assert.equal(e.technique, skill[0])
      assert.ok(game.hazards.length || e.ward)
    }
  }
  const game = encounter(40)
  const e = game.enemies[0]
  for (const phase of [1, 2]) {
    e.hp = e.max * regions[game.region].thresholds[phase - 1]
    transform(game, e)
    assert.equal(e.phase, phase)
    game.hazards = []
    special(game, e)
    assert.equal(new Set(game.hazards.map(h => h.kind)).size, phase + 1)
  }
})
