// Ricostruisce i Radiant animati dalla propria copia della DEFINITIVE e li scrive in assets/radiant/, con l'elenco in data/radiant-gif.js.
// Uso: node tools/radiant-animati.mjs <rom.nds> [chiave…]   (la ROM viene solo letta; con le chiavi è una prova e l'elenco non cambia)
// Uno sprite animato della quinta generazione è un foglio di pezzi (NCGR) composti in celle (NCER), mosse da NANR e NMAR
// secondo la disposizione di NMCR. I Pokémon più recenti usano invece un formato della hackrom (B2ST): fotogrammi interi. Pokémon e colori si riconoscono confrontando il disegno con le immagini di data/radiant.js.
import { mkdir, open, readFile, writeFile } from 'node:fs/promises'
import { inflateRawSync, inflateSync } from 'node:zlib'

const [romPath, ...only] = process.argv.slice(2)
if (!romPath) throw new Error('Indica il file .nds: node tools/radiant-animati.mjs <rom.nds>')
const SPRITES = ['a', '0', '0', '4']
const TICKS = 3                 // un fotogramma ogni 3 sessantesimi: 5 centesimi esatti, l'unità di tempo delle GIF
const MAX_TICKS = 600

/* ---------- ROM e archivi ---------- */

async function readRomFile(path, parts) {
    const rom = await open(path)
    const at = async (offset, length) => (await rom.read(Buffer.alloc(length), 0, length, offset)).buffer
    try {
        const header = await at(0, 0x50)
        const names = await at(header.readUInt32LE(0x40), header.readUInt32LE(0x44))
        let folder = 0xF000
        for (const part of parts) {
            const entry = (folder & 0xFFF) * 8
            let p = names.readUInt32LE(entry), id = names.readUInt16LE(entry + 4), found = null
            while (names[p] && found === null) {
                const size = names[p] & 127, isFolder = names[p] > 127
                const name = names.toString('latin1', p + 1, p + 1 + size)
                p += 1 + size
                if (isFolder) { if (name === part) found = names.readUInt16LE(p); p += 2 } else { if (name === part) found = id; id++ }
            }
            if (found === null) throw new Error(`Nella ROM manca ${parts.join('/')}`)
            folder = found
        }
        const range = await at(header.readUInt32LE(0x48) + folder * 8, 8)
        return at(range.readUInt32LE(0), range.readUInt32LE(4) - range.readUInt32LE(0))
    } finally { await rom.close() }
}

function unpackArchive(b) {
    if (b.toString('latin1', 0, 4) !== 'NARC') throw new Error('Archivio degli sprite non riconosciuto')
    const table = b.readUInt16LE(12), count = b.readUInt32LE(table + 8)
    let data = table + b.readUInt32LE(table + 4)
    data += b.readUInt32LE(data + 4) + 8
    return Array.from({ length: count }, (_, i) => b.subarray(data + b.readUInt32LE(table + 12 + i * 8), data + b.readUInt32LE(table + 16 + i * 8)))
}

// Compressione LZ10 e LZ11 del Nintendo DS.
function decompress(b) {
    const kind = b[0]
    if (kind !== 0x10 && kind !== 0x11) return b
    let length = b.readUIntLE(1, 3), p = 4
    if (!length) { length = b.readUInt32LE(4); p = 8 }
    const out = Buffer.alloc(length)
    let o = 0
    while (o < length) {
        const flags = b[p++]
        for (let bit = 7; bit >= 0 && o < length; bit--) {
            if (!(flags >> bit & 1)) { out[o++] = b[p++]; continue }
            let size, back
            const high = b[p] >> 4
            if (kind === 0x10) { size = high + 3; back = b.readUInt16BE(p) & 0xFFF; p += 2 }
            else if (high === 0) { const v = b.readUIntBE(p, 3); size = (v >> 12) + 0x11; back = v & 0xFFF; p += 3 }
            else if (high === 1) { const v = b.readUInt32BE(p); size = (v >>> 12 & 0xFFFF) + 0x111; back = v & 0xFFF; p += 4 }
            else { size = high + 1; back = b.readUInt16BE(p) & 0xFFF; p += 2 }
            for (; size > 0 && o < length; size--, o++) out[o] = out[o - back - 1]
        }
    }
    return out
}

