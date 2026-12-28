// Disegna dall'alto le zone del gioco, dalla propria copia della ROM. Lo usa estrai-rom.mjs.
// Una zona è una griglia di blocchi da 32×32 caselle; ogni blocco è un modello 3D (BMD0) con sopra gli edifici.
// Qui il modello si proietta dall'alto, senza luci: ogni casella diventa un quadrato di TILE pixel.
const fx = v => v / 4096
const s16 = v => (v & 0x8000 ? v - 0x10000 : v)

/* ---------- Texture ---------- */

// Un dizionario del formato Nintendo: nome → posizione dei suoi dati.
function dictionary(b, at) {
    const count = b[at + 1], entries = at + b.readUInt16LE(at + 6), unit = b.readUInt16LE(entries), names = entries + b.readUInt16LE(entries + 2)
    return Array.from({ length: count }, (_, i) => ({ name: b.toString('latin1', names + i * 16, names + i * 16 + 16).replace(/\0+$/, ''), at: entries + 4 + i * unit }))
}

function section(b, name) {
    for (let i = 0; i < b.readUInt16LE(14); i++) {
        const at = b.readUInt32LE(16 + i * 4)
        if (b.toString('latin1', at, at + 4) === name) return b.subarray(at)
    }
}

export function readTextures(b) {
    const t = b && section(b, 'TEX0')
    if (!t) return null
    const textures = new Map(dictionary(t, t.readUInt16LE(0x0E)).map(({ name, at }) => [name, t.readUInt32LE(at)]))
    const palettes = new Map(dictionary(t, t.readUInt16LE(0x34)).map(({ name, at }) => [name, t.readUInt16LE(at) * 8]))
    return { t, textures, palettes, cache: new Map() }
}

const color = c => [(c & 31) * 255 / 31, (c >> 5 & 31) * 255 / 31, (c >> 10 & 31) * 255 / 31]
const mix = (a, b, x, y) => a.map((v, i) => (v * x + b[i] * y) / (x + y))

// La texture decodificata in RGBA. Le palette possono mancare: allora il materiale resta del suo colore.
function decodeTexture(set, name, paletteName) {
    const key = `${name}/${paletteName}`
    if (set.cache.has(key)) return set.cache.get(key)
    const param = set.textures.get(name)
    if (param === undefined) return null
    const { t } = set
    const w = 8 << (param >> 20 & 7), h = 8 << (param >> 23 & 7), format = param >> 26 & 7, clear = param >> 29 & 1
    const from = t.readUInt32LE(0x14) + (param & 0xFFFF) * 8, plt = t.readUInt32LE(0x38) + (set.palettes.get(paletteName) ?? 0)
    const swatch = i => { const at = plt + i * 2; return at + 2 <= t.length ? color(t.readUInt16LE(at)) : [0, 0, 0] }
    const out = new Uint8ClampedArray(w * h * 4)
    const put = (i, rgb, alpha) => { out.set(rgb, i * 4); out[i * 4 + 3] = alpha }
    if (format === 5) {
        const block = t.readUInt32LE(0x24) + (param & 0xFFFF) * 8, index = t.readUInt32LE(0x28) + (param & 0xFFFF) * 4
        for (let n = 0; n < w * h / 16; n++) {
            const bits = t.readUInt32LE(block + n * 4), info = t.readUInt16LE(index + n * 2), base = (info & 0x3FFF) * 2, mode = info >> 14
            const c = [0, 1, 2, 3].map(i => swatch(base + i))
            if (mode === 1) c[2] = mix(c[0], c[1], 1, 1)
            if (mode === 3) { const [a, b] = c; c[2] = mix(a, b, 5, 3); c[3] = mix(a, b, 3, 5) }
            for (let i = 0; i < 16; i++) {
                const v = bits >>> i * 2 & 3, x = n % (w / 4) * 4 + i % 4, y = Math.floor(n / (w / 4)) * 4 + (i >> 2)
                put(y * w + x, c[v], v === 3 && mode < 2 ? 0 : 255)
            }
        }
    } else for (let i = 0; i < w * h; i++) {
        if (format === 7) { const c = t.readUInt16LE(from + i * 2); put(i, color(c), c >> 15 ? 255 : 0); continue }
        const bits = { 1: 8, 2: 2, 3: 4, 4: 8, 6: 8 }[format], v = t[from + (i * bits >> 3)] >> (i * bits & 7) & (1 << bits) - 1
        if (format === 1) put(i, swatch(v & 31), (v >> 5) * 255 / 7)
        else if (format === 6) put(i, swatch(v & 7), (v >> 3) * 255 / 31)
        else put(i, swatch(v), v === 0 && clear ? 0 : 255)
    }
    const texture = { w, h, data: out }
    set.cache.set(key, texture)
    return texture
}

