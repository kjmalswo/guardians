import { emblem, icon } from './art.js'

const { guardians, ranked: rules, ui: u } = window.GAME_DB
const l = rules.ui
const format = new Intl.NumberFormat('ko-KR').format
const $ = id => document.getElementById(id)

// Use the same effective damage credited to the four bars, including shared damage over time.
function result(game) {
  const damage = Math.floor(game.damageBySkill.reduce((total, value) => total + value, 0))
  return { runId: game.ranked.runId, damage, clear: game.clear, kills: game.kills }
}

export function rankedScore(game) {
  const { damage, clear, kills } = result(game)
  const score = Math.floor(damage / rules.damageUnit) + clear * rules.wavePoints + kills * rules.killPoints
  return format(score) + l.points
}

async function request(route, body) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), rules.timeoutMs)
  try {
    const options = { cache: 'no-store', signal: controller.signal }
    if (body) Object.assign(options, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const response = await fetch('/api/ranked/' + route, options)
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
    return data
  } finally {
    clearTimeout(timeout)
  }
}

function errorText(error) {
  return Object.hasOwn(l.errors, error.message) ? l.errors[error.message] : l.errors.server
}

function leaderboard(rows, id) {
  const list = $('rankList')
  if (!rows.length) list.textContent = l.empty
  for (const row of rows) {
    const item = document.createElement('li')
    item.classList.toggle('rank-self', row.id === id)
    const guardian = guardians.find(g => g.id === row.guardian)
    const trophy = rules.trophyColors[row.rank - 1]
    if (trophy) item.style.setProperty('--trophy', trophy)
    item.innerHTML = `<b>${format(row.rank)}${l.place}</b>
      <span class="rank-name">${trophy ? icon('trophy') : ''}<strong></strong></span>
      <b>${format(row.score)}${l.points}</b>
      <small>${guardian?.name ?? ''} · ${u.damage} ${format(row.damage)} · ${u.score} ${format(row.clear)} · ${u.kills} ${format(row.kills)}</small>`
    item.querySelector('strong').textContent = row.id
    list.append(item)
  }
}

function personal(best) {
  return best ? `${l.best} ${format(best.score)}${l.points} · ${format(best.rank)}${l.place}` : ''
}

export async function rankedMenu(show, guardian, start) {
  if (!['http:', 'https:'].includes(location.protocol)) {
    show('ranked', l.title, `<p>${l.offline}</p>`)
    return
  }
  const refresh = () => rankedMenu(show, guardian, start)
  show('ranked', l.title, `<div id="rankPanel"><p role="status">${u.loading}</p></div>`)
  const panel = $('rankPanel')
  const active = () => panel.isConnected
  let board
  try {
    board = await request('leaderboard')
  } catch (error) {
    if (!active()) return
    panel.innerHTML = `<p>${errorText(error)}</p><button id="rankRetry" class="outline">${l.retry}</button>`
    $('rankRetry').onclick = refresh
    return
  }
  if (!active()) return
  const { id, best, rows } = board
  const account = id
    ? `<div class="rank-account"><strong id="rankId"></strong><button id="rankLogout" class="outline">${l.logout}</button></div>
      <p>${personal(best)}</p><button id="rankPlay" class="primary">${icon('swords')}${l.play}</button>`
    : `<form id="rankAuth" method="post">
        <input id="rankUser" placeholder="${l.id}" aria-label="${l.id}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
        <input id="rankPin" placeholder="${l.pin}" aria-label="${l.pin}" type="password" autocomplete="current-password" inputmode="numeric" maxlength="${rules.pinLength}" required>
        <button class="primary" value="login">${l.login}</button>
        <button class="outline" value="register">${l.register}</button>
      </form><p class="rank-help">${l.hint}</p>`
  panel.innerHTML = `<section>
      <div class="duel-crest">${emblem(guardian)}<strong>${guardian.name}</strong></div>
      <p class="rank-rule">${u.damage} ${rules.damageUnit}${l.each} 1${l.points}<br>
        ${u.score}${l.per} ${format(rules.wavePoints)}${l.points} · ${u.kills}${l.per} ${rules.killPoints}${l.points}</p>
      ${account}<p id="rankMessage" role="status"></p></section>
    <section><h3>${icon('trophy')}${l.board}</h3><p class="rank-help">${l.rankingRule}</p>
      <ol id="rankList"></ol></section>`
  leaderboard(rows, id)
  async function act(route, body) {
    const buttons = panel.querySelectorAll('button')
    for (const button of buttons) button.disabled = true
    $('rankMessage').textContent = u.loading
    try {
      const data = await request(route, body)
      if (!active()) return
      if (route === 'start') start({ id, runId: data.runId })
      else refresh()
    } catch (error) {
      if (!active()) return
      if (error.message === 'auth') return refresh()
      $('rankMessage').textContent = errorText(error)
      for (const button of buttons) button.disabled = false
    }
  }
  if (id) {
    $('rankId').textContent = id
    $('rankLogout').onclick = () => act('logout', {})
    $('rankPlay').onclick = () => act('start', { guardian: guardian.id })
  } else {
    $('rankAuth').onsubmit = event => {
      event.preventDefault()
      const user = $('rankUser').value.trim()
      const pin = $('rankPin').value
      if (!new RegExp(rules.idPattern).test(user) || !new RegExp(rules.pinPattern).test(pin)) {
        $('rankMessage').textContent = l.errors.invalid
        return
      }
      $('rankPin').value = ''
      act(event.submitter?.value || 'login', { id: user, pin })
    }
  }
}

export async function submitRank(game) {
  const status = $('rankStatus'), retry = $('rankResend'), board = $('rankView'), back = $('return')
  const lock = saving => {
    board.disabled = back.disabled = saving
    retry.hidden = true
  }
  lock(true)
  status.textContent = l.saving
  try {
    const { best } = await request('submit', result(game))
    status.textContent = l.saved + ' · ' + personal(best)
    lock(false)
    back.textContent = u.back
  } catch (error) {
    status.textContent = errorText(error)
    lock(false)
    board.hidden = true
    back.textContent = l.lose
    retry.hidden = false
    retry.onclick = () => {
      board.hidden = false
      submitRank(game)
    }
  }
}
