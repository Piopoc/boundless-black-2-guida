// Lettura della ROM in comune fra gli strumenti: file, archivi, compressione, testi, immagini. La ROM viene solo letta.
import { readFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'

/* ---------- File e archivi ---------- */

export async function openRom(path) {
    const rom = await readFile(path), u32 = at => rom.readUInt32LE(at)
    const names = u32(0x40)
    const file = parts => {
        let folder = 0xF000
        for (const part of parts.split('/')) {
            const entry = names + (folder & 0xFFF) * 8
            let p = names + u32(entry), id = rom.readUInt16LE(entry + 4), found = null
            while (rom[p] && found === null) {
                const size = rom[p] & 127, isFolder = rom[p] > 127
                const name = rom.toString('latin1', p + 1, p + 1 + size)
                p += 1 + size
                if (isFolder) { if (name === part) found = rom.readUInt16LE(p); p += 2 } else { if (name === part) found = id; id++ }
            }
            if (found === null) throw new Error(`Nella ROM manca ${parts}`)
            folder = found
        }
        return rom.subarray(u32(u32(0x48) + folder * 8), u32(u32(0x48) + folder * 8 + 4))
    }
    return { file, archive: parts => unpackArchive(file(parts)), code: rom.subarray(u32(0x20), u32(0x20) + u32(0x2C)) }
}

function unpackArchive(b) {
    if (b.toString('latin1', 0, 4) !== 'NARC') throw new Error('Archivio non riconosciuto')
    const table = b.readUInt16LE(12), count = b.readUInt32LE(table + 8)
    let data = table + b.readUInt32LE(table + 4)
    data += b.readUInt32LE(data + 4) + 8
    return Array.from({ length: count }, (_, i) => b.subarray(data + b.readUInt32LE(table + 12 + i * 8), data + b.readUInt32LE(table + 16 + i * 8)))
}

// Compressione LZ10 e LZ11 del Nintendo DS.
export function decompress(b) {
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

/* ---------- Testi ---------- */

// Ogni riga è cifrata con una chiave che dipende dalla sua posizione. I nomi brevi usano 9 bit per lettera.
export function readTexts(b) {
    const at = b.readUInt32LE(12)
    return Array.from({ length: b.readUInt16LE(2) }, (_, line) => {
        const from = at + b.readUInt32LE(at + 4 + line * 8), size = b.readUInt16LE(at + 8 + line * 8)
        let key = (0x7C89 + line * 0x2983) & 0xFFFF
        let codes = Array.from({ length: size }, (_, i) => {
            const code = b.readUInt16LE(from + i * 2) ^ key
            key = (key << 3 | key >> 13) & 0xFFFF
            return code
        })
        if (codes[0] === 0xF100) {
            const packed = codes.slice(1)
            codes = []
            for (let i = 0, held = 0, bits = 0; i < packed.length; i++) {
                held |= packed[i] << bits
                for (bits += 16; bits >= 9; bits -= 9, held >>>= 9) codes.push((held & 511) === 511 ? 0xFFFF : held & 511)
            }
        }
        let text = ''
        for (let i = 0; i < codes.length && codes[i] !== 0xFFFF; i++) {
            if (codes[i] === 0xF000) { i += 2 + codes[i + 2]; text += ' ' }        // comando: numero, quantità di argomenti, argomenti
            else text += codes[i] === 0xFFFE ? '\n' : String.fromCharCode(codes[i])
        }
        return text
    })
}
// ⒆⒇ è il simbolo unico con cui il gioco scrive "Pokémon".
export const plain = text => text.replace('Alleva⒆⒇', 'Allevapokémon').replaceAll('⒆⒇', 'Pokémon').replace(/\s+/g, ' ').trim()

/* ---------- Immagini ---------- */

export const nibble = (data, i) => (i & 1 ? data[i >> 1] >> 4 : data[i >> 1] & 15)

// Il ritratto fermo, 96×96, fatto di blocchi di tessere 8×8.
export function readStill(b) {
    const data = b.subarray(0x30), out = new Uint8Array(96 * 96)
    let tile = 0
    for (const [bx, by, w, h] of [[0, 0, 8, 8], [8, 0, 4, 8], [0, 8, 8, 4], [8, 8, 4, 4]]) for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++, tile++) {
        for (let i = 0; i < 64; i++) out[((by + ty) * 8 + (i >> 3)) * 96 + (bx + tx) * 8 + (i & 7)] = nibble(data, tile * 64 + i)
    }
    return out
}

export const readPalette = b => Array.from({ length: 16 }, (_, i) => b.readUInt16LE(40 + i * 2) & 0x7FFF)
// Da 5 a 8 bit per canale, come fa lo schermo del DS.
export const rgb = c => [c & 31, c >> 5 & 31, c >> 10 & 31].map(v => v << 3 | v >> 2)

function pngChunk(type, data) {
    const out = Buffer.alloc(data.length + 12)
    out.writeUInt32BE(data.length)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    let crc = ~0
    for (const byte of out.subarray(4, data.length + 8)) { crc ^= byte; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xEDB88320 : 0) }
    out.writeUInt32BE(~crc >>> 0, data.length + 8)
    return out
}
function png(width, height, depth, kind, stride, data, extra = []) {
    const head = Buffer.alloc(13)
    head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = depth; head[9] = kind
    const lines = Buffer.alloc((stride + 1) * height)
    for (let y = 0; y < height; y++) data.copy(lines, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
    return Buffer.concat([Buffer.from('89504E470D0A1A0A', 'hex'), pngChunk('IHDR', head), ...extra, pngChunk('IDAT', deflateSync(lines, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))])
}

// Sedici colori, il primo trasparente; il bordo vuoto viene tagliato.
export function encodeSprite(pixels, stride, palette) {
    let [left, top, right, bottom] = [stride, pixels.length / stride, 0, 0]
    pixels.forEach((v, i) => { if (v) { const x = i % stride, y = i / stride | 0; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1) } })
    if (right <= left) return null
    const width = right - left, height = bottom - top, line = width + 1 >> 1, data = Buffer.alloc(line * height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * line + (x >> 1)] |= pixels[(top + y) * stride + left + x] << (x & 1 ? 0 : 4)
    return png(width, height, 4, 3, line, data, [pngChunk('PLTE', Buffer.from(palette.flatMap(rgb))), pngChunk('tRNS', Buffer.from([0]))])
}
