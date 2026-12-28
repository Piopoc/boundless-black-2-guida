// Rigenera data/gioco.js, data/immagini-rom.js e assets/mappe/ dalla propria copia della ROM.
// Uso: node tools/estrai-rom.mjs <rom.nds>     Serve ImageMagick per le mappe.
// Va rilanciato dopo aggiorna-dati.mjs: allenatori e zone sono abbinati a quelli della guida.
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { SIZE, animate } from './animazioni.mjs'
import { mapReader } from './mappe.mjs'
import { decompress, encodeSprite, nibble, openRom, plain, readPalette, readTexts } from './rom.mjs'

const [romPath] = process.argv.slice(2)
if (!romPath) { console.error('Uso: node tools/estrai-rom.mjs <rom.nds>'); process.exit(1) }
const ROOT = new URL('../', import.meta.url)
const TILE = 8                 // pixel per casella nelle mappe
const warnings = []

const rom = await openRom(romPath)
const texts = rom.archive('a/0/0/2').map(b => { try { return readTexts(b).map(plain) } catch { return [] } })
const [ITEM_TEXT, ITEM_NAME, PLACE_NAME, ABILITY_NAME, ABILITY_TEXT, MOVE_TEXT, MOVE_NAME] = [63, 64, 109, 374, 375, 402, 403].map(i => texts[i])
const { strumenti: ENGLISH_ITEMS, luoghi: ENGLISH_PLACES } = JSON.parse(await readFile(new URL('nomi-inglesi.json', import.meta.url), 'utf8'))
const site = {}
for (const name of ['boundless', 'guide']) new Function('window', await readFile(new URL(`data/${name}.js`, ROOT), 'utf8'))(site)
const { BOUNDLESS: DEX, GUIDE } = site
const u16 = (b, at) => b.readUInt16LE(at)

/* ---------- Mosse e abilità ---------- */

const STATS = [, 'Attacco', 'Difesa', 'Att. Speciale', 'Dif. Speciale', 'Velocità', 'precisione', 'elusione', 'tutte le statistiche']
const STATUS = { 1: 'paralizzare', 2: 'addormentare', 3: 'congelare', 4: 'scottare', 5: 'avvelenare', 6: 'confondere' }
const TARGETS = { 4: 'Colpisce tutti intorno, alleati compresi', 5: 'Colpisce tutti gli avversari vicini', 9: 'Bersaglio a caso', 6: 'Vale per tutta la squadra', 12: 'Vale per tutta la squadra' }
const FLAGS = [[0, 'Contatto'], [1, 'Un turno di carica'], [2, 'Poi un turno di pausa'], [7, 'Pugno'], [8, 'Suono']]

function moveEffects(b) {
    const s8 = at => b.readInt8(at), damaging = b[2] > 0, out = []
    if (s8(6)) out.push(`Priorità ${s8(6) > 0 ? '+' : '−'}${Math.abs(s8(6))}`)
    const [least, most] = [b[7] & 15, b[7] >> 4]
    if (most > 1) out.push(least === most ? `Colpisce ${most} volte` : `Colpisce da ${least} a ${most} volte`)
    if (damaging && STATUS[u16(b, 8)] && b[10]) out.push(`${b[10]}% di ${STATUS[u16(b, 8)]}`)
    if (damaging && b[15]) out.push(`${b[15]}% di far tentennare`)
    if (b[14]) out.push(b[14] >= 6 ? 'Sempre brutto colpo' : 'Brutto colpo più probabile')
    for (const i of [0, 1, 2]) if (b[21 + i]) {
        const change = s8(24 + i), chance = b[27 + i], own = b[1] === 7 || b[20] === 7
        out.push(`${damaging && chance && chance < 100 ? `${chance}%: ` : ''}${STATS[b[21 + i]]} ${change > 0 ? '+' : '−'}${Math.abs(change)}${own ? ' a chi la usa' : ''}`)
    }
    if (s8(18)) out.push(s8(18) > 0 ? `Recupera il ${s8(18)}% del danno` : `Contraccolpo: ${-s8(18)}% del danno`)
    if (s8(19)) out.push(s8(19) > 0 ? `Cura il ${s8(19)}% dei PS` : `Costa il ${-s8(19)}% dei PS`)
    if (TARGETS[b[20]] && (damaging || b[20] === 6 || b[20] === 12)) out.push(TARGETS[b[20]])
    const flags = b.readUInt32LE(32)
    for (const [bit, label] of FLAGS) if (flags >> bit & 1) out.push(label)
    if (damaging && !(flags >> 3 & 1)) out.push('Ignora Protezione')
    return out
}
const moveData = rom.archive('a/0/2/1')
const moves = Object.fromEntries(Object.keys(DEX.moves).map(id => [id, [MOVE_NAME[id], MOVE_TEXT[id], moveEffects(moveData[id])]]))
const abilities = Object.fromEntries(Object.keys(DEX.abilities).map(id => [id, [ABILITY_NAME[id], ABILITY_TEXT[id]]]))

