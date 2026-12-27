// Estrae dalla guida ufficiale (e dalle fonti della community) tutto ciò che non è Pokédex:
// allenatori, strutture, oggetti, MT, tutor, limiti di livello, Warp Ride, oggetti tenuti, Radiant.

const ENTITIES = { '&#x27;': "'", '&#39;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' }
export const text = html => html.replace(/<[^>]+>/g, '').replace(/&(#x27|#39|quot|lt|gt|amp);/g, e => ENTITIES[e]).trim()
export const icon = html => html.match(/img\/([0-9a-f]+)\.png/)?.[1] ?? null

const COMMUNITY = 'https://raw.githubusercontent.com/B4Yaa/boundless-black-2/HEAD/docs'
const RADIANT = 'https://fari-vii.github.io/radiant-dex-bb2/dex.js'
const plain = name => name.toLowerCase().replace(/[^a-z0-9]/g, '')
// Il font del gioco ha due glifi speciali per "PK" e "MN".
const label = html => text(html ?? '').replace('⒆⒇', 'PKMN')

const NATURES = new Set('Hardy Lonely Brave Adamant Naughty Bold Docile Relaxed Impish Lax Timid Hasty Serious Jolly Naive Modest Mild Quiet Bashful Rash Calm Gentle Sassy Careful Quirky'.split(' '))

async function download(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Fonte non raggiungibile (HTTP ${res.status}): ${url}`)
    return res
}

/* ---------- Squadre ---------- */

export function teamReader(keyByName, moves, warnings) {
    const moveIds = new Map(Object.entries(moves).map(([id, [name]]) => [plain(name), Number(id)]))
    moveIds.set('electricterrain', moveIds.get('electerrain'))   // la guida lo abbrevia in un posto solo
    const pokemonKey = name => {
        const key = keyByName.get(name) ?? keyByName.get(name.replace(/^(Spring|Summer|Autumn|Winter|East|West) /, ''))
        if (!key) warnings.push(`squadra: Pokémon sconosciuto "${name}"`)
        return key ?? name
    }
    // [chiave, livello, scarto di difficoltà, abilità, oggetto, natura, mosse]
    const pokemon = html => {
        const name = text(html.match(/class="pname">(.*?)<span class="plv"/s)[1])
        const level = html.match(/<span class="plv"(?: data-lv="\d+" data-dl="(\d+)")?>Lv (\d+)/)
        const held = text(html.match(/<span class="held">(.*?)<\/span>/s)?.[1] ?? '')
        const facts = [...html.matchAll(/<span class="fact">(.*?)<\/span>/gs)].map(m => text(m[1])).filter(f => f && f !== held)
        const learned = [...html.matchAll(/<span class="dot"[^>]*><\/span>(.*?)<\/li>/gs)].map(m => moveIds.get(plain(text(m[1]))) ?? text(m[1]))
        const abilities = facts.filter(f => !NATURES.has(f)).join(', ')
        return [pokemonKey(name), level ? Number(level[2]) : 0, Number(level?.[1] ?? 0), abilities, held, facts.find(f => NATURES.has(f)) ?? '', learned]
    }
    const pokemonList = html => html.split('<div class="poke">').slice(1).map(pokemon)

    // Ogni posto in squadra è una lista di varianti: una sola se il Pokémon è fisso.
    const slots = html => {
        const team = []
        for (const part of html.split(/(?=<div class="vcard")/)) {
            const variant = part.match(/^<div class="vcard" data-v="(\d+)"/)?.[1]
            const [first, ...rest] = pokemonList(part)
            if (!first) continue
            if (variant > 0) team.at(-1).push(first)
            else team.push([first])
            team.push(...rest.map(p => [p]))
        }
        return team
    }
    // Alcuni allenatori cambiano la squadra intera (un riquadro per versione), altri un solo Pokémon.
    const teams = (html, labels) => html.split('<div class="party-grid"').slice(1)
        .map((grid, i, all) => ({ ...(all.length > 1 && { l: labels[i] ?? `Versione ${i + 1}` }), t: slots(grid) }))
    return { pokemonKey, teams, moveId: name => moveIds.get(plain(name)) }
}

const identity = html => ({
    c: label(html.match(/class="tclass">(.*?)<\/p>/s)?.[1]),
    n: label(html.match(/class="tname">(.*?)<\/p>/s)?.[1]),
    ...(html.includes('class="cap"') && { cap: text(html.match(/class="cap">(.*?)<\/span>/s)[1]) }),
    ...(html.includes('class="tag"') && { tag: text(html.match(/class="tag">(.*?)<\/span>/s)[1]) }),
})
const chips = html => [...html.matchAll(/<button class="vchip"[^>]*data-pick[^>]*>(.*?)<\/button>/gs)].map(m => text(m[1]))

export function parseTrainers(html, reader) {
    return html.split('<section class="place"').slice(1).flatMap(section => {
        const place = text(section.match(/<h2>(.*?)<\/h2>/s)[1])
        return section.split('<article class="trainer"').slice(1).map(article => {
            const attrs = article.slice(0, article.indexOf('>'))
            const variants = chips(article)
            return {
                z: place, p: attrs.match(/data-phase="([^"]+)"/)[1], ...identity(article),
                ...(attrs.includes('by-starter') && { st: 1 }),
                ...(variants.includes('Challenge Mode') ? { ch: 1 } : variants.length && { v: variants }),
                teams: reader.teams(article, variants),
            }
        })
    })
}

/* ---------- Strutture di lotta ---------- */

export function parseVenues(html, reader) {
    // I set della Battle Subway si ripetono fra i treni: li tengo una volta sola e li richiamo per indice.
    const sets = []
    const setIndex = new Map()
    const setId = title => {
        if (!setIndex.has(title)) {
            const [, name, build] = title.match(/^(.*?): (.*)$/s) ?? [, title, '']
            setIndex.set(title, sets.push([reader.pokemonKey(name), build.replaceAll(' · ', ', ').replaceAll(' / ', ', ')]) - 1)
        }
        return setIndex.get(title)
    }
    const venues = html.split('<section class="place venue">').slice(1).map(section => {
        const venue = {
            n: text(section.match(/<h2>(.*?)<\/h2>/s)[1]),
            week: [...section.matchAll(/<div class="day"><b>(.*?)<\/b><span>(.*?)<\/span>/gs)].map(m => [text(m[1]), text(m[2])]),
            tiers: [...section.matchAll(/data-tier-pick="\d+"[^>]*>(.*?)<\/button>/gs)].map(m => text(m[1])),
            groups: [],
        }
        let tier = null, heading = '', note = ''
        const group = () => {
            const last = venue.groups.at(-1)
            if (last && last.tier === tier && last.h === heading) return last
            return venue.groups[venue.groups.push({ tier, h: heading, note, tables: [], list: [] }) - 1]
        }
        for (const [token] of section.matchAll(/<div data-tier-only="\d+"|<h3 class="sport">.*?<\/h3>|<table class="subtable">.*?<\/table>|<article class="trainer".*?<\/article>/gs)) {
            if (token.startsWith('<div')) { tier = Number(token.match(/\d+/)[0]); heading = note = '' }
            else if (token.startsWith('<h3')) {
                note = text(token.match(/<small>(.*?)<\/small>/s)?.[1] ?? '').replaceAll(' · ', ', ')
                heading = text(token.replace(/<small>.*?<\/small>/s, ''))
            }
            else if (token.startsWith('<table')) {
                group().tables.push([...token.matchAll(/<tr>(.*?)<\/tr>/gs)].map(m => [...m[1].matchAll(/<t[hd]>(.*?)<\/t[hd]>/gs)].map(c => text(c[1]))))
            }
            else {
                const teams = reader.teams(token, chips(token))
                const who = text(token.match(/<details class="snames">.*?<p>(.*?)<\/p>/s)?.[1] ?? '')
                const info = text(token.match(/class="tnames">(.*?)<\/p>/s)?.[1] ?? '')
                const pool = [...token.matchAll(/<span class="sset" title="([^"]*)"/g)].map(m => setId(text(m[1])))
                group().list.push({
                    ...identity(token), ...(info && { info }), ...(who && { who }), ...(pool.length && { pool }),
                    ...(teams.length && { teams }),
                })
            }
        }
        return venue
    })
    return { venues, sets }
}

/* ---------- Oggetti, MT, limiti, Warp Ride ---------- */

const stage = badge => (!badge || /any time/i.test(badge) ? 0 : /champion/i.test(badge) ? 9 : parseInt(badge, 10) || 0)

// Tutte le tabelle "Where to find it": { nome, icona, dove, medaglie richieste (9 = dopo la Lega) }.
export function parseKit(html) {
    return html.split(/<h2>/).slice(1).map(part => {
        const rows = []
        let when = 0
        for (const m of part.matchAll(/<div class="kigroup"><b>(.*?)<\/b>|<div class="kirow">(.*?)(?=<div class="kirow">|<div class="kiset">|<div class="kigroup">|<\/section>|$)|<div class="kiset"><p>(.*?)<\/p><ul>(.*?)<\/ul>/gs)) {
            const [, group, row, where, set] = m
            if (group) when = stage(text(group))
            else if (row) rows.push({
                n: text(row.match(/<b>(.*?)<\/b>/s)[1]), i: icon(row), w: text(row.match(/<\/b><span>(.*?)<\/span>/s)?.[1] ?? ''),
                b: row.includes('kibadge') ? stage(text(row.match(/<strong>(.*?)<\/strong>/s)?.[1] ?? '')) : when,
            })
            else for (const [, li] of set.matchAll(/<li>(.*?)<\/li>/gs)) rows.push({ n: text(li), i: icon(li), w: text(where), b: when })
        }
        return { t: text(part.slice(0, part.indexOf('</h2>'))), rows }
    })
}

export const parseCaps = html => [...html.matchAll(/<span class="lcstage">(.*?)<\/span><b[^>]*>(.*?)<\/b><span class="lcuntil">(.*?)<\/span>/gs)]
    .map(([, , cap, until]) => ({ lv: Number(cap.match(/\d+/)?.[0]) || null, boss: text(until).replace('until you beat ', '') }))

export function parseWarp(html, reader) {
    return html.split('<section class="keyitems wrgrade">').slice(1).map(section => {
        const names = part => [...part.matchAll(/<span class="icon">.*?<\/span><span>(.*?)<\/span>/gs)].map(m => reader.pokemonKey(text(m[1])))
        const [head, ...parts] = section.split('<h3>')
        const levels = html => text(html).match(/Lv ([\d–-]+)/)?.[1] ?? ''
        return {
            n: Number(head.match(/<h2>Grade (\d)/)[1]),
            groups: parts.length
                ? parts.map(p => ({ h: text(p.slice(0, p.indexOf('<small>'))), lv: levels(p.slice(0, p.indexOf('</h3>'))), k: names(p) }))
                : [{ h: '', lv: levels(head.match(/<p>(.*?)<\/p>/s)[1]), k: names(head) }],
        }
    })
}

/* ---------- Fonti della community ---------- */

export async function community(keyByName) {
    const [held, items, page] = await Promise.all([
        download(`${COMMUNITY}/data/wild-held-items.json`).then(r => r.json()),
        download(`${COMMUNITY}/data/items-game.json`).then(r => r.json()),
        download(`${COMMUNITY}/en/tms/index.html`).then(r => r.text()),
    ])
    const known = new Set(keyByName.values())
    // Tre caselle per specie: 50%, 5% e 1%. Se le prime due coincidono l'oggetto è garantito.
    const holding = {}
    for (const [key, ids] of Object.entries(held.byKey)) {
        if (!known.has(key)) continue
        const [common, rare, dark] = ids
        const rates = common && common === rare ? [[common, 100]] : common === rare ? [] : [[common, 50], [rare, 5], [dark, 1]]
        const list = rates.filter(([id]) => id).map(([id, rate]) => [held.items[id].names.en, rate])
        if (list.length) holding[key] = list
    }
    const machines = {}
    for (const [, name, where] of page.matchAll(/<dt>((?:TM|HM)\d+ .*?)<\/dt><dd>(.*?)<\/dd>/gs)) {
        machines[text(name)] = [...where.matchAll(/<li>(.*?)<\/li>/gs)].map(m => text(m[1]).replaceAll(' — ', ', ')).join('; ')
    }
    const tutors = items.groups.map(g => ({ z: g.locationEn, shard: g.color, moves: g.moves.map(m => [m.moveId, m.cost]) }))
    return { holding, machines, tutors }
}

// Il catalogo dei Radiant è uno script: ne leggo solo il JSON, senza eseguirlo.
export async function radiant(mons, warnings) {
    const source = await download(RADIANT).then(r => r.text())
    const list = JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1))
    const keys = new Set(mons.map(m => m.k))
    // Le due guide numerano le forme in modo diverso: le aggancio per specie e posizione della forma.
    const prefix = new Map(mons.map(m => [m.d, m.k.split('-')[0]]))
    return list.map(({ id, n, name, skin, tags, partner, img }) => {
        const exact = `${prefix.get(n)}-${id.split('-')[1]}`
        if (!prefix.has(n)) warnings.push(`Radiant senza Pokémon: ${name}`)
        if (!/^[\w+/=]+$/.test(img[0].p)) throw new Error(`Immagine Radiant non valida: ${name}`)
        return { k: keys.has(exact) ? exact : `${prefix.get(n)}-0`, exact: keys.has(exact), d: n, n: name, skin, tags, ...(partner && { with: partner }), png: img[0].p }
    })
}
