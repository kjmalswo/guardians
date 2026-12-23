import { rankDisplay, bonusText, blessingPreview } from './blessings.js'
import { startUltimate } from './ultimate.js'
import { saveUpdate, readUpdate, consumeUpdate, watchRelease, unreadNotes, showNotes } from './releases.js'
import { icon, emblem, sky, spellIcon } from './art.js'
import { damageChart } from './damage-chart.js'
import { rankedMenu, rankedScore, submitRank } from './ranked.js'
import { Battle } from './combat.js'
import { connect } from './online.js'
import { renderCrestSound } from './crest-audio.js'
import { View } from './view.js'
const { rules: r, guardians: all, ui: u, regions, bossRules } = window.GAME_DB
const { duel, ranked: { ui: ru } } = window.GAME_DB
const du = duel.ui
let session
const $ = (id) => document.getElementById(id)
const modal = $('modal')
const update = $('update')
function placeUpdate() {
  if (update.hidden) return
  // Keep the notice inside the active modal's top layer, including level-up and pause.
  const blocked = screen === 'queue' || (game?.duel && game.mode !== 'ended')
  update.disabled = !!blocked
  update.innerHTML = `<strong>${u.updateAvailable}</strong><small>${blocked ? u.updateDuel : u.updateAction}</small>`
  ;(modal.open ? modal : document.body).append(update)
}
update.onclick = () => {
  if (busy || update.disabled) return
  try {
    save()
    saveUpdate(sessionStorage, selected, game, best, prefs)
    update.disabled = true
    location.reload()
  } catch {
    update.disabled = false
    update.textContent = u.saveFailed
  }
}
let selected = 0,
  game,
  view,
  ctx,
  screen = 'lobby',
  busy = false,
  best = 0,
  oldBest = 0,
  last = 0
