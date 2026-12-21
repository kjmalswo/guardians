import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
globalThis.window = globalThis
await import('../game-db.js')
await import('../art/models.js')
const { Battle } = await import('../src/combat.js')
const { decode } = await import('../src/view.js')
const { rules, guardians, foes } = GAME_DB
test('출시 데이터와 수호신 선택 → 스킬·성장 연결', async () => {
  new vm.Script(readFileSync('game.js', 'utf8'))
  const html = readFileSync('index.html', 'utf8')
  assert(html.indexOf('game-db.js') < html.indexOf('src="game.js"'))
  assert.equal(guardians.length, 6)
  const moves = new Set()
  for (const [i, g] of guardians.entries()) {
    const game = new Battle(i, () => {})
    assert.equal(game.g.tree.length, 15)
    assert.equal(game.g.skills.length, 3)
    assert.equal(new Set(g.tree.map((a) => a[2])).size, 15)
    for (const [name] of g.tree) moves.add(name)
    assert.equal(game.g.branches.length * rules.treeSize, 15)
    for (let j = 0; j < g.tree.length; j++) {
      assert(game.unlocked(j))
      game.owned.push(j)
    }
    for (const j of [1, 2, 0]) {
      game.cast(j, { x: 0, z: -5 })
      assert.equal(game.p.cd[j], g.skills[j][3])
    }
  }
  assert.equal(moves.size, 90)
  for (const key of ['hero', 'floor', 'bay', 'brazier', ...Object.keys(foes), ...guardians.map((g) => g.id)]) {
    const parts = await decode(key)
    assert(parts.some(([name]) => name === 'body'))
    for (const [, geometry] of parts) {
      const n = geometry.attributes.position.count
      assert(geometry.index.array.every((i) => i < n))
      assert(n > 0 && geometry.index.count % 3 === 0)
    }
  }
})
