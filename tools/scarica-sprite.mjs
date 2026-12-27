// Impacchetta sprite e icone in due file, così il sito funziona senza rete (e come artefatto, dove le immagini esterne sono bloccate).
// Uso: node tools/scarica-sprite.mjs        dopo tools/aggiorna-dati.mjs
import { readFile, writeFile } from 'node:fs/promises'
import vm from 'node:vm'

const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
const DATA = new URL('../data/', import.meta.url)
const PARALLEL = 24

const window = {}
for (const file of ['boundless.js', 'guide.js']) vm.runInNewContext(await readFile(new URL(file, DATA), 'utf8'), { window })
const { mons, items, source } = window.BOUNDLESS

const isImage = bytes => bytes.readUInt32BE(0) === 0x89504e47

// Prova gli indirizzi in ordine e restituisce la prima immagine valida.
async function firstImage(urls) {
    for (const url of urls) {
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const response = await fetch(url)
                if (response.status === 404) break
                if (!response.ok) throw new Error(response.status)
                const bytes = Buffer.from(await response.arrayBuffer())
                if (bytes.length > 8 && isImage(bytes)) return bytes.toString('base64')
                break
            } catch { await new Promise(done => setTimeout(done, 500 * (attempt + 1))) }
        }
    }
}

async function pack(jobs) {
    const result = {}
    const missing = []
    const queue = [...jobs]
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let job; (job = queue.shift());) {
            const image = await firstImage(job.urls)
            if (image) result[job.id] = image
            else missing.push(job.id)
        }
    }))
    return { result, missing }
}

const spriteUrls = (mon, look = '') => [
    ...(Number(mon.sp) <= 649 ? [`${SPRITES}/versions/generation-v/black-white/${look}${mon.sp}.png`] : []),
    `${SPRITES}/${look}${mon.sp}.png`,
    ...(look ? [] : [`${source}img/${mon.ic}.png`]),
]
const icons = new Set([...Object.values(items).map(item => item.i), ...window.GUIDE.kit.flatMap(section => section.rows.map(row => row.i))].filter(Boolean))

console.log('Scarico sprite e icone…')
const normal = await pack([
    ...mons.map(mon => ({ id: mon.k, urls: spriteUrls(mon) })),
    ...[...icons].map(id => ({ id, urls: [`${source}img/${id}.png`] })),
])
const shiny = await pack(mons.map(mon => ({ id: mon.k, urls: spriteUrls(mon, 'shiny/') })))

// Gli shiny stanno a parte: si caricano solo quando servono.
for (const [file, name, { result, missing }] of [['sprites.js', 'SPRITES', normal], ['shiny.js', 'SHINY', shiny]]) {
    // In ordine fisso: così il file cambia solo se cambia davvero un'immagine.
    const sorted = Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1)))
    const text = `window.${name} = ${JSON.stringify(sorted).replaceAll('","', '",\n"')}\n`
    await writeFile(new URL(file, DATA), text)
    console.log(`${file}: ${Object.keys(result).length} immagini, ${(text.length / 1e6).toFixed(1)} MB${missing.length ? `, mancanti: ${missing.join(', ')}` : ''}`)
}
