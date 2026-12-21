const { ultimateCrest: fx } = window.GAME_DB.rules

// Use the same logical pixels and frame clock as the combat overlay. Scale
// around the centre of each original crest, including non-zero viewBox origins.
export function startUltimate(g, now, reduced) {
  const [x, y, w, h] = g.crest.box.split(/\s+/).map(Number)
  return {
    path: new Path2D(g.glyph),
    fill: g.crest.fill,
    accent: g.crest.accent && new Path2D(g.crest.accent),
    accentFill: g.crest.accentFill,
    x: x + w / 2,
    y: y + h / 2,
    span: Math.max(w, h),
    reduced,
    start: now,
  }
}

export function drawUltimate(ctx, pulse, width, height, now) {
  const t = Math.max(0, (now - pulse.start) / fx.durationMs)
  if (t >= 1) return null
  const start = Math.min(width, height) * fx.startSize
  const cover = Math.hypot(width, height) * fx.coverScale
  const progress = (t / fx.coverAt) ** (pulse.reduced ? 1 : fx.acceleration)
  const scale = (start + (cover - start) * progress) / pulse.span
  const fade = Math.min(t / fx.fadeIn, 1, (1 - t) / (1 - fx.fadeOutStart))
  ctx.save()
  ctx.globalAlpha = fade * (pulse.reduced ? fx.softOpacity : fx.opacity)
  ctx.fillStyle = pulse.fill
  ctx.translate(width / 2, height / 2)
  ctx.scale(scale, scale)
  ctx.translate(-pulse.x, -pulse.y)
  ctx.fill(pulse.path, 'evenodd')
  if (pulse.accent) {
    ctx.fillStyle = pulse.accentFill
    ctx.fill(pulse.accent)
  }
  ctx.restore()
  return pulse
}