/* ---------- Modelli ---------- */

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]   // tre assi e lo spostamento
const apply = (m, x, y, z) => [m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11]]
const multiply = (a, b) => [0, 3, 6].flatMap(i => { const [x, y, z] = apply(a, b[i], b[i + 1], b[i + 2]); return [x - a[9], y - a[10], z - a[11]] }).concat(apply(a, b[9], b[10], b[11]))
const scaled = (m, s) => m.map((v, i) => (i < 9 ? v * s : v))

function nodeMatrix(b, at) {
    const flag = b.readUInt16LE(at), first = fx(b.readInt16LE(at + 2)), next = () => { p += 4; return fx(b.readInt32LE(p - 4)) }, small = () => { p += 2; return fx(b.readInt16LE(p - 2)) }
    let p = at + 4, m = [...IDENTITY]
    if (!(flag & 1)) { m[9] = next(); m[10] = next(); m[11] = next() }
    if (flag & 8) {
        // Rotazione attorno a un asse: due soli numeri, gli altri si ricavano.
        const a = small(), c = small(), pivot = flag >> 4 & 15, row = Math.floor(pivot / 3), col = pivot % 3
        const rows = [0, 1, 2].filter(i => i !== row), cols = [0, 1, 2].filter(i => i !== col), r = Array(9).fill(0)
        r[row * 3 + col] = flag & 0x100 ? -1 : 1
        r[rows[0] * 3 + cols[0]] = a; r[rows[0] * 3 + cols[1]] = c
        r[rows[1] * 3 + cols[0]] = flag & 0x200 ? -c : c; r[rows[1] * 3 + cols[1]] = flag & 0x400 ? -a : a
        m.splice(0, 9, ...r)
    } else if (!(flag & 2)) m.splice(0, 9, first, ...Array.from({ length: 8 }, small))
    if (!(flag & 4)) { const s = [next(), next(), next()]; for (let i = 0; i < 9; i++) m[i] *= s[Math.floor(i / 3)] }
    return m
}

const SBC_SIZE = { 0: 1, 2: 3, 3: 2, 4: 2, 5: 2, 7: 2, 8: 2, 10: 9, 11: 1, 12: 3, 13: 3 }

