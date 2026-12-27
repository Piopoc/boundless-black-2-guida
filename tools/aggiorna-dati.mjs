// Rigenera data/boundless.js. Uso: node tools/aggiorna-dati.mjs
// Fonti: la guida ufficiale della hackrom (statistiche, mosse, evoluzioni, incontri)
// e PokeAPI (altezza, peso, descrizioni italiane, tabella dei tipi, id degli sprite).
// Allenatori, strutture, oggetti e Radiant stanno in guida.mjs e finiscono in data/guide.js e data/radiant.js.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { community, icon, parseCaps, parseKit, parseTrainers, parseVenues, parseWarp, radiant, teamReader, text } from './guida.mjs'

const DOCS = 'https://magickappy.github.io/boundless-black-2/docs/'
const GRAPHQL = 'https://graphql.pokeapi.co/v1beta2'
const OUT = new URL('../data/', import.meta.url)

const warnings = []

async function graphql(query) {
    const res = await fetch(GRAPHQL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
    })
    const body = await res.json()
    if (!res.ok || body.errors) throw new Error(`PokeAPI: ${JSON.stringify(body.errors ?? res.status)}`)
    return body.data
}

function section(html, id) {
    const start = html.indexOf(`<main id="${id}"`)
    if (start < 0) throw new Error(`Sezione "${id}" non trovata: la guida ha cambiato struttura`)
    return html.slice(start, html.indexOf('</main>', start))
}

/* ---------- Incontri selvatici ---------- */

const METHODS = {
    'Grass': 'Erba',
    'Dark grass': 'Erba scura',
    'Rustling grass, dust clouds, shadows': 'Erba che si muove, polvere, ombre',
    'Surfing': 'Surf',
    'Surfing, rippling water': 'Surf, acqua increspata',
    'Fishing': 'Pesca',
    'Fishing, rippling water': 'Pesca, acqua increspata',
    'Hidden Grotto': 'Hidden Grotto',
    'Hidden Grotto 1': 'Hidden Grotto 1',
    'Hidden Grotto 2': 'Hidden Grotto 2',
}

// Righe uguali in stagioni diverse diventano una sola; se coprono tutto l'anno la stagione sparisce.
function mergeSeasons(encounters) {
    const merged = new Map()
    for (const { s, ...rest } of encounters) {
        const id = JSON.stringify(rest)
        if (!merged.has(id)) merged.set(id, { ...rest, s: s ? [] : null })
        const target = merged.get(id)
        if (!s) target.s = null
        else if (target.s) target.s = [...new Set([...target.s, ...s])].sort()
    }
    return [...merged.values()].map(({ s, ...rest }) => (s && s.length < 4 ? { ...rest, s } : rest))
}

