import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
globalThis.window = globalThis
await import('../game-db.js')
await import('../art/models.js')
const { Battle, touchesClaws } = await import('../src/combat.js')
const { decode, model } = await import('../src/view.js')
const { rules, guardians, foes } = GAME_DB
test('출시 데이터와 수호신 선택 → 스킬·성장 연결', async () => {
  new vm.Script(readFileSync('game.js', 'utf8'))
  const html = readFileSync('index.html', 'utf8')
  assert(html.indexOf('game-db.js') < html.indexOf('src="game.js"'))
  assert.equal(guardians.length, 6)
  // Check each parallel stroke, a rotated strike, and misses just beyond the tips.
  const { reach, claws } = guardians.find((g) => g.id === 'cat')
  assert.equal(claws.offsets.length, 3)
  for (const a of [0, Math.PI / 2]) {
    const hit = (along, side) =>
      touchesClaws(
        { x: 0, z: 0, a },
        {
          x: along * Math.sin(a) + side * Math.cos(a),
          z: along * Math.cos(a) - side * Math.sin(a),
          radius: 0,
        },
        reach,
        claws,
      )
    for (const offset of claws.offsets) assert(hit(reach, offset))
    assert(!hit(-1, 0) && !hit(reach + claws.radius * 2, 0))
    assert(!hit(reach / 2, Math.max(...claws.offsets) + claws.radius * 2))
  }
  assert(rules.spawnRadius < rules.arena && rules.spawnRadius > rules.floorRadius)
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
    if (SCULTA_MODELS[key].rig) {
      const obj = model(key)
      obj.updateMatrixWorld()
      let tris = 0
      obj.traverse((child) => {
        if (!child.isInstancedMesh) return
        assert(child.instanceMatrix.array.every(Number.isFinite))
        assert(child.instanceColor.array.every(Number.isFinite))
        tris += (child.count * child.geometry.index.count) / 3
      })
      assert(tris > 100000, key)
    }
    for (const [, geometry] of parts) {
      const n = geometry.attributes.position.count
      assert(geometry.index.array.every((i) => i < n))
      assert(n > 0 && geometry.index.count % 3 === 0)
    }
  }
})