/* ---------- Strumenti e icone ---------- */

const itemData = rom.archive('a/0/2/4'), iconFiles = rom.archive('a/0/2/5'), code = rom.code
const priceOf = id => u16(itemData[id], 0) * 10
const realItem = id => id > 0 && ITEM_NAME[id] && ITEM_NAME[id] !== '???'

// Le icone originali seguono una tabella nel codice; quelle nuove sono in coda, saltando gli strumenti che non ne hanno una.
const ICON_TABLE = 576848, NO_ICON = 0xB19AC, NEW_ICONS = 0x401
const withoutIcon = new Set(Array.from({ length: 211 }, (_, i) => u16(code, NO_ICON + i * 2)))
function iconFile(id) {
    if (id === 534 || id === 535) return NEW_ICONS + (id - 534) * 2
    if (id < 639) return u16(code, ICON_TABLE + id * 4)
    if (withoutIcon.has(id)) return null
    return NEW_ICONS + (id - 637 - [...withoutIcon].filter(n => n < id).length) * 2
}
function iconPng(id) {
    const file = iconFile(id)
    if (file === null) return null
    const paletteFile = id < 639 && id !== 534 && id !== 535 ? u16(code, ICON_TABLE + id * 4 + 2) : file + 1
    const tiles = decompress(iconFiles[file]).subarray(0x30), pixels = new Uint8Array(32 * 32)
    for (let i = 0; i < 1024; i++) pixels[((i >> 8) * 8 + (i >> 3 & 7)) * 32 + (i >> 6 & 3) * 8 + (i & 7)] = nibble(tiles, i)
    return encodeSprite(pixels, 32, readPalette(decompress(iconFiles[paletteFile])))
}

/* ---------- Allenatori ---------- */

const trainerData = rom.archive('a/0/9/1'), trainerTeams = rom.archive('a/0/9/2'), portraits = rom.archive('a/0/7/1'), smallFaces = rom.archive('a/2/9/1')
function romTeam(id) {
    const [kind, , , count] = trainerData[id], b = trainerTeams[id], size = 8 + (kind & 2 ? 2 : 0) + (kind & 1 ? 8 : 0)
    return b.length < count * size ? null : Array.from({ length: count }, (_, i) => `${u16(b, i * size + 4)}@${b[i * size + 2]}`).join()
}
const romTrainers = Map.groupBy(trainerData.keys().filter(id => id && trainerData[id][3]), romTeam)
// La hackrom ha più di 256 classi: il bit in più sta nel byte 16.
const classOf = id => trainerData[id][1] | (trainerData[id][16] & 2) << 7, className = id => texts[383][classOf(id)], trainerName = id => texts[382][id]
// Figure e classi hanno numeri diversi, ma il volto piccolo di una classe usa la stessa tavolozza della sua figura.
const paletteKey = file => decompress(file).toString('latin1', 42, 72)
const figuresByPalette = Map.groupBy(Array.from({ length: Math.floor(portraits.length / 8) }, (_, i) => i), i => paletteKey(portraits[i * 8 + 7]))
// Con la stessa tavolozza ci sono coppie e uniformi: queste sono scelte guardando i disegni.
const SAME_COLORS = { 187: 149, 188: 150, 405: 218, 422: 238, 423: 224, 425: 207, 426: 208, 444: 225 }
function figureOf(id) {
    const options = figuresByPalette.get(paletteKey(smallFaces[id * 2 + 1])) ?? []
    return SAME_COLORS[id] ?? options.toSorted((a, b) => Math.abs(a - id) - Math.abs(b - id))[0] ?? null
}