function parseWild(html, keyByName) {
    const routes = [...html.matchAll(/<section class="route" data-phase="(\w+)">(.*?)<\/section>/gs)]
    const names = routes.map(([, , body]) => text(body.match(/<h2>(.*?)<\/h2>/s)[1]))
    const seen = {}
    const zones = names.map((name, i) => {
        const repeated = names.filter(n => n === name).length > 1
        seen[name] = (seen[name] ?? 0) + 1
        return { n: repeated ? `${name} (zona ${seen[name]})` : name, p: routes[i][1] }
    })

    const wild = {}
    routes.forEach(([, , body], zone) => {
        const byTitle = {}
        for (const chunk of body.split(/<div class="method(?: [^"]*)?">/).slice(1)) {
            const title = text(chunk.match(/<h3>(.*?)<\/h3>/s)[1])
            if (!METHODS[title]) warnings.push(`metodo sconosciuto: ${title}`)
            const sameAs = chunk.match(/<p class="same">Same as (.*?)<\/p>/s)
            if (sameAs) {
                const source = Object.keys(byTitle).find(t => t.toLowerCase() === text(sameAs[1]).toLowerCase())
                if (!source) warnings.push(`"${zones[zone].n}": "Same as ${sameAs[1]}" senza origine`)
                byTitle[title] = byTitle[source] ?? []
                continue
            }
            byTitle[title] = [...chunk.matchAll(/<li([^>]*)>(.*?)<\/li>/gs)].map(([, attrs, li]) => {
                const name = text(li.match(/<span class="name">(.*?)<\/span>/s)[1])
                const seasonal = name.match(/^(Summer|Autumn|Winter) (Deerling|Sawsbuck)$/)
                const key = keyByName.get(seasonal ? seasonal[2] : name)
                if (!key) warnings.push(`incontro senza Pokémon: ${name}`)
                const levels = text(li.match(/<span class="lv">(.*?)$/s)[1]).match(/\d+/g).map(Number)
                return {
                    key,
                    odds: parseInt(text(li.match(/<span class="odds">(.*?)<\/span>/s)[1]), 10) || null,
                    min: levels[0],
                    max: levels.at(-1),
                    seasons: attrs.match(/data-seasons="([^"]+)"/)?.[1].split(' ').map(Number) ?? null,
                }
            })
        }
        // Stesso Pokémon, stessa zona: accorpo i metodi con numeri identici.
        for (const [title, rows] of Object.entries(byTitle)) {
            for (const { key, odds, min, max, seasons } of rows) {
                const list = (wild[key] ??= [])
                const method = METHODS[title] ?? title
                const twin = list.find(e => e.z === zone && e.o === odds && e.l[0] === min && e.l[1] === max
                    && String(e.s ?? '') === String(seasons ?? ''))
                if (twin) { if (!twin.m.includes(method)) twin.m.push(method); continue }
                list.push({ z: zone, m: [method], o: odds, l: [min, max], ...(seasons && { s: seasons }) })
            }
        }
    })
    for (const key of Object.keys(wild)) wild[key] = mergeSeasons(wild[key])
    return { zones, wild }
}

/* ---------- Leggendari, doni e oggetti ---------- */

const GROUPS = { 'Johto starter': ['Chikorita', 'Cyndaquil', 'Totodile'] }

function parseSpecial(html, keyByName) {
    const special = {}
    for (const [article] of html.matchAll(/<article.*?<\/article>/gs)) {
        const heading = article.match(/<h2>(.*?)<\/h2>/s)?.[1]
        if (!heading) continue
        const full = text(heading.replace(/<span class="llv">.*$/s, ''))
        const shiny = full.startsWith('Shiny ')
        const name = full.replace(/^Shiny /, '')
        const keys = (GROUPS[name] ?? [name]).map(n => keyByName.get(n)).filter(Boolean)
        if (!keys.length) { warnings.push(`evento speciale senza Pokémon: ${full}`); continue }
        const facts = Object.fromEntries([...article.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)].map(([, k, v]) => [text(k), text(v)]))
        for (const key of keys) (special[key] ??= []).push({
            lv: Number(heading.match(/<\/small>\s*(\d+)/)?.[1]) || null,
            where: facts.Where ?? null,
            how: facts.Trigger ?? null,
            needs: text(article.match(/<p class="lneeds">(.*?)<\/p>/s)?.[1] ?? '') || null,
            ...(shiny && { shiny }),
        })
    }
    return special
}

function parseItems(html) {
    const items = {}
    for (const part of html.split(/<h2>/).slice(1)) {
        const title = text(part.slice(0, part.indexOf('</h2>')))
        if (!['Form Items', 'Mega Stones', 'Evolution Items'].includes(title)) continue
        let when = null
        for (const m of part.matchAll(/<div class="kigroup"><b>(.*?)<\/b>|<div class="kirow">(.*?)<\/b><span>(.*?)<\/span>|<div class="kiset"><p>(.*?)<\/p><ul>(.*?)<\/ul>/gs)) {
            const [, group, row, rowWhere, setWhere, set] = m
            if (group) when = text(group)
            else if (row) items[text(row)] = { i: icon(row), w: text(rowWhere), b: when }
            else for (const [, li] of set.matchAll(/<li>(.*?)<\/li>/gs)) items[text(li)] = { i: icon(li), w: text(setWhere), b: when }
        }
    }
    return items
}

