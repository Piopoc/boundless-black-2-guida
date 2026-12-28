const DEX = window.BOUNDLESS
const SPRITE_URL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
const HACK_IMG = `${DEX.source}img`
const RADIANTS = Map.groupBy(window.RADIANT, r => r.k)
// Arceus e Keldeo hanno più Radiant nella stessa scheda: vale quello scelto nell'elenco, altrimenti il primo.
const radiantOf = key => RADIANTS.get(key)?.find(r => r.n === state.radiant) ?? RADIANTS.get(key)?.[0]
const TYPE_COLORS = ['#9fa19f', '#ff8000', '#81b9ef', '#9141cb', '#915121', '#afa981', '#91a119', '#704170', '#60a1b8', '#e62829', '#2980ef', '#3fa129', '#fac000', '#ef4179', '#3dcef3', '#5060e1', '#624d4e', '#ef70ef']
const STATS = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed']
const SEASONS = ['primavera', 'estate', 'autunno', 'inverno']
const PHASES = { pre: 'Unova, durante la storia', post: 'Unova, dopo la Lega', johto: 'Johto' }
const REGIONS = ['Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos', 'Alola', 'Galar', 'Paldea']
const WARP_NOTES = { 'Not yet caught': ' Finché non lo hai preso.', 'After that': ' Dopo averlo preso la prima volta.' }
const CHUNK = 120
const VISIBLE_ENCOUNTERS = 6

const byKey = new Map(DEX.mons.map(m => [m.k, m]))
const total = mon => mon.s.reduce((a, b) => a + b, 0)
const isBase = mon => mon.k.endsWith('-0')
const evolutions = DEX.edges.filter(e => !e.form)
const formEdges = new Map(DEX.edges.filter(e => e.form).map(e => [e.b, e]))

const SORTS = {
    dex: { label: 'Numero', value: m => m.d, dir: 1 },
    name: { label: 'Nome', value: m => m.n, dir: 1 },
    total: { label: 'Totale statistiche', value: total, dir: -1 },
    ...Object.fromEntries(STATS.map((label, i) => [`s${i}`, { label, value: m => m.s[i], dir: -1 }])),
    height: { label: 'Altezza', value: m => m.ht, dir: -1 },
    weight: { label: 'Peso', value: m => m.wt, dir: -1 },
}

const state = { query: '', types: [], gen: '', zone: '', sort: 'dex', dir: 1, forms: false, view: load('view', 'grid'), open: null, look: 'normal', radiant: '', tab: 'lv', section: 'pokedex', arg: '' }
let list = []
let shown = 0

const $ = id => document.getElementById(id)

/* ---------- Utilità ---------- */

function load(key, fallback) {
    try { return localStorage.getItem(key) || fallback } catch { return fallback }
}

// `value` è il testo per questo browser; `shared` è ciò che va agli altri dispositivi, se diverso.
function save(key, value, shared = value) {
    SYNC.push(key, shared)
    try { localStorage.setItem(key, value) } catch { /* memoria non disponibile: la preferenza vale solo ora */ }
}