// I triangoli di un modello, già nelle coordinate del blocco: vertici [x, y, z, u, v, rosso, verde, blu].
export function readModel(file) {
    const mdl = section(file, 'MDL0')
    if (!mdl) return []
    const own = readTextures(file), pieces = []
    for (const { at } of dictionary(mdl, 8)) {
        const b = mdl.subarray(mdl.readUInt32LE(at)), mats = b.readUInt32LE(8), shapes = b.readUInt32LE(12), up = fx(b.readInt32LE(0x1C)), down = fx(b.readInt32LE(0x20))
        const nodes = dictionary(b, 0x40).map(n => nodeMatrix(b, 0x40 + b.readUInt32LE(n.at)))
        const materials = dictionary(b, mats + 4).map(m => {
            const p = mats + b.readUInt32LE(m.at), flag = b.readUInt16LE(p + 0x1E), alpha = b.readUInt32LE(p + 12) >> 16 & 31, diffuse = b.readUInt32LE(p + 4)
            let q = p + 0x2C, scale = [1, 1], move = [0, 0]
            if (flag & 1) {
                if (!(flag & 2)) { scale = [fx(b.readInt32LE(q)), fx(b.readInt32LE(q + 4))]; q += 8 }
                if (!(flag & 4)) q += 4
                if (!(flag & 8)) move = [fx(b.readInt32LE(q)), fx(b.readInt32LE(q + 4))]
            }
            return { params: b.readUInt32LE(p + 0x14), alpha: alpha / 31, diffuse: color(diffuse), scale, move, size: [b.readUInt16LE(p + 0x20), b.readUInt16LE(p + 0x22)] }
        })
        for (const [offset, field] of [[0, 'texture'], [2, 'palette']]) for (const entry of dictionary(b, mats + b.readUInt16LE(mats + offset))) {
            const list = mats + b.readUInt16LE(entry.at)
            for (let i = 0; i < b[entry.at + 2]; i++) materials[b[list + i]][field] = entry.name
        }
        const lists = dictionary(b, shapes).map(s => { const p = shapes + b.readUInt32LE(s.at), dl = p + b.readUInt32LE(p + 8); return b.subarray(dl, dl + b.readUInt32LE(p + 12)) })

        const stack = [], sbc = b.readUInt32LE(4)
        let m = IDENTITY, material = materials[0], visible = true
        for (let p = sbc; (b[p] & 31) !== 1 && p < b.length;) {
            const op = b[p] & 31, option = b[p] >> 5
            if (op === 2) visible = b[p + 2] !== 0
            if (op === 3) m = stack[b[p + 1]] ?? IDENTITY
            if (op === 4) material = materials[b[p + 1]]
            if (op === 5 && visible) pieces.push({ own, material, triangles: readShape(lists[b[p + 1]], m, stack) })
            if (op === 11) m = scaled(m, option ? down : up)
            if (op === 6) {
                const [node, , , ...rest] = b.subarray(p + 1, p + 6)
                if (option & 2) m = stack[rest[option & 1]] ?? m
                m = multiply(m, nodes[node])
                if (option & 1) stack[rest[0]] = m
                p += 4 + (option & 1) + (option >> 1 & 1)
            } else if (op === 9) p += 3 + b[p + 2] * 3
            else if (op === 7 || op === 8) p += 2 + (option & 1) + (option >> 1 & 1)
            else { if (!SBC_SIZE[op]) throw new Error(`Comando ${op} sconosciuto nel modello`); p += SBC_SIZE[op] }
        }
    }
    return pieces
}

const ARGS = { 0x10: 1, 0x11: 0, 0x12: 1, 0x13: 1, 0x14: 1, 0x15: 0, 0x16: 16, 0x17: 12, 0x18: 16, 0x19: 12, 0x1A: 9, 0x1B: 3, 0x1C: 3, 0x20: 1, 0x21: 1, 0x22: 1, 0x23: 2, 0x24: 1, 0x25: 1, 0x26: 1, 0x27: 1, 0x28: 1, 0x29: 1, 0x2A: 1, 0x2B: 1, 0x30: 1, 0x31: 1, 0x32: 1, 0x33: 1, 0x34: 32, 0x40: 1, 0x41: 0 }