/* ---------- Evoluzioni ---------- */

const CONDITIONS = {
    'night': 'di notte',
    'day': 'di giorno',
    'evening': 'al crepuscolo',
    'male': 'solo maschio',
    'female': 'solo femmina',
    'in rain': 'mentre piove',
    'by personality': 'ramo casuale',
    'Atk > Def': 'se Attack > Defense',
    'Atk = Def': 'se Attack = Defense',
    'Atk < Def': 'se Attack < Defense',
    'Amped natures': 'con natura “Amped”',
    'Low Key natures': 'con natura “Low Key”',
    'with a Dark-type in the party': 'con un tipo Dark in squadra',
    'with a free party slot and a Poké Ball': 'con un posto libero in squadra e una Poké Ball',
    'knowing a Fairy-type move': 'conoscendo una mossa Fairy',
}

function translateHow(how, items) {
    const condition = c => {
        if (!c) return ''
        if (!CONDITIONS[c]) warnings.push(`condizione non tradotta: ${c}`)
        return `, ${CONDITIONS[c] ?? c}`
    }
    let m
    if ((m = how.match(/^Lv (\d+)(?:,? (.+))?$/))) return `Livello ${m[1]}${condition(m[2])}`
    if ((m = how.match(/^High friendship(?:, (.+))?$/))) return `Amicizia alta${condition(m[1])}`
    if ((m = how.match(/^Trade or Linking Cord(?:, holding (.+))?$/))) return `Linking Cord o scambio${m[1] ? `, tenendo ${m[1]}` : ''}`
    if ((m = how.match(/^Trade for (\w+), or Linking Cord$/))) return `Linking Cord, o scambio con ${m[1]}`
    if ((m = how.match(/^Level up after ([\d,]+) steps$/))) return `Sale di livello dopo ${m[1].replace(',', '.')} passi`
    if ((m = how.match(/^Level up with (\w+) in the party$/))) return `Sale di livello con ${m[1]} in squadra`
    if ((m = how.match(/^Level up knowing (.+)$/))) return `Sale di livello conoscendo ${m[1]}`
    if ((m = how.match(/^Level up holding (.+), (\w+)$/))) return `Sale di livello tenendo ${m[1]}${condition(m[2])}`
    if ((m = how.match(/^Holding (.+)$/))) return `Tenendo ${m[1]}`
    if ((m = how.match(/^Knowing (.+)$/))) return `Conoscendo ${m[1]}`
    if ((m = how.match(/^(.+?)(?:, (night|male|female))?$/)) && (items[m[1]] || /Scroll/.test(m[1]))) return `Usa ${m[1]}${condition(m[2])}`
    warnings.push(`evoluzione non tradotta: ${how}`)
    return how
}

function parseEdges(edges, items, byKey) {
    const itemNames = Object.keys(items).sort((a, b) => b.length - a.length)
    return edges.map(([from, to, how]) => {
        const needed = itemNames.filter(n => how.includes(n)).filter((n, _, all) => !all.some(o => o !== n && o.includes(n)))
        return { a: from, b: to, how: translateHow(how, items), ...(needed.length && { items: needed }), ...(byKey.get(to).tag && { form: true }) }
    })
}

/* ---------- Sprite delle forme ---------- */

const FORM_WORDS = {
    alolan: 'alola', galarian: 'galar', hisuian: 'hisui', paldean: 'paldea', gigantamax: 'gmax', stretchy: 'stretchy',
    'ph.d.': 'phd', 'pa’u': 'pau', '10%': '10', '50%': '50', eternamax: 'eternamax',
}
const NOISE = new Set(['form', 'forme', 'type', 'the', 'mask', 'cap', 'plumage', 'breed', 'standard'])