/* ---------- Formati grafici del DS ---------- */

// Il nome del formato si legge anche nei file compressi: sono i primi quattro byte dopo l'intestazione.
const magic = b => b.toString('latin1', ...(b[0] === 0x10 || b[0] === 0x11 ? [5, 9] : [0, 4]))
const nibble = (data, i) => (i & 1 ? data[i >> 1] >> 4 : data[i >> 1] & 15)

// Il ritratto fermo, 96×96, fatto di blocchi di tessere 8×8.
function readStill(b) {
    const data = b.subarray(0x30), out = new Uint8Array(96 * 96)
    let tile = 0
    for (const [bx, by, w, h] of [[0, 0, 8, 8], [8, 0, 4, 8], [0, 8, 8, 4], [8, 8, 4, 4]]) for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++, tile++) {
        for (let i = 0; i < 64; i++) out[((by + ty) * 8 + (i >> 3)) * 96 + (bx + tx) * 8 + (i & 7)] = nibble(data, tile * 64 + i)
    }
    return out
}

const readPalette = b => Array.from({ length: 16 }, (_, i) => b.readUInt16LE(40 + i * 2) & 0x7FFF)

const SIZES = [[[8, 8], [16, 16], [32, 32], [64, 64]], [[16, 8], [32, 8], [32, 16], [64, 32]], [[8, 16], [8, 32], [16, 32], [32, 64]]]

function readCells(b, sheet) {
    const count = b.readUInt16LE(0x18), step = b.readUInt16LE(0x1A) & 1 ? 16 : 8, start = 0x18 + b.readUInt32LE(0x1C)
    return Array.from({ length: count }, (_, c) => {
        const pieces = [], first = start + count * step + b.readUInt32LE(start + c * step + 4)
        for (let i = 0; i < b.readUInt16LE(start + c * step); i++) {
            const [a0, a1, a2] = [0, 2, 4].map(o => b.readUInt16LE(first + i * 6 + o))
            const affine = a0 >> 8 & 1
            if (!affine && a0 >> 9 & 1) continue   // pezzo spento
            const [w, h] = SIZES[a0 >> 14][a1 >> 14]
            const double = affine && a0 >> 9 & 1
            const x = (a1 & 511) - (a1 & 256 ? 512 : 0) + (double ? w / 2 : 0), y = (a0 & 255) - (a0 & 128 ? 256 : 0) + (double ? h / 2 : 0)
            pieces.push({ x, y, w, h, tile: a2 & 1023, flipX: !affine && a1 >> 12 & 1, flipY: !affine && a1 >> 13 & 1 })
        }
        const left = Math.min(...pieces.map(p => p.x)), top = Math.min(...pieces.map(p => p.y))
        const width = Math.max(...pieces.map(p => p.x + p.w)) - left, height = Math.max(...pieces.map(p => p.y + p.h)) - top
        if (!pieces.length) return null
        const pixels = new Uint8Array(width * height)
        // Il primo pezzo sta davanti: si disegna dall'ultimo.
        for (const p of pieces.reverse()) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
            const sx = (p.tile & 31) * 8 + (p.flipX ? p.w - 1 - x : x), sy = (p.tile >> 5) * 8 + (p.flipY ? p.h - 1 - y : y)
            const color = sy < 128 && sx < 256 ? nibble(sheet, sy * 256 + sx) : 0
            if (color) pixels[(p.y - top + y) * width + p.x - left + x] = color
        }
        return { left, top, width, height, pixels }
    })
}