function readShape(b, matrix, stack) {
    const triangles = []
    let m = matrix, tint = null, uv = [0, 0], at = [0, 0, 0], kind = 0, run = []
    const emit = () => {
        run.push([...apply(m, ...at), ...uv, tint])
        const n = run.length
        if (kind === 0 && n === 3) { triangles.push(run); run = [] }
        if (kind === 1 && n === 4) { triangles.push([run[0], run[1], run[2]], [run[0], run[2], run[3]]); run = [] }
        if (kind === 2 && n >= 3) triangles.push(run.slice(-3))
        if (kind === 3 && n >= 4 && n % 2 === 0) triangles.push([run[n - 4], run[n - 3], run[n - 2]], [run[n - 3], run[n - 1], run[n - 2]])
    }
    const ten = v => fx((v & 512 ? v - 1024 : v) * 64), diff = v => fx(v & 512 ? v - 1024 : v)
    for (let p = 0; p + 4 <= b.length;) {
        const commands = b.subarray(p, p + 4)
        p += 4
        for (const c of commands) {
            if (!c) continue
            const a = p + 4 <= b.length ? b.readUInt32LE(p) : 0
            p += (ARGS[c] ?? 0) * 4
            const low = fx(s16(a & 0xFFFF)), high = fx(s16(a >>> 16))
            if (c === 0x14) m = stack[a & 31] ?? m
            if (c === 0x1B) m = m.map((v, i) => (i < 9 ? v * fx(b.readInt32LE(p - 12 + Math.floor(i / 3) * 4)) : v))
            if (c === 0x20) tint = color(a)
            if (c === 0x22) uv = [s16(a & 0xFFFF) / 16, s16(a >>> 16) / 16]
            if (c === 0x40) { kind = a & 3; run = [] }
            if (c === 0x23) { at = [low, high, fx(b.readInt16LE(p - 4))]; emit() }
            if (c === 0x24) { at = [ten(a & 1023), ten(a >> 10 & 1023), ten(a >> 20 & 1023)]; emit() }
            if (c === 0x25) { at = [low, high, at[2]]; emit() }
            if (c === 0x26) { at = [low, at[1], high]; emit() }
            if (c === 0x27) { at = [at[0], low, high]; emit() }
            if (c === 0x28) { at = [at[0] + diff(a & 1023), at[1] + diff(a >> 10 & 1023), at[2] + diff(a >> 20 & 1023)]; emit() }
        }
    }
    return triangles
}

/* ---------- Disegno ---------- */

export const canvas = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), depth: new Float32Array(width * height).fill(-Infinity) })

const wrap = (v, size, repeat, flip) => {
    v = Math.floor(v)
    if (!repeat) return Math.min(size - 1, Math.max(0, v))
    const turn = Math.floor(v / size)
    v -= turn * size
    return flip && turn & 1 ? size - 1 - v : v
}

