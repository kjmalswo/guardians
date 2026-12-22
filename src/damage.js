// The basic attack precedes the three skill slots in both combat and the chart.
export const BASIC = 0, SHIFT = 1, E = 2, R = 3

export function emptyDamage() {
  return [0, 0, 0, 0]
}

export function creditDamage(totals, source, amount) {
  if (Array.isArray(source)) {
    // Poison stacks from different attacks share one tick and one HP deduction.
    const stacks = source.reduce((a, b) => a + b, 0)
    if (stacks) {
      for (const [slot, count] of source.entries()) totals[slot] += amount * count / stacks
    }
  } else totals[source] += amount
}