// La stessa squadra può averla più di un allenatore: allora decide il nome.
const trainers = GUIDE.trainers.map(t => {
    const [{ t: team }] = t.teams
    const same = [0, 1, 2].flatMap(v => romTrainers.get(team.map(slot => slot[v] ?? slot[0]).map(p => `${p[0].split('-')[0]}@${p[1]}`).join()) ?? [])
    const id = same.find(id => trainerName(id) === t.n) ?? same[0]
    if (id === undefined) { warnings.push(`allenatore senza riscontro: ${t.c} ${t.n}`); return null }
    const b = trainerData[id], items = [4, 6, 8, 10].map(at => u16(b, at)).filter(realItem)
    // A parità di squadra i ritratti devono coincidere, altrimenti non se ne mostra nessuno.
    const face = new Set(same.map(classOf)).size === 1 || trainerName(id) === t.n ? figureOf(classOf(id)) : null
    return [face, className(id), trainerName(id), items, u16(b, 18) || 0]
})

// Il ritratto fermo è 80×80, a blocchi di tessere; se la ROM lo lascia vuoto si usa il primo fotogramma dell'animazione.
const PORTRAIT = [[0, 0, 8, 8], [8, 0, 2, 8], [0, 8, 4, 2], [4, 8, 4, 2], [8, 8, 2, 2]]
function portraitPng(face) {
    const files = portraits.slice(face * 8, face * 8 + 8), palette = readPalette(decompress(files[7])), tiles = decompress(files[0]).subarray(0x30), pixels = new Uint8Array(80 * 80)
    if (!tiles.some(Boolean)) return encodeSprite(animate([, , files[1], , ...files.slice(2, 6)], 1)[0].pixels, SIZE, palette)
    let tile = 0
    for (const [bx, by, w, h] of PORTRAIT) for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++, tile++) {
        for (let i = 0; i < 64; i++) pixels[((by + ty) * 8 + (i >> 3)) * 80 + (bx + tx) * 8 + (i & 7)] = nibble(tiles, tile * 64 + i)
    }
    return encodeSprite(pixels, 80, palette)
}

/* ---------- Zone ed entità ---------- */

const headers = rom.archive('a/0/1/2')[0], entities = rom.archive('a/1/2/6'), scripts = rom.archive('a/0/5/6'), maps = mapReader(rom), areas = rom.file('a/0/1/3')
const header = id => ({ area: u16(headers, id * 48 + 2), matrix: u16(headers, id * 48 + 4), script: u16(headers, id * 48 + 6), wild: u16(headers, id * 48 + 20) & 0x1FFF, name: PLACE_NAME[u16(headers, id * 48 + 26) & 0x1FF] })
const ZONES = Array.from({ length: headers.length / 48 }, (_, id) => ({ id, ...header(id), ...readEntities(entities[u16(headers, id * 48 + 22)]) }))

function readEntities(b) {
    if (b.length < 8) return { props: [], people: [], doors: [] }
    const list = (from, count, size, read) => Array.from({ length: count }, (_, i) => read(from + i * size))
    const people = 8 + b[4] * 20, doors = people + b[5] * 36
    return {
        props: list(8, b[4], 20, at => ({ script: u16(b, at), x: b.readInt32LE(at + 8), y: b.readInt32LE(at + 12) })),
        people: list(people, b[5], 36, at => ({ model: u16(b, at + 2), flag: u16(b, at + 8), script: u16(b, at + 10), x: u16(b, at + 28), y: u16(b, at + 30) })),
        doors: list(doors, b[6], 20, at => ({ to: u16(b, at), x: u16(b, at + 8) >> 4, y: u16(b, at + 12) >> 4 })),
    }
}

