// Gli sprite animati della quinta generazione, di Pokémon e allenatori: pezzi (NCGR), celle (NCER), movimenti (NANR, NMAR) e disposizione (NMCR).
import { inflateRawSync } from 'node:zlib'
import { decompress, nibble } from './rom.mjs'

const TICKS = 3                 // un fotogramma ogni 3 sessantesimi: 5 centesimi esatti, l'unità di tempo delle GIF
const MAX_TICKS = 600

/* ---------- Formati grafici del DS ---------- */

// Il nome del formato si legge anche nei file compressi: sono i primi quattro byte dopo l'intestazione.
export const magic = b => b.toString('latin1', ...(b[0] === 0x10 || b[0] === 0x11 ? [5, 9] : [0, 4]))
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

export const SIZE = 256
const ORIGIN = [128, 176]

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

export function animate(files, limit = MAX_TICKS) {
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