function readAnimations(b) {
    const count = b.readUInt16LE(0x18), [anims, frames, data] = [0x1C, 0x20, 0x24].map(o => 0x18 + b.readUInt32LE(o))
    return Array.from({ length: count }, (_, i) => {
        const at = anims + i * 16, kind = b.readUInt16LE(at + 4), mode = b.readUInt32LE(at + 8), first = frames + b.readUInt32LE(at + 12)
        const list = Array.from({ length: b.readUInt16LE(at) }, (_, f) => {
            const p = data + b.readUInt32LE(first + f * 8), frame = { ticks: b.readUInt16LE(first + f * 8 + 4), index: b.readUInt16LE(p), angle: 0, sx: 1, sy: 1, x: 0, y: 0 }
            if (kind === 1) Object.assign(frame, { angle: b.readUInt16LE(p + 2) / 65536 * 2 * Math.PI, sx: b.readInt32LE(p + 4) / 4096, sy: b.readInt32LE(p + 8) / 4096, x: b.readInt16LE(p + 12), y: b.readInt16LE(p + 14) })
            if (kind === 2) Object.assign(frame, { x: b.readInt16LE(p + 4), y: b.readInt16LE(p + 6) })
            return frame
        })
        return { list, loopFrom: b.readUInt16LE(at + 2), loops: mode === 2 || mode === 4, total: list.reduce((sum, f) => sum + f.ticks, 0) }
    })
}

function frameAt({ list, loopFrom, loops, total }, tick) {
    if (tick >= total) {
        if (!loops || !total) return list.at(-1)
        const intro = list.slice(0, loopFrom).reduce((sum, f) => sum + f.ticks, 0)
        tick = intro + (tick - intro) % (total - intro || 1)
    }
    for (const frame of list) { if (tick < frame.ticks) return frame; tick -= frame.ticks }
    return list.at(-1)
}

function readGroups(b) {
    const start = 0x18 + b.readUInt32LE(0x1C), nodes = 0x18 + b.readUInt32LE(0x20)
    return Array.from({ length: b.readUInt16LE(0x18) }, (_, i) => Array.from({ length: b.readUInt16LE(start + i * 8) }, (_, n) => {
        const p = nodes + b.readUInt32LE(start + i * 8 + 4) + n * 8
        return { animation: b.readUInt16LE(p), x: b.readInt16LE(p + 2), y: b.readInt16LE(p + 4), visible: b.readUInt16LE(p + 6) >> 5 & 1 }
    }))
}

/* ---------- Animazione ---------- */

const SIZE = 256, ORIGIN = [128, 176]

function drawCell(canvas, cell, frame, x0, y0) {
    if (!cell || !frame.sx || !frame.sy) return
    const cos = Math.cos(frame.angle), sin = Math.sin(frame.angle)
    const place = (x, y) => [x * frame.sx * cos - y * frame.sy * sin, x * frame.sx * sin + y * frame.sy * cos]
    const corners = [[0, 0], [cell.width, 0], [0, cell.height], [cell.width, cell.height]].map(([x, y]) => place(cell.left + x, cell.top + y))
    const [xs, ys] = [0, 1].map(i => corners.map(c => c[i]))
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
        const dx = x + .5, dy = y + .5
        const cx = Math.floor((dx * cos + dy * sin) / frame.sx - cell.left), cy = Math.floor((-dx * sin + dy * cos) / frame.sy - cell.top)
        const px = x + x0, py = y + y0
        if (cx < 0 || cy < 0 || cx >= cell.width || cy >= cell.height || px < 0 || py < 0 || px >= SIZE || py >= SIZE) continue
        const color = cell.pixels[cy * cell.width + cx]
        if (color) canvas[py * SIZE + px] = color
    }
}

// B2ST: elenco di fotogrammi compressi (LZ11; dalla versione 6 deflate, che copia le parti ferme dal foglio dello sprite) e sequenza di coppie fotogramma-durata.
const isStream = b => b?.length > 100 && b.toString('latin1', 64, 68) === 'B2ST'

