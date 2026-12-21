// Synthesize one short cue when entering battle, outside the render loop.
// Layers use fractions of the crest animation for start, length and attack.
// Each pitch curve is interpolated in log frequency (equal musical intervals).
export function renderCrestSound(id, rules) {
  const { sampleRate, layers, echoes, peak } = rules.audio.crest
  const mix = new Float32Array(Math.round((sampleRate * rules.ultimateCrest.durationMs) / 1000))
  let seed = 1
  for (const [kind, start, length, gain, attack, pitches, depth = 0, ratio = 1] of layers[id]) {
    const offset = Math.round(start * mix.length)
    const size = Math.min(mix.length - offset, Math.round(length * mix.length))
    let phase = 0,
      x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0
    for (let i = 0; i < size; i++) {
      const t = i / (size - 1)
      const pos = t * (pitches.length - 1)
      const k = Math.min(Math.floor(pos), pitches.length - 2)
      const hz = pitches[k] * (pitches[k + 1] / pitches[k]) ** (pos - k)
      const step = (2 * Math.PI * hz) / sampleRate
      let sample
      if (kind === 'noise') {
        // Swept band-pass noise. Depth controls resonance, ratio adds a rattle.
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        const x = seed / 2147483648 - 1
        const alpha = Math.sin(step) / (2 * depth)
        const y = (alpha * (x - x2) + 2 * Math.cos(step) * y1 - (1 - alpha) * y2) / (1 + alpha)
        x2 = x1
        x1 = x
        y2 = y1
        y1 = y
        sample = ratio > 1 ? (y * (1 + Math.cos((2 * Math.PI * ratio * i) / sampleRate))) / 2 : y
      } else {
        phase += step
        sample = Math.sin(phase + depth * Math.sin(phase * ratio))
      }
      const envelope = t < attack ? Math.sin((Math.PI * t) / (2 * attack)) : (1 - t) / (1 - attack)
      mix[offset + i] += gain * sample * envelope ** 2
    }
  }
  for (const [delay, volume] of echoes) {
    const lag = Math.round(sampleRate * delay)
    for (let i = mix.length - 1; i >= lag; i--) mix[i] += volume * mix[i - lag] * (1 - i / mix.length)
  }
  let loudest = 0
  for (const value of mix) loudest = Math.max(loudest, Math.abs(value))
  const level = (rules.audio.volume * peak) / (loudest || 1)
  for (let i = 0; i < mix.length; i++) mix[i] *= level
  return mix
}