function debounce(fn, delay) {
    let timer
    return (...args) => {
        clearTimeout(timer)
        timer = setTimeout(() => fn(...args), delay)
    }
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const capital = text => text.charAt(0).toUpperCase() + text.slice(1)
const number = mon => `#${String(mon.d).padStart(3, '0')}`
const decimal = value => (value / 10).toLocaleString('it-IT', { minimumFractionDigits: 1 })
const typeBadge = i => `<span class="type" style="--type:${TYPE_COLORS[i]}">${DEX.types[i]}</span>`
const typeBadges = types => `<span class="types">${types.map(typeBadge).join('')}</span>`
const levels = ([min, max]) => (min === max ? `Lv ${min}` : `Lv ${min}–${max}`)

// Percentuali leggibili anche quando sono minuscole; "100%" compare solo se il risultato è certo.
function percent(p) {
    if (p >= 1) return '100%'
    const value = Math.min(p * 100, 99.9)
    return `${value.toLocaleString('it-IT', { maximumSignificantDigits: value < 1 ? 2 : 3 })}%`
}
const integer = value => Math.round(value).toLocaleString('it-IT', { useGrouping: 'always' })
const oneIn = p => `1 su ${(1 / p < 10 ? 1 / p : Math.round(1 / p)).toLocaleString('it-IT', { maximumFractionDigits: 1, useGrouping: 'always' })}`

/* ---------- Nomi italiani ----------
   I dati della guida e i calcoli usano i nomi inglesi: l'italiano, letto dalla ROM, si aggiunge solo quando si mostra. */

const ROM = window.GAME
const ABILITY_IDS = new Map(Object.entries(DEX.abilities).map(([id, [name]]) => [name, id]))
const NATURES = { Hardy: 'Ardita', Lonely: 'Schiva', Brave: 'Audace', Adamant: 'Decisa', Naughty: 'Birbona', Bold: 'Sicura', Docile: 'Docile', Relaxed: 'Placida', Impish: 'Scaltra', Lax: 'Fiacca', Timid: 'Timida', Hasty: 'Lesta', Serious: 'Seria',
    Jolly: 'Allegra', Naive: 'Ingenua', Modest: 'Modesta', Mild: 'Mite', Quiet: 'Quieta', Bashful: 'Ritrosa', Rash: 'Ardente', Calm: 'Calma', Gentle: 'Gentile', Sassy: 'Vivace', Careful: 'Cauta', Quirky: 'Furba' }

const moveName = id => ROM.moves[id]?.[0] ?? DEX.moves[id]?.[0] ?? `Mossa ${id}`
const itemName = name => ROM.items[ROM.names[name]]?.[0] ?? name
// "Damp / Cloud Nine": la guida non sa quale delle due abbia il Pokémon.
const abilityName = name => name.split(' / ').map(part => ROM.abilities[ABILITY_IDS.get(part)]?.[0] ?? part).join(' / ')
const withEnglish = (italian, english) => `<strong>${esc(italian)}</strong>${english && english !== italian ? ` <span class="small muted">${esc(english)}</span>` : ''}`

// MT01–92, poi le MN, MT93–95 e quelle nuove della hackrom.
const machineName = id => (id >= 328 && id <= 419 ? `TM${String(id - 327).padStart(2, '0')}` : id >= 420 && id <= 425 ? `HM0${id - 419}` : id >= 618 && id <= 620 ? `TM${id - 525}`
    : id >= 1024 && id <= 1177 ? `TM${id - 928}` : id === 1178 ? 'HM07' : null)
const MACHINE_MOVES = new Map(DEX.mons.flatMap(m => m.tm ?? []))
const machineLabel = name => name.replace(/^TM/, 'MT').replace(/^HM/, 'MN')
const itemLabel = id => {
    const move = MACHINE_MOVES.get(machineName(id))
    return `${ROM.items[id]?.[0] ?? `Strumento ${id}`}${move ? ` ${moveName(move)}` : ''}`
}

/* ---------- Immagini ---------- */

// Le sorgenti sono in ordine di preferenza: se una manca si passa alla successiva.
const pngData = base64 => `data:image/png;base64,${base64}`
// Come artefatto le immagini esterne sono bloccate: restano gli sprite impacchettati, senza animazioni.
const REMOTE_IMAGES = !self.claude

function spriteSources(mon, { shiny = false, animated = false } = {}) {
    const s = shiny ? 'shiny/' : ''
    const packed = (shiny ? window.SHINY : window.SPRITES)?.[mon.k]
    if (packed && !(animated && REMOTE_IMAGES)) return [pngData(packed)]
    const sources = []
    if (mon.sp && REMOTE_IMAGES) {
        const unova = Number(mon.sp) <= 649
        if (animated) sources.push(unova
            ? `${SPRITE_URL}/versions/generation-v/black-white/animated/${s}${mon.sp}.gif`
            : `${SPRITE_URL}/other/showdown/${s}${mon.sp}.gif`)
        if (packed) return [...sources, pngData(packed)]
        if (unova) sources.push(`${SPRITE_URL}/versions/generation-v/black-white/${s}${mon.sp}.png`)
        sources.push(`${SPRITE_URL}/${s}${mon.sp}.png`)
    }
    if (mon.ic) sources.push(`${HACK_IMG}/${mon.ic}.png`)
    return sources
}

// I file pesanti si caricano la prima volta che servono.
const loaded = new Map()
const loadScript = src => loaded.get(src) ?? loaded.set(src, new Promise(done => {
    const script = document.createElement('script')
    script.src = src
    script.onload = script.onerror = done
    document.head.append(script)
})).get(src)

const loadShiny = () => loadScript('data/shiny.js')

// Nell'artefatto i Radiant animati sono a pacchetti, preparati da tools/pacchetti-radiant.mjs.
const RADIANT_PACK = 16
function loadRadiant(radiant) {
    const position = Object.keys(window.RADIANT_GIF ?? {}).indexOf(radiant.n)
    if (self.claude && position >= 0) return loadScript(`data/radiant-${Math.floor(position / RADIANT_PACK)}.js`)
}

const radiantSource = radiant => pngData(radiant.png)
// Nella scheda il Radiant è animato, se la ROM ha la sua animazione; altrimenti resta l'immagine del catalogo.
const radiantSources = radiant => {
    const gif = window.RADIANT_GIF?.[radiant.n], packed = window.RADIANT_PACKED?.[radiant.n]
    if (self.claude) return [...(packed ? [`data:image/gif;base64,${packed}`] : []), radiantSource(radiant)]
    return [...(gif ? [`assets/radiant/${gif}`] : []), radiantSource(radiant)]
}

function sprite(mon, options) {
    const [first, ...rest] = spriteSources(mon, options)
    return `<img src="${first}" data-next="${rest.join('|')}" alt="" loading="lazy">`
}

const guideIcon = icon => (icon ? `<img src="${window.SPRITES?.[icon] ? pngData(window.SPRITES[icon]) : `${HACK_IMG}/${icon}.png`}" alt="" loading="lazy">` : '')
const itemPicture = id => (window.ROM_IMAGES.items[id] ? `<img src="${pngData(window.ROM_IMAGES.items[id])}" alt="" loading="lazy">` : '')
const itemIcon = name => itemPicture(ROM.names[name]) || guideIcon(DEX.items[name]?.i)

function setSprite(img, mon, options) {
    const [first, ...rest] = options?.radiant ? radiantSources(radiantOf(mon.k)) : spriteSources(mon, options)
    img.dataset.next = rest.join('|')
    img.src = first
}

document.addEventListener('error', ({ target }) => {
    if (target.tagName !== 'IMG' || target.dataset.next === undefined) return
    const [next, ...rest] = target.dataset.next.split('|')
    if (!next) return
    target.dataset.next = rest.join('|')
    target.src = next
}, true)

/* ---------- Elenco ---------- */

const abilityNames = mon => [...mon.a, mon.h].filter(Boolean).map(id => DEX.abilities[id]?.[0] ?? '')
const searchText = new Map(DEX.mons.map(m => [m.k, [m.n, ...abilityNames(m), ...abilityNames(m).map(abilityName)].join('|').toLowerCase()]))

const encountersIn = (mon, zone) => (DEX.wild[mon.k] ?? []).filter(e => e.z === zone)

// Riassunto dell'incontro più probabile nella zona filtrata, es. "20%, Lv 17–19".
function encounterSummary(mon) {
    const [best] = encountersIn(mon, Number(state.zone)).sort((a, b) => (b.o ?? 0) - (a.o ?? 0))
    return `${best.o ? `${best.o}%, ` : ''}${levels(best.l)}`
}

function matches(mon) {
    const { query, types, gen, zone, forms } = state
    // In una zona le forme regionali contano: si mostrano anche con il filtro spento.
    if (!forms && zone === '' && !isBase(mon)) return false
    if (query) {
        const digits = query.replace(/^#/, '')
        const hit = /^\d+$/.test(digits) ? String(mon.d).includes(Number(digits)) : searchText.get(mon.k).includes(query)
        if (!hit) return false
    }
    if (!types.every(t => mon.t.includes(t))) return false
    if (gen && DEX.species[mon.d].g !== Number(gen)) return false
    return zone === '' || encountersIn(mon, Number(zone)).length > 0
}

function refresh() {
    const { value } = SORTS[state.sort]
    list = DEX.mons.map((mon, i) => ({ mon, i })).filter(({ mon }) => matches(mon)).sort((a, b) => {
        const x = value(a.mon), y = value(b.mon)
        const order = typeof x === 'string' ? x.localeCompare(y) : x - y
        return order * state.dir || a.mon.d - b.mon.d || a.i - b.i
    }).map(({ mon }) => mon)

    $('count').textContent = `${list.length} ${list.length === 1 ? 'risultato' : 'Pokémon'}`
    $('reset').hidden = !(state.query || state.types.length || state.gen || state.zone !== '')
    shown = 0
    if (!list.length) {
        $('results').innerHTML = '<p class="empty">Nessun Pokémon corrisponde a questi filtri. Togli un tipo o la zona, oppure attiva “Mega e forme”.</p>'
        return
    }
    $('results').innerHTML = state.view === 'grid'
        ? '<div class="grid" id="items"></div>'
        : `<div class="table-wrap"><table class="dex-table"><thead><tr>${tableHead()}</tr></thead><tbody id="items"></tbody></table></div>`
    renderMore()
}

function renderMore() {
    const target = $('items')
    if (!target || shown >= list.length || (shown && state.section !== 'pokedex')) return
    const next = list.slice(shown, shown + CHUNK)
    shown += next.length
    target.insertAdjacentHTML('beforeend', next.map(state.view === 'grid' ? tile : row).join(''))
    // Se la fine dell'elenco è ancora a schermo l'observer non riscatta: continuo io.
    if ($('sentinel').getBoundingClientRect().top < innerHeight + 600) renderMore()
}

const current = mon => (mon.k === state.open ? ' aria-current="true"' : '')

function tile(mon) {
    const extra = state.zone === '' ? '' : `<span class="tile-extra">${encounterSummary(mon)}</span>`
    return `<button type="button" class="tile" data-k="${mon.k}"${current(mon)}>
        ${sprite(mon)}<span class="num">${number(mon)}</span><strong>${esc(mon.n)}</strong>${typeBadges(mon.t)}${extra}</button>`
}

const COLUMNS = [['dex', 'N.'], ['name', 'Nome'], [null, 'Tipo'], ...STATS.map((s, i) => [`s${i}`, s, 'n wide']), ['total', 'Totale', 'n'], ['height', 'Altezza', 'n mid'], ['weight', 'Peso', 'n mid']]

function tableHead() {
    return '<th><span class="visually-hidden">Sprite</span></th>' + COLUMNS.map(([key, label, cls = '']) => {
        if (!key) return `<th class="${cls}">${label}</th>`
        const sorted = key === state.sort ? ` aria-sort="${state.dir > 0 ? 'ascending' : 'descending'}"` : ''
        return `<th class="${cls}"${sorted}><button type="button" data-sort="${key}">${label}</button></th>`
    }).join('') + (state.zone === '' ? '' : '<th class="n">Incontro</th>')
}

function row(mon) {
    return `<tr data-k="${mon.k}"${current(mon)}>
        <td>${sprite(mon)}</td><td class="num">${number(mon)}</td>
        <td><button type="button" class="name">${esc(mon.n)}</button></td><td>${typeBadges(mon.t)}</td>
        ${mon.s.map(v => `<td class="n wide">${v}</td>`).join('')}<td class="n"><strong>${total(mon)}</strong></td>
        <td class="n mid">${decimal(mon.ht)} m</td><td class="n mid">${decimal(mon.wt)} kg</td>${state.zone === '' ? '' : `<td class="n levels">${encounterSummary(mon)}</td>`}</tr>`
}

/* ---------- Scheda: evoluzioni ---------- */

function evolutionFamily(key) {
    const family = new Set([key])
    const queue = [key]
    while (queue.length) {
        const k = queue.pop()
        for (const { a, b } of evolutions) {
            const other = a === k ? b : b === k ? a : null
            if (other && !family.has(other)) { family.add(other); queue.push(other) }
        }
    }
    return family
}

const monButton = (key, currentKey) =>
    `<button type="button" class="mon" data-k="${key}"${key === currentKey ? ' aria-current="true"' : ''}>${sprite(byKey.get(key))}${esc(byKey.get(key).n)}</button>`

// "Usa Fire Stone" con il nome italiano dello strumento.
const evolutionText = e => [...(e.items ?? []), 'Linking Cord'].reduce((text, name) => text.replace(name, itemName(name)), e.how)

function evolutionTree(key, currentKey, seen = new Set()) {
    if (seen.has(key)) return ''
    const path = new Set(seen).add(key)
    const branches = evolutions.filter(e => e.a === key).map(e => `
        <li class="evo-branch"><span class="evo-how">${(e.items ?? []).map(itemIcon).join('')}${esc(evolutionText(e))}</span>${evolutionTree(e.b, currentKey, path)}</li>`).join('')
    return `<div class="evo">${monButton(key, currentKey)}${branches && `<ul class="evo-branches">${branches}</ul>`}</div>`
}

const badges = when => (/badge/.test(when) ? `Da ${parseInt(when, 10)} ${parseInt(when, 10) === 1 ? 'medaglia' : 'medaglie'}. ` : /Champion/.test(when) ? 'Dopo la Lega. ' : '')

// Gli oggetti venduti nello stesso posto finiscono in un'unica riga.
function itemRows(names) {
    const groups = Map.groupBy(names.filter(n => DEX.items[n]), n => `${badges(DEX.items[n].b)}${DEX.items[n].w}`)
    return [...groups].map(([where, group]) => `<li><div><strong>${group.map(n => `<span class="item">${itemIcon(n)} ${esc(itemName(n))}</span>`).join(' ')}</strong><p class="small muted">${esc(where)}</p></div></li>`).join('')
}

function evolutionSection(mon) {
    const family = evolutionFamily(mon.k)
    if (family.size === 1) return `<section><h3>Evoluzione</h3><p>${esc(mon.n)} non si evolve.</p></section>`
    const targets = new Set(evolutions.map(e => e.b))
    const trees = [...family].filter(k => !targets.has(k)).map(k => `<div class="evo-tree">${evolutionTree(k, mon.k)}</div>`).join('')
    const items = [...new Set(evolutions.filter(e => family.has(e.a)).flatMap(e => [...(e.items ?? []), ...(e.how.startsWith('Linking Cord') ? ['Linking Cord'] : [])]))]
    return `<section><h3>Evoluzione</h3>${trees}
        ${items.length ? `<div class="needs"><p class="muted">Dove trovare gli oggetti</p><ul class="rows">${itemRows(items)}</ul></div>` : ''}</section>`
}

function formsSection(mon) {
    const others = DEX.mons.filter(m => m.d === mon.d && m.k !== mon.k)
    if (!others.length) return ''
    const rows = others.map(m => {
        const edge = formEdges.get(m.k)
        const where = (edge?.items ?? []).map(n => `${badges(DEX.items[n].b)}${esc(DEX.items[n].w)}`).join(' ')
        return `<li>${monButton(m.k)}<div>${typeBadges(m.t)}
            ${edge ? `<p>${esc(evolutionText(edge))}</p>` : ''}${where ? `<p class="small muted">${where}</p>` : ''}</div></li>`
    })
    const body = `<ul class="rows">${rows.slice(0, 4).join('')}</ul>`
    const rest = rows.length > 4 ? `<details><summary>Altre ${rows.length - 4} forme</summary><ul class="rows">${rows.slice(4).join('')}</ul></details>` : ''
    return `<section><h3>Mega e altre forme</h3>${body}${rest}</section>`
}

/* ---------- Scheda: dove si trova ---------- */

const PHASE_ORDER = { pre: 0, post: 1, johto: 2 }

/**
 * Ordina i luoghi di cattura: prima le zone della storia, poi quelle dopo la Lega, poi Johto;
 * nella stessa fase vince la probabilità più alta e, a parità, il livello più basso.
 * Gli Hidden Grotto non hanno una probabilità dichiarata (o = null) e chiudono la loro fase.
 */
function rankEncounters(encounters) {
    const phase = e => PHASE_ORDER[DEX.zones[e.z].p]
    return encounters.toSorted((a, b) => phase(a) - phase(b) || (b.o ?? 0) - (a.o ?? 0) || a.l[0] - b.l[0])
}

// "20%" tradotto in quante volte serve davvero camminare nell'erba.
const frequency = odds => (odds >= 100 ? 'A ogni incontro.' : `In media 1 incontro ogni ${(100 / odds).toLocaleString('it-IT', { maximumFractionDigits: 1 })}; al 90% entro ${ODDS.triesFor(odds / 100, .9)}.`)

function encounterRow(e) {
    const zone = DEX.zones[e.z]
    const season = e.s ? ` Solo in ${e.s.map(i => SEASONS[i]).join(', ')}.` : ''
    return `<li><span class="odds">${e.o ? `${e.o}%` : '–'}</span>
        <div><button type="button" class="link" data-zone="${e.z}">${esc(zone.n)}</button>
        <p class="small muted">${PHASES[zone.p]}. ${esc(e.m.join('; '))}.${season}</p>
        ${e.o ? `<p class="small muted">${frequency(e.o)}</p>` : ''}</div><span class="levels">${levels(e.l)}</span></li>`
}

function specialRow(e) {
    const needs = !e.needs ? '' : e.needs === 'Champion' ? 'Dopo la Lega. ' : badges(e.needs) || `${esc(e.needs)}. `
    return `<li><span class="odds">${e.shiny ? 'Shiny' : 'Unico'}</span>
        <div><strong>${esc(e.where)}</strong><p class="small muted">${needs}${esc(e.how)}</p></div><span class="levels">${e.lv ? `Lv ${e.lv}` : ''}</span></li>`
}

const warpRows = mon => GUIDE.warp.flatMap(({ n, groups }) => groups.filter(g => g.k.includes(mon.k)).map(g =>
    `<li><span class="odds">–</span><div><button type="button" class="link" data-go="rari/warp">Warp Ride, grado ${n}</button>
        <p class="small muted">Dopo la Lega, Ultra Deep Sea.${WARP_NOTES[g.h] ?? ''}</p></div><span class="levels">Lv ${g.lv}</span></li>`))

function locationSection(mon) {
    const special = [...(DEX.special[mon.k] ?? []).map(specialRow), ...warpRows(mon)]
    const wild = rankEncounters([...(DEX.wild[mon.k] ?? [])]).map(encounterRow)
    let body = ''
    if (special.length || wild.length) {
        const rest = wild.slice(VISIBLE_ENCOUNTERS)
        body = `<ul class="rows">${[...special, ...wild.slice(0, VISIBLE_ENCOUNTERS)].join('')}</ul>
            ${rest.length ? `<details><summary>Altri ${rest.length} incontri</summary><ul class="rows">${rest.join('')}</ul></details>` : ''}`
    } else {
        const relatives = [...evolutionFamily(mon.k)].filter(k => k !== mon.k && (DEX.wild[k] || DEX.special[k] || warpRows(byKey.get(k)).length))
        body = `<p>Nella guida non risulta tra gli incontri${formEdges.has(mon.k) ? ': è una forma speciale' : ''}.</p>
            ${relatives.length ? `<p class="muted">Della sua famiglia puoi trovare:</p><div class="evo">${relatives.map(k => monButton(k)).join('')}</div>` : ''}`
    }
    return `<section><h3>Dove si trova</h3>${body}</section>`
}

/* ---------- Scheda: cattura e oggetti tenuti ---------- */

const capture = {
    hp: 100, status: 'none', turn: 1, level: 50, dark: false, water: false, owned: false, darkGrass: false,
    caught: Number(load('caught', 0)) || 0,   // l'unico valore che riguarda la partita e non il singolo lancio
}

// Il livello di partenza è quello dell'incontro più comodo, così il calcolo parte già dal caso reale.
function usualLevel(mon) {
    const [best] = rankEncounters(DEX.wild[mon.k] ?? [])
    return best ? Math.round((best.l[0] + best.l[1]) / 2) : DEX.special[mon.k]?.[0].lv ?? 50
}

const captureContext = mon => ({
    ...capture, hp: capture.hp / 100, rate: DEX.species[mon.d].c, baseHp: mon.s[0],
    netType: mon.t.some(t => ['Water', 'Bug'].includes(DEX.types[t])),
})

function captureTable(mon) {
    const rows = ODDS.rankBalls(captureContext(mon)).sort((a, b) => b.p - a.p).map(({ n, p, when }) => {
        // La Quick Ball vale solo al primo turno: ripeterla non ha senso.
        const repeat = n === 'Quick Ball' && p < 1 ? '–' : integer(ODDS.triesFor(p, .9))
        return `<tr><td><strong>${n}</strong>${when ? ` <span class="small muted">${when}</span>` : ''}</td><td class="n"><strong>${percent(p)}</strong></td><td class="n">${repeat}</td></tr>`
    }).join('')
    return `<table><thead><tr><th>Ball</th><th class="n">A lancio</th><th class="n">Lanci per il 90%</th></tr></thead><tbody>${rows}</tbody></table>`
}

const field = (label, control) => `<label class="field"><span>${label}</span>${control}</label>`
const toggle = (attrs, label, on) => `<label class="check"><input type="checkbox" ${attrs}${on ? ' checked' : ''}> ${label}</label>`

function capturePanel(mon) {
    const numeric = (key, min, max) => `<input type="number" data-capture="${key}" min="${min}" max="${max}" value="${capture[key]}" inputmode="numeric">`
    const states = { none: 'Nessuno', sleep: 'Sonno o gelo', other: 'Paralisi, veleno, scottatura' }
    return `<div data-capture-for="${mon.k}">
        <div class="fields">
            ${field(`PS rimasti: <output>${capture.hp || 1}${capture.hp ? '%' : ' PS'}</output>`, `<input type="range" data-capture="hp" min="0" max="100" step="5" value="${capture.hp}">`)}
            ${field('Stato', `<select data-capture="status">${Object.entries(states).map(([k, v]) => `<option value="${k}"${k === capture.status ? ' selected' : ''}>${v}</option>`).join('')}</select>`)}
            ${field('Livello', numeric('level', 1, 100))}
            ${field('Turno', numeric('turn', 1, 99))}
            ${field('Specie che hai catturato', numeric('caught', 0, 1025))}
        </div>
        <div class="checks">
            ${toggle('data-capture="dark"', 'Notte o grotta', capture.dark)}${toggle('data-capture="water"', 'In acqua', capture.water)}
            ${toggle('data-capture="owned"', 'Specie già presa', capture.owned)}${toggle('data-capture="darkGrass"', 'Erba scura', capture.darkGrass)}
        </div>
        <div class="table-wrap" data-capture-out>${captureTable(mon)}</div></div>`
}

function captureSection(mon) {
    capture.level = usualLevel(mon)
    return `<section><h3>Probabilità di cattura</h3><p class="calc-intro">Tasso di cattura ${DEX.species[mon.d].c} su 255. La Master Ball non fallisce mai.</p>
        ${capturePanel(mon)}<p class="small muted">Formula di Black 2: la guida della hackrom non segnala modifiche.</p></section>`
}

function onCaptureInput(input) {
    const key = input.dataset.capture
    if (!key) return
    const number = Math.min(Number(input.max), Math.max(Number(input.min), Number(input.value) || 0))
    capture[key] = input.type === 'checkbox' ? input.checked : key === 'status' ? input.value : number
    if (key === 'caught') save('caught', capture.caught)
    const panel = input.closest('[data-capture-for]')
    if (key === 'hp') panel.querySelector('output').textContent = capture.hp ? `${capture.hp}%` : '1 PS'
    panel.querySelector('[data-capture-out]').innerHTML = captureTable(byKey.get(panel.dataset.captureFor))
}

function heldSection(mon) {
    const held = DEX.held[mon.k]
    if (!held || !DEX.wild[mon.k]) return ''
    return `<section><h3>Oggetti che può tenere</h3><ul class="rows">${held.map(([name, rate]) =>
        `<li><span class="odds">${rate}%</span><span class="item-icon">${itemIcon(name)}</span><div>${withEnglish(itemName(name), name)}<p class="small muted">${esc(ROM.items[ROM.names[name]]?.[1])}</p>${rate === 1 ? '<p class="small muted">Solo nell’erba scura.</p>' : ''}</div></li>`).join('')}</ul></section>`
}

/* ---------- Scheda: lotta ---------- */

function matchupSection(mon) {
    const groups = new Map([[4, []], [2, []], [.5, []], [.25, []], [0, []]])
    DEX.types.forEach((_, attack) => {
        const factor = mon.t.reduce((acc, defense) => acc * DEX.chart[attack][defense], 1)
        groups.get(factor)?.push(attack)
    })
    const labels = { 4: '×4', 2: '×2', .5: '×½', .25: '×¼', 0: '×0' }
    const rows = [...groups].filter(([, types]) => types.length).map(([f, types]) => `<dt>${labels[f]}</dt><dd>${typeBadges(types)}</dd>`).join('')
    return `<section><h3>Danni subiti per tipo</h3><dl class="matchups">${rows}</dl><p class="small muted" style="margin-top:8px">Le abilità non sono considerate.</p></section>`
}

function statSection(mon) {
    const max = Math.max(180, ...mon.s)
    return `<section><h3>Statistiche base, totale ${total(mon)}</h3><div class="stats">${mon.s.map((v, i) =>
        `<span>${STATS[i]}</span><b>${v}</b><div class="bar"><i style="--fill:${(v / max) * 100}%"></i></div>`).join('')}</div></section>`
}

function abilitySection(mon) {
    const entry = (id, hidden) => {
        const [name, text] = DEX.abilities[id] ?? ['Sconosciuta', '']
        const [italian, description] = ROM.abilities[id] ?? [name, text]
        return `<div><dt>${withEnglish(italian, name)}${hidden ? ' <span class="muted">(nascosta)</span>' : ''}</dt><dd class="small muted">${esc(description)}</dd></div>`
    }
    return `<section><h3>Abilità</h3><dl class="abilities">${mon.a.map(id => entry(id)).join('')}${mon.h ? entry(mon.h, true) : ''}</dl></section>`
}

const MOVE_TABS = {
    lv: { label: 'Livello', head: 'Lv', rows: m => m.lv, cell: x => x || 'Evo' },
    tm: { label: 'MT e MN', head: 'MT', rows: m => m.tm, cell: machineLabel },
    mt: { label: 'Tutor', head: 'Dove', rows: m => m.mt, cell: x => DEX.tutors[x] },
    egg: { label: 'Uova', head: '', rows: m => m.egg?.map(id => ['', id]), cell: x => x },
}

function moveSection(mon) {
    const source = mon.same ? byKey.get(mon.same) : mon
    const tabs = Object.entries(MOVE_TABS).filter(([, t]) => t.rows(source)?.length)
    if (!tabs.length) return ''
    const [active, tab] = tabs.find(([key]) => key === state.tab) ?? tabs[0]
    const rows = tab.rows(source).filter(([, id]) => DEX.moves[id]).map(([x, id]) => {
        const [name, type, category, power, accuracy, pp] = DEX.moves[id]
        const [, text, effects = []] = ROM.moves[id] ?? []
        return `<tr><td>${esc(tab.cell(x))}</td><td><details class="move"><summary>${withEnglish(moveName(id), name)}</summary><p class="small">${esc(text)}</p></details>${effects.length ? `<p class="small muted">${esc(capital(effects.join(', ').toLowerCase().replace(/\bps\b/g, 'PS')))}</p>` : ''}</td><td>${typeBadge(type)}</td><td>${DEX.cats[category]}</td>
            <td class="n">${power || '–'}</td><td class="n">${accuracy && accuracy <= 100 ? accuracy : '–'}</td><td class="n">${pp}</td></tr>`
    }).join('')
    return `<h3>Mosse</h3>
        <div class="segmented move-tabs" role="group" aria-label="Come si impara">${tabs.map(([key, t]) =>
            `<button type="button" data-tab="${key}" aria-pressed="${key === active}">${t.label}</button>`).join('')}</div>
        <div class="table-wrap"><table><thead><tr><th>${tab.head}</th><th>Mossa</th><th>Tipo</th><th>Categoria</th><th class="n">Pot.</th><th class="n">Prec.</th><th class="n">PP</th></tr></thead><tbody>${rows}</tbody></table></div>`
}

/* ---------- Scheda: apertura e chiusura ---------- */

function genderText(rate) {
    if (rate < 0) return 'Senza sesso'
    if (rate === 0) return 'Solo maschio'
    if (rate === 8) return 'Solo femmina'
    return `${((rate / 8) * 100).toLocaleString('it-IT')}% femmina`
}

function openDetail(key, { focus = true } = {}) {
    const mon = byKey.get(key)
    if (!mon) return closeDetail()
    const species = DEX.species[mon.d]
    const panel = $('detail')
    const position = list.findIndex(m => m.k === key)
    const radiant = radiantOf(key)
    // Il Radiant resta scelto passando da un Pokémon all'altro, ma non tutti ne hanno uno.
    const look = state.look === 'radiant' && !radiant ? 'shiny' : state.look
    state.open = key

    panel.innerHTML = `
        <div class="detail-bar">
            <button type="button" class="btn" data-step="-1"${position > 0 ? '' : ' disabled'}>Precedente</button>
            <button type="button" class="btn" data-step="1"${position >= 0 && position < list.length - 1 ? '' : ' disabled'}>Successivo</button>
            <span class="spacer"></span>
            <button type="button" class="btn" data-look="shiny" aria-pressed="${look === 'shiny'}">Shiny</button>
            ${radiant ? `<button type="button" class="btn" data-look="radiant" aria-pressed="${look === 'radiant'}">Radiant</button>` : ''}
            <button type="button" class="btn" id="close">Chiudi</button>
        </div>
        <div class="portrait" style="--t1:${TYPE_COLORS[mon.t[0]]};--t2:${TYPE_COLORS[mon.t[1] ?? mon.t[0]]}">${sprite(mon, { animated: true })}</div>
        <div class="detail-body">
            <section class="identity">
                <h2>${esc(mon.n)}</h2>
                <p><span class="num">${number(mon)}</span> ${esc(species.genus)}</p>
                <div>${typeBadges(mon.t)}</div>
                ${radiant ? `<p class="small"><span class="radiant-name">${esc(radiant.skin)}</span> <span class="muted">è la ${RADIANTS.get(key).length > 1 ? `colorazione Radiant di ${esc(radiant.n)}` : 'sua colorazione Radiant'} nella DEFINITIVE.</span></p>` : ''}
                <p class="flavor">${esc(species.text)}</p>
                <dl class="facts">
                    <div><dt>Altezza</dt><dd>${decimal(mon.ht)} m</dd></div>
                    <div><dt>Peso</dt><dd>${decimal(mon.wt)} kg</dd></div>
                    <div><dt>Tasso di cattura</dt><dd>${species.c}</dd></div>
                    <div><dt>Sesso</dt><dd>${genderText(species.f)}</dd></div>
                </dl>
            </section>
            ${evolutionSection(mon)}${formsSection(mon)}${locationSection(mon)}${captureSection(mon)}${heldSection(mon)}${matchupSection(mon)}${statSection(mon)}${abilitySection(mon)}
            <section id="moves">${moveSection(mon)}</section>
        </div>`

    if (look !== 'normal') showLook(mon, look)
    panel.hidden = false
    panel.scrollTop = 0
    $('layout').classList.add('with-detail')
    document.body.classList.add('detail-open')
    markCurrent()
    history.replaceState(null, '', hashFor())
    if (focus) panel.focus({ preventScroll: true })
}

async function showLook(mon, look) {
    const radiant = look === 'radiant' && radiantOf(mon.k)
    if (look === 'shiny') await loadShiny()
    if (radiant) await loadRadiant(radiant)
    // Nel frattempo può essere cambiata la scheda o la colorazione.
    if (state.open !== mon.k || radiant && (state.look !== 'radiant' || radiantOf(mon.k) !== radiant)) return
    setSprite($('detail').querySelector('.portrait img'), mon, { shiny: look === 'shiny', radiant: look === 'radiant', animated: true })
}

function closeDetail() {
    const key = state.open
    state.open = null
    $('detail').hidden = true
    $('detail').innerHTML = ''
    $('layout').classList.remove('with-detail')
    document.body.classList.remove('detail-open')
    markCurrent()
    history.replaceState(null, '', hashFor())
    const origin = key && document.querySelector(`#items [data-k="${key}"]`)
    ;(origin?.querySelector('.name') ?? origin)?.focus({ preventScroll: true })
}

function markCurrent() {
    document.querySelectorAll('#items [aria-current]').forEach(el => el.removeAttribute('aria-current'))
    const el = state.open && document.querySelector(`#items [data-k="${state.open}"]`)
    if (el) el.setAttribute('aria-current', 'true')
    return el
}

function step(offset) {
    const position = list.findIndex(m => m.k === state.open)
    const next = position < 0 ? null : list[position + offset]
    if (!next) return
    while (shown < list.length && list.indexOf(next) >= shown) renderMore()
    openDetail(next.k)
    markCurrent()?.scrollIntoView({ block: 'nearest' })
}

/* ---------- Tema ---------- */

const THEME_NAMES = { nero: 'Kyurem Nero', bianco: 'Kyurem Bianco' }
const otherTheme = () => (document.documentElement.dataset.kyurem === 'nero' ? 'bianco' : 'nero')

function setTheme(theme) {
    document.documentElement.dataset.kyurem = theme
    save('theme', theme)
    const label = `Passa al tema ${THEME_NAMES[otherTheme()]}`
    $('splicer').setAttribute('aria-label', label)
    $('splicer').title = label
}

function fuse(theme) {
    if (theme === document.documentElement.dataset.kyurem) return
    $('splicer').classList.add('fusing')
    setTimeout(() => $('splicer').classList.remove('fusing'), 700)
    setTheme(theme)
}

/* ---------- Filtri ---------- */

function syncControls() {
    $('search').value = state.query
    $('gen').value = state.gen
    $('zone').value = state.zone
    $('sort').value = state.sort
    $('forms').checked = state.forms
    $('typeFilter').classList.toggle('active', state.types.length > 0)
    $('typeFilter').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', state.types.includes(Number(b.dataset.type))))
    document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === state.view))
}