function scriptStarts(b) {
    const starts = []
    for (let at = 0; at + 4 < b.length && u16(b, at) !== 0xFD13 && at < Math.min(...starts, Infinity); at += 4) starts.push(at + 4 + b.readUInt32LE(at))
    return starts
}

// Uno script che regala qualcosa mette strumento, quantità e segnale in tre variabili e poi chiama quello comune.
const setsVariable = (b, at, variable) => (u16(b, at) === 0x28 || u16(b, at) === 0x2A) && u16(b, at + 2) === variable
function gift(b, from, to, first = 0x8000) {
    for (let at = from; at + 12 <= to; at++) {
        if (!setsVariable(b, at, first) || !setsVariable(b, at + 6, first + 1)) continue
        return { item: u16(b, at + 4), count: u16(b, at + 10), flag: at + 18 <= b.length && setsVariable(b, at + 12, first + 2) ? u16(b, at + 16) : null }
    }
    return null
}

const GROUND = 1240, HIDDEN = 1241, BALL = new Set([110, 210, 216]), HIDDEN_CALL = Buffer.from('1c00fb0a', 'hex')
const starts = scripts.map((b, i) => scriptStarts(b))
const nextStart = (list, start, b) => Math.min(...list.filter(s => s > start), b.length)

function lootOf(zone) {
    const found = [], own = scripts[zone.script], begin = starts[zone.script]
    const add = (loot, hidden, { x, y }, flag) => loot && realItem(loot.item) && found.push({ ...loot, hidden, x, y, flag: flag || null })
    for (const person of zone.people) {
        const n = person.script - 7000
        if (n >= 0 && n < starts[GROUND].length) add(gift(scripts[GROUND], starts[GROUND][n], scripts[GROUND].length, 0x800C), false, person, person.flag)
        // A Johto gli strumenti a terra hanno uno script della zona, che comincia proprio con la raccolta.
        else if (BALL.has(person.model) && person.script > 0 && person.script <= begin.length) {
            const at = begin[person.script - 1]
            if (at + 14 <= own.length && setsVariable(own, at + 2, 0x800C)) add(gift(own, at + 2, at + 14, 0x800C), false, person, person.flag)
        }
    }
    for (const prop of zone.props) {
        const n = prop.script - 8000
        if (n >= 0 && n < starts[HIDDEN].length) { const loot = gift(scripts[HIDDEN], starts[HIDDEN][n], scripts[HIDDEN].length); add(loot, true, prop, loot?.flag); continue }
        if (prop.script < 1 || prop.script > begin.length) continue
        const from = begin[prop.script - 1], to = nextStart(begin, from, own), loot = gift(own, from, to)
        if (loot && own.subarray(from, to).includes(HIDDEN_CALL)) add(loot, true, prop, loot.flag)
    }
    return found
}

/* ---------- Quali zone si visitano davvero ---------- */

// Dalla città di partenza seguo porte e confini. Le copie usate solo nell'Intramondo (via rete) restano fuori.
const NETWORK_ONLY = zone => zone.id >= 289 && zone.id <= 316
const matrixCache = new Map(), matrix = id => matrixCache.get(id) ?? matrixCache.set(id, maps.matrix(id)).get(id)
function cellsOf(zone) {
    const { width, lands, zones } = matrix(zone.matrix)
    return lands.flatMap((land, i) => (land === null || (zones && zones[i] !== zone.id) ? [] : [{ land, x: i % width, y: Math.floor(i / width) }]))
}

