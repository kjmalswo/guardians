import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'

// The browser and the update endpoint must describe the very same release.
const license = readFileSync('node_modules/@ungap/structured-clone/LICENSE', 'utf8')
const {
  outputFiles: [bundle],
} = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  target: 'es2020',
  write: false,
  banner: { js: '/*!\n' + license + '*/' },
})
const hash = createHash('sha256').update(bundle.contents)
for (const path of [
  'index.html',
  'game-db.js',
  'theme.css',
  'art/models.js',
  'art/moon.woff',
  'art/night.webp',
  ...readdirSync('server')
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => 'server/' + f),
]) {
  hash.update(path).update(readFileSync(path))
}
const buildId = hash.digest('hex').slice(0, 20)
writeFileSync('game.js', `window.GUARDIANS_BUILD="${buildId}";\n` + bundle.text)
writeFileSync('version.json', JSON.stringify({ buildId }) + '\n')
console.log('Guardians', buildId)
