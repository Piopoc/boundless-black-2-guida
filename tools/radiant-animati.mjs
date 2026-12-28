// Ricostruisce i Radiant animati dalla propria copia della DEFINITIVE e li scrive in assets/radiant/, con l'elenco in data/radiant-gif.js.
// Uso: node tools/radiant-animati.mjs <rom.nds> [chiave…]   (la ROM viene solo letta; con le chiavi è una prova e l'elenco non cambia)
// Uno sprite animato della quinta generazione è un foglio di pezzi (NCGR) composti in celle (NCER), mosse da NANR e NMAR
// secondo la disposizione di NMCR. I Pokémon più recenti usano invece un formato della hackrom (B2ST): fotogrammi interi. Pokémon e colori si riconoscono confrontando il disegno con le immagini di data/radiant.js.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { SIZE, animate, magic } from './animazioni.mjs'
import { decompress, openRom, readPalette, readStill, rgb } from './rom.mjs'

const [romPath, ...only] = process.argv.slice(2)
if (!romPath) throw new Error('Indica il file .nds: node tools/radiant-animati.mjs <rom.nds>')
const SPRITES = 'a/0/0/4'

/* ---------- GIF ---------- */

function lzw(pixels) {
    const bytes = []
    let bits = 0, held = 0, width = 5, table = new Map(), next = 18
    const put = code => { bits |= code << held; held += width; while (held >= 8) { bytes.push(bits & 255); bits >>>= 8; held -= 8 } }
    put(16)
    let prefix = pixels[0]
    for (let i = 1; i < pixels.length; i++) {
        const key = prefix * 16 + pixels[i]
        const known = table.get(key)
        if (known !== undefined) { prefix = known; continue }
        put(prefix)
        if (next < 4096) { if (next === 1 << width) width++; table.set(key, next++) } else { put(16); table = new Map(); next = 18; width = 5 }
        prefix = pixels[i]
    }
    put(prefix); put(17)
    if (held) bytes.push(bits & 255)
    const out = [4]
    for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); out.push(part.length, ...part) }
    return Buffer.from([...out, 0])
}

function encodeGif(frames, palette) {
    let [left, top, right, bottom] = [SIZE, SIZE, 0, 0]
    for (const { pixels } of frames) for (let i = 0; i < pixels.length; i++) if (pixels[i]) {
        const x = i % SIZE, y = i / SIZE | 0
        left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1)
    }
    const w = right - left, h = bottom - top, u16 = v => [v & 255, v >> 8]
    const colors = palette.flatMap(rgb)
    const parts = [Buffer.from([...Buffer.from('GIF89a'), ...u16(w), ...u16(h), 0xB3, 0, 0, ...colors, 0x21, 0xFF, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0])]
    for (const { pixels, delay } of frames) {
        const area = new Uint8Array(w * h)
        for (let y = 0; y < h; y++) area.set(pixels.subarray((top + y) * SIZE + left, (top + y) * SIZE + right), y * w)
        parts.push(Buffer.from([0x21, 0xF9, 4, 0x09, ...u16(delay), 0, 0, 0x2C, 0, 0, 0, 0, ...u16(w), ...u16(h), 0]), lzw(area))
    }
    return Buffer.concat([...parts, Buffer.from([0x3B])])
}

/* ---------- Riconoscimento ---------- */

// Le immagini del Radiant Dex sono PNG a tavolozza: restituisce colori a 15 bit, o -1 dove è trasparente.
function readPng(b) {
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24]
    if (b[25] !== 3) throw new Error('PNG non a tavolozza')
    let plte, trns = Buffer.alloc(0)
    const idat = []
    for (let p = 8; p < b.length;) {
        const size = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), data = b.subarray(p + 8, p + 8 + size)
        if (type === 'PLTE') plte = data
        if (type === 'tRNS') trns = data
        if (type === 'IDAT') idat.push(data)
        p += size + 12
    }
    const raw = inflateSync(Buffer.concat(idat)), stride = Math.ceil(w * depth / 8), pixels = new Int32Array(w * h)
    let above = Buffer.alloc(stride)
    for (let y = 0; y < h; y++) {
        const filter = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
        for (let i = 0; i < stride; i++) {
            const a = i ? line[i - 1] : 0, up = above[i], c = i ? above[i - 1] : 0
            const [pa, pb, pc] = [Math.abs(up - c), Math.abs(a - c), Math.abs(a + up - 2 * c)]
            line[i] += [0, a, up, a + up >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][filter]
        }
        for (let x = 0; x < w; x++) {
            const i = line[x * depth >> 3] >> 8 - depth - x * depth % 8 & (1 << depth) - 1
            pixels[y * w + x] = (trns[i] ?? 255) ? plte[i * 3] >> 3 | plte[i * 3 + 1] >> 3 << 5 | plte[i * 3 + 2] >> 3 << 10 : -1
        }
        above = line
    }
    return { w, h, pixels }
}

function crop(pixels, stride) {
    let [left, top, right, bottom] = [stride, stride, 0, 0]
    pixels.forEach((v, i) => { if (v) { const x = i % stride, y = i / stride | 0; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1) } })
    return { pixels, stride, left, top, w: right - left, h: bottom - top }
}

