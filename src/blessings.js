const { rules: r, ui } = window.GAME_DB

export function rankDisplay(rank) {
  const maxDots = r.rankColors.length * r.treeSize
  const shown = Math.min(rank, maxDots)
  const tier = Math.max(0, Math.ceil(shown / r.treeSize) - 1)
  return {
    color: r.rankColors[tier],
    filled: shown - tier * r.treeSize,
    number: rank > maxDots ? rank : null,
  }
}

// Display the same bonuses used by Battle, including diminishing returns.
// Keep small gains visible even when both totals round to the same hundredth.
export function bonusText(key, value, precision = 2) {
  const seconds = r.stackSeconds.includes(key)
  const flat = Object.hasOwn(r.flatUnits, key)
  const unit = seconds ? ui.seconds : flat ? r.flatUnits[key] : r.stackPoints.includes(key) ? '%p' : '%'
  const amount = seconds || flat ? value : value * 100
  const sign = !amount ? '' : r.reductions.includes(key) ? '−' : '+'
  return sign + Number(amount.toFixed(precision)) + unit
}

export function blessingPreview(game, i) {
  const [, , key] = game.g.tree[i]
  const count = game.stacks[i]
  const from = game.blessingValue(i, count)
  const to = game.blessingValue(i, count + 1)
  const delta = to - from
  const units = r.stackSeconds.includes(key) || Object.hasOwn(r.flatUnits, key) ? delta : delta * 100
  const decimals = units > 0 ? Math.max(2, Math.min(12, Math.ceil(-Math.log10(units)))) : 2
  const show = (value) => bonusText(key, value, decimals)
  return { gain: show(delta), from: show(from), to: show(to) }
}
