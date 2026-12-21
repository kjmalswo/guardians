// Export the same assets and data used by index.html, with no network requests.
import { readFileSync, writeFileSync } from 'node:fs'
const text = (file) => readFileSync(file, 'utf8')
const js = (file) => text(file).replaceAll(/<\/script/gi, '<\\/script')
const css = text('theme.css').replace(/url\((art\/[^)]+)\)/g, (_, file) => {
  const type = file.endsWith('woff') ? 'font/woff' : 'image/webp'
  return 'url(data:' + type + ';base64,' + readFileSync(file).toString('base64') + ')'
})
const html = text('index.html')
  .replace('<link rel="stylesheet" href="theme.css">', () => '<style>' + css + '</style>')
  .replace(/<script src="([^"]+)"><\/script>/g, (_, src) => '<script>' + js(src) + '</script>')
  .replace(
    '</body>',
    () =>
      '<template id="licenses">' + text('art/OFL.txt') + text('node_modules/three/LICENSE') + text('art/MESHOPT-LICENSE.txt') + '</template></body>',
  )
writeFileSync(process.argv[2] || 'Guardians.html', html)
