// Un processo di estrai-rom.mjs: disegna le mappe che riceve, le ritaglia e le salva in WebP.
import { spawn } from 'node:child_process'
import { parentPort, workerData } from 'node:worker_threads'
import { canvas, mapReader } from './mappe.mjs'
import { openRom } from './rom.mjs'

const { romPath, folder, tile } = workerData
const maps = mapReader(await openRom(romPath))

const MARGIN = 3    // tessere di cornice lasciate attorno alla parte che interessa
const DULL = 7      // una fila con così pochi colori diversi è solo cornice: alberi, mare, vuoto

// Molte mappe di Johto sono circondate da decine di file di alberi identici: si tolgono dal bordo verso l'interno.
function frame({ width, data }, [left, top, right, bottom]) {
    // Gli alberi non sono allineati alle tessere: si confronta il colore medio, non il disegno esatto.
    const looks = new Map()
    const look = (x, y) => {
        const key = y * width + x
        if (looks.has(key)) return looks.get(key)
        const sum = [0, 0, 0]
        for (let i = 0; i < tile * tile; i++) for (let c = 0; c < 3; c++) sum[c] += data[((y * tile + Math.floor(i / tile)) * width + x * tile + i % tile) * 4 + c]
        const color = sum.map(v => Math.floor(v / (tile * tile) / 16)).join()
        looks.set(key, color)
        return color
    }
    const dullRow = (y, l, r) => { const seen = new Set(); for (let x = l; x < r; x++) seen.add(look(x, y)); return seen.size <= DULL }
    const dullColumn = (x, t, b) => { const seen = new Set(); for (let y = t; y < b; y++) seen.add(look(x, y)); return seen.size <= DULL }
    let [l, t, r, b] = [left, top, right, bottom], before
    do {
        before = [l, t, r, b].join()
        while (b - t > 16 && dullRow(t, l, r)) t++
        while (b - t > 16 && dullRow(b - 1, l, r)) b--
        while (r - l > 16 && dullColumn(l, t, b)) l++
        while (r - l > 16 && dullColumn(r - 1, t, b)) r--
    } while (before !== [l, t, r, b].join())
    return [Math.max(left, l - MARGIN), Math.max(top, t - MARGIN), Math.min(right, r + MARGIN), Math.min(bottom, b + MARGIN)]
}

// Attorno alle stanze il blocco è quasi tutto trasparente o nero: si tiene solo ciò che si vede, più i punti da segnare.
function bounds({ width, height, data }, points) {
    let [l, t, r, b] = [width, height, 0, 0]
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        if (data[i + 3] < 128 || data[i] + data[i + 1] + data[i + 2] < 24) continue
        l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1)
    }
    if (r <= l) return [0, 0, 0, 0]
    ;[l, t, r, b] = frame({ width, data }, [Math.floor(l / tile), Math.floor(t / tile), Math.ceil(r / tile), Math.ceil(b / tile)])
    for (const [x, y] of points) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1) }
    return [l, t, r, b]
}

const webp = (file, width, height, pixels) => new Promise((done, fail) => {
    const magick = spawn('magick', ['-size', `${width}x${height}`, '-depth', '8', 'rgba:-', '-quality', '72', '-define', 'webp:method=5', file], { stdio: ['pipe', 'ignore', 'inherit'] })
    magick.on('error', fail).on('close', code => (code ? fail(new Error(`magick: ${file}`)) : done()))
    magick.stdin.end(pixels)
})

parentPort.on('message', async ({ id, area, cells, box: [left, top, right, bottom], points }) => {
    const out = canvas((right - left) * tile, (bottom - top) * tile)
    for (const { land, x, y } of cells) maps.drawBlock(out, land, area, (x * 32 - left) * tile, (y * 32 - top) * tile, tile)
    const [x0, y0, x1, y1] = bounds(out, points)
    if (x1 <= x0) return parentPort.postMessage({ id })
    const width = (x1 - x0) * tile, height = (y1 - y0) * tile, cut = Buffer.alloc(width * height * 4), all = Buffer.from(out.data.buffer)
    for (let y = 0; y < height; y++) { const from = ((y0 * tile + y) * out.width + x0 * tile) * 4; all.copy(cut, y * width * 4, from, from + width * 4) }
    await webp(`${folder}/${id}.webp`, width, height, cut)
    parentPort.postMessage({ id, origin: [left + x0, top + y0], size: [x1 - x0, y1 - y0] })
})