function formTokens(name) {
    return name.toLowerCase().replace(/[():,-]/g, ' ').replace('ash’s', 'ash').split(/\s+/).filter(Boolean)
        .map(w => FORM_WORDS[w] ?? w).filter(w => !NOISE.has(w))
}

function spriteFor(mon, pokemonBySpecies, speciesName) {
    if (mon.k.endsWith('-0')) return mon.d
    if (/^(Arceus|Silvally)$/.test(speciesName) || /^(Silvally|\w+ Arceus)/.test(mon.n)) {
        const type = mon.n.match(/Type: (\w+)/)?.[1] ?? mon.n.split(' ')[0]
        return `${mon.d}-${type.toLowerCase()}`
    }
    const base = new Set(formTokens(speciesName))
    const want = formTokens(mon.n).filter(t => !base.has(t))
    let best = null
    for (const p of pokemonBySpecies.get(mon.d) ?? []) {
        const have = p.name.split('-').filter(t => !base.has(t) && !NOISE.has(t))
        const hits = want.filter(t => have.includes(t)).length
        const score = hits * 2 - (want.length - hits) - (have.length - hits)
        if (hits && (!best || score > best.score)) best = { id: p.id, score }
    }
    if (!best) warnings.push(`sprite non trovato (uso l'icona della guida): ${mon.n}`)
    return best?.id ?? null
}

/* ---------- Programma ---------- */

console.log('Scarico la guida della hackrom…')
// Un percorso locale come argomento evita di riscaricare gli 8 MB della guida.
const html = process.argv[2] ? await readFile(process.argv[2], 'utf8') : await fetch(DOCS).then(r => {
    if (!r.ok) throw new Error(`Guida non raggiungibile: HTTP ${r.status}`)
    return r.text()
})
const dex = JSON.parse(html.match(/id="dexdata"[^>]*>(.*?)<\/script>/s)[1])

console.log('Scarico i dati da PokeAPI…')
const api = await graphql(`{
    pokemon { id name height weight pokemon_species_id }
    pokemonspecies {
        id generation_id capture_rate gender_rate growth_rate_id
        pokemonspeciesnames(where: {language_id: {_in: [8, 9]}}) { name genus language_id }
        pokemonspeciesflavortexts(where: {language_id: {_eq: 8}}, order_by: {version_id: asc}) { flavor_text version_id }
    }
    typeefficacy { damage_factor damage_type_id target_type_id }
}`)

const BLACK_2 = 21
const species = {}
const speciesName = new Map()
for (const s of api.pokemonspecies) {
    const it = s.pokemonspeciesnames.find(n => n.language_id === 8)
    speciesName.set(s.id, s.pokemonspeciesnames.find(n => n.language_id === 9)?.name ?? '')
    const flavor = s.pokemonspeciesflavortexts.find(f => f.version_id === BLACK_2) ?? s.pokemonspeciesflavortexts.at(-1)
    species[s.id] = {
        g: s.generation_id, c: s.capture_rate, f: s.gender_rate, x: s.growth_rate_id,
        genus: it?.genus ?? '', text: (flavor?.flavor_text ?? '').replace(/\u00ad\s*/g, '').replace(/\s+/g, ' '),
    }
}

const pokemonById = new Map(api.pokemon.map(p => [p.id, p]))
const pokemonBySpecies = new Map()
for (const p of api.pokemon) {
    if (!pokemonBySpecies.has(p.pokemon_species_id)) pokemonBySpecies.set(p.pokemon_species_id, [])
    if (p.id !== p.pokemon_species_id) pokemonBySpecies.get(p.pokemon_species_id).push(p)
}