const SPECIES = DEX.zones.map(() => new Set())
for (const [key, list] of Object.entries(DEX.wild)) for (const e of list) if (!e.m.some(m => m.includes('Grotto'))) SPECIES[e.z].add(Number(key.split('-')[0]))
const encounterFiles = rom.archive('a/1/2/7'), placeOf = name => name.split(': ')[0].replace(/ \(zona \d+\)$/, '')
const wildCache = new Map()
// La zona della guida con le stesse specie, cercata prima fra quelle dello stesso luogo.
function guideZone(zone) {
    if (zone.wild === 0x1FFF || !encounterFiles[zone.wild]) return null
    if (!wildCache.has(zone.wild)) {
        const b = encounterFiles[zone.wild], here = new Set()
        for (let season = 0; season + 232 <= b.length; season += 232) for (let at = 8; at < 232; at += 4) { const v = u16(b, season + at) & 0x7FF; if (v) here.add(v) }
        const score = SPECIES.map((s, i) => { const both = [...s].filter(v => here.has(v)).length; return { i, score: both / (s.size + here.size - both || 1) } }).sort((a, b) => b.score - a.score)
        wildCache.set(zone.wild, score.filter(s => s.score >= .6))
    }
    const list = wildCache.get(zone.wild), best = list[0]
    if (!best) return null
    const local = list.find(s => s.score === best.score && ENGLISH_PLACES[placeOf(DEX.zones[s.i].n)] === zone.name)
    return (local ?? best).i
}

/* ---------- Negozi ---------- */

const shopLists = rom.archive('a/2/8/2'), shopCounts = rom.archive('a/2/8/3')[0]
function shopList(file) {
    const b = shopLists[file], ids = []
    for (let at = 0; at + 2 <= b.length && u16(b, at) !== 0xFFFF; at += 2) if (u16(b, at)) ids.push(u16(b, at))
    if (file < 80) return ids.slice(0, shopCounts[file] || ids.length).map(id => [id, priceOf(id)])
    // Le liste della hackrom portano anche i prezzi, allineati a 4 byte dopo il segno di fine; zero vuol dire il prezzo normale dello strumento.
    const prices = (ids.length * 2 + 5) & ~3
    return ids.map((id, i) => [id, (prices + i * 4 + 4 <= b.length && b.readUInt32LE(prices + i * 4)) || priceOf(id)])
}
// Il commesso normale di ogni città: l'assortimento cresce con le medaglie, secondo la tabella nel codice del gioco.
const STANDARD = [[0, 0], [1, 1], [3, 2], [5, 3], [7, 4], [8, 5]].map(([badges, file]) => [badges, shopList(file)])

const LABELS = { 21: 'Erbe', 22: 'Aromi', 86: 'Pietre e strumenti per evolvere', 96: 'Megapietre', 98: 'ROM per Silvally', 20: 'Strumenti X', 23: 'Cure', 25: 'Ball', 26: 'Vitamine', 88: 'Megapietre', 100: 'Sonia', 103: 'MT', 81: 'Cure', 82: 'Ball', 83: 'Strumenti X', 84: 'Vitamine', 85: 'MT', 87: 'Erbe' }
function shopsOf(zone) {
    const b = scripts[zone.script], files = new Set()
    for (let at = 0; at + 4 <= b.length; at++) {
        if (u16(b, at) === 0x1C && u16(b, at + 2) === 0x277E) {
            const set = b.lastIndexOf(Buffer.from('2a000080', 'hex'), at)
            if (set >= at - 20 && set >= 0) files.add(u16(b, set + 4) + 6)
        } else if (at + 6 <= b.length && u16(b, at) === 0x3E && u16(b, at + 2) === 0x149) files.add(u16(b, at + 4) + 6)
    }
    return [...files]
}

/* ---------- Luoghi: mappe, strumenti, negozi ---------- */

