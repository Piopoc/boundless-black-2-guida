// Solo per l'artefatto, che accetta pochi file: raggruppa le GIF di assets/radiant/ in script da caricare al bisogno.
// Uso: node tools/pacchetti-radiant.mjs <cartella>   (scrive <cartella>/radiant-0.js, radiant-1.js…)
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [folder] = process.argv.slice(2)
if (!folder) throw new Error('Indica la cartella di destinazione')
globalThis.window = {}
await import(new URL('../data/radiant-gif.js', import.meta.url))
const PACK = 16   // lo stesso numero di RADIANT_PACK in script.js
const names = Object.keys(window.RADIANT_GIF)
await mkdir(folder, { recursive: true })
for (let i = 0; i < names.length; i += PACK) {
    const pack = {}
    for (const name of names.slice(i, i + PACK)) pack[name] = (await readFile(new URL(`../assets/radiant/${window.RADIANT_GIF[name]}`, import.meta.url))).toString('base64')
    await writeFile(join(folder, `radiant-${i / PACK}.js`), `Object.assign(window.RADIANT_PACKED ??= {}, ${JSON.stringify(pack)})\n`)
}
console.log(`${Math.ceil(names.length / PACK)} pacchetti, ${names.length} animazioni`)