// place porta dalle coordinate del modello ai pixel: [x, y, altezza].
export function draw(out, pieces, textures, place) {
    // Prima le parti piene, poi acqua e ombre, che si mescolano a quello che hanno sotto.
    for (const pass of [0, 1]) for (const { material, triangles, own } of pieces) {
        const texture = material.texture && [own, ...textures].filter(Boolean).reduce((found, set) => found ?? decodeTexture(set, material.texture, material.palette), null)
        if (material.texture && !texture) continue
        const { params, scale } = material
        for (const triangle of triangles) {
            const [a, b, c] = triangle.map(([x, y, z, u, v, tint]) => [...place(x, y, z), u * scale[0], v * scale[1], ...(tint ?? (texture ? [255, 255, 255] : material.diffuse))])
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if (Math.abs(area) < 1e-6) continue
            const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(out.width - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
            const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(out.height - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const px = x + .5, py = y + .5
                const wb = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area, wc = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area, wa = 1 - wb - wc
                if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
                const i = y * out.width + x, value = n => a[n] * wa + b[n] * wb + c[n] * wc, height = value(2)
                if (height < out.depth[i]) continue
                let tone = [value(5), value(6), value(7)], alpha = material.alpha || 1
                if (texture) {
                    const tx = wrap(value(3), texture.w, params >> 16 & 1, params >> 18 & 1), ty = wrap(value(4), texture.h, params >> 17 & 1, params >> 19 & 1), t = (ty * texture.w + tx) * 4
                    alpha *= texture.data[t + 3] / 255
                    tone = tone.map((v, n) => v * texture.data[t + n] / 255)
                }
                if (alpha < .06 || alpha > .95 !== (pass === 0)) continue
                for (let n = 0; n < 3; n++) out.data[i * 4 + n] = tone[n] * alpha + out.data[i * 4 + n] * (1 - alpha)
                out.data[i * 4 + 3] = Math.max(out.data[i * 4 + 3], alpha * 255)
                if (pass === 0) out.depth[i] = height
            }
        }
    }
}

/* ---------- Blocchi ed edifici ---------- */

// Un contenitore di file: due lettere, quanti sono, dove iniziano.
export function unpackBox(b) {
    const count = b.readUInt16LE(2)
    return Array.from({ length: count }, (_, i) => b.subarray(b.readUInt32LE(4 + i * 4), b.readUInt32LE(8 + i * 4)))
}

export function mapReader(rom) {
    const lands = rom.archive('a/0/0/8'), matrices = rom.archive('a/0/0/9'), landTextures = rom.archive('a/0/1/4'), areas = rom.file('a/0/1/3')
    const packs = { 1: [rom.archive('a/2/2/5'), rom.archive('a/1/7/4')], 0: [rom.archive('a/2/2/6'), rom.archive('a/1/7/5')] }
    const cache = new Map(), keep = (key, make) => cache.get(key) ?? cache.set(key, make()).get(key)

    function area(id) {
        return keep(`area${id}`, () => {
            const at = id * 10, outside = areas[at + 6], pack = areas.readUInt16LE(at)
            const [models, textures] = packs[outside === 1 ? 1 : 0]
            const files = models[pack] ? unpackBox(models[pack]) : [], half = files.length / 2
            return {
                land: readTextures(landTextures[areas.readUInt16LE(at + 2)]), houses: readTextures(textures[pack]),
                models: new Map(files.slice(0, half).map((info, i) => [info.readUInt16LE(0), files[half + i]])), cache: new Map(),
            }
        })
    }

    // La griglia: quale blocco sta in ogni posto e, dove serve, a quale zona appartiene.
    function matrix(id) {
        const b = matrices[id], width = b.readUInt16LE(4), height = b.readUInt16LE(6), count = width * height
        const cells = from => Array.from({ length: count }, (_, i) => b.readUInt32LE(from + i * 4)).map(v => (v === 0xFFFFFFFF ? null : v))
        return { width, height, lands: cells(8), zones: b.readUInt32LE(0) ? cells(8 + count * 4) : null }
    }

    function drawBlock(out, land, areaId, left, top, tile) {
        const file = lands[land], parts = unpackBox(file), kind = file.toString('latin1', 0, 2), set = area(areaId), unit = tile / 16
        const place = (x, y, z) => [left + (x + 256) * unit, top + (z + 256) * unit, y]
        draw(out, keep(`land${land}`, () => readModel(parts[0])), [set.land, set.houses], place)
        const list = parts.at(-1)
        for (let i = 0; i < (list.length >= 4 ? list.readUInt32LE(0) : 0); i++) {
            const at = 4 + i * 16
            if (at + 16 > list.length) break
            const [x, y, z] = [0, 4, 8].map(o => fx(list.readInt32LE(at + o))), angle = list.readUInt16LE(at + 12) / 65536 * 2 * Math.PI, id = list.readUInt16BE(at + 14), model = set.models.get(id)
            if (!model) continue
            if (!set.cache.has(id)) set.cache.set(id, readModel(model))
            const cos = Math.cos(angle), sin = Math.sin(angle)
            draw(out, set.cache.get(id), [set.houses, set.land], (px, py, pz) => place(x + px * cos + pz * sin, y + py, z - px * sin + pz * cos))
        }
        return kind
    }
    return { matrix, drawBlock }
}