function animateStream(file, sheet, limit) {
    const width = file.readUInt16LE(4), height = file.readUInt16LE(6), b = file.subarray(64)
    const version = b.readUInt16LE(4), steps = b.readUInt32LE(24), sequence = b.readUInt32LE(32)
    const rows = Array.from({ length: height }, (_, y) => sheet.subarray(y * 128, y * 128 + width / 2))
    const dictionary = Buffer.concat(rows)
    const cache = new Map()
    const picture = n => {
        if (cache.has(n)) return cache.get(n)
        const packed = b.subarray(b.readUInt32LE(36 + n * 4), b.readUInt32LE(40 + n * 4))
        const data = version >= 6 ? inflateRawSync(packed, { dictionary }) : decompress(packed)
        const pixels = new Uint8Array(SIZE * SIZE)
        for (let i = 0; i < data.length * 2; i++) pixels[(i / width | 0) * SIZE + i % width] = nibble(data, i)
        cache.set(n, pixels)
        return pixels
    }
    // In tre sprite il foglio è stato ridisegnato dopo aver compresso l'animazione, che esce a pezzi: resta un solo fotogramma.
    if (version >= 6) {
        const first = picture(0)
        let changed = 0, solid = 0
        for (let i = 0; i < width * height; i++) {
            const base = nibble(dictionary, i)
            if (base) solid++
            if (base !== first[(i / width | 0) * SIZE + i % width]) changed++
        }
        if (changed > solid * .2) return [{ pixels: first, delay: 100 }]
    }
    const frames = []
    for (let i = 0, tick = 0; i < steps && tick < limit; i++) {
        const n = b.readUInt16LE(sequence + i * 4), ticks = b.readUInt16LE(sequence + i * 4 + 2)
        const pixels = picture(n), last = frames.at(-1)
        // La fine di ogni fotogramma si arrotonda al centesimo, così gli errori non si accumulano.
        const delay = Math.round((tick + ticks) / 60 * 100) - Math.round(tick / 60 * 100)
        if (last?.pixels === pixels) last.delay += delay
        else frames.push({ pixels, delay })
        tick += ticks
    }
    return frames
}

function animate(files, limit = MAX_TICKS) {
    const sheet = decompress(files[2]).subarray(0x30)
    if (isStream(files[8])) return animateStream(files[8], sheet, limit)
    const cells = readCells(decompress(files[4]), sheet), parts = readAnimations(decompress(files[5]))
    const groups = readGroups(decompress(files[6])), [main] = readAnimations(decompress(files[7]))
    const length = Math.min(main.total, limit)
    const frames = []
    for (let tick = 0; tick < length; tick += TICKS) {
        let elapsed = 0, frame = main.list[0]
        for (const f of main.list) { frame = f; if (tick < elapsed + f.ticks) break; elapsed += f.ticks }
        const canvas = new Uint8Array(SIZE * SIZE)
        // Anche tra i pezzi mobili il primo sta davanti.
        for (const node of groups[frame.index].toReversed()) {
            const part = parts[node.animation]
            if (!node.visible || !part?.list.length) continue
            const f = frameAt(part, tick - elapsed)
            drawCell(canvas, cells[f.index], f, ORIGIN[0] + frame.x + node.x + f.x, ORIGIN[1] + frame.y + node.y + f.y)
        }
        const last = frames.at(-1)
        if (last && Buffer.compare(last.pixels, canvas) === 0) last.delay += TICKS / 60 * 100
        else frames.push({ pixels: canvas, delay: TICKS / 60 * 100 })
    }
    return frames
}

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
    // Da 5 a 8 bit per canale, come fa lo schermo del DS.
    const colors = palette.flatMap(c => [c & 31, c >> 5 & 31, c >> 10 & 31].map(v => v << 3 | v >> 2))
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

const files = unpackArchive(await readRomFile(romPath, SPRITES))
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
