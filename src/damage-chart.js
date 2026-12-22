import { BASIC } from './damage.js'

const { ui, duel } = window.GAME_DB
const keys = [ui.passive, ...ui.keys3]
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })

function column(guardian, totals, peak, side) {
  const rows = totals.map((value, slot) => ({ value, slot })).sort((a, b) => b.value - a.value)
  const total = totals.reduce((sum, value) => sum + value, 0)
  const title = side ? side + ' · ' + guardian.name : ui.damageTotal
  return `<section class="damage-column">
    <div class="damage-head"><strong>${title}</strong><b>${number.format(total)}</b></div>
    <ol>${rows.map(({ value, slot }) => {
      const name = slot === BASIC ? guardian.basic : guardian.skills[slot - 1][0]
      return `<li>
        <div><strong>${keys[slot]}</strong><span>${name}</span><b>${number.format(value)}</b></div>
        <div class="damage-track" aria-hidden="true"><i style="width:${peak ? value / peak * 100 : 0}%"></i></div>
      </li>`
    }).join('')}</ol>
  </section>`
}

// Both competitors share one scale even though each column is ranked independently.
export function damageChart(game) {
  const own = game.damageBySkill
  if (!game.duel) return column(game.g, own, Math.max(...own))
  const peak = Math.max(...own, ...game.rivalDamage)
  return `<div class="damage-title">${ui.damageTotal}</div>
    <div class="damage-pair" style="--rival:${duel.rules.tint}">
      ${column(game.g, own, peak, duel.ui.self)}
      ${column(game.rival.g, game.rivalDamage, peak, duel.ui.rival)}
    </div>`
}
