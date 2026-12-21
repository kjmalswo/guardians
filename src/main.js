import { startUltimate } from './ultimate.js'
import { saveUpdate, readUpdate, consumeUpdate, watchRelease, unreadNotes, showNotes } from './releases.js'
import { icon, emblem, sky, spellIcon } from './art.js'
import { Battle } from './combat.js'
import { connect } from './online.js'
import { renderCrestSound } from './crest-audio.js'
import { View } from './view.js'
const { rules: r, guardians: all, ui: u, foes } = window.GAME_DB
const { duel } = window.GAME_DB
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
let input, mouse, touch, joy
function reset() {
  held.clear()
  mouse = null
  joy = null
  touch = false
  $('joystick').firstElementChild.style.transform = ''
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
function stackAmount(i, count) {
  const key = game.g.tree[i][2]
  const value = game.blessingValue(i, count)
  if (r.stackSeconds.includes(key)) return +value.toFixed(2) + u.seconds
  if (r.stackFlat.includes(key)) return +value.toFixed(2)
  return +(value * 100).toFixed(2) + (r.stackPoints.includes(key) ? '%p' : '%')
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
      .map(([name, effect], k) => {
        const i = start + k
        const count = game?.stacks[i] || 0
        const locked = !count && (game ? !game.unlocked(i) : !!r.unlock[k])
        const status = count ? '×' + count : locked ? u.locked : ''
        const extra = count > 1 ? `<small>${u.stackTotal} ${stackAmount(i, count)}</small>` : ''
        return `<li class="${count ? 'owned' : ''}"><b>${name}</b><span>${effect}${extra}</span><em>${status}</em></li>`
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
    `<p>${u.wave} ${game.wave} · ${u.kills} ${game.kills}</p><button class="primary" id="resume">${u.resume}</button>` +
      ['tree', 'keys', 'settings', 'back']
        .map((k) => `<button class="outline" id="p-${k}">${u[k === 'tree' ? 'build' : k]}</button>`)
        .join(''),
  )
  button('resume', goBack)
  button('p-tree', tree)
  button('p-keys', controls)
  button('p-settings', settings)
  button('p-back', lobby)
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
  const card = (i, j) => {
    const rank = game.rank(j)
    const [name, desc] = g.tree[i]
    const count = game.stacks[i]
    const total = count
      ? `<small class="stack-total">×${count} → ×${count + 1} · ${u.stackTotal} ${stackAmount(i, count)} → ${stackAmount(i, count + 1)}</small>`
      : ''
    return `<span class="pick-key">${u.keys3[j]} · ${g.branches[j]}</span>${spellIcon(g.skills[j][1])}<b id="blessing${j}">${name}</b><span class="rank-change">${u.skillRank} ${rank} → ${rank + 1}</span><small>${count ? u.stackBase + ' · ' : ''}${desc}</small>${total}`
  }
  const cards = game.choices.map((i, j) => {
    let menu = ''
    if (game.canStack(j)) {
      const start = j * r.treeSize
      const options = g.tree
        .slice(start, start + r.treeSize)
        .map(
          ([name], k) =>
            `<option value="${start + k}" ${start + k === i ? 'selected' : ''}>${name} ×${game.stacks[start + k]}</option>`,
        )
        .join('')
      menu = `<select id="stack${j}" aria-label="${g.branches[j]} ${u.chooseStack}">${options}</select>`
    }
    return `<div class="level-choice">${menu}
      <div class="levelcard">
        <div id="card${j}">${card(i, j)}</div>
        <button type="button" class="pick" id="pick${j}" aria-describedby="blessing${j}" disabled><kbd>${j + 1}</kbd>${u.pick}</button>
      </div></div>`
  })
  const hint = game.choices.some((i) => game.stacks[i]) ? u.stackHint : u.choose
  show(
    'up',
    u.up,
    `<p>${u.level} ${game.level + 1} · ${hint}${globalBonus}</p><div class="columns">${cards.join('')}</div>${game.rolls ? `<button class="outline" id="roll" disabled>${u.reroll} (${game.rolls})</button>` : ''}`,
    false,
    true,
  )
  // A held attack or a double click must not pick a blessing on a newly opened screen.
  // Capture these elements so an old timer cannot unlock the next level's buttons.
  const actions = modal.querySelectorAll('.pick, #roll')
  setTimeout(() => actions.forEach((action) => (action.disabled = false)), r.choiceDelayMs)
  game.choices.forEach((_, j) => {
    const menu = $('stack' + j)
    if (menu)
      menu.onchange = () => {
        const i = Number(menu.value)
        game.choices[j] = i
        $('card' + j).innerHTML = card(i, j)
      }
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
function over() {
  reset()
  show(
    'over',
    u.over,
    `<h3>${game.clear > oldBest ? u.record : u.score} · ${game.clear}</h3><p>${u.best} ${best}　${u.kills} ${game.kills}　${u.level} ${game.level}</p>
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
    `<p>${du.confirm}</p><button id="stay" class="primary">${du.return}</button>
    <button id="leave" class="outline">${du.quit}</button>`,
  )
  button('stay', goBack)
  button('leave', () => session?.leave())
}
function duelHud() {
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
    marker.classList.toggle('mastered', rank > r.treeSize)
    marker.innerHTML =
      rank > r.treeSize
        ? String(rank)
        : '<i class="filled"></i>'.repeat(rank) + '<i></i>'.repeat(r.treeSize - rank)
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
        `<button id="key${i}" title="${name}" aria-label="${name}" class="${key ? '' : 'manual'}">${spellIcon(i === 0 ? 'dashTrail' : i > u.keys3.length ? game.g.basicFX : type)}<span></span><kbd>${key || name}</kbd></button>`,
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
      if (e.button !== 0) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      if (i === 0) input.dash = true
      else if (i <= u.keys3.length) input.skills.push(i - 1)
      else {
        input.fire = true
        input.tap = true
        touch = true
      }
      flushDuelInput()
    }
    if (i > u.keys3.length)
      el.onlostpointercapture = () => {
        input.fire = false
        flushDuelInput()
      }
  }
  view.resize()
  last = performance.now()
  view.render(game, prefs.motion)
  hud()
}
async function start() {
  if (busy) return
  busy = true
  try {
    await prepare()
    enter(new Battle(selected, sound))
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
  if (!game.duel && best < clear) {
    best = clear
    save()
  }
  $('hp').style.width = (p.hp / p.max) * 100 + '%'
  if (game.duel) duelHud()
  else {
    $('xp').style.width = Math.min(1, xp / need) * 100 + '%'

    text('rank', g.name + ' · ' + u.level + ' ' + level)
    text(
      'tally',
      u.kills + ' ' + kills + (game.id === 'wolf' ? ' · ' + u.companions + ' ' + game.pets.length : ''),
    )
    text('wave', u.wave + ' ' + wave)
    text('enemies', rest ? u.next + ' ' + Math.ceil(rest) : u.left + ' ' + (pending + enemies.length))
    let king = enemies.find((e) => e.kind === 'boss')
    if (king) {
      if (!$('boss').firstChild) $('boss').innerHTML = foes.boss.name + '<div class="bar"><i></i></div>'
      $('boss').querySelector('i').style.width = (king.hp / king.max) * 100 + '%'
    } else text('boss', '')
    text(
      'banner',
      rest
        ? u.wave + ' ' + clear + ' ' + u.victory
        : banner
          ? (boss ? u.boss + ' · ' : '') + u.wave + ' ' + wave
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
function flushDuelInput() {
  if (!game?.duel || game.mode !== 'run' || game.countdown) return
  sampleInput()
  if (game.send(input, performance.now(), true)) clearActions()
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
    if (screen === 'up' && e.target.tagName !== 'SELECT' && !e.repeat && e.code.startsWith('Digit'))
      $('pick' + (Number(e.key) - 1))?.click()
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
function joystick(e) {
  let x = e.clientX - joy.x,
    y = e.clientY - joy.y,
    d = Math.max(1, Math.hypot(x, y) / r.stick)
  x /= d
  y /= d
  input.x = x / r.stick
  input.z = y / r.stick
  $('joystick').firstElementChild.style.transform = 'translate(' + x + 'px,' + y + 'px)'
}
$('play').addEventListener('contextmenu', (e) => e.preventDefault())
canvas.onpointerdown = (e) => {
  if (game?.mode !== 'run' || e.button !== 0) return
  canvas.setPointerCapture(e.pointerId)
  if (e.pointerType === 'touch') {
    touch = true
    const b = $('joystick').getBoundingClientRect()
    if (e.clientX < innerWidth / 2) {
      joy = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: e.pointerId }
      joystick(e)
      flushDuelInput()
      return
    }
  }
  mouse = { x: e.clientX, y: e.clientY }
  input.fire = true
  input.tap = true
  flushDuelInput()
}
canvas.onpointermove = (e) => {
  if (e.pointerType === 'touch') {
    if (joy?.id === e.pointerId) joystick(e)
  } else {
    mouse = { x: e.clientX, y: e.clientY }
    touch = false
  }
}
canvas.onlostpointercapture = (e) => {
  if (joy?.id === e.pointerId) {
    joy = null
    input.x = input.z = 0
    $('joystick').firstElementChild.style.transform = ''
  } else input.fire = false
  flushDuelInput()
}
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
