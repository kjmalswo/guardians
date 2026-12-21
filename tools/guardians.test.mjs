import assert from 'node:assert/strict'
import test from 'node:test'
import '../server/window.js'
import '../game-db.js'
import '../art/models.js'
import { decode, model } from '../src/view.js'
import { guardianMaterial, poseGuardian } from '../src/guardian.js'

test('수호신 크기와 LOD 전환, 메시와 동작 공유', async () => {
  const {
    guardians,
    rules: { modelLod },
  } = window.GAME_DB
  for (const g of guardians) {
    const id = g.model ?? g.id
    assert(g.bodyScale > 0)
    await decode(id)
    const mat = guardianMaterial(id, true)
    const actor = model(id, mat)
    actor.mat = mat
    assert.equal(actor.levels.length, modelLod.triangles.length)
    const high = actor.body.geometry
    high.computeBoundingBox()
    const box = high.boundingBox
    assert(Math.abs(Math.max(...box.max.clone().sub(box.min).toArray()) - 2) < 0.001)
    let last = 0
    for (const mesh of actor.levels) {
      assert.equal(mesh.attributes.position, high.attributes.position)
      assert(mesh.index.array.every((i) => i < mesh.attributes.position.count))
      assert(mesh.index.count > last)
      last = mesh.index.count
    }
    const [low, mid] = modelLod.pixels
    const pose = (size, t) => poseGuardian(actor, t, 0.8, true, 1, false, size)
    pose(low / 2, 0)
    assert.equal(actor.level, 0)
    pose((low + mid) / 2, 0.02)
    assert.equal(actor.level, 1)
    pose(mid * 2, 0.04)
    assert.equal(actor.level, 2)
    pose(mid, 0.06)
    assert.equal(actor.level, 2)
    pose(low / 2, 0.08)
    assert.equal(actor.level, 0)
    assert.equal(actor.body.geometry, actor.levels[0])
    assert(mat.uniforms.phase.value > 0)
  }
})