const reached = new Set()
{
    const near = ZONES.map(() => new Set()), join = (a, b) => { if (ZONES[a] && ZONES[b]) { near[a].add(b); near[b].add(a) } }
    for (const zone of ZONES) for (const door of zone.doors) join(zone.id, door.to)
    for (const id of new Set(ZONES.map(z => z.matrix))) { const list = [...new Set(matrix(id).zones ?? [])].filter(v => v !== null && ZONES[v]); for (const v of list) join(list[0], v) }
    const queue = [427]
    while (queue.length) { const id = queue.pop(); if (!reached.has(id)) { reached.add(id); queue.push(...near[id]) } }
}

const places = new Map(), seenLoot = new Set(), seenMaps = new Set(), used = new Set(Object.values(ENGLISH_ITEMS)), drawings = []
const english = Object.fromEntries(Object.entries(ENGLISH_PLACES).toReversed().map(([en, it]) => [it, en]))
// Prima le zone raggiungibili: se due versioni della stessa mappa hanno lo stesso strumento, conta quella.
for (const zone of ZONES.filter(z => !NETWORK_ONLY(z)).toSorted((a, b) => reached.has(b.id) - reached.has(a.id) || a.id - b.id)) {
    if (!/\p{L}/u.test(zone.name ?? '') || zone.name === 'Zona Misteriosa') continue
    const place = places.get(zone.name) ?? places.set(zone.name, { n: zone.name, en: english[zone.name], maps: [], shops: new Map(), standard: false }).get(zone.name)
    for (const file of shopsOf(zone)) {
        if (file === 255 + 6) place.standard = true
        else if (file < shopLists.length && shopLists[file].length > 1) place.shops.set(file, LABELS[file] ?? '')
    }
    const loot = lootOf(zone).filter(l => { const key = l.flag ?? `${zone.id}/${l.x}/${l.y}`; return !seenLoot.has(key) && seenLoot.add(key) })
    const wild = guideZone(zone), cells = cellsOf(zone), outside = areas[zone.area * 10 + 6] === 1
    // Centinaia di zone vuote della ROM sono copie di altre: la stessa mappa si disegna una volta sola.
    const look = JSON.stringify([zone.area, cells.map(c => c.land), wild]), copy = seenMaps.has(look)
    seenMaps.add(look)
    if (!cells.length || !(loot.length || (!copy && (wild !== null || (outside && reached.has(zone.id)))))) continue
    const left = Math.min(...cells.map(c => c.x)), top = Math.min(...cells.map(c => c.y)), right = Math.max(...cells.map(c => c.x)) + 1, bottom = Math.max(...cells.map(c => c.y)) + 1
    drawings.push({ zone, cells, box: [left * 32, top * 32, right * 32, bottom * 32], loot, wild, outside, place })
}

/* ---------- Mappe ---------- */

const MAPS = new URL('assets/mappe/', ROOT)
await rm(MAPS, { recursive: true, force: true })
await mkdir(MAPS, { recursive: true })

// Una porta in 0,0 è solo un segnaposto; una verso la stessa zona non porta da nessuna parte.
const doorsOf = zone => zone.doors.filter(o => (o.x || o.y) && o.to !== zone.id && drawings.some(d => d.zone.id === o.to))
const inBox = ([left, top, right, bottom], { x, y }) => x >= left && x < right && y >= top && y < bottom
// Le più grandi per prime, così i processi finiscono insieme.
const jobs = drawings.toSorted((a, b) => b.cells.length - a.cells.length).map(d => ({
    id: d.zone.id, area: d.zone.area, cells: d.cells, box: d.box, points: [...d.loot, ...doorsOf(d.zone)].filter(l => inBox(d.box, l)).map(l => [l.x - d.box[0], l.y - d.box[1]]),
}))
const byId = new Map(drawings.map(d => [d.zone.id, d]))
await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() - 2)) }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL('disegna-mappe.mjs', import.meta.url), { workerData: { romPath, folder: fileURLToPath(MAPS), tile: TILE } })
    const next = () => { const job = jobs.shift(); if (job) worker.postMessage(job); else { worker.terminate(); done() } }
    worker.on('error', fail).on('message', ({ id, origin, size }) => {
        if (size) Object.assign(byId.get(id), { origin, size })
        else warnings.push(`mappa vuota: ${id} ${byId.get(id).zone.name}`)
        next()
    })
    next()
})))
const bytes = (await Promise.all((await readdir(MAPS)).map(name => stat(new URL(name, MAPS))))).reduce((sum, file) => sum + file.size, 0)