function update(changes) {
    Object.assign(state, changes)
    syncControls()
    refresh()
    // Con la barra fissa l'elenco nuovo deve ripartire dall'inizio.
    toTop()
}

function toTop() {
    const top = $('layout').offsetTop - $('sections').offsetHeight
    if (scrollY > top) scrollTo(0, top)
}

function sortBy(key) {
    update(key === state.sort ? { dir: -state.dir } : { sort: key, dir: SORTS[key].dir })
}

function buildControls() {
    $('typeFilter').innerHTML = DEX.types.map((_, i) => `<button type="button" data-type="${i}" aria-pressed="false">${typeBadge(i)}</button>`).join('')
    $('gen').insertAdjacentHTML('beforeend', REGIONS.map((r, i) => `<option value="${i + 1}">Gen ${i + 1}, ${r}</option>`).join(''))
    $('sort').innerHTML = Object.entries(SORTS).map(([key, s]) => `<option value="${key}">Ordina: ${s.label}</option>`).join('')
    $('zone').insertAdjacentHTML('beforeend', Object.entries(PHASES).map(([phase, label]) =>
        `<optgroup label="${label}">${DEX.zones.map((z, i) => (z.p === phase ? `<option value="${i}">${esc(z.n)}</option>` : '')).join('')}</optgroup>`).join(''))
    $('built').textContent = new Date(DEX.built).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })
}