const prefs = { sound: true, music: false, motion: true }
try {
  best = Number(localStorage.getItem('guardians.best')) || 0
  Object.assign(prefs, JSON.parse(localStorage.getItem('guardians.settings')))
} catch {}
function save() {
  try {
    localStorage.setItem('guardians.best', best)
    localStorage.setItem('guardians.settings', JSON.stringify(prefs))
  } catch {}
}
const held = new Set()
const firing = new Set()
const stick = $('joystick')
let input, mouse, touch, joy
function reset() {
  held.clear()
  mouse = null
  firing.clear()
  centerStick()
  touch = false
  input = { x: 0, z: 0, dash: false, skills: [], aim: null, fire: false }
}
reset()
function enableAudio() {
  if (!window.AudioContext) return false
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') ctx.resume()
  return true
}
function tone(hz, len, gain, type = 'sine') {
  if (!enableAudio()) return
  let osc = ctx.createOscillator(),
    volume = ctx.createGain(),
    now = ctx.currentTime
  osc.type = type
  osc.frequency.setValueAtTime(hz, now)
  osc.frequency.exponentialRampToValueAtTime(hz * 0.64, now + len)
  volume.gain.setValueAtTime(gain, now)
  volume.gain.exponentialRampToValueAtTime(0.0001, now + len)
  osc.connect(volume)
  volume.connect(ctx.destination)
  osc.start()
  osc.stop(now + len)
}
function sound(key) {
  if (prefs.sound) tone(...r.audio.tones[key], r.audio.volume, 'triangle')
}
let note = 0
setInterval(() => {
  if (prefs.music && !document.hidden) {
    const pitch = r.audio.notes[note++ % r.audio.notes.length]
    tone(pitch, r.audio.beat * 2, r.audio.volume * 0.46)
    tone(pitch / 2, r.audio.beat * 3, r.audio.volume * 0.32)
  }
}, r.audio.beat * 1000)
function drawTools() {
  $('best').innerHTML = icon('trophy') + u.best + '<b>' + best + '</b>'
  $('audio').innerHTML = icon(prefs.sound ? 'sound' : 'mute')
  $('audio').title = prefs.sound ? u.mute : u.sound
  $('audio').setAttribute('aria-label', $('audio').title)
}
function button(id, action, content, title) {
  let el = $(id)
  if (content) el.innerHTML = content
  if (title) {
    el.title = title
    el.setAttribute('aria-label', title)
  }
  el.onclick = () => {
    action()
    sound('click')
  }
}
function select(index) {
  selected = (index + all.length) % all.length
  const g = all[selected]
  document.documentElement.style.setProperty('--accent', g.color)
  document.documentElement.style.setProperty('--deep', g.dark)
  for (const [i, tile] of [...$('tiles').children].entries()) {
    tile.classList.toggle('selected', i === selected)
    tile.setAttribute('aria-pressed', i === selected)
  }
  $('sigil').innerHTML = emblem(g)
  $('sigil').animate?.(
    [
      { transform: 'scale(.84)', opacity: 0.15 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 350 },
  )
  $('info').innerHTML = `<div class="title"><i></i><h2>${g.name}</h2><i></i></div>
    <div class="attributes">${g.style}</div><p>${g.desc}</p>
    <div class="skills">${g.skills
      .map(
        ([name, type, desc, cd], i) =>
          `<button class="skill" aria-describedby="tip${i}"><span class="symbol">${spellIcon(type)}</span><span class="skill-label"><kbd>${u.keys3[i]}</kbd>${name}</span><span class="tip" role="tooltip" id="tip${i}">${desc} · ${u.cooldown} ${cd}${u.seconds}</span></button>`,
      )
      .join('')}</div>`
  document.querySelectorAll('.skill').forEach((item, i) => (item.onclick = () => tree(i)))
}
function hide() {
  if (modal.open) modal.close()
  modal.innerHTML = ''
  screen = game?.mode || 'lobby'
  placeUpdate()
}
function show(kind, title, body = '', close = true, wide = false) {
  screen = kind
  modal.dataset.screen = kind
  modal.className = wide ? 'wide' : ''
  modal.innerHTML = `<h2 id="dialog-title">${title}${close ? '<button id="cancel" class="close"></button>' : ''}</h2>${body}`
  if (close) button('cancel', goBack, icon('close'), u.close)
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  placeUpdate()
}
function controls() {
  show(
    'help',
    u.keys,
    u.control.map(([k, text]) => `<div class="ctrl">${text}<kbd>${k}</kbd></div>`).join('') +
      `<p>${u.hint}</p><p>${u.rule}</p>`,
  )
}
function tree(initial = 0) {
  const g = all[selected]
  const stats = game
    ? [game.p.max, Math.round(game.basicPower * game.mult), +game.speed.toFixed(2), +(1 / game.delay).toFixed(2)]
    : [g.hp, g.power, g.speed, +(1 / g.delay).toFixed(2)]
  show(
    'tree',
    g.name + ' · ' + u.build,
    `<div class="stats">${stats.map((n, i) => `<span>${u.stats[i]}<b>${n}</b></span>`).join('')}</div>
    <div class="basic-line"><strong>${u.passive} · ${g.basic}</strong> ${g.basicDesc}</div>
    <div class="branch-tabs" role="group" aria-label="${u.blessings}">${g.skills
      .map(
        ([name, type], j) =>
          `<button aria-controls="branch" aria-pressed="false">${spellIcon(type)}<span><kbd>${u.keys3[j]}</kbd>${name}</span></button>`,
      )
      .join('')}</div>
    <section id="branch" aria-live="polite"></section><p class="level-hint">${u.levelHint}</p>`,
    true,
    true,
  )
  const tabs = [...modal.querySelectorAll('.branch-tabs button')]
  function openBranch(j) {
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', i === j))
    const [, , desc, cd] = g.skills[j]
    const start = j * r.treeSize
    const rows = g.tree
      .slice(start, start + r.treeSize)
      .map(([name, effect, key, value], k) => {
        const i = start + k
        const count = game?.stacks[i] || 0
        const locked = !count && (game ? !game.unlocked(i) : !!r.unlock[k])
        const status = game?.fullDuration(i) ? u.fullDuration : count ? '×' + count : locked ? u.locked : ''
        const extra =
          count > 1 ? `<small>${u.stackTotal} ${bonusText(key, game.blessingValue(i, count))}</small>` : ''
        return `<li class="${count ? 'owned' : ''}"><b>${name}</b><span>${effect} ${bonusText(key, value)}${extra}</span><em>${status}</em></li>`
      })
      .join('')
    $('branch').innerHTML =
      `<div class="skill-summary"><span>${desc}</span><strong>${u.cooldown} ${game ? +game.cd(j).toFixed(2) : cd}${u.seconds}</strong></div>
    <h3>${g.branches[j]} · ${u.blessings}${game ? '　' + u.skillRank + ' ' + game.rank(j) : ''}</h3><ul>${rows}</ul>`
  }
  tabs.forEach((tab, j) => (tab.onclick = () => openBranch(j)))
  openBranch(initial)
}
function settings() {
  show(
    'settings',
    u.settings,
    Object.keys(prefs)
      .map(
        (k) =>
          `<div class="row">${u[k]}<button id="pref-${k}" aria-pressed="${prefs[k]}">${prefs[k] ? u.on : u.off}</button></div>`,
      )
      .join(''),
  )
  for (let k of Object.keys(prefs))
    button('pref-' + k, () => {
      prefs[k] = !prefs[k]
      save()
      drawTools()
      settings()
    })
}
function goBack() {
  if (busy) return
  if (screen === 'queue') {
    session?.close()
    session = null
    duelMenu()
    return
  }
  if (screen === 'concede') {
    hide()
    reset()
    return
  }
  if (screen === 'pause') {
    hide()
    game.mode = 'run'
    screen = 'run'
    reset()
  } else if (game?.mode === 'pause') pause()
  else if (!game) hide()
}
modal.oncancel = (e) => {
  e.preventDefault()
  goBack()
}
modal.onclick = (e) => {
  if (e.target === modal) {
    const rect = modal.getBoundingClientRect()
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
      goBack()
  }
}
function pause() {
  if (!game || !['pause', 'run'].includes(game.mode)) return
  if (game.duel) {
    concede()
    return
  }
  game.mode = 'pause'
  reset()
  show(
    'pause',
    u.pause,
    `<p>${u.wave} ${game.wave} · ${u.kills} ${game.kills}${game.ranked ? ' · ' + ru.title + ' ' + rankedScore(game) : ''}</p>${damageChart(game)}<button class="primary" id="resume">${u.resume}</button>` +
      ['tree', 'keys', 'settings', 'back']
        .map((k) => `<button class="outline" id="p-${k}">${u[k === 'tree' ? 'build' : k]}</button>`)
        .join(''),
  )
  button('resume', goBack)
  button('p-tree', tree)
  button('p-keys', controls)
  button('p-settings', settings)
  if (game.ranked) {
    button('p-back', () => {
      game.mode = 'over'
      over()
    }, ru.finish)
  } else button('p-back', lobby)
}
function lobby() {
  session?.close()
  session = null
  game = null
  reset()
  hide()
  drawTools()
  $('lobby').hidden = false
  $('play').hidden = true
  if (unreadNotes()) showNotes(show)
}
function level() {
  reset()
  const g = game.g
  const globalBonus =
    game.level > g.tree.length ? ' · ' + u.globalGrowth + ' +' + Math.round(r.globalGrowth * 100) + '%' : ''
  const cards = game.choices.map((i, j) => {
    const rank = game.rank(j)
    const [name, effect] = g.tree[i]
    const { gain, from, to } = blessingPreview(game, i)
    const total = game.stacks[i] ? `<small class="stack-total">${u.stackTotal}　${from} → ${to}</small>` : ''
    return `<article class="levelcard">
      <div class="card-info" id="card${j}">
        <div class="card-top">
          ${spellIcon(g.skills[j][1])}
          <div><span class="pick-key">${u.keys3[j]} · ${g.branches[j]}</span><b>${name}</b></div>
        </div>
        <div class="card-benefit"><span>${effect}</span><strong>${gain}</strong></div>
        ${total}
        <small class="rank-change">${u.skillRank}　${rank} → ${rank + 1}</small>
      </div>
      <button type="button" class="pick" id="pick${j}" aria-describedby="card${j}" disabled><kbd>${j + 1}</kbd>${u.pick}</button>
    </article>`
  })
  show(
    'up',
    u.up,
    `<p>${u.level} ${game.level + 1} · ${u.choose}${globalBonus}</p><div class="columns">${cards.join('')}</div>${game.rolls ? `<button class="outline" id="roll" disabled>${u.reroll} (${game.rolls})</button>` : ''}`,
    false,
    true,
  )
  // A held attack or a double click must not pick a blessing on a newly opened screen.
  // Capture these elements so an old timer cannot unlock the next level's buttons.
  const actions = modal.querySelectorAll('.pick, #roll')
  setTimeout(() => actions.forEach((action) => (action.disabled = false)), r.choiceDelayMs)
  game.choices.forEach((_, j) => {
    button('pick' + j, () => {
      game.choose(game.choices[j])
      updateSkillRanks()
      hide()
      reset()
      if (game.mode === 'up') level()
    })
  })
  if (game.rolls)
    button('roll', () => {
      game.offer(true)
      level()
    })
}
function rankLobby() {
  rankedMenu(show, all[selected], start)
}
function over() {
  reset()
  if (game.ranked) {
    show(
      'over',
      ru.title + ' · ' + rankedScore(game),
      `<p>${u.score} ${game.clear} · ${u.kills} ${game.kills} · ${u.level} ${game.level}</p>
       ${damageChart(game)}<p role="status" id="rankStatus"></p>
       <button class="primary" id="rankView">${icon('trophy')}${ru.board}</button>
       <button class="primary" id="rankResend" hidden>${ru.retrySave}</button>
       <button class="outline" id="return">${u.back}</button>`,
      false,
    )
    button('rankView', () => {
      lobby()
      rankLobby()
    })
    button('return', lobby)
    submitRank(game)
    return
  }
  show(
    'over',
    u.over,
    `<h3>${game.clear > oldBest ? u.record : u.score} · ${game.clear}</h3><p>${u.best} ${best}　${u.kills} ${game.kills}　${u.level} ${game.level}</p>
  ${damageChart(game)}
  <button class="primary" id="retry">${u.retry}</button><button id="return" class="outline">${u.back}</button>`,
    false,
  )
  button('retry', start)
  button('return', lobby)
}
function duelMenu(code = '') {
  const g = all[selected]
  const online = ['http:', 'https:'].includes(location.protocol)
  const header = `<div class="duel-crest">${emblem(g)}<strong>${g.name}</strong></div>`
  if (!online) {
    show(
      'duel',
      du.title,
      header +
        `<p>${du.offline}</p><p>${du.hint}</p><a class="outline" href="http://localhost:3000/">${du.local}</a>`,
    )
    return
  }
  show(
    'duel',
    du.title,
    header +
      `<p>${duel.rules.duration}${du.rules} ${du.fair}</p>
    <button class="primary" id="quick">${icon('swords')}${du.quick}</button>
    <h3>${du.private}</h3>
    <button class="outline" id="host">${du.create}</button>
    <form id="join"><input id="roomCode" aria-label="${du.placeholder}" placeholder="${du.placeholder}" maxlength="${duel.net.codeSize}" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="outline">${du.join}</button></form>
    <p id="joinError" role="alert"></p>`,
  )
  $('roomCode').value = code
  button('quick', () => queue('quick'))
  button('host', () => queue('create'))
  $('join').onsubmit = (e) => {
    e.preventDefault()
    const value = $('roomCode').value.trim().toUpperCase()
    if (value.length !== duel.net.codeSize || ![...value].every((c) => duel.net.codeAlphabet.includes(c))) {
      text('joinError', du.invalid)
      return
    }
    queue('join', value)
  }
}
async function queue(kind, code = '') {
  if (busy) return
  busy = true
  try {
    await prepare()
    show('queue', du.opening)
    session = connect(kind, selected, code, sound, {
      wait(room) {
        show(
          'queue',
          room ? du.waiting : du.search,
          `<div class="duel-crest">${emblem(all[selected])}</div>` +
            (room
              ? `<strong class="room-code">${room}</strong>
            <div class="invite"><button class="outline" id="copyCode">${du.invite}</button>
              <button class="outline" id="copyLink">${du.link}</button></div>
            <input hidden readonly id="copyFallback">`
              : '') +
            `<p>${du.waitHint}</p><button id="stop" class="outline">${du.cancel}</button>`,
        )
        button('stop', goBack)
        if (!room) return
        for (const [id, value] of [
          ['copyCode', room],
          ['copyLink', location.href.split('#')[0] + '#duel=' + room],
        ]) {
          button(id, async () => {
            try {
              await navigator.clipboard.writeText(value)
              if ($(id)) text(id, du.copied)
            } catch {
              const el = $('copyFallback')
              if (el) {
                el.hidden = false
                el.value = value
                el.select()
              }
            }
          })
        }
      },
      start(battle) {
        enter(battle)
      },
      end(outcome, reason) {
        session = null
        game.mode = 'ended'
        reset()
        sound(outcome === 'win' ? 'level' : 'end')
        show(
          'score',
          du[outcome],
          `<h3>${game.g.name} · ${game.rival.g.name}</h3>
        <p>${du[reason]} · ${Math.ceil(game.p.hp)} / ${Math.ceil(game.rival.hp)}</p>
        ${damageChart(game)}
        <button class="primary" id="again">${du.again}</button>
        <button class="outline" id="return">${u.back}</button>`,
          false,
        )
        button('again', () => {
          lobby()
          duelMenu()
        })
        button('return', lobby)
      },
      error(key) {
        duelError(key)
      },
    })
  } catch (e) {
    console.error(e)
    duelError(view ? 'unavailable' : 'error')
  } finally {
    busy = false
  }
}
function duelError(key) {
  lobby()
  show(
    'connection',
    du.title,
    `<p>${du[key] || du.error}</p><button id="retryDuel" class="outline">${du.retry}</button>`,
  )
  button('retryDuel', () => duelMenu())
}
function concede() {
  reset()
  game.send(input, performance.now(), true)
  show(
    'concede',
    du.quit,
    `<div id="live-damage">${damageChart(game)}</div>
    <p>${du.confirm}</p><button id="stay" class="primary">${du.return}</button>
    <button id="leave" class="outline">${du.quit}</button>`,
  )
  button('stay', goBack)
  button('leave', () => session?.leave())
}
function duelHud() {
  if (screen === 'concede' && game.damageChanged) {
    $('live-damage').innerHTML = damageChart(game)
    game.damageChanged = false
  }
  const { p, g, rival, remaining, countdown, latency } = game
  const seconds = Math.ceil(remaining),
    clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  const status = (p, attacker) =>
    p.stun || p.carried
      ? du.stun
      : p.web
        ? u.web
        : p.sear
          ? du.flame
          : p.brand
            ? u.mark
            : p.dot
              ? (attacker.kit ?? attacker.id) === 'snake'
                ? du.poison + ' ×' + p.stacks
                : du.flame
              : p.slow
                ? du.slow
                : ''
  text('rank', du.self + ' · ' + g.name + '　' + status(p, rival.g))
  text('wave', clock)
  text(
    'enemies',
    (remaining <= duel.rules.closingTime ? du.shrinking + ' · ' : '') +
      du.latency +
      ' ' +
      (latency || '–') +
      ' ' +
      du.unit,
  )
  text('rivalName', du.rival + ' · ' + rival.g.name + '　' + status(rival, g))
  $('rivalHp').style.width = (rival.hp / rival.max) * 100 + '%'
  text('rivalHealth', Math.ceil(rival.hp) + ' / ' + rival.max)
  text('banner', countdown ? du.count + '  ' + Math.ceil(countdown) : du.fight)
  $('banner').style.opacity = countdown ? 1 : Math.max(0, 1 - game.time + duel.rules.countdown)
  if (game.notice) {
    text('banner', game.notice)
    $('banner').style.opacity = 1
  }
}

async function prepare() {
  if (!view) {
    show('loading', u.loading, '', false)
    const instance = new View()
    await instance.setup($('world'), $('fx'))
    view = instance
  }
}
function updateSkillRanks() {
  game.g.skills.forEach(([name], branch) => {
    const rank = game.rank(branch)
    const button = $('key' + (branch + 1))
    const label = name + ' · ' + u.skillRank + ' ' + rank
    button.title = label
    button.setAttribute('aria-label', label)
    const marker = button.querySelector('.skill-rank')
    const { color, filled, number } = rankDisplay(rank)
    marker.style.setProperty('--rank-color', color)
    const remainingDot = rank > filled && filled < r.treeSize
      ? `<i class="filled" style="--rank-color:${rankDisplay(rank - filled).color}"></i>`
      : '<i></i>'
    marker.innerHTML = '<i class="filled"></i>'.repeat(filled) + remainingDot.repeat(r.treeSize - filled)
    if (number) marker.insertAdjacentHTML('beforeend', `<b>${number}</b>`)
  })
}
let lastUltimateCd, crestBuffer
function enter(battle) {
  oldBest = best
  game = battle
  $('opponent').hidden = !game.duel
  $('play').classList.toggle('online', !!game.duel)
  $('boss').textContent = ''
  $('pause').title = game.duel ? du.quit : u.pause
  $('pause').setAttribute('aria-label', $('pause').title)
  $('pause').innerHTML = icon(game.duel ? 'close' : 'pause')
  hide()
  reset()
  $('lobby').hidden = true
  $('play').hidden = false
  $('medal').innerHTML = emblem(game.g)
  view.pulse = null
  text('tally', '')
  lastUltimateCd = game.p.cd[2]
  crestBuffer = null
  if (window.AudioContext) {
    const samples = renderCrestSound(r.audio.crest.layers[game.g.id] ? game.g.id : game.id, r)
    crestBuffer = new AudioBuffer({ length: samples.length, sampleRate: r.audio.crest.sampleRate })
    crestBuffer.copyToChannel(samples, 0)
  }
  $('actions').innerHTML = [
    [u.control[2][0], 'dash', u.dash],
    ...game.g.skills.map(([name, type], i) => [u.keys3[i], type, name]),
    ['', 'swords', u.touch],
  ]
    .map(
      ([key, type, name], i) =>
        `<button id="key${i}" title="${name}" aria-label="${name}" class="${key ? '' : 'manual'}">${spellIcon(i === 0 ? 'dashTrail' : i > u.keys3.length ? game.g.basicFX : type)}<span></span><kbd>${i === 0 ? `<b class="dash-key">${key}</b><b class="dash-label">${name}</b>` : key || name}</kbd></button>`,
    )
    .join('')
  if (!game.duel) {
    game.g.skills.forEach((_, i) => {
      $('key' + (i + 1)).insertAdjacentHTML('beforeend', '<small class="skill-rank" aria-hidden="true"></small>')
    })
    updateSkillRanks()
  }
  for (let [i, el] of [...$('actions').children].entries()) {
    el.onpointerdown = (e) => {
      if (game.mode !== 'run' || e.button !== 0) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      if (e.pointerType === 'touch') touch = true
      if (i === 0) input.dash = true
      else if (i <= u.keys3.length) input.skills.push(i - 1)
      else startFiring(e)
      flushDuelInput()
    }
    if (i > u.keys3.length) el.onlostpointercapture = releasePointer
  }
  view.resize()
  last = performance.now()
  view.render(game, prefs.motion)
  hud()
}
async function start(ranked) {
  if (busy) return
  busy = true
  try {
    await prepare()
    const battle = new Battle(selected, sound)
    if (ranked) battle.ranked = ranked
    enter(battle)
  } catch (err) {
    console.error(err)
    lobby()
    show('error', u.brand, '<p>' + u.error + '</p>')
  } finally {
    busy = false
  }
}
function text(id, value) {
  const el = $(id)
  if (el.textContent !== value) el.textContent = value
}
function showUltimateCrest() {
  view.pulse = startUltimate(
    game.g,
    performance.now(),
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  if (prefs.sound && crestBuffer && enableAudio()) {
    const cue = ctx.createBufferSource()
    cue.buffer = crestBuffer
    cue.connect(ctx.destination)
    cue.start()
  }
}
function hud() {
  const { p, wave, clear, boss, rest, enemies, pending, level, need, xp, kills, g, banner } = game
  // Only a successful local cast (server-confirmed in PvP) starts a new R cooldown.
  if (!game.duel && !game.ranked && best < clear) {
    best = clear
    save()
  }
  $('hp').style.width = (p.hp / p.max) * 100 + '%'
  if (game.duel) duelHud()
  else {
    $('xp').style.width = Math.min(1, xp / need) * 100 + '%'

    text('rank', g.name + ' · ' + u.level + ' ' + level + (game.ranked ? ' · ' + rankedScore(game) : ''))
    text(
      'tally',
      u.kills + ' ' + kills + (game.id === 'wolf' ? ' · ' + u.companions + ' ' + game.pets.length : ''),
    )
    const region = regions[game.region]
    text('wave', u.wave + ' ' + wave + ' · ' + region.name)
    text('enemies', rest ? u.next + ' ' + Math.ceil(rest) : u.left + ' ' + (pending + enemies.length))
    let king = enemies.find((e) => e.kind === 'boss')
    if (king) {
      const title = (game.empowered ? bossRules.repeatTitle + ' ' : '') + region.boss
      const skill = region.forms?.[king.phase || 0] || king.technique || region.skill
      if (!$('boss').firstChild) $('boss').innerHTML = '<span></span><div class="bar"><i></i></div>'
      $('boss').firstChild.textContent = title + ' · ' + skill
      $('boss').querySelector('i').style.width = (king.hp / king.max) * 100 + '%'
    } else text('boss', '')
    text(
      'banner',
      rest
        ? u.wave + ' ' + clear + ' ' + u.victory
        : banner
          ? (boss ? region.boss : region.name) + ' · ' + u.wave + ' ' + wave
          : '',
    )
    $('banner').style.opacity = Math.min(1, rest || banner)
    if (game.noticeTime > 0) {
      text('banner', game.notice)
      $('banner').style.opacity = Math.min(1, game.noticeTime)
    }
  }
  text('health', Math.ceil(p.hp) + ' / ' + p.max)
  ;[p.dash, ...p.cd].forEach((cd, i) => {
    const active = i === u.keys3.length && p.boost > 0
    $('key' + i).classList.toggle('boosted', active)
    const v = $('key' + i).querySelector('span'),
      label = active ? p.boost.toFixed(1) : cd ? cd.toFixed(1) : ''
    if (v.textContent !== label) v.textContent = label
  })
}
function sampleInput() {
  if (!joy) {
    input.x = Number(held.has('KeyD')) - Number(held.has('KeyA'))
    input.z = Number(held.has('KeyS')) - Number(held.has('KeyW'))
  }
  input.aim = mouse && !touch ? view.aim(mouse.x, mouse.y) : null
}
function clearActions() {
  input.skills = []
  input.dash = false
  input.tap = false
}
// Deliver discrete actions on the event itself, even on a slow render frame.
// If the socket is busy, keep the actions for the next frame.
function flushDuelInput(force = true) {
  if (!game?.duel || game.mode !== 'run' || game.countdown) return
  sampleInput()
  if (game.send(input, performance.now(), force)) clearActions()
}
function frame(now) {
  if (game && game.mode === 'run') {
    let dt = Math.min(r.hardLimit, (now - last) / 1000)
    sampleInput()
    if (game.duel) {
      if (game.step(dt, input)) clearActions()
    } else
      while (dt > 0 && game.mode === 'run') {
        const step = Math.min(dt, r.maxStep)
        game.step(step, input)
        dt -= step
        clearActions()
      }
    if (game.p.cd[2] > lastUltimateCd) showUltimateCrest()
    lastUltimateCd = game.p.cd[2]
    view.render(game, prefs.motion)
    hud()
    if (game.mode === 'up') level()
    else if (game.mode === 'over') over()
  }
  last = now
  requestAnimationFrame(frame)
}
window.addEventListener('keydown', (e) => {
  if (busy || e.ctrlKey || e.metaKey || e.altKey) return
  if (modal.open) {
    if (screen === 'up' && !e.repeat && e.code.startsWith('Digit')) $('pick' + (Number(e.key) - 1))?.click()
    return
  }
  if (!game) {
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      e.preventDefault()
      select(selected + (e.code === 'ArrowRight' ? 1 : -1))
    }
    if (e.code === 'Enter' && e.target === document.body && !e.repeat) start()
    return
  }
  if (e.code === 'Escape' && !e.repeat) {
    e.preventDefault()
    pause()
    return
  }
  if (game.mode !== 'run') return
  held.add(e.code)
  if (e.code === 'Space') e.preventDefault()
  if (e.repeat) return
  if (e.code === 'Space') input.dash = true
  if (e.code.startsWith('Shift')) input.skills.push(0)
  if (e.code === 'KeyE') input.skills.push(1)
  if (e.code === 'KeyR') input.skills.push(2)
  if (input.dash || input.skills.length || movementKeys.has(e.code)) flushDuelInput()
})
const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD'])
window.addEventListener('keyup', (e) => {
  if (held.delete(e.code) && movementKeys.has(e.code)) flushDuelInput()
})
window.addEventListener('blur', () => {
  if (game?.duel && game.mode === 'run') {
    reset()
    game.send(input, performance.now(), true)
  } else if (game?.mode === 'run') pause()
})
window.addEventListener('resize', () => {
  if (view && game) {
    view.resize()
    view.render(game, prefs.motion)
  }
})
const canvas = $('world')
function centerStick() {
  joy = null
  stick.style.transform = ''
  stick.firstElementChild.style.transform = ''
}
function startFiring(e) {
  firing.add(e.pointerId)
  input.fire = input.tap = true
}
function releasePointer(e) {
  if (joy?.id === e.pointerId) {
    centerStick()
    input.x = input.z = 0
  } else if (firing.delete(e.pointerId)) input.fire = firing.size > 0
  else return
  flushDuelInput()
}
matchMedia('(orientation: portrait)').addEventListener('change', () => {
  if (joy || firing.size) {
    reset()
    flushDuelInput()
  }
})
function joystick(e) {
  const dx = e.clientX - joy.x, dy = e.clientY - joy.y
  const distance = Math.hypot(dx, dy)
  const scale = Math.max(1, distance / joy.travel)
  const x = dx / scale, y = dy / scale
  // Follow long swipes so a small reversal immediately changes direction.
  joy.x = e.clientX - x
  joy.y = e.clientY - y
  const active = distance > joy.travel * r.stick.deadZone
  input.x = active ? x / joy.travel : 0
  input.z = active ? y / joy.travel : 0
  stick.style.transform = `translate(${joy.x - joy.homeX}px,${joy.y - joy.homeY}px)`
  stick.firstElementChild.style.transform = `translate(${x}px,${y}px)`
}
const play = $('play')
play.addEventListener('contextmenu', (e) => e.preventDefault())
// Safari can start a native gesture across separate controls. Keep pointer
// events for the stick and buttons, and allow single-finger menu scrolling.
function preventPinch(e) {
  if (play.hidden || !e.cancelable || (e.touches && e.touches.length < 2)) return
  e.preventDefault()
}
for (const type of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange']) {
  document.addEventListener(type, preventPinch, { capture: true, passive: false })
}
canvas.onpointerdown = (e) => {
  if (game?.mode !== 'run' || e.button !== 0) return
  canvas.setPointerCapture(e.pointerId)
  if (e.pointerType === 'touch') {
    touch = true
    if (e.clientX < innerWidth / 2) {
      if (joy) return
      const b = stick.getBoundingClientRect()
      const homeX = b.x + b.width / 2, homeY = b.y + b.height / 2
      const inside = Math.hypot(e.clientX - homeX, e.clientY - homeY) <= b.width / 2
      joy = {
        id: e.pointerId, homeX, homeY,
        x: inside ? homeX : e.clientX,
        y: inside ? homeY : e.clientY,
        travel: Math.max(1, b.width * r.stick.travel),
      }
      joystick(e)
      flushDuelInput()
      return
    }
  }
  mouse = { x: e.clientX, y: e.clientY }
  startFiring(e)
  flushDuelInput()
}
canvas.onpointermove = (e) => {
  if (e.pointerType === 'touch') {
    if (joy?.id === e.pointerId) {
      joystick(e)
      flushDuelInput(false)
    }
  } else {
    mouse = { x: e.clientX, y: e.clientY }
    touch = false
  }
}
canvas.onlostpointercapture = releasePointer
document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = u[el.dataset.t]))
$('tiles').innerHTML = all
  .map((g) => `<button style="--tint:${g.color}" class="tile">${emblem(g)}${g.name}</button>`)
  .join('')
