import { enterRegion } from './bosses.js'
import { emptyDamage } from './damage.js'
import { parse, stringify } from '@ungap/structured-clone/json'
import { Battle } from './combat.js'

const { guardians, foes, releases, ui } = window.GAME_DB
const checkpoint = 'guardians.update'
const seen = 'guardians.notes'

// Retain Set membership and shared references between enemies, projectiles and
// the spirit's in-flight attack. Browser objects and callbacks stay out of storage.
export function saveUpdate(storage, selected, game, best, prefs) {
  let run = null
  if (game && !game.duel && ['run', 'pause', 'up'].includes(game.mode)) {
    const { g, sound, ...state } = game
    run = state
  }
  storage.setItem(
    checkpoint,
    stringify({ schema: releases.saveSchema, id: game?.g?.id ?? guardians[selected].id, run, best, prefs }),
  )
}
export function readUpdate(storage, sound) {
  const raw = storage.getItem(checkpoint)
  if (!raw) return null
  const { schema, id, run, best, prefs } = parse(raw)
  const index = guardians.findIndex((g) => g.id === id)
  if (schema !== releases.saveSchema || index < 0) throw new Error(ui.restoreFailed)
  if (run) {
    const g = guardians[index]
    if (run.stacks.length !== g.tree.length || run.duel || !['run', 'pause', 'up'].includes(run.mode))
      throw new Error(ui.restoreFailed)
    Object.setPrototypeOf(run, Battle.prototype)
    if (run.region == null) enterRegion(run)
    run.damageBySkill ??= emptyDamage()
    run.g = g
    run.id = g.kit ?? g.id
    run.sound = sound
    for (const enemy of run.enemies) {
      if (!foes[enemy.kind]) throw new Error(ui.restoreFailed)
      enemy.t = foes[enemy.kind]
    }
    if (run.mode === 'up') run.refreshChoices()
    if (run.mode === 'run') run.mode = 'pause'
  }
  return { index, run, best, prefs }
}
export function consumeUpdate(storage) {
  storage.removeItem(checkpoint)
}

export function watchRelease(onNew) {
  if (!window.GUARDIANS_BUILD || !['http:', 'https:'].includes(location.protocol)) return
  let timer,
    pending = false,
    next = 0,
    done = false
  async function check() {
    if (done || pending || document.hidden || Date.now() < next) return
    pending = true
    next = Date.now() + releases.pollMs
    try {
      const response = await fetch('./version.json', {
        cache: 'no-store',
        signal: AbortSignal.timeout(releases.timeoutMs),
      })
      if (!response.ok) return
      const { buildId } = await response.json()
      if (/^[a-f0-9]{20}$/.test(buildId) && buildId !== window.GUARDIANS_BUILD) {
        done = true
        clearInterval(timer)
        document.removeEventListener('visibilitychange', check)
        onNew()
      }
    } catch {
      // A missed check must not interrupt play on an unstable connection.
    } finally {
      pending = false
    }
  }
  timer = setInterval(check, releases.pollMs)
  document.addEventListener('visibilitychange', check)
}

let opened = false
export function unreadNotes() {
  if (opened || !releases.note) return false
  try {
    return localStorage.getItem(seen) !== releases.note.id
  } catch {
    return false
  }
}

export function showNotes(show) {
  show('notes', ui.patchNotes, '<section class="notes"></section>')
  const container = document.querySelector('#modal .notes')
  const note = releases.note
  if (!note) {
    container.textContent = ui.noNotes
    return
  }
  const head = document.createElement('h3')
  head.textContent = note.id + ' · ' + note.title
  const list = document.createElement('ul')
  for (const change of note.changes) {
    const item = document.createElement('li')
    item.textContent = change
    list.append(item)
  }
  container.append(head, list)
  opened = true
  try {
    localStorage.setItem(seen, note.id)
  } catch {}
}
