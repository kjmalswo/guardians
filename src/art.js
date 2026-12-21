const paths = {
  trophy: 'M8 4h8v5c0 7-8 7-8 0zM8 6H4c0 5 1 6 5 6m7-6h4c0 5-1 6-5 6m-3 2v5m-4 1h8',
  sound: 'M3 9h4l5-5v16l-5-5H3zM15 8q4 4 0 8m3-11q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3zm12 0 6 6m0-6-6 6',
  settings:
    'M10 3h4l.7 2.4 2 .9 2.2-1.1 2 3.5-1.8 1.8v3l1.8 1.8-2 3.5-2.2-1.1-2 .9L14 21h-4l-.7-2.4-2-.9-2.2 1.1-2-3.5 1.8-1.8v-3L3.1 8.7l2-3.5 2.2 1.1 2-.9zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  swords:
    'M5 3 3 3 3 6 15 18l3-3L6 3Zm8 17 7-7m-4 4 5 5M13.5 8.5 19 3h2v3l-5.5 5.5M8 13l-2 2 3 3 2-2m-7-3 7 7m-3-3-5 5',
  keys: 'M2 6h20v13H2zM5 10h.6m3 0h.6m3 0h.6m3 0h.6m3 0h.2M5 13h.6m3 0h.6m3 0h.6m3 0h.6M8 16h8',
  tree: 'M12 2l3 3-3 3-3-3zM5 15l3 3-3 3-3-3zm14 0 3 3-3 3-3-3zm-7-7v3M5 15v-4h14v4m-7-4v10',
  close: 'M5 5l14 14M19 5 5 19',
  pause: 'M8 5v14M16 5v14',
  ring: 'M3 13c-4-4 9-8 16-3 6 4-1 9-10 7-7-1-3-6 4-6 5 0 6 3 1 3m7-6-5-4m-9 15 5 2',
  pool: 'M2 16q10 6 20 0M5 14q7 4 14 0M13 2C3 12 9 14 12 14s6-3 3-7l-2 2z',
  nova: 'M12 1 14 8 20 4 16 10 23 12 16 14 20 20 14 16 12 23 10 16 4 20 8 14 1 12 8 10 4 4 10 8Z',
  bolt: 'M15 2 4 14h7l-2 8L21 9h-8z',
  storm: 'M2 7c3-5 20-5 20 0S5 12 5 8s13-2 11 0M5 12q15 6 15-1M7 16q9 4 11 0M10 20l4 2',
  pack: 'M12 10Q3 15 5 19t7 0q9 4 7-2zM9 3q-4 2 0 5 3-2 0-5m6 0q4 2 0 5-3-2 0-5M3 8q-3 3 2 5 2-3-2-5m18 0q3 3-2 5-2-3 2-5',
  fan: 'M3 21Q4 11 11 3L21 13Q14 19 3 21M7 17l9-9M6 12l2 2m4 4-2-2',
  dash: 'M3 7h7m-9 5h6m-4 5h7M10 5l6 7-6 7m5-14 6 7-6 7',
}
export const icon = (type) =>
  `<svg viewBox="0 0 24 24" fill="none" style="fill:none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[type]}"/></svg>`
export const emblem = (g, large = false) =>
  `<svg viewBox="0 0 100 100" aria-hidden="true">${large ? `<defs><linearGradient x1="0" y1="0" x2=".27" y2="1" id="shine"><stop stop-color="#ffedbe"/><stop offset=".37" stop-color="${g.color}"/><stop offset="1" stop-color="${g.dark}"/></linearGradient></defs>` : ''}<path fill-rule="evenodd" stroke="${large ? g.color : 'none'}" stroke-width=".36" fill="${large ? 'url(#shine)' : 'currentColor'}" d="${g.glyph}"/></svg>`
const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
const diamond = (height, width) => `M0 -${height} L${width} 0 0 ${height} -${width} 0Z`
export function sky() {
  const orbit = document.querySelector('#orbit')
  orbit.innerHTML = `<defs><radialGradient id="halo"><stop offset=".75" stop-color="currentColor" stop-opacity="0"/><stop offset=".865" stop-color="currentColor" stop-opacity=".23"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient><linearGradient id="rim" x2="1" y2=".3"><stop stop-color="currentColor"/><stop offset=".5" stop-color="#ffe3a5"/><stop offset="1" stop-color="currentColor"/></linearGradient></defs>
  <circle r="210" fill="url(#halo)"/>
  <g fill="none" stroke="url(#rim)">
  <circle r="201" opacity=".42" stroke-width=".85"/><circle r="194" opacity=".4" stroke-width=".7"/><circle r="169" stroke-width="1.5"/>
  <circle r="160" opacity=".55" stroke-width=".7" stroke-dasharray="2 6"/>
  <g class="turn">${repeat(120, (i) => `<path transform="rotate(${i * 3})" opacity="${i % 5 ? 0.48 : 0.9}" d="M0 -190V-${i % 5 ? 185 : 177}"/>`)}
  ${repeat(24, (i) => `<path transform="rotate(${i * 15 + 7.5}) translate(0 -179)" stroke="currentColor" opacity=".7" d="${diamond(4, 1.9)}"/>`)}</g></g>
  ${repeat(8, (i) => `<g transform="rotate(${45 * i}) translate(0 -198) scale(${i % 2 ? 0.54 : 1})"><path d="M-44 3 Q-17 1 0 -12 Q17 1 44 3 M-18 0 0 14 18 0" stroke="#edc98d" fill="none" opacity=".9"/><path d="M0 -34 5 -4 22 0 5 4 0 28 -5 4 -22 0 -5 -4Z" fill="#ffe3ad"/><path d="${diamond(13, 3.8)}" fill="currentColor"/></g>`)}
  ${repeat(64, (i) => `<circle transform="rotate(${i * 137.5}) translate(0 -${145 + Math.random() * 110})" r="${0.4 + Math.random() * 1.2}" opacity="${0.35 + Math.random() * 0.55}" fill="#ffe6ac"/>`)}`
  document.querySelector('#embers').innerHTML = repeat(
    70,
    () =>
      `<i style="left:${Math.random() * 100}%;width:${1 + Math.random() * 2}px;height:${2 + Math.random() * 4}px;animation-duration:${7 + Math.random() * 14}s;animation-delay:-${Math.random() * 21}s"></i>`,
  )
}