/* ---------- Eventi ---------- */

function bindEvents() {
    $('filters').addEventListener('submit', e => e.preventDefault())
    $('search').addEventListener('input', debounce(e => update({ query: e.target.value.trim().toLowerCase() }), 150))
    $('gen').addEventListener('change', e => update({ gen: e.target.value }))
    $('zone').addEventListener('change', e => update({ zone: e.target.value }))
    $('sort').addEventListener('change', e => update({ sort: e.target.value, dir: SORTS[e.target.value].dir }))
    $('forms').addEventListener('change', e => update({ forms: e.target.checked }))
    $('reset').addEventListener('click', () => update({ query: '', types: [], gen: '', zone: '' }))
    $('typeFilter').addEventListener('click', e => {
        const button = e.target.closest('[data-type]')
        if (!button) return
        const type = Number(button.dataset.type)
        // Un Pokémon ha al massimo due tipi: il terzo scelto sostituisce il più vecchio.
        update({ types: state.types.includes(type) ? state.types.filter(t => t !== type) : [...state.types, type].slice(-2) })
    })
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        save('view', b.dataset.view)
        update({ view: b.dataset.view })
    }))

    const results = $('results')
    results.addEventListener('click', e => {
        const sort = e.target.closest('[data-sort]')
        if (sort) return sortBy(sort.dataset.sort)
        const item = e.target.closest('[data-k]')
        if (item) openDetail(item.dataset.k)
    })
    // Al passaggio del mouse; sui touch un tocco apre la scheda e non deve cambiare lo sprite.
    if (matchMedia('(hover: hover)').matches) for (const [type, shiny] of [['mouseover', true], ['mouseout', false]]) {
        results.addEventListener(type, e => {
            const img = e.target
            if (img.tagName !== 'IMG') return
            img.dataset.hover = shiny ? '1' : ''
            const paint = () => (img.dataset.hover === '1') === shiny && setSprite(img, byKey.get(img.closest('[data-k]').dataset.k), { shiny })
            if (shiny) loadShiny().then(paint)
            else paint()
        })
    }

    $('detail').addEventListener('click', e => {
        const button = e.target.closest('button')
        if (!button) return
        const { k, step: offset, tab, zone, look, go } = button.dataset
        if (button.id === 'close') closeDetail()
        else if (look) {
            state.look = state.look === look ? 'normal' : look
            $('detail').querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === state.look))
            showLook(byKey.get(state.open), state.look)
        }
        else if (k) openDetail(k)
        else if (offset) step(Number(offset))
        else if (tab) {
            state.tab = tab
            $('moves').innerHTML = moveSection(byKey.get(state.open))
            $('moves').querySelector(`[data-tab="${tab}"]`).focus({ preventScroll: true })
        }
        else if (zone || go) {
            // Sugli schermi stretti la scheda copre la pagina: la chiudo per mostrare la destinazione.
            if (matchMedia('(max-width: 1099px)').matches) closeDetail()
            goTo(go ?? `zone/${zone}`)
        }
    })
    // Il calcolatore di cattura vive sia nella scheda sia nella pagina delle probabilità.
    document.addEventListener('input', e => onCaptureInput(e.target))

    $('splicer').addEventListener('click', () => fuse(otherTheme()))
    document.querySelectorAll('[data-set-theme]').forEach(half => half.addEventListener('click', () => fuse(half.dataset.setTheme)))

    document.addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const typing = e.target.matches('input, select, textarea')
        if (e.key === 'Escape' && state.open) closeDetail()
        else if (typing) return
        else if (e.key === '/') {
            e.preventDefault()
            ;(state.section === 'pokedex' ? $('search') : $('page').querySelector('input[type="search"]'))?.focus()
        }
        else if (state.open && e.key === 'ArrowLeft') step(-1)
        else if (state.open && e.key === 'ArrowRight') step(1)
    })
    // Finché la testata è visibile la scheda ha meno spazio: senza questo il fondo uscirebbe dallo schermo.
    const fitDetail = () => $('layout').style.setProperty('--header-visible', `${Math.max($('sections').offsetHeight, $('layout').offsetTop - scrollY)}px`)
    addEventListener('scroll', fitDetail, { passive: true })
    addEventListener('resize', fitDetail)
    fitDetail()
    addEventListener('popstate', () => readHash())
    addEventListener('hashchange', () => location.hash !== hashFor() && location.hash !== '' && readHash())
    new IntersectionObserver(([entry]) => entry.isIntersecting && renderMore(), { rootMargin: '600px' }).observe($('sentinel'))
}

// Parte quando sono pronti anche odds.js e guide.js, caricati dopo questo file.
document.addEventListener('DOMContentLoaded', () => {
    setTheme(document.documentElement.dataset.kyurem)
    buildControls()
    buildSections()
    bindEvents()
    // Una nuova versione dell'artefatto ricarica la pagina: filtri e calcolatori ripartono da dove erano.
    const hot = self.claude?.hot
    const start = ({ dex, pages, calc, odds } = {}) => {
        Object.assign(state, dex)
        for (const [id, values] of Object.entries(pages ?? {})) if (filters[id]) Object.assign(filters[id], values)
        Object.assign(capture, calc)
        Object.assign(hunt, odds)
        syncControls()
        refresh()
        readHash({ focus: false })
        SYNC.start()
    }
    hot?.snapshot?.(() => {
        const { query, types, gen, zone, sort, dir, forms } = state
        return { dex: { query, types, gen, zone, sort, dir, forms }, pages: filters, calc: capture, odds: hunt }
    })
    if (hot?.ready) hot.ready(data => start(data ?? {}))
    else start(hot?.data ?? {})
})