const iconByKey = new Map([...html.matchAll(/<tr data-k="([^"]+)".*?<\/tr>/gs)].map(([row, k]) => [k, icon(row)]))
const keyByName = new Map(dex.mons.map(m => [m.n, m.k]))
const byKey = new Map(dex.mons.map(m => [m.k, m]))
const items = parseItems(section(html, 'key-items'))
const { zones, wild } = parseWild(section(html, 'wild'), keyByName)
const special = parseSpecial(section(html, 'legendaries') + section(html, 'secrets'), keyByName)

// L'ordine dei tipi della guida non è quello di PokeAPI (id 1-18): Normal, Fighting, … Fairy coincidono.
const chart = dex.types.map(() => Array(dex.types.length).fill(1))
for (const e of api.typeefficacy) {
    if (e.damage_type_id <= 18 && e.target_type_id <= 18) chart[e.damage_type_id - 1][e.target_type_id - 1] = e.damage_factor / 100
}

const mons = dex.mons.map(m => {
    const sprite = spriteFor(m, pokemonBySpecies, speciesName.get(m.d))
    const body = pokemonById.get(sprite) ?? pokemonById.get(m.d)
    return { ...m, sp: sprite, ic: iconByKey.get(m.k), ht: body.height, wt: body.weight }
})

const data = {
    built: new Date().toISOString().slice(0, 10),
    source: DOCS,
    types: dex.types, chart, cats: dex.cats, moves: dex.moves, abilities: dex.abilities, tutors: dex.places,
    mons, species, items, zones, wild, special,
    edges: parseEdges(dex.edges, items, byKey),
}

console.log('Scarico le fonti della community e i Radiant Shiny…')
const reader = teamReader(keyByName, dex.moves, warnings)
const extra = await community(keyByName)
data.held = extra.holding
const official = parseKit(section(html, 'tms')).flatMap(s => s.rows)
const documented = new Set(official.map(r => r.n.split(' ')[0]))
const guide = {
    caps: parseCaps(section(html, 'level-caps')),
    trainers: parseTrainers(section(html, 'trainers'), reader),
    ...parseVenues(section(html, 'venues'), reader),
    kit: parseKit(section(html, 'key-items')),
    warp: parseWarp(section(html, 'warp-ride'), reader),
    tutors: extra.tutors,
    // Le MT nuove vengono dalla guida ufficiale, le originali dalla community (senza requisito di medaglie).
    machines: [
        ...official.map(({ n, w, b }) => ({ n, w, b })),
        ...Object.entries(extra.machines).filter(([n]) => !documented.has(n.split(' ')[0])).map(([n, w]) => ({ n, w })),
    ].map(m => ({ ...m, id: reader.moveId(m.n.replace(/^\S+ /, '')) })).sort((x, y) => x.n.localeCompare(y.n)),
}
const radiants = await radiant(dex.mons, warnings)

// Scrivo solo alla fine: se una fonte non risponde i dati precedenti restano intatti.
await mkdir(OUT, { recursive: true })
for (const [file, name, value] of [['boundless.js', 'BOUNDLESS', data], ['guide.js', 'GUIDE', guide], ['radiant.js', 'RADIANT', radiants]]) {
    await writeFile(new URL(file, OUT), `// Generato da tools/aggiorna-dati.mjs: non modificare a mano.\nwindow.${name} = ${JSON.stringify(value)}\n`)
}

console.log(`Fatto: ${mons.length} voci, ${data.edges.length} evoluzioni e forme, ${zones.length} zone, ${Object.keys(wild).length} Pokémon selvatici.`)
console.log(`Guida: ${guide.trainers.length} allenatori, ${guide.venues.length} strutture, ${guide.kit.reduce((n, s) => n + s.rows.length, 0)} oggetti, ${guide.machines.length} MT e MN, ${radiants.length} Radiant.`)
if (warnings.length) console.log(`\nDa controllare (${warnings.length}):\n- ${[...new Set(warnings)].join('\n- ')}`)
console.log('Se sono arrivati Pokémon o oggetti nuovi, aggiorna anche gli sprite: node tools/scarica-sprite.mjs')