const drawn = new Map(drawings.filter(d => d.size).map(d => [d.zone.id, d]))
for (const d of drawn.values()) {
    const [ox, oy] = d.origin, [w, h] = d.size, inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h
    // [strumento, quantità, x, y, nascosto, segnale nel salvataggio]; senza x e y quando il punto è fuori dalla mappa.
    const items = d.loot.map(l => [l.item, l.count, ...(inside(l.x - ox, l.y - oy) ? [l.x - ox, l.y - oy] : [null, null]), l.hidden ? 1 : 0, l.flag])
    const doors = [...new Map(doorsOf(d.zone).filter(o => drawn.has(o.to) && inside(o.x - ox, o.y - oy)).map(o => [o.to, [o.to, o.x - ox, o.y - oy]])).values()]
    for (const [id] of items) used.add(id)
    d.place.maps.push({ id: d.zone.id, s: d.size, ...(d.outside && { o: 1 }), ...(d.wild !== null && { z: d.wild }), ...(items.length && { i: items }), ...(doors.length && { d: doors }) })
}

/* ---------- Scrittura ---------- */

const shops = {}
for (const place of places.values()) for (const file of place.shops.keys()) shops[file] ??= shopList(file)
for (const [id] of [...Object.values(shops).flat(), ...STANDARD.flatMap(([, list]) => list)]) used.add(id)
for (const t of trainers) if (t) for (const id of [...t[3], t[4]]) if (id) used.add(id)
const items = Object.fromEntries([...used].filter(realItem).sort((a, b) => a - b).map(id => [id, [ITEM_NAME[id], ITEM_TEXT[id], priceOf(id)]]))
const list = [...places.values()].filter(p => p.maps.length || p.shops.size || p.standard)
    .map(({ n, en, maps, shops, standard }) => ({ n, ...(en && { en }), maps: maps.sort((a, b) => (b.o ?? 0) - (a.o ?? 0) || a.id - b.id), ...(shops.size && { shops: [...shops] }), ...(standard && { std: 1 }) }))

const game = { moves, abilities, items, names: ENGLISH_ITEMS, trainers, places: list, shops, standard: STANDARD }
const icons = {}, faces = {}
for (const id of Object.keys(items)) { const png = iconPng(Number(id)); if (png) icons[id] = png.toString('base64') }
for (const face of new Set(trainers.map(t => t?.[0]).filter(f => f !== null && f !== undefined))) {
    try { faces[face] = portraitPng(face).toString('base64') } catch { warnings.push(`ritratto illeggibile: ${face}`) }
}
await writeFile(new URL('data/gioco.js', ROOT), `window.GAME = ${JSON.stringify(game)}\n`)
await writeFile(new URL('data/immagini-rom.js', ROOT), `window.ROM_IMAGES = ${JSON.stringify({ items: icons, faces })}\n`)

const loot = drawings.flatMap(d => d.loot)
console.log(`${Object.keys(moves).length} mosse, ${Object.keys(abilities).length} abilità, ${Object.keys(items).length} strumenti (${Object.keys(icons).length} icone)`)
console.log(`${trainers.filter(Boolean).length} di ${trainers.length} allenatori, ${Object.keys(faces).length} ritratti; ${Object.keys(shops).length} negozi`)
console.log(`${list.length} luoghi, ${drawn.size} mappe (${(bytes / 1e6).toFixed(1)} MB), ${loot.filter(l => !l.hidden).length} strumenti a terra e ${loot.filter(l => l.hidden).length} nascosti`)
for (const w of warnings) console.warn(`Attenzione: ${w}`)
