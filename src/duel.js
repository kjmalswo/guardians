// Shared wire layout. The server alone simulates combat and owns the clock.
const {
  duel: { net, rules },
  guardians,
} = window.GAME_DB
export const emptyInput = () => ({ x: 0, z: 0, aim: null, fire: false, skills: [], dash: false, tap: false })
export const quantize = (v) => Math.round(v * net.precision) / net.precision
export const safeRadius = (time) =>
  rules.minRadius + (rules.radius - rules.minRadius) * Math.min(1, Math.max(0, time / rules.closingTime))
export const walkSpeed = (g, slow, gallop) =>
  g.speed * (slow ? rules.slowRatio : 1) * (g.reach ? rules.walkAssist : 1) * (gallop ? 1 + g.skills[1][7] : 1)
export function bound(p, radius) {
  const d = Math.hypot(p.x, p.z)
  if (d > radius) {
    p.x *= radius / d
    p.z *= radius / d
  }
}
export function inputPacket(i, seq) {
  return [
    'i',
    seq,
    quantize(i.x),
    quantize(i.z),
    i.aim ? quantize(i.aim.x) : null,
    i.aim ? quantize(i.aim.z) : null,
    +!!i.fire,
    +!!i.tap,
    +!!i.dash,
    i.skills.reduce((bits, n) => bits | (1 << n), 0),
  ]
}
export function readInput(packet) {
  if (packet.length !== 10) return
  const [, seq, x, z, ax, az, fire, tap, dash, skills] = packet
  if (
    !Number.isSafeInteger(seq) ||
    seq <= 0 ||
    ![x, z].every((v) => Number.isFinite(v) && Math.abs(v) <= 1) ||
    !((ax === null && az === null) || [ax, az].every((v) => Number.isFinite(v) && Math.abs(v) <= net.maxAim)) ||
    ![fire, tap, dash].every((v) => v === 0 || v === 1) ||
    !Number.isInteger(skills) ||
    skills < 0 ||
    skills > 7
  )
    return
  return {
    seq,
    x,
    z,
    aim: ax === null ? null : { x: ax, z: az },
    fire,
    tap,
    dash,
    skills: [0, 1, 2].filter((k) => skills & (1 << k)),
  }
}
const fields = [
  'x',
  'z',
  'a',
  'hp',
  'max',
  'dash',
  'immune',
  'run',
  'cast',
  'swing',
  'charge',
  'slow',
  'stun',
  'flash',
  'dot',
  'stacks',
  'direction',
  'velocity',
  'boost',
  'brand',
  'sear',
]
export function packPlayer(p) {
  return [...fields.map((k) => quantize(p[k] || 0)), ...p.cd.map(quantize)]
}
export function unpackPlayer(data, choice) {
  const p = { g: guardians[choice], cd: data.slice(fields.length) }
  fields.forEach((k, i) => (p[k] = data[i]))
  return p
}
