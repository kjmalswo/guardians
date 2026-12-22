import test from 'node:test'
import assert from 'node:assert/strict'
import '../server/window.js'
import '../game-db.js'
import '../art/models.js'
import { Battle, touchesHorn } from '../src/combat.js'
import { emptyInput } from '../src/duel.js'
import { Match } from '../server/match.js'
import { OnlineBattle } from '../src/online.js'
import { renderCrestSound } from '../src/crest-audio.js'
import { MagicPass } from '../src/magic.js'
import { Scene } from 'three'
import { decode } from '../src/view.js'

const { guardians, rules, duel } = window.GAME_DB
const index = (id) => guardians.findIndex((g) => g.id === id)
const actor = (id) => new Battle(index(id), () => {})
const enemy = (x, z) => ({ x, z, radius: 0.35, hp: 3000, stacks: 0, cd: 1, wind: 1, slow: 0, stun: 0 })
const aim = { x: 0, z: -10 }
const close = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`)

test('유니콘 · 삼각형 경계, 둔화, 동반 돌진, 피해 감소', () => {
  const g = actor('unicorn')
  const { p } = g
  const hit = enemy(0.9, -1),
    miss = enemy(0.9, -4.8),
    behind = enemy(0, 1)
  const horn = (e) => touchesHorn(p, e, g.g.reach, g.g.tech.halfWidth)
  assert(horn(hit) && !horn(miss) && !horn(behind))
  g.enemies = [hit, miss, behind]
  g.cast(0, aim)
  g.fire()
  assert(hit.slow && hit.chill && !miss.slow && !behind.slow)
  g.status(hit, 0.2)
  assert(hit.cd > 0.8 && hit.cd < 1)
  const speed = g.speed
  g.cast(1, aim)
  g.player(rules.chargeTime / 2, emptyInput())
  g.ordnance(rules.chargeTime / 2)
  assert(p.spirit.moving && p.spirit.z < p.z && p.z < 0)
  g.player(rules.chargeTime / 2, emptyInput())
  assert(miss.hp < 3000 && g.speed > speed)
  p.immune = 0
  p.hp = 30
  g.cast(2, aim)
  close(p.hp, 30 + p.max * 0.3)
  const hp = p.hp
  g.hurt(10)
  close(hp - p.hp, 3)
})

test('거미 · 직선 사거리와 첫 충돌, 벽 도착 시 기절과 표식, 독립적인 지속 피해', () => {
  const g = actor('spider')
  const a = enemy(0, -2),
    b = enemy(0, -2.1),
    far = enemy(0, -10)
  g.enemies = [far, b, a]
  assert.equal(g.cast(2, aim), false)
  assert.equal(g.p.cd[2], 0)
  g.fire()
  g.ordnance(0.3)
  assert(a.hp < 3000 && b.hp === 3000)
  g.cast(0, aim)
  g.ordnance(0.2)
  assert(a.net && !b.net && !a.web && !a.stun)
  g.status(a, 1)
  close(Math.hypot(a.x, a.z) + a.radius, rules.arena)
  assert(a.web > 0 && a.stun === 1.5)
  g.cast(1, aim)
  assert(b.web && b.slow && !a.slow && !far.web)
  g.cast(2, aim)
  assert(!a.web && !b.web)
  g.p.cd[2] = 0
  assert.equal(g.cast(2, aim), false)
  assert.equal(a.stun, 2)
  assert.equal(b.stun, 2)
  assert(!far.stun)
  const hp = a.hp
  for (const e of g.enemies) g.status(e, rules.dotTick)
  close(hp - a.hp, g.g.skills[2][4] * rules.dotTick)
  close(3000 - b.hp, (g.g.skills[1][4] + g.g.skills[2][4]) * rules.dotTick)
  assert.equal(far.hp, 3000)
  g.status(b, 10)
  assert(!b.web && !b.bind && !b.shroud)
})

test('대전 · 포획망과 표식, 기절 시간, 성역의 피해 감소와 동기화', () => {
  const choices = ['spider', 'unicorn'].map(index)
  const m = new Match(choices)
  m.tick = 0
  const [s, u] = m.players
  s.cast(0, u.p)
  for (let i = 0; i < duel.net.tick; i++) m.step()
  close(u.p.x, m.radius - duel.rules.bodyRadius)
  assert(u.p.stun > duel.rules.stunLimit && u.p.web > 0)
  s.cast(2, u.p)
  m.step()
  close(u.p.stun, 2)
  const online = new OnlineBattle(0, choices, null, () => {})
  online.receive(m.snapshot(), performance.now())
  assert(!online.rival.web && online.rival.shrouded)
  const n = new Match(choices)
  n.tick = 0
  const [a, b] = n.players
  b.cast(2, a.p)
  const hp = b.p.hp
  a.hit(a.target, 100)
  n.step()
  close(hp - b.p.hp, 30)
})

test('양식 · 15개 축복, 세 단계 LOD, 문장, 전용 음향 및 3D 효과', async () => {
  const library = {}
  for (const [key, data] of Object.entries(window.SCULTA_MODELS))
    if (key.startsWith('fx_')) library[key] = await decode(key, data)
  const pass = new MagicPass(new Scene(), library)
  for (const id of ['unicorn', 'spider']) {
    const g = actor(id)
    assert.equal(g.g.tree.length, 15)
    assert.equal(new Set(g.g.tree.map((b) => b[2])).size, 15)
    const parts = await decode(id)
    assert.equal(parts[0][3].length, rules.modelLod.triangles.length)
    assert(g.g.glyph)
    assert.equal(Boolean(g.g.crest.accent), id === 'unicorn')
    if (id === 'unicorn') assert.equal(g.g.crest.accentFill, g.g.crest.fill)
    const cue = renderCrestSound(id, rules)
    assert(cue.every(Number.isFinite) && cue.some((n) => Math.abs(n) > 0.01))
    const target = enemy(0, -2)
    g.enemies = [target]
    g.fire()
    for (const key of [g.g.basicFX, ...g.g.skills.map((s) => s[1])]) {
      assert(library['fx_' + key])
      g.fx(key, g.p)
    }
    pass.draw(g)
    assert(pass.batches.size > 0)
    for (const mesh of pass.batches.values()) assert(mesh.instanceMatrix.array.every(Number.isFinite))
  }
})
