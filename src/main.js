import { icon, emblem, sky } from './art.js'
import { Battle } from './combat.js'
import { View } from './view.js'
const { rules: r, guardians: all, ui: u, foes } = window.GAME_DB
const $ = (id) => document.getElementById(id)
const modal = $('modal')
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
function tone(hz, len, gain, type = 'sine') {
  if (!window.AudioContext) return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') ctx.resume()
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
  $('sigil').innerHTML = emblem(g, true)
  $('sigil').animate?.(
    [
      { transform: 'scale(.84)', opacity: 0.15 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 350 },
  )
  $('info').innerHTML =
    `<div class="title"><i></i><h2>${g.name}</h2><i></i></div><div class="attributes">${g.type}<em></em>${g.style}</div><p>${g.desc}</p>
  <div class="skills">${g.skills.map(([name, type, desc, cd], i) => `<button class="skill"><span class="symbol">${icon(type)}</span><div><kbd>${u.keys3[i]}</kbd>${name}</div><span class="tip">${desc} · ${cd}${u.seconds}</span></button>`).join('')}</div>`
  for (const item of document.querySelectorAll('.skill')) item.onclick = () => tree()
}
function hide() {
  if (modal.open) modal.close()
  modal.innerHTML = ''
  screen = game?.mode || 'lobby'
}
function show(kind, title, body = '', close = true, wide = false) {
  screen = kind
  modal.className = wide ? 'wide' : ''
  modal.innerHTML = `${close ? '<button id="cancel" class="close"></button>' : ''}<h2>${title}</h2>${body}`
  if (close) button('cancel', goBack, icon('close'), u.close)
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function controls() {
  show(
    'help',
    u.keys,
    u.control.map(([k, text]) => `<div class="ctrl">${text}<kbd>${k}</kbd></div>`).join('') +
      `<p>${u.hint}</p><p>${u.rule}</p>`,
  )
}
function tree() {
  const g = all[selected]
  let stats = game
    ? [game.p.max, Math.round(game.basicPower * game.mult), +game.speed.toFixed(2), +(1 / game.delay).toFixed(2)]
    : [g.hp, g.power, g.speed, +(1 / g.delay).toFixed(2)]
  show(
    'tree',
    g.name + ' · ' + u.build,
    `<div class="stats">${stats.map((n, i) => `<span>${u.stats[i]}<b>${n}</b></span>`).join('')}</div>
  <p>${u.passive} · ${g.basic} — ${g.basicDesc}</p>
  ${g.skills.map(([name, , text, cd], i) => `<p><kbd>${u.keys3[i]}</kbd> ${name} · ${text} (${game ? +game.cd(i).toFixed(2) : cd}${u.seconds})</p>`).join('')}
  <div class="columns">${g.branches
    .map(
      (branch, j) =>
        `<section class="branch"><h3>${branch}</h3>${g.tree
          .slice(j * r.treeSize, (j + 1) * r.treeSize)
          .map(([name, desc], k) => {
            let i = j * r.treeSize + k,
              owned = game?.owned.includes(i),
              locked = game ? !game.unlocked(i) : !!r.unlock[k]
            return `<div class="${owned ? 'owned' : locked ? 'locked' : ''}">${owned ? '✓ ' : locked ? '◇ ' : ''}${name}<small>${desc}</small></div>`
          })
          .join('')}</section>`,
    )
    .join('')}</div><p>${u.levelHint}</p>`,
    true,
    true,
  )
}
function settings() {
  show(
    'settings',
    u.settings,
    Object.keys(prefs)
      .map((k) => `<div class="row">${u[k]}<button id="pref-${k}">${prefs[k] ? u.on : u.off}</button></div>`)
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
  game = null
  reset()
  hide()
  drawTools()
  $('lobby').hidden = false
  $('play').hidden = true
}
function level() {
  reset()
  const g = game.g
  show(
    'up',
    u.up,
    `<p>${u.level} ${game.level + 1} · ${u.choose}</p><div class="columns">${game.choices
      .map((i, n) => {
        let [name, desc] = i < 0 ? [u.masterDesc, '+' + Math.round(r.mastery * 100) + '%'] : g.tree[i]
        let j = Math.floor(i / r.treeSize)
        return `<button class="levelcard" id="pick${n}">${i < 0 ? emblem(g) : icon(g.skills[j][1])}<small>${g.branches[j] || u.mastery} · ${n + 1}</small><b>${name}</b><small>${desc}</small></button>`
      })
      .join(
        '',
      )}</div>${game.rolls ? `<button class="outline" id="roll">${u.reroll} (${game.rolls})</button>` : ''}`,
    false,
    true,
  )
  game.choices.forEach((i, n) =>
    button('pick' + n, () => {
      game.choose(i)
      hide()
      reset()
      if (game.mode === 'up') level()
    }),
  )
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
async function start() {
  if (busy) return
  busy = true
  try {
    if (!view) {
      show('loading', u.loading, '', false)
      const instance = new View()
      await instance.setup($('world'), $('fx'))
      view = instance
    }
    oldBest = best
    game = new Battle(selected, sound)
    hide()
    reset()
    $('lobby').hidden = true
    $('play').hidden = false
    $('medal').innerHTML = emblem(game.g)
    $('actions').innerHTML = [
      [u.control[2][0], 'dash', u.dash],
      ...game.g.skills.map(([name, type], i) => [u.keys3[i], type, name]),
      ['', 'swords', u.touch],
    ]
      .map(
        ([key, type, name], i) =>
          `<button id="key${i}" title="${name}" aria-label="${name}" class="${key ? '' : 'manual'}">${icon(type)}<span></span><kbd>${key || name}</kbd></button>`,
      )
      .join('')
    for (let [i, el] of [...$('actions').children].entries()) {
      el.onpointerdown = (e) => {
        e.preventDefault()
        el.setPointerCapture(e.pointerId)
        if (i === 0) input.dash = true
        else if (i <= u.keys3.length) input.skills.push(i - 1)
        else {
          input.fire = true
          input.tap = true
          touch = true
        }
      }
      if (i > u.keys3.length)
        el.onlostpointercapture = () => {
          input.fire = false
        }
    }
    view.resize()
    last = performance.now()
    view.render(game, prefs.motion)
    hud()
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
function hud() {
  const { p, wave, clear, boss, rest, enemies, pending, level, need, xp, kills, g, banner } = game
  if (best < clear) {
    best = clear
    save()
  }
  $('hp').style.width = (p.hp / p.max) * 100 + '%'
  $('xp').style.width = Math.min(1, xp / need) * 100 + '%'
  text('health', Math.ceil(p.hp) + ' / ' + p.max)
  text('rank', g.name + '  ·  ' + u.level + ' ' + level + '　' + u.kills + ' ' + kills)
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
  ;[p.dash, ...p.cd].forEach((cd, i) => {
    const v = $('key' + i).querySelector('span'),
      label = cd ? cd.toFixed(1) : ''
    if (v.textContent !== label) v.textContent = label
  })
}
function frame(now) {
  if (game && game.mode === 'run') {
    let dt = Math.min(r.hardLimit, (now - last) / 1000)
    if (!joy) {
      input.x = Number(held.has('KeyD')) - Number(held.has('KeyA'))
      input.z = Number(held.has('KeyS')) - Number(held.has('KeyW'))
    }
    input.aim = mouse && !touch ? view.aim(mouse.x, mouse.y) : null
    while (dt > 0 && game.mode === 'run') {
      const step = Math.min(dt, r.maxStep)
      game.step(step, input)
      dt -= step
      input.skills = []
      input.dash = false
      input.tap = false
    }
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
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => {
  if (game?.mode === 'run') pause()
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
canvas.onpointerdown = (e) => {
  if (game?.mode !== 'run' || e.button !== 0) return
  canvas.setPointerCapture(e.pointerId)
  if (e.pointerType === 'touch') {
    touch = true
    const b = $('joystick').getBoundingClientRect()
    if (e.clientX < innerWidth / 2) {
      joy = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: e.pointerId }
      joystick(e)
      return
    }
  }
  mouse = { x: e.clientX, y: e.clientY }
  input.fire = true
  input.tap = true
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
button('start', start, icon('swords') + u.start)
button('controls', controls, icon('keys') + u.keys)
button('tree', tree, icon('tree') + u.build)
button('config', settings, icon('settings'), u.settings)
button('audio', () => {
  prefs.sound = !prefs.sound
  save()
  drawTools()
})
button('pause', pause, icon('pause'), u.pause)
sky()
drawTools()
select(0)
requestAnimationFrame(frame)
