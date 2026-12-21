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
  assert.equal(new Set(guardians.map((g) => g.id)).size, guardians.length)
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
  for (const [i, g] of guardians.entries()) {
    const game = new Battle(i, () => {})
    assert.equal(game.g.tree.length, 15)
    assert.equal(game.g.skills.length, 3)
    assert.equal(new Set(g.tree.map((a) => a[2])).size, 15)
    assert.equal(new Set(g.tree.map(([name]) => name)).size, g.tree.length)
    assert(g.bodyScale > 0)
    assert.equal(game.g.branches.length * rules.treeSize, 15)
    for (let j = 0; j < g.tree.length; j++) {
      assert(game.unlocked(j))
      game.owned.push(j)
    }
    game.enemies = [{ hp: 1000, x: 0, z: -2, radius: 0.5, stacks: 0 }]
    // Resolve E before R for marked targets, but leave a movement lock until last.
    for (const j of g.skills[1][1] === 'gallop' ? [0, 2, 1] : [1, 2, 0]) {
      game.cast(j, { x: 0, z: -5 })
      assert.equal(game.p.cd[j], g.skills[j][3])
    }
  }
  // Stationary training targets isolate cast timings without running waves.
  const target = (x, z) => ({ x, z, hp: 100000, max: 100000, radius: 0.5, stacks: 0, dotTimer: rules.dotTick })
  const arena = (id, ...enemies) => {
    const game = new Battle(
      guardians.findIndex((g) => g.id === id),
      () => {},
    )
    game.enemies = enemies
    return game
  }
  const aim = { x: 0, z: -5 }
  const advance = (game, seconds) => {
    const steps = Math.round(seconds * 60)
    for (let i = 0; i < steps; i++) game.ordnance(1 / 60)
  }
  const fox = arena('fox', target(0, -2), target(3, -2), target(0, 3))
  fox.cast(0, aim)
  assert.equal(fox.bullets.length, 7)
  fox.bullets = []
  fox.cast(1, aim)
  advance(fox, 1.5)
  assert(fox.enemies.every((e) => e.hp < e.max))
  fox.cast(2, aim)
  const secondary = fox.enemies[1].hp
  fox.fire()
  advance(fox, 0.15)
  assert(fox.enemies[1].hp < secondary)
  const cat = arena('cat', target(0, -2), target(4, -5), target(0, 3))
  cat.cast(1, aim)
  advance(cat, 1.4)
  assert(cat.enemies[0].hp < cat.enemies[0].max && cat.enemies[1].hp < cat.enemies[1].max)
  assert.equal(cat.enemies[2].hp, cat.enemies[2].max)
  const initial = cat.enemies.map((e) => e.hp)
  cat.cast(2, aim)
  advance(cat, 4)
  assert.equal(cat.motion.type, 'frenzy')
  assert(cat.enemies[0].hp < initial[0])
  assert.deepEqual(
    cat.enemies.slice(1).map((e) => e.hp),
    initial.slice(1),
  )
  advance(cat, 0.6)
  assert(!cat.motion)
  cat.cast(0, aim)
  for (let i = 0; i < 10; i++) cat.player(1 / 60, { skills: [], aim })
  assert(cat.enemies[0].stun > 0)
  const wolf = arena('wolf', target(0, -1))
  assert.equal(wolf.cast(2, aim), false)
  wolf.cast(0, aim)
  wolf.cast(1, aim)
  assert.equal(wolf.pets.length, 3)
  wolf.cast(2, aim)
  assert.equal(wolf.pets.length, 6)
  wolf.p.hp = 1
  advance(wolf, 0.4)
  assert(wolf.p.hp > 1)
  const hawk = arena('hawk', target(0, -3))
  hawk.cast(0, aim)
  advance(hawk, 0.45)
  const first = hawk.enemies[0].hp
  assert(first < hawk.enemies[0].max && hawk.p.spirit.z < -8)
  advance(hawk, 0.55)
  assert(hawk.enemies[0].hp < first && hawk.p.z === 0)
  hawk.cast(1, aim)
  advance(hawk, 0.55)
  assert(hawk.zones[0].z < 0 && hawk.enemies[0].z < -3)
  const snake = arena('snake', target(0, -2))
  snake.cast(0, aim)
  assert.equal(snake.enemies[0].stacks, 3)
  snake.cast(1, aim)
  advance(snake, 0.1)
  assert(snake.enemies[0].stacks > 3)
  const dragon = arena('dragon', target(0, -3), target(0, -15))
  dragon.cast(0, aim)
  assert(!dragon.enemies[1].brand)
  dragon.cast(1, aim)
  const hp = dragon.enemies[0].hp,
    cd = dragon.p.cd[1]
  dragon.status(dragon.enemies[0], rules.dotTick)
  assert(dragon.enemies[0].hp < hp)
  dragon.cast(2, aim)
  assert(dragon.enemies[1].brand > 0 && dragon.p.cd[1] < cd && dragon.cd(1) < cd)
  const { Match } = await import('../server/match.js')
  const { OnlineBattle } = await import('../src/online.js')
  const choices = ['fox', 'hawk'].map((id) => guardians.findIndex((g) => g.id === id))
  const match = new Match(choices)
  const [caster, opponent] = match.players
  caster.cast(1, aim)
  caster.cast(2, aim)
  caster.ordnance(0.2)
  opponent.cast(1, aim)
  opponent.ordnance(0.05)
  const online = new OnlineBattle(0, choices, null, () => {})
  online.receive(match.snapshot(), performance.now())
  assert(online.p.spirit.orbit > 0 && online.p.boost > 0)
  assert.equal(online.zones[0].skin, 'cyclone')
  const lib = {}
  for (const [name, data] of Object.entries(SCULTA_MODELS)) {
    if (!name.startsWith('fx_')) continue
    assert(data.icon.startsWith('data:image/webp;base64,'))
    lib[name] = await decode(name)
  }
  for (const g of guardians) for (const id of [g.basicFX, ...g.skills.map((a) => a[1])]) assert(lib['fx_' + id])
  const { MagicPass } = await import('../src/magic.js')
  const { Scene } = await import('three')
  const pass = new MagicPass(new Scene(), lib)
  for (const fight of [fox, cat, wolf, hawk, snake, dragon, online]) pass.draw(fight)
  for (const batch of pass.batches.values()) assert(batch.instanceMatrix.array.every(Number.isFinite))

  for (const key of [
    'hero',
    'floor',
    'bay',
    'brazier',
    ...Object.keys(foes),
    ...new Set(guardians.map((g) => g.model ?? g.id)),
  ]) {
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