;[...$('tiles').children].forEach(
  (tile, i) =>
    (tile.onclick = () => {
      select(i)
      sound('click')
    }),
)
button('ranked', rankLobby, icon('trophy') + ru.title)
button('duel', () => duelMenu(), icon('swords') + du.entry)
button('start', start, icon('swords') + u.start)
button('controls', controls, icon('keys') + u.keys)
button('tree', tree, icon('tree') + u.build)
button('notes', () => showNotes(show), icon('notes') + u.patchNotes)
button('config', settings, icon('settings'), u.settings)
button('audio', () => {
  prefs.sound = !prefs.sound
  save()
  drawTools()
})
button('pause', pause, icon('pause'), u.pause)
sky()
drawTools()
async function boot() {
  select(0)
  if (location.protocol !== 'file:' && location.hash.startsWith('#duel=')) {
    const code = location.hash.slice('#duel='.length, '#duel='.length + duel.net.codeSize)
    history.replaceState(null, '', location.pathname + location.search)
    duelMenu(code)
    return
  }
  let snapshot
  try {
    snapshot = readUpdate(sessionStorage, sound)
  } catch (error) {
    if (error.name !== 'SecurityError') show('error', u.brand, '<p>' + u.restoreFailed + '</p>')
    return
  }
  if (snapshot) {
    select(snapshot.index)
    best = Math.max(best, snapshot.best)
    Object.assign(prefs, snapshot.prefs)
    drawTools()
    save()
    if (snapshot.run) {
      busy = true
      try {
        await prepare()
        enter(snapshot.run)
        if (game.mode === 'up') level()
        else pause()
        consumeUpdate(sessionStorage)
      } catch (error) {
        console.error(error)
        busy = false
        lobby()
        show('error', u.brand, '<p>' + u.restoreFailed + '</p>')
      } finally {
        busy = false
      }
      return
    }
    consumeUpdate(sessionStorage)
  }
  if (unreadNotes()) showNotes(show)
}
boot()
watchRelease(() => {
  update.hidden = false
  placeUpdate()
})
requestAnimationFrame(frame)