// Quanti pixel non tornano, da 0 a 1: ogni numero di colore deve corrispondere sempre allo stesso colore.
// Un piccolo scarto è normale, perché alcune immagini del catalogo sono ritoccate a mano.
const MAX_ERROR = .06

function compare(view, png) {
    if (view.w !== png.w || view.h !== png.h) return null
    const votes = Array.from({ length: 16 }, () => new Map())
    let wrong = 0, solid = 0
    for (let y = 0; y < png.h; y++) for (let x = 0; x < png.w; x++) {
        const index = view.pixels[(view.top + y) * view.stride + view.left + x], color = png.pixels[y * png.w + x]
        if (index || color !== -1) solid++
        if (!index !== (color === -1)) wrong++
        else if (index) votes[index].set(color, (votes[index].get(color) ?? 0) + 1)
    }
    if (wrong > solid * MAX_ERROR) return null
    for (const colors of votes) if (colors.size) wrong += [...colors.values()].reduce((a, b) => a + b) - Math.max(...colors.values())
    return wrong <= solid * MAX_ERROR ? { at: view.at, votes, error: wrong / solid } : null
}

// La tavolozza intera serve per i colori che compaiono solo durante il movimento; se manca, bastano quelli dell'immagine.
function bestPalette(votes) {
    const score = palette => palette.reduce((sum, color, i) => sum + (votes[i].get(color) ?? 0), 0)
    const total = votes.reduce((sum, colors) => sum + [...colors.values()].reduce((a, b) => a + b, 0), 0)
    const best = palettes.reduce((top, palette) => { const points = score(palette); return points > top.points ? { palette, points } : top }, { points: -1 })
    return best.points >= total * (1 - MAX_ERROR) ? best.palette : votes.map(colors => [...colors].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0)
}

/* ---------- Tutti i Radiant ---------- */

const files = (await openRom(romPath)).archive(SPRITES)
const kinds = files.map(magic)
const palettes = files.filter((_, i) => kinds[i] === 'RLCN').map(f => readPalette(decompress(f)))
// Di ogni sprite si guardano il ritratto fermo e il primo fotogramma: maschere e aure dei Radiant sono solo nel secondo.
const views = []
let count = 0
for (let i = 0; i + 7 < files.length; i++) {
    if (kinds[i] !== 'RGCN' || kinds[i + 2] !== 'RGCN' || kinds[i + 4] !== 'RECN' || kinds[i + 5] !== 'RNAN' || kinds[i + 6] !== 'RCMN' || kinds[i + 7] !== 'RAMN') continue
    const still = decompress(files[i])
    if (still.length < 0x30 + 4608 || still.toString('latin1', 0x10, 0x14) !== 'RAHC') continue
    count++
    const [first] = animate(files.slice(i, i + 9), 1)
    if (first) views.push({ at: i, ...crop(first.pixels, SIZE) })
    views.push({ at: i, ...crop(readStill(still), 96) })
}

globalThis.window = {}
await import(new URL('../data/radiant.js', import.meta.url))
const output = new URL('../assets/radiant/', import.meta.url)
await mkdir(output, { recursive: true })
const slug = name => name.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase()
const missing = [], still = [], done = {}
let bytes = 0
for (const radiant of window.RADIANT) {
    if (only.length && !only.includes(radiant.k)) continue
    const label = `${radiant.k} ${radiant.n}`
    const png = readPng(Buffer.from(radiant.png, 'base64'))
    const matches = views.map(view => compare(view, png)).filter(Boolean).sort((a, b) => a.error - b.error)
    let best = null
    for (const { at, votes, error } of matches.filter((m, i) => matches.findIndex(o => o.at === m.at) === i).slice(0, 4)) {
        if (best && error > best.error + .01) continue
        const palette = bestPalette(votes)
        const frames = animate(files.slice(at, at + 9))
        if (!best || frames.length > best.frames.length) best = { palette, frames, error }
    }
    if (!best) { missing.push(label); continue }
    if (best.frames.length === 1) { still.push(label); continue }
    const gif = encodeGif(best.frames, best.palette)
    // Il nome è unico, la chiave no: tutti gli Arceus hanno la stessa.
    const file = `${slug(radiant.n)}.gif`
    if (Object.values(done).includes(file)) throw new Error(`Nome ripetuto: ${file}`)
    await writeFile(new URL(file, output), gif)
    bytes += gif.length
    done[radiant.n] = file
}
console.log(`${count} sprite nella ROM, ${Object.keys(done).length} Radiant animati, ${(bytes / 1e6).toFixed(1)} MB`)
if (still.length) console.log(`Senza un'animazione utilizzabile (${still.length}): ${still.join(', ')}`)
if (missing.length) console.log(`Non riconosciuti (${missing.length}): ${missing.join(', ')}`)
if (!only.length) await writeFile(new URL('../data/radiant-gif.js', import.meta.url), `// Generato da tools/radiant-animati.mjs: Radiant animati, nome → file in assets/radiant/.\nwindow.RADIANT_GIF = ${JSON.stringify(done)}\n`)
