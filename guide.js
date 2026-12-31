// Le sezioni della guida oltre al Pokédex. Ogni sezione dichiara i suoi filtri e come disegnare i risultati:
// il resto (navigazione, indirizzi, caricamento a blocchi) è in comune, in fondo al file.

const GUIDE = window.GUIDE
const DAYS = { Sun: 'Domenica', Mon: 'Lunedì', Tue: 'Martedì', Wed: 'Mercoledì', Thu: 'Giovedì', Fri: 'Venerdì', Sat: 'Sabato' }
const MODES = { easy: 'Facile', normal: 'Normale', challenge: 'Challenge' }
const STARTERS = ['Snivy', 'Tepig', 'Oshawott']
const PLACE = new Map(DEX.zones.map((z, i) => [z.n, i]))
// "Virbank Complex: outer" e "Dark Cave (zona 2)" sono parti dello stesso luogo.
const placeOf = zone => zone.split(': ')[0].replace(/ \(zona \d+\)$/, '')

/* ---------- Mattoni comuni ---------- */

const option = (value, label, current) => `<option value="${esc(value)}"${String(value) === String(current) ? ' selected' : ''}>${esc(label)}</option>`
const options = (entries, current) => entries.map(([value, label]) => option(value, label, current)).join('')
const searchBox = (label, value) => `<input type="search" data-f="q" placeholder="${label}" aria-label="${label}" autocomplete="off" value="${esc(value)}">`
const select = (name, label, entries, current) => `<select data-f="${name}" aria-label="${label}">${options(entries, current)}</select>`
const segmented = (name, label, entries, current) => `<div class="segmented" role="group" aria-label="${label}">${entries.map(([value, text]) =>
    `<button type="button" data-set="${name}" data-value="${value}" aria-pressed="${value === current}">${text}</button>`).join('')}</div>`
const external = (url, label) => `<a href="${url}" target="_blank" rel="noopener">${label}</a>`
const smallMon = key => {
    const mon = byKey.get(key)
    return mon ? `<button type="button" class="chip" data-k="${key}">${sprite(mon)}${esc(mon.n)}</button>` : `<span class="chip">${esc(key)}</span>`
}
const needsText = badges => (badges === undefined ? '' : badges === 9 ? 'Dopo la Lega' : badges === 0 ? 'Da subito' : `Con ${badges} ${badges === 1 ? 'medaglia' : 'medaglie'}`)
const has = (haystack, query) => query.toLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word))
const table = ([head, ...rows]) => `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`

const BADGE_OPTIONS = [...Array(9).keys()].map(n => [n, `${n} ${n === 1 ? 'medaglia' : 'medaglie'}`]).concat([[9, 'Campione della Lega']])

/* ---------- Squadre degli allenatori ---------- */

const REGULAR = /^(Youngster|Lass|Hiker)$/
const isBoss = t => t.n !== 'Grunt' && !REGULAR.test(t.c)
    && (/Leader|Elite Four|Champion|Pokémon Trainer|PKMN Trainer|Boss|Admin|GAME FREAK|President|Executive|Mother Beast|^Team |Mystery Man|Elder|Kimono/.test(t.c) || ['Lt.', 'Wattson', 'Brycen', 'Crasher'].includes(t.c) || t.n === 'Serena')

const shownLevel = (level, delta, mode) => (mode === 'easy' ? Math.max(1, level - delta) : mode === 'challenge' ? level + delta : level)

function pokemonCard([key, level, delta, ability, item, nature, moves], mode) {
    const mon = byKey.get(key)
    const learned = moves.map(id => {
        const move = DEX.moves[id]
        return move ? `<li style="--type:${TYPE_COLORS[move[1]]}" title="${esc([`${move[0]}, ${DEX.types[move[1]]}`, ROM.moves[id]?.[1], ROM.moves[id]?.[2].join(', ')].filter(Boolean).join('. '))}">${esc(moveName(id))}</li>` : `<li>${esc(id)}</li>`
    }).join('')
    return `<li class="member"><button type="button" class="member-face" data-k="${key}" aria-label="Apri ${esc(mon?.n ?? key)}">${mon ? sprite(mon) : ''}</button>
        <div><p><strong>${esc(mon?.n ?? key)}</strong> <span class="levels">Lv ${shownLevel(level, delta, mode)}</span></p>${mon ? typeBadges(mon.t) : ''}
        <p class="small muted">${[ability && abilityName(ability), item && `tiene ${itemName(item)}`, nature && `natura ${NATURES[nature] ?? nature}`].filter(Boolean).map(esc).join(', ')}</p>
        <ul class="moves">${learned}</ul></div></li>`
}

// Riduce le tre forme di variante (starter, difficoltà, versioni) a un elenco di squadre con un'etichetta.
function teamsOf(trainer, { mode, starter }) {
    return trainer.teams.flatMap(({ l, t }) => {
        const versions = trainer.st ? [Number(starter)] : trainer.ch ? [mode === 'challenge' ? 1 : 0]
            : trainer.v && t.some(slot => slot.length > 1) ? trainer.v.map((_, i) => i) : [0]
        return versions.map(i => ({ label: l ?? (versions.length > 1 ? trainer.v[i] : ''), team: t.map(slot => slot[i] ?? slot[0]) }))
    })
}

// Dalla ROM, nello stesso ordine della guida: [ritratto, classe, nome, strumenti usati in lotta, premio].
const TRAINER_ROM = new Map(GUIDE.trainers.map((t, i) => [t, ROM.trainers[i]]))
const trainerName = t => TRAINER_ROM.get(t)[2]
const trainerTitle = t => (t.n === 'Grunt' || !TRAINER_ROM.get(t)[1].includes(trainerName(t)) ? `${TRAINER_ROM.get(t)[1]} ${trainerName(t)}` : TRAINER_ROM.get(t)[1])

function trainerCard(trainer, filters) {
    const [face, , , used, prize] = TRAINER_ROM.get(trainer)
    const english = trainer.n === trainer.c ? trainer.c : `${trainer.c} ${trainer.n}`
    const uses = [...Map.groupBy(used, id => id)].map(([id, list]) => `${list.length > 1 ? `${list.length} ` : ''}${itemLabel(id)}`)
    const team = ({ label, team }) => `${label ? `<p class="variant">${esc(label)}</p>` : ''}<ul class="team">${team.map(p => pokemonCard(p, filters.mode)).join('')}</ul>`
    const [first, ...others] = teamsOf(trainer, filters)
    return `<article class="trainer"><div class="trainer-head">${face === null ? '' : `<img class="face" src="${pngData(window.ROM_IMAGES.faces[face])}" alt="" loading="lazy">`}
        <div><h3>${esc(trainerTitle(trainer))} ${trainerTitle(trainer) === english ? '' : `<span class="small muted">${esc(english)}</span>`}</h3>
        <p class="small muted">${[trainer.z, stageName(trainer), trainer.tag && TAGS(trainer.tag)].filter(Boolean).map(esc).join('. ')}.</p>
        ${uses.length || prize ? `<p class="small muted">${[uses.length && `In lotta usa ${uses.join(', ')}.`, prize && `Dopo la lotta ti dà ${itemLabel(prize)}.`].filter(Boolean).map(esc).join(' ')}</p>` : ''}</div></div>
        ${team(first)}${others.length ? `<details><summary>${others.length === 1 ? 'Un’altra squadra' : `Altre ${others.length} squadre`} possibili</summary>${others.map(team).join('')}</details>` : ''}</article>`
}

const TAGS = tag => tag.replace('Multi battle with', 'Lotta multipla con').replace('Multi battle', 'Lotta multipla').replace('Double battle', 'Lotta doppia')
    .replace('Triple battle', 'Lotta tripla').replace('Rotation battle', 'Lotta a rotazione').replace(/ and /g, ' e ').replace(/ or /g, ' o ')
const stageName = t => (t.p === 'johto' ? 'Johto' : /^Pre-/.test(t.cap) ? `Prima di ${t.cap.slice(4)}` : t.p === 'post' ? 'Dopo la Lega' : '')

const trainerText = new Map(GUIDE.trainers.map(t => [t, [t.c, t.n, t.z, ...TRAINER_ROM.get(t).slice(1, 3), placeName(placeOf(t.z)), ...t.teams.flatMap(({ t }) => t.flat().map(p => byKey.get(p[0])?.n ?? p[0]))].join(' ').toLowerCase()]))

/* ---------- Percorso ---------- */

// Testi miei: cosa fare in ogni tappa. Luoghi, tetti di livello, lotte e oggetti vengono invece dai dati.
const STEPS = [
    'Prima di uscire di casa parla con tua madre: è lì che scegli tra Facile, Normale e Challenge. Al belvedere Bianca ti dà lo starter, poi sul Route 19 il DexNav. Al Floccesy Ranch affronta il rivale e ritrova Herdier; Alder ti avvisa quando la palestra apre.',
    'Batti l’Hiker che blocca il Route 20. A Virbank la palestra è senza corrente: al Virbank Complex convinci i tre operai lottando, poi all’ingresso ti aspetta Lt. Surge.',
    'Gira il primo film ai Pokéstar Studios: dopo, Stu Deeoh ti regala Cosplay Pikachu. Al porto batti la recluta Plasma, ricevi HM01 Cut e salpa per Castelia, dove Iris ti porta alle Castelia Sewers.',
    'Sul Route 4 batti Colress: ti dà la Key Stone, quindi da qui hai le Mega. A Nimbasa completa la vecchia palestra delle montagne russe per aprire quella nuova; Valerie ti sfida davanti alla ruota.',
    'Bianca ti dà HM02 Fly sul Route 5, e Charles libera il ponte con una lotta tripla o a rotazione. A Driftveil batti Rood ed entra nella casa degli ex Plasma: c’è lo Zorua di N, che serve per un segreto.',
    'Vinci il primo torneo del PWT con Clay, poi sali sulla Plasma Frigate ormeggiata al molo. Cheren ti dà HM03 Surf sul Route 6; attraversa la Chargestone Cave fino a Mistralton.',
    'Dalla Prof. Juniper alla Celestial Tower prendi il Lucky Egg, poi vola a Lentimas e attraversa la Reversal Mountain con Bianca. Drayden lotta in tripla o a rotazione: porta almeno tre Pokémon pronti.',
    'Opelucid viene congelata: batti Zinzolin e la Shadow Triad, che rubano i DNA Splicers. Poi raggiungi Humilau a nord di Undella.',
    'Colress ti apre la strada sul Route 22. Seaside Cave, Plasma Frigate, Giant Chasm: Kyurem fuso e Ghetsis arrivano di seguito, quindi cura la squadra prima. Alla Victory Road N ti dà Waterfall. I Superquattro si affrontano nell’ordine che vuoi.',
]
const AFTER = [
    ['N’s Castle', 'Entra dal passaggio nella Victory Road e batti N nella sala del trono: ti lascia la pietra del drago.'],
    ['Dragonspiral Tower', 'Porta la pietra in cima e cattura Zekrom o Reshiram.'],
    ['Wellspring Cave', 'Se il Team Skull blocca il Route 3, libera Lillie nella grotta.'],
    ['Nuvema Town', 'Visita la casa di Hilbert o Hilda, parla con la madre e incontra N fuori.'],
    ['Nimbasa City', 'Chiama Bianca con lo Xtransceiver, poi sali sulla ruota panoramica con N.'],
    ['Castelia City', 'N ti aspetta al molo di Liberty Garden: la barca porta a Olivine City, in Johto.'],
]
const JOHTO = [
    ['Chuck', 'Cianwood City', 'Ferma la cascata con l’argano. Dopo la vittoria riparlagli: ti dà la SecretPotion per Amphy.'],
    ['Jasmine', 'Olivine City', 'Portale la SecretPotion in cima al faro, poi torna in palestra.'],
    ['Morty', 'Ecruteak City', 'Prima scendi nella Burned Tower: i tre cani leggendari fuggono e cominciano a vagare per Johto.'],
    ['Falkner', 'Violet City', 'Batti il saggio in cima alla Sprout Tower.'],
    ['Bugsy', 'Azalea Town', 'Parla con Kurt, poi scendi nello Slowpoke Well contro il Team Flare.'],
    ['Whitney', 'Goldenrod City', 'Recupera Miltank nei sotterranei. Dopo la lotta piange: avviati all’uscita e poi riparlale per la medaglia.'],
    ['Pryce', 'Mahogany Town', 'Lago d’ira, Gyarados rosso e covo del Team Flare sotto il negozio di souvenir.'],
    ['Clair', 'Blackthorn City', 'Libera la Dragon’s Den dal Team Rocket e supera il quiz dell’anziano.'],
    ['Radio Tower', 'Goldenrod City', 'Batti Lysandre, cattura Xerneas a Ilex Forest e torna in cima con Xerneas in squadra.'],
    ['Bell Tower', 'Ecruteak City', 'Libera la città dal Team Rocket e segui N fino alla riunione con l’eroe: solo dopo si apre la via per la Lega.'],
    ['Lance', 'Indigo Plateau', 'Will, Koga, Bruno e Karen in quest’ordine, poi il Campione.'],
    ['Red', 'Mt. Silver Summit', 'La lotta più dura del gioco: arriva fino al livello 103.'],
]

// I luoghi senza Pokémon selvatici portano alla mappa; quelli senza mappa (le palestre) agli allenatori.
const placeLink = name => {
    const index = PLACE.get(name) ?? DEX.zones.findIndex(z => placeOf(z.n) === name), town = PLACE_BY_EN.get(name)
    return `<button type="button" class="link" ${index >= 0 ? `data-go="zone/${index}"` : town ? `data-go="mappe/${mainMap(town).id}"` : `data-go="allenatori" data-q="${esc(name)}"`}>${esc(name)}</button>`
}
const bossLink = t => {
    const top = Math.max(...teamsOf(t, { mode: load('f:mode', 'normal'), starter: load('f:starter', '0') })[0].team.map(p => p[1]))
    return `<li><button type="button" class="link" data-go="allenatori" data-q="${esc(`${t.n} ${t.z}`)}">${esc(trainerTitle(t))}</button> <span class="small muted">${esc(t.z)}, fino a Lv ${top}</span></li>`
}

function pathPage({ badges }) {
    const now = Number(badges)
    const stages = GUIDE.caps.slice(0, 9).map(({ lv, boss }, i) => {
        const met = GUIDE.trainers.filter(t => t.cap === `Pre-${boss}` || (i === 0 && !t.cap && t.p === 'pre'))
        const places = [...new Set(met.map(t => t.z))]
        const unlocks = [...GUIDE.kit.filter(s => ['Tools', 'Cosplay Pikachu Costumes'].includes(s.t)).flatMap(s => s.rows), ...GUIDE.machines].filter(r => r.b === i && !/Shopping Mall|Game Corner/.test(r.w))
        const status = i < now ? 'Fatta' : i === now ? 'Sei qui' : ''
        return `<details class="stage"${i === now ? ' open' : ''}><summary><strong>Verso ${boss}</strong> <span class="cap">tetto Lv ${lv}</span> <span class="muted">${status}</span></summary>
            <p class="prose">${STEPS[i]}</p>
            <h4>Luoghi con allenatori</h4><p>${places.map(placeLink).join(', ')}</p>
            <h4>Lotte importanti</h4><ul class="plain">${met.filter(isBoss).map(bossLink).join('')}</ul>
            ${unlocks.length ? `<h4>Cosa si sblocca con ${i === 1 ? '1 medaglia' : `${i} medaglie`}</h4><ul class="plain">${unlocks.map(r => `<li><strong>${esc(r.n)}</strong> <span class="small muted">${esc(r.w)}</span></li>`).join('')}</ul>` : ''}
            ${i === 6 ? '<p class="small muted">Con 6 medaglie il nono negozio dello Shopping Mall vende 43 MT nuove a $10.000 l’una.</p>' : ''}</details>`
    }).join('')
    const cap = GUIDE.caps[now]
    return `<p class="callout">${cap?.lv ? `Il tuo tetto è il <strong>livello ${cap.lv}</strong>, finché non batti ${cap.boss}. Vale in tutte e tre le difficoltà.` : 'Sei Campione: nessun limite di livello.'}</p>
        <div class="stages">${stages}
        <details class="stage"${now === 9 ? ' open' : ''}><summary><strong>Dopo la Lega, verso Johto</strong> <span class="cap">nessun tetto</span></summary>
            <ol class="steps">${AFTER.map(([place, what]) => `<li><strong>${placeLink(place)}</strong> ${what}</li>`).join('')}</ol></details>
        <details class="stage"${now === 9 ? ' open' : ''}><summary><strong>Johto, fino a Red</strong> <span class="cap">nessun tetto</span></summary>
            <ol class="steps">${JOHTO.map(([who, place, what]) => `<li><strong>${who}</strong>, ${placeLink(place)}. ${what}</li>`).join('')}</ol></details></div>`
}

/* ---------- Zone ---------- */

const byZone = Map.groupBy(Object.entries(DEX.wild).flatMap(([k, list]) => list.map(e => ({ ...e, k }))), e => e.z)
const SPECIAL = Object.entries(DEX.special).flatMap(([k, list]) => list.map(e => ({ ...e, k })))
const mentions = (text, place) => new RegExp(`${place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w| \\(Johto\\))`).test(text ?? '')

function zonePage({ zone }) {
    const { n, p } = DEX.zones[zone]
    const place = placeOf(n)
    const groups = Map.groupBy((byZone.get(Number(zone)) ?? []).flatMap(e => e.m.map(m => ({ ...e, m }))), e => e.m)
    const tables = [...groups].map(([method, list]) => `<h3>${esc(method)}</h3>${table([['Pokémon', 'Livello', 'Apparizione', 'Al 90% entro', 'Shiny di questa specie', 'Stagione'],
        ...list.toSorted((a, b) => (b.o ?? 0) - (a.o ?? 0)).map(e => [smallMon(e.k), levels(e.l), e.o ? `<strong>${e.o}%</strong>` : '–',
            e.o ? `${ODDS.triesFor(e.o / 100, .9)} incontri` : '–', e.o ? oneIn((e.o / 100) * ODDS.shinyChance({ nav: false })) : '–', e.s ? e.s.map(i => SEASONS[i]).join(', ') : 'tutto l’anno'])])}`)
    const special = SPECIAL.filter(e => mentions(e.where, place))
    const loot = [...GUIDE.kit.filter(s => s.t !== 'Cheats').flatMap(s => s.rows), ...GUIDE.machines].filter(r => mentions(r.w, place))
    const trainers = GUIDE.trainers.filter(t => placeOf(t.z) === place)
    const map = MAP_OF_ZONE.get(Number(zone)) ?? (PLACE_BY_EN.has(place) && mainMap(PLACE_BY_EN.get(place)).id)
    return `<h2>${esc(n)}</h2><p class="muted">${PLACE_BY_EN.has(place) ? `${esc(placeName(place))}. ` : ''}${PHASES[p]}. ${map ? `<button type="button" class="link" data-go="mappe/${map}">Mappa, strumenti e negozi</button>. ` : ''}<button type="button" class="link" data-dex-zone="${zone}">Filtra il Pokédex per questa zona</button></p>
        ${tables.join('')}
        ${groups.has('Hidden Grotto') || [...groups.keys()].some(m => m.startsWith('Hidden')) ? '<p class="small muted">Per gli Hidden Grotto la guida elenca i Pokémon ma non le percentuali. Vedi le <button type="button" class="link" data-go="probabilita">probabilità di rinnovo</button>.</p>' : ''}
        ${special.length ? `<h3>Incontri unici</h3><ul class="rows">${special.map(rareRow).join('')}</ul>` : ''}
        ${loot.length ? `<h3>Oggetti e MT</h3><ul class="rows">${loot.map(itemRow).join('')}</ul>` : ''}
        ${trainers.length ? `<h3>Allenatori</h3><p>${trainers.length} in zona. <button type="button" class="link" data-go="allenatori" data-q="${esc(place)}">Vedi le squadre</button></p>` : ''}`
}

/* ---------- Oggetti, MT e tutor ---------- */

const KINDS = { 'Tools': 'Strumenti e MN', 'Form Items': 'Per le forme', 'Mega Stones': 'Megapietre', 'Cosplay Pikachu Costumes': 'Costumi di Pikachu', 'Evolution Items': 'Per evolvere', 'Stat Items': 'Per le statistiche', 'Battle Items': 'Per la lotta', 'Cheats': 'Trucchi della Wii' }
const SHARDS = { red: 'Red', blue: 'Blue', yellow: 'Yellow', green: 'Green' }
const MACHINE_IDS = new Map(Object.keys(ROM.items).map(id => [machineName(Number(id)), Number(id)]))
const GUIDE_ITEMS = [
    ...GUIDE.kit.flatMap(s => s.rows.map(r => ({ ...r, kind: s.t, item: ROM.names[r.n] }))),
    ...GUIDE.machines.map(r => ({ ...r, kind: 'tm', item: MACHINE_IDS.get(r.n.split(' ')[0]) })),
    ...GUIDE.tutors.flatMap(t => t.moves.map(([id, cost]) => ({ n: DEX.moves[id]?.[0] ?? `Mossa ${id}`, w: `Tutor di ${t.z}, ${cost} ${SHARDS[t.shard]} Shard.`, id, kind: 'tutor' }))),
]
const inGame = id => SPOTS.has(id) || SALES.has(id) || CLERK.has(id)
// In fondo gli strumenti di cui la guida non parla, ma che nella ROM hanno un posto preciso.
const ITEMS = [...GUIDE_ITEMS, ...Object.keys(ROM.items).map(Number).filter(id => inGame(id) && !GUIDE_ITEMS.some(r => r.item === id)).map(item => ({ item, kind: 'rom' })).toSorted((a, b) => itemLabel(a.item).localeCompare(itemLabel(b.item), 'it', { numeric: true }))]
    .map(r => ({ ...r, text: [r.n, r.w, r.item && itemLabel(r.item), r.id && moveName(r.id), ...[...(SPOTS.get(r.item) ?? []), ...(SALES.get(r.item) ?? [])].map(s => `${s.place.n} ${s.place.en ?? ''}`)].filter(Boolean).join(' ').toLowerCase() }))

function itemRow({ n, i, w, b, id, item }) {
    const move = DEX.moves[id]
    const description = item && !move && ROM.items[item][1]
    return `<li><span class="item-icon">${itemPicture(item) || guideIcon(i)}</span><div>${withEnglish(item ? itemLabel(item) : move ? moveName(id) : n, n)}${move ? ` ${typeBadge(move[1])} <span class="small muted">${DEX.cats[move[2]]}${move[3] ? `, potenza ${move[3]}` : ''}</span>` : ''}
        ${description ? `<p class="small">${esc(description)}</p>` : ''}${w ? `<p class="small muted">${esc(w)}</p>` : ''}${item ? whereInGame(item) : ''}</div><span class="small muted when">${needsText(b)}</span></li>`
}

/* ---------- Rari ---------- */

const caughtRare = new Set(load('rari', '').split(',').filter(Boolean))
const rareId = e => `${e.k}@${e.shiny ? 's' : ''}${e.lv ?? ''}`

function rareRow(e) {
    const mon = byKey.get(e.k)
    const weak = { rate: DEX.species[mon.d].c, baseHp: mon.s[0], level: e.lv ?? 50, hp: 0, status: 'sleep', caught: capture.caught }
    const done = caughtRare.has(rareId(e))
    return `<li class="${done ? 'done' : ''}"><label class="tick"><input type="checkbox" data-rare="${rareId(e)}"${done ? ' checked' : ''} aria-label="${esc(mon.n)} preso"></label>${smallMon(e.k)}
        <div><strong>${e.shiny ? 'Shiny garantito, ' : ''}${esc(e.where ?? 'Luogo non indicato')}</strong>
        <p class="small muted">${[e.needs === 'Champion' ? 'Dopo la Lega.' : e.needs && `Con ${parseInt(e.needs, 10)} medaglie.`, esc(e.how)].filter(Boolean).join(' ')}</p>
        <p class="small muted">Ultra Ball a 1 PS e addormentato: ${percent(ODDS.catchChance(weak, 2))} a lancio.</p></div>
        <span class="levels">${e.lv ? `Lv ${e.lv}` : ''}</span></li>`
}

const warpPage = () => `<p class="prose">Il Warp Ride si apre dopo la Lega e parte dall’Ultra Deep Sea. La guida elenca chi esce da ogni grado di wormhole, ma non le percentuali: non le invento.</p>
    ${GUIDE.warp.map(({ n, groups }) => `<h3>Grado ${n}</h3>${groups.map(g => `<p class="muted">Lv ${g.lv}.${WARP_NOTES[g.h] ?? ''} ${g.k.length} Pokémon.</p><div class="chips">${g.k.map(smallMon).join('')}</div>`).join('')}`).join('')}`

/* ---------- Radiant ---------- */

const RADIANT_TAGS = { starter: 'Starter', mega: 'Megaevoluzioni', regionali: 'Forme regionali', leggendari: 'Leggendari', misteriosi: 'Misteriosi', ultra: 'Ultracreature', fusioni: 'Fusioni', archeo: 'Archeorisvegli' }

const radiantTile = r => `<button type="button" class="tile" data-radiant="${r.k}" data-name="${esc(r.n)}">
    <img src="${radiantSource(r)}" alt="" loading="lazy"><span class="num">#${String(r.d).padStart(3, '0')}</span><strong>${esc(r.n)}</strong><span class="radiant-name small">${esc(r.skin)}</span></button>`

/* ---------- Probabilità ---------- */

const hunt = { nav: true, search: 0, chain: 0, charm: false, tries: 100, definitive: load('definitive', '1') === '1', odds: 10, walks: 20, steps: 5120 }

function huntTable() {
    const shiny = ODDS.shinyChance(hunt)
    const radiant = ODDS.radiantChance(hunt)
    const row = (name, p) => [name, oneIn(p), percent(p), percent(ODDS.atLeastOnce(p, hunt.tries)), integer(ODDS.triesFor(p, .5)), integer(ODDS.triesFor(p, .9))]
    return table([['', 'A incontro', 'In percentuale', `Entro ${integer(hunt.tries)} incontri`, 'Metà delle volte entro', 'Al 90% entro'],
        row('<strong>Shiny</strong>', shiny),
        ...(hunt.definitive ? [row('<strong class="radiant-name">Radiant</strong>', radiant), row('Uno dei due', 1 - (1 - shiny) * (1 - radiant))] : [])])
}

const walkTable = () => table([['Incontri', 'Probabilità di vederlo almeno una volta'], ...[...new Set([1, 5, 10, hunt.walks, 50])].sort((a, b) => a - b).map(n =>
    [n === hunt.walks ? `<strong>${n}</strong>` : n, percent(ODDS.atLeastOnce(hunt.odds / 100, n))])])

function grottoText() {
    const { steps, refresh, pokemon } = ODDS.GROTTO
    const renewed = ODDS.grottoChance(hunt.steps)
    return `Dopo ${integer(hunt.steps)} passi una grotta vuota si è rinnovata nel <strong>${percent(renewed)}</strong> dei casi; che dentro ci sia un Pokémon è il <strong>${percent(renewed * pokemon)}</strong>. In media servono ${integer(steps / refresh)} passi per un rinnovo e ${integer(steps / refresh / pokemon)} per un Pokémon in una grotta precisa.`
}

// Bonus del DexNav per livello di ricerca, dalla stessa tabella verificata sul codice della v1.0.9.
const NAV_TABLE = [[0, 0, '10%', '0%', 'nessuno'], [5, 0, '20%', '10%', 'nessuno'], [10, 0, '30%', '15%', '1'], [25, 0, '40%', '20%', '1 o 2'], [50, 0, '50%', '25%', '2'], [50, 50, '50%', '25%', '2'], [100, 0, '60%', '30%', '2 o 3'], [100, 50, '60%', '30%', '3'], [100, 100, '60%', '30%', '3 o 4']]

function oddsPage({ mon }) {
    const numeric = (key, max) => `<input type="number" data-hunt="${key}" min="0" max="${max}" value="${hunt[key]}" inputmode="numeric">`
    const target = byKey.get(mon) ?? byKey.get('646-0')
    capture.level = usualLevel(target)
    const nav = NAV_TABLE.map(([search, chain, egg, item, ivs]) => {
        const c = { nav: true, search, chain }
        return [`${search}${search === 100 ? ' o più' : ` – ${{ 0: 4, 5: 9, 10: 24, 25: 49, 50: 99 }[search]}`}`, chain ? `${chain} o più` : 'meno di 50', oneIn(ODDS.shinyChance(c)), oneIn(ODDS.shinyChance({ ...c, charm: true })), egg, item, ivs]
    })
    return `
        <section class="calc"><h3>Shiny e Radiant</h3>
            <div class="fields">${field('Livello di ricerca DexNav', numeric('search', 999))}${field('Catena', numeric('chain', 999))}${field('Incontri previsti', numeric('tries', 100000))}</div>
            <div class="checks">${toggle('data-hunt="nav"', 'Con il DexNav', hunt.nav)}${toggle('data-hunt="charm"', 'Shiny Charm', hunt.charm)}${toggle('data-hunt="definitive"', 'Gioco alla DEFINITIVE', hunt.definitive)}</div>
            <div data-out="hunt">${huntTable()}</div>
            <p class="small muted">Ogni incontro è indipendente: dopo 500 tentativi a vuoto il prossimo vale quanto il primo. La catena conta solo fino al livello di ricerca. Il Radiant con il DexNav è una stima costruita sulla descrizione di FariVII.</p></section>
        <section class="calc"><h3>Cosa migliora con il DexNav</h3>
            ${table([['Livello di ricerca', 'Catena', 'Shiny', 'Con lo Shiny Charm', 'Mossa uovo', 'Oggetto', 'IV a 31'], ...nav])}
            <p class="small muted">Il livello di ricerca cresce a ogni incontro di quella specie. Se il bonus dell’oggetto non scatta valgono le percentuali normali.</p></section>
        <section class="calc" id="cattura"><h3>Cattura</h3>
            ${field('Pokémon', `<input type="text" list="monNames" data-target value="${esc(target.n)}" autocomplete="off">`)}
            <datalist id="monNames">${DEX.mons.map(m => `<option value="${esc(m.n)}">`).join('')}</datalist>
            <p class="calc-intro">Tasso di cattura ${DEX.species[target.d].c} su 255.</p>${capturePanel(target)}
            <p class="small muted">Più specie hai catturato, più spesso scatta la cattura critica, che chiede una sola oscillazione invece di tre. Nell’erba scura la cattura è più difficile finché non superi le 600 specie.</p></section>
        <section class="calc"><h3>Apparizione</h3>
            <div class="fields">${field('Percentuale nella zona', numeric('odds', 100))}${field('Incontri', numeric('walks', 1000))}</div><div data-out="walk">${walkTable()}</div></section>
        <section class="calc"><h3>Hidden Grotto</h3>
            <div class="fields">${field('Passi fatti', numeric('steps', 1000000))}</div><p data-out="grotto">${grottoText()}</p>
            <p class="small muted">Ogni 256 passi ogni grotta ha il 5% di rinnovarsi: 40% oggetto, 40% oggetto nascosto, 20% Pokémon. Sono i valori del gioco originale; nella hackrom i Pokémon delle grotte possono essere shiny dalla v1.0.6.</p></section>
        <section class="calc"><h3>Oggetti tenuti</h3>
            ${table([['Casella', 'Probabilità', 'Quando'], ['Comune', '50%', 'sempre'], ['Raro', '5%', 'sempre'], ['Molto raro', '1%', 'solo nell’erba scura']])}
            <p class="small muted">Se comune e raro sono lo stesso oggetto, il Pokémon lo tiene sempre. Nella scheda di ogni Pokémon trovi quali sono.</p></section>`
}

function onHuntInput(input) {
    const key = input.dataset.hunt
    if (!key) return
    hunt[key] = input.type === 'checkbox' ? input.checked : Math.min(Number(input.max), Math.max(0, Number(input.value) || 0))
    if (key === 'definitive') save('definitive', hunt.definitive ? '1' : '0')
    const out = { hunt: huntTable, walk: walkTable, grotto: grottoText }
    for (const el of $('page').querySelectorAll('[data-out]')) el.innerHTML = out[el.dataset.out]()
}

/* ---------- Segreti ---------- */

const SECRETS = [
    ['Zorua di Hisui shiny', 'Driftveil City', 'Porta lo Zorua di N (o Zoroark) da Anthea nella casa di Rood. Poi, con lui che ti segue, parla con l’Ace Trainer travestito: ti aspetta uno shiny garantito a Lv 34.'],
    ['Starter di Johto shiny', 'New Bark Town', 'Esamina il macchinario accanto al Prof. Elm: scegli Chikorita, Cyndaquil o Totodile shiny a Lv 5. Una volta sola, con un posto libero in squadra. Dalla v1.1.0.'],
    ['Tyranitar shiny', 'Mt. Silver, 1F', 'Incontro fisso a Lv 95, dopo la Lega.'],
    ['Musharna shiny', 'Dreamyard', 'Ogni venerdì, dopo averlo liberato dal Team Skull. Lv 75.'],
    ['Il casinò segreto', 'Castelia City', 'È nel vicolo di fronte al Café Sonata. Il portiere ti dà il Coin Case alla prima visita; tra i premi ci sono sei MT.'],
    ['Gli sviluppatori di Game Freak', 'Castelia City', 'Morimoto e Nishino si possono sfidare, dopo la Lega: squadre fino a Lv 78 con due versioni a testa.'],
    ['Cosplay Pikachu', 'Pokéstar Studios', 'Te lo regala Stu Deeoh dopo il primo film. I costumi li vinci battendo Dawn, May, Clemont e Korrina.'],
    ['Pikachu con i berretti', 'World Tournament', 'Vinci l’Heroes Tournament: il Poké Fan nell’atrio ti dà il berretto della regione degli eroi che hai battuto.'],
    ['Le cinque Kimono Girl', 'Ecruteak City', 'Con Ho-Oh che ti segue parla con Zuki e batti tutte e cinque di fila: ottieni Clear Bell e Silver Wing.'],
    ['L’isola di Mew', 'Faraway Island', 'N ti dà la Old Sea Map a Nuvema. Mostrala al marinaio del Liberty Pier: Mew è nell’erba alta della radura, a Lv 100.'],
    ['Il paradiso di Shaymin', 'Flower Paradise', 'Serve l’Oak’s Letter, dal Prof. Oak al belvedere di Aspertia. Se catturi Shaymin ricevi una Gracidea.'],
    ['La storia dei Paradox', 'Ilex Forest', 'Porta Celebi al santuario: compare la Prof. Sada e si sbloccano Iron Crown, Miraidon, Walking Wake, Iron Boulder e altri in giro per Johto.'],
    ['Il Team Galactic', 'Seaside Cave, Reversal Mountain, Anville Town', 'La loro storia porta a Palkia, poi Dialga, poi Giratina nel Distortion World, dove ti aspetta Cyrus.'],
    ['Elsewhere', 'Mondo a parte dopo la Lega', 'Dieci Boss Trainer in fila, da Abigail (Lv 86) a Jariel (Lv 100).'],
    ['La campana degli sposi', 'Humilau City e Celestial Tower', 'Dopo Iris parla con il marito, sali sulla torre battendo quattro allenatori, suona la campana e torna da loro.'],
    ['Ospiti lungo la strada', 'Unova', 'Lt. Surge a Virbank, Wattson a Nimbasa, Clemont sul Route 6, Misty a Undella, Diantha allo Shopping Mall, Leon a Opelucid (fino a Lv 72), Iono a Nimbasa dopo la Lega.'],
    ['L’eroe di Nero e Bianco', 'Bell Tower', 'In cima ritrovi Hilbert o Hilda, con una squadra fino a Lv 103.'],
    ['Musica del Route 10', 'Route 10', 'Dalla v1.0.9 suona di nuovo il tema di Nero e Bianco.'],
]

const FEATURES = [
    ['Cambiare difficoltà', 'Si sceglie parlando con tua madre all’inizio. Facile e Challenge spostano i livelli avversari di 1–5; 18 lotte chiave (capipalestra, Superquattro, Iris) in Challenge hanno anche nature e oggetti migliori.'],
    ['Tasto Select', 'Accende la corsa automatica e il Repellente infinito. Nella DEFINITIVE lo stesso menu ha anche Sposta Pokémon, Pokémon visibili sulla mappa, sfondi 3D, Cura Autonoma e Ripristina PP.'],
    ['Cura Autonoma e Ripristina PP', 'Solo nella DEFINITIVE: ci sono nel file del 30 dicembre 2026, non in quello del 22. Usano i rimedi che hai già nella Borsa, dal menu del tasto Select: prima di consumare Vitalerba, Ceneremagica, Eteri o Elisir chiedono conferma.'],
    ['MN dalla Borsa', 'Cut, Fly, Surf e le altre si usano senza insegnarle.'],
    ['EXP Share', 'È globale: tutta la squadra cresce, senza oggetto.'],
    ['Ricorda mosse', 'È nel menu della squadra. L’interruttore della Wii aggiunge anche le mosse uovo.'],
    ['Mirror Herb', 'Lascia due Pokémon alla Pensione: la mossa uovo passa senza schiudere un uovo. Dalla v1.1.0.'],
    ['Leggendari', 'Se li sconfiggi o scappi tornano dopo la prossima vittoria in una Lega. Se li catturi spariscono.'],
    ['IV ed EV', 'Si leggono nel riepilogo; Bottle Cap, Mint, Ability Capsule e Patch completano il resto.'],
]

const VERSIONS = [
    ['1.1.0', '13 dicembre 2026', 'Mosse rifatte per quasi tutti, 75 MT cambiate o aggiunte, starter di Johto shiny, Mirror Herb alla Pensione, IA più furba.'],
    ['1.0.10', '10 dicembre 2026', 'Shard dalla Wii, uova dei Pokémon nuovi corrette, Latios bloccato durante la scena del Team Skull.'],
    ['1.0.9', '3 dicembre 2026', 'BP al massimo dalla Wii, Tutor per i Pokémon nuovi, musica del Route 10.'],
    ['1.0.8', '1 dicembre 2026', 'Forme di Hisui con le pietre, corretti i tassi shiny in alcuni casi, Zekrom e Reshiram possono essere shiny.'],
    ['1.0.6', '29 novembre 2026', 'Altri trucchi della Wii, shiny possibili negli Hidden Grotto.'],
    ['1.0.4', '29 novembre 2026', 'Rare Candy e Master Ball dalla Wii.'],
    ['1.0', '28 novembre 2026', 'Prima versione pubblica.'],
]

const SOURCES = [
    ['Ufficiale', external(DEX.source, 'Guida di magickappy'), 'Pokémon, incontri, allenatori, strutture, oggetti, MT nuove, leggendari, segreti.'],
    ['Dal codice del gioco', 'ROM DEFINITIVE 1.1.0 in italiano, file del 22 e del 30 dicembre 2026 (stessi dati)', 'Nomi e descrizioni italiani, effetti delle mosse, prezzi e negozi, ritratti, mappe, strumenti a terra e nascosti.'],
    ['Autore della patch', external('https://fari-vii.github.io/radiant-dex-bb2/', 'Radiant Dex di FariVII'), 'Le 422 forme Radiant e le loro probabilità (Beta 3.1).'],
    ['Autore della patch', external('https://mancussso.github.io/FariVII_PatcherHub/', 'FariVII Patcher Hub'), 'Patch DEFINITIVE in italiano, guida all’aggiornamento e link al Discord.'],
    ['Community, dal codice del gioco', external('https://b4yaa.github.io/boundless-black-2/docs/en/', 'Guida di B4Ya'), 'Tassi shiny del DexNav, oggetti tenuti, Tutor, MT originali, ordine della storia.'],
    ['Community', external('https://boundlessblack2guide.com/updates', 'Boundless Black 2 Guide'), 'Note delle versioni, riassunte dal Discord dell’autore.'],
    ['Gioco originale', external('https://www.dragonflycave.com/mechanics/gen-v-capturing/', 'The Cave of Dragonflies'), 'Formula di cattura della quinta generazione.'],
    ['Gioco originale', external('https://www.serebii.net/black2white2/hiddengrotto.shtml', 'Serebii'), 'Rinnovo degli Hidden Grotto.'],
]

function secretsPage() {
    const list = rows => `<dl class="facts-list">${rows.map(([t, where, what]) => `<div><dt>${t}</dt><dd>${what ? `<span class="muted">${where}.</span> ${what}` : where}</dd></div>`).join('')}</dl>`
    return `<h3>Segreti ed easter egg</h3>${list(SECRETS)}
        <h3>Trucchi della Wii</h3><p class="prose">Esamina la Wii nella tua camera ad Aspertia City, dopo aver ricevuto il primo Pokémon. Copia sempre il file .sav prima di usare codici esterni: quelli del Black 2 originale possono rovinare il salvataggio.</p>
        <ul class="rows">${GUIDE.kit.find(s => s.t === 'Cheats').rows.map(itemRow).join('')}</ul>
        <h3>Cose utili della hackrom</h3>${list(FEATURES)}
        <h3>Patch DEFINITIVE in italiano</h3><div class="prose">
            <p>La traduzione è di FariVII. Dal 28 dicembre 2026 il suo Patcher Hub offre una sola patch, la DEFINITIVE in italiano basata sulla 1.1.0: si applica alla ROM originale di Black 2, senza passare prima dalla patch inglese e da quella italiana.</p>
            <p>La DEFINITIVE aggiunge i Radiant Shiny, i Pokémon selvatici visibili sulla mappa, il PC ovunque, gli sfondi 3D, il velocizzatore, la cura della squadra con un tasto, il ripristino dei PP, altre informazioni nel Pokédex, gli strumenti lasciati dai Pokémon, l’efficacia delle mosse e la percentuale di cattura in lotta, e la probabilità shiny nel NaviDex.</p>
            <p>Il file della patch cambia anche quando il numero resta 1.1.0: l’ultimo è del 30 dicembre 2026. Per aggiornare copia il file .sav, applica la patch nuova alla ROM originale, non a quella già modificata, e dai alla copia del salvataggio lo stesso nome della nuova ROM. I Save State non valgono.</p>
            <p>Esiste anche un’altra “Definitive Edition”, di Background_Border_33: è un progetto diverso, in inglese, e la sua guida non parla di Radiant.</p></div>
        <h3>Versioni</h3><p class="small muted">Ultima versione della hackrom: 1.1.0, controllata il 31 dicembre 2026.</p>${table([['Versione', 'Data', 'Cosa cambia'], ...VERSIONS])}
        <h3>Fonti e affidabilità</h3>${table([['Tipo', 'Fonte', 'Cosa ne ho preso'], ...SOURCES])}
        <p class="small muted">Non documentato da nessuno: le percentuali del Warp Ride e degli Hidden Grotto, dove si ottiene lo Shiny Charm, eventuali modifiche alla formula di cattura.</p>`
}

/* ---------- Strutture ---------- */

const TERMS = [[/^(\d+) Trainers$/, '$1 allenatori'], ['Soccer', 'Calcio'], ['Football', 'Football americano'], ['Basketball', 'Basket'], ['Before the Hall of Fame', 'Prima della Lega'], ['After the Hall of Fame', 'Dopo la Lega'], [/^Hall of Fame$/, 'Dopo la Lega'],
    [/^Start$/, 'Inizio'], [/^(\d) Badges$/, '$1 medaglie'], ['Spring', 'Primavera'], ['Summer', 'Estate'], ['Autumn', 'Autunno'], ['Winter', 'Inverno'], ['Pokémon each', 'Pokémon a testa'], ['Each set of seven', 'Ogni serie da sette'], ['BP for the seven', 'BP per la serie'], [/^Battles$/, 'Lotte'],
    [/^Train$/, 'Treno'], ['21st battle (the train ends)', '21ª lotta, poi il treno finisce'], ['49th battle', '49ª lotta'], [/^Trains$/, 'Treni'], ['(the boss)', '(il boss)'], [/^Floors$/, 'Piani'], ['Trainers a floor', 'Allenatori a piano'], [/^Levels$/, 'Livelli'], ['Reward for the goal', 'Premio al traguardo'],
    [/^(\d) x one of: /, '$1 tra: '], ['Seller', 'Venditore'], ['Weekdays', 'Lun–ven'], ['Weekends', 'Sabato e domenica'], ['Price', 'Prezzo'], ['closed for the game', 'chiuso per la partita'], [/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/g, d => DAYS[d].toLowerCase()]]
const translate = text => esc(TERMS.reduce((t, [from, to]) => t.replace(from, to), text))

const VENUE_NOTES = {
    'Royal Unova': 'La nave da crociera di Castelia: quanti allenatori affronti dipende dal giorno.',
    'Big Stadium': 'Nimbasa City. Lo sport cambia ogni giorno e gli allenatori crescono con le tue medaglie.',
    'Small Court': 'Nimbasa City. Funziona come il Big Stadium, con tennis e basket.',
    'Ferris Wheel': 'Nimbasa City. L’allenatore della ruota cambia con la stagione.',
    'Pokémon World Tournament': 'Le lotte singole sono sei contro sei. I tornei nuovi comprendono Kalos, Alola, eroi, rivali, cattivi e professori; Leon e Diantha sono tra i Campioni.',
    'Battle Subway': 'I BP si vincono a serie di sette lotte. Le squadre pescano da tutte le generazioni.',
    'Black City': 'La Black Tower, ribilanciata per il dopo Lega fino a Lv 100.',
    'White Forest': 'Il White Treehollow, l’equivalente della Black Tower.',
}

function venueTrainer(trainer, tier, filters) {
    const picked = trainer.teams?.length > 1 && tier !== null ? [trainer.teams[Math.min(tier, trainer.teams.length - 1)]] : trainer.teams ?? []
    const teams = picked.map(({ t }) => `<ul class="team">${t.map(slot => pokemonCard(slot[Number(filters.starter)] ?? slot[0], 'normal')).join('')}</ul>`).join('')
    const pool = trainer.pool ? `<details><summary>${trainer.pool.length} set possibili</summary><ul class="rows compact">${trainer.pool.map(i => `<li>${smallMon(GUIDE.sets[i][0])}<div class="small muted">${esc(GUIDE.sets[i][1])}</div></li>`).join('')}</ul></details>` : ''
    return `<article class="trainer"><h3>${esc(trainer.c)} ${esc(trainer.n).replace(/ trainers$/, ' (allenatori)')}</h3>
        ${trainer.info || trainer.cap ? `<p class="small muted">${[trainer.cap, trainer.info].filter(Boolean).map(esc).join(', ')}</p>` : ''}${teams}${pool}</article>`
}

function venueList(filters) {
    const venue = GUIDE.venues[filters.venue]
    const tier = Number(filters.tier) || 0
    const grouped = venue.groups.some(g => g.tier !== null)
    return venue.groups.filter(g => !grouped || g.tier === tier).flatMap(g => [
        g.h || g.note ? `<div class="group-head"><h3>${translate(g.h)}</h3>${g.note ? `<p class="small muted">${translate(g.note)}</p>` : ''}</div>` : '',
        ...g.tables.map(rows => table(rows.map(r => r.map(translate)))),
        ...g.list.map(t => venueTrainer(t, grouped ? null : tier, filters)),
    ]).filter(Boolean)
}

/* ---------- Progressi condivisi fra dispositivi (vedi sync.js) ---------- */

const SAVE_NOTES = {
    local: 'Le spunte restano in questo browser.',
    synced: 'Le ritrovi su ogni dispositivo.',
    failed: 'Non riesco a salvarle online: per ora restano solo qui.',
}
const onSyncStatus = () => {
    if ($('saveNote')) $('saveNote').textContent = SAVE_NOTES[SYNC.status]
    if ($('cloudNote')) $('cloudNote').textContent = CLOUD_NOTES[SYNC.status]
}

/* ---------- Collegare i dispositivi (solo sul sito pubblico, vedi cloud.js) ---------- */

const CLOUD_NOTES = {
    local: 'Mi collego…',
    synced: 'Collegato: i dati sono gli stessi su tutti i dispositivi con questo codice.',
    failed: 'Ora non riesco a collegarmi. Le modifiche restano su questo dispositivo.',
}
let cloudMessage = ''

function cloudPage({ code }) {
    const message = cloudMessage ? `<p class="callout sync-code" role="status">${esc(cloudMessage)}</p>` : ''
    if (CLOUD.code) return `${message}<div class="prose"><p id="cloudNote" role="status">${CLOUD_NOTES[SYNC.status]}</p>
        <p>Il tuo codice è <strong class="sync-code">${CLOUD.pretty(CLOUD.code)}</strong></p>
        <p>Inseriscilo in questa pagina sull’altro dispositivo, oppure mandati il link. Chi ha il codice può vedere e cambiare i tuoi dati, quindi non pubblicarlo. Conservalo: se lo perdi non si può recuperare.</p></div>
        <div class="file-actions"><button type="button" class="action" data-cloud="copy">Copia il link</button><button type="button" class="link" data-cloud="leave">Scollega questo dispositivo</button><button type="button" class="link" data-cloud="delete">Elimina i dati online</button></div>`
    return `${message}<div class="prose"><p>Spunte, medaglie e squadra possono essere le stesse su telefono e computer. Non serve un account: crei un codice qui e lo inserisci sull’altro dispositivo.</p>
        <p>Online finiscono solo questi progressi e la squadra letta dal salvataggio, mai il file. I dati fermi da un anno possono essere eliminati.</p></div>
        <div class="file-actions"><button type="button" class="action" data-cloud="create">Crea un codice</button></div>
        <h3>Hai già un codice?</h3><div class="toolbar-main"><input type="text" id="cloudCode" aria-label="Codice di sincronizzazione" placeholder="Codice di 20 caratteri" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(code && CLOUD.pretty(code))}"><button type="button" class="action" data-cloud="join">Collega</button></div>`
}

async function cloudAction(action) {
    cloudMessage = ''
    try {
        if (action === 'create') await SYNC.connect(CLOUD.newCode(), { fresh: true })
        if (action === 'join') {
            const typed = $('cloudCode').value
            filters.sincronizza.code = CLOUD.clean(typed)
            if (!CLOUD.valid(typed)) cloudMessage = 'Il codice non è valido: ha 20 caratteri, controlla di averlo copiato tutto.'
            else if (!await CLOUD.exists(typed)) cloudMessage = 'Questo codice non ha dati online. Controllalo, oppure creane uno nuovo.'
            else await SYNC.connect(typed, { fresh: false })
        }
        if (action === 'copy') {
            const link = `${location.href.split('#')[0]}#sincronizza-${CLOUD.code}`
            try { await navigator.clipboard.writeText(link); cloudMessage = 'Link copiato: aprilo sull’altro dispositivo e premi Collega.' } catch { cloudMessage = link }
        }
        if (action === 'delete') {
            if (!confirm('Eliminare i dati online? Restano solo quelli già presenti su ogni dispositivo.')) return
            await CLOUD.remove()
            cloudMessage = 'Dati online eliminati. Quelli su questo dispositivo ci sono ancora.'
        }
        if (action === 'delete' || action === 'leave') SYNC.disconnect()
    } catch { cloudMessage = 'Non riesco a collegarmi. Riprova tra poco.' }
    if (CLOUD.code) filters.sincronizza.code = ''
    if (state.section !== 'sincronizza') return
    history.replaceState(null, '', hashFor())
    drawPage()
}

const syncState = () => ({
    rari: Object.fromEntries([...caughtRare].map(id => [id, true])),
    caught: capture.caught, definitive: hunt.definitive ? '1' : '0',
    badges: filters.percorso.badges, mode: filters.allenatori.mode, starter: filters.allenatori.starter,
})

// Porta nella pagina ciò che arriva dal database e ridisegna solo se è davvero cambiato qualcosa.
function applySync({ rari = {}, ...rest }) {
    const store = (key, value) => { try { localStorage.setItem(key, value) } catch { /* resta comunque online */ } }
    for (const [id, done] of Object.entries(rari)) {
        if (caughtRare.has(id) === done) continue
        if (done) caughtRare.add(id)
        else caughtRare.delete(id)
        for (const box of document.querySelectorAll(`[data-rare="${CSS.escape(id)}"]`)) {
            box.checked = done
            box.closest('li').classList.toggle('done', done)
        }
    }
    store('rari', [...caughtRare].join(','))
    if (Number.isFinite(rest.caught)) { capture.caught = rest.caught; store('caught', rest.caught) }
    if (rest.definitive) { hunt.definitive = rest.definitive === '1'; store('definitive', rest.definitive) }
    let changed = false
    const allowed = { badges: BADGE_OPTIONS.map(([n]) => String(n)), mode: Object.keys(MODES), starter: ['0', '1', '2'] }
    for (const [name, values] of Object.entries(allowed)) {
        if (!values.includes(rest[name])) continue
        for (const [id, s] of Object.entries(SECTIONS)) {
            if (!s.keep?.includes(name) || filters[id][name] === rest[name]) continue
            filters[id][name] = rest[name]
            if (id === state.section) changed = true
        }
        store(`f:${name}`, rest[name])
    }
    if (changed) drawPage()
}

/* ---------- Elenco delle sezioni ----------
   intro: una frase; filters: valori iniziali; controls(f): i filtri; page(f): pagina intera, oppure list(f): voci caricate a blocchi.
   arg: il filtro che finisce nell'indirizzo; keep: i filtri ricordati fra una visita e l'altra. */

const SECTIONS = {
    pokedex: { label: 'Pokédex' },
    percorso: {
        label: 'Percorso', filters: { badges: '0' }, keep: ['badges'], page: pathPage,
        controls: f => select('badges', 'A che punto sei', BADGE_OPTIONS, f.badges),
    },
    squadra: {
        label: 'Squadra', filters: { foe: '0', badges: '0', mode: 'normal' }, keep: ['badges', 'mode'], page: f => teamPage(f), controls: f => teamControls(f),
    },
    zone: {
        label: 'Zone', filters: { zone: '1' }, arg: 'zone', page: zonePage,
        controls: f => `<select data-f="zone" aria-label="Zona">${Object.entries(PHASES).map(([phase, label]) =>
            `<optgroup label="${label}">${DEX.zones.map((z, i) => (z.p === phase ? option(i, z.n, f.zone) : '')).join('')}</optgroup>`).join('')}</select>`,
    },
    mappe: {
        label: 'Mappe', filters: { map: '427', size: 'fit', open: false, badges: '0' }, keep: ['badges'], arg: 'map', page: f => mapsPage(f), controls: f => mapControls(f),
    },
    allenatori: {
        label: 'Allenatori', filters: { q: '', phase: '', boss: true, mode: 'normal', starter: '0' }, keep: ['mode', 'starter'], wrap: 'trainers',
        controls: f => `${searchBox('Cerca allenatore, luogo o Pokémon', f.q)}${select('phase', 'Parte del gioco', [['', 'Tutto il gioco'], ['pre', 'Durante la storia'], ['post', 'Dopo la Lega'], ['johto', 'Johto']], f.phase)}
            ${select('starter', 'Il tuo starter', STARTERS.map((s, i) => [i, `Ho scelto ${s}`]), f.starter)}${segmented('mode', 'Difficoltà', Object.entries(MODES), f.mode)}${toggle('data-f="boss"', 'Solo lotte importanti', f.boss)}`,
        list: f => GUIDE.trainers.filter(t => (!f.phase || t.p.includes(f.phase)) && (!f.boss || isBoss(t)) && has(trainerText.get(t), f.q)).map(t => trainerCard(t, f)),
        empty: 'Nessun allenatore trovato. Togli “Solo lotte importanti” per cercare anche tra gli altri.',
    },
    strutture: {
        label: 'Strutture', filters: { venue: '4', tier: '0', starter: '0' }, keep: ['starter'], arg: 'venue', wrap: 'trainers',
        intro: f => `<p class="prose">${VENUE_NOTES[GUIDE.venues[f.venue].n] ?? ''}</p>${GUIDE.venues[f.venue].week.length ? table([GUIDE.venues[f.venue].week.map(([d]) => DAYS[d]), GUIDE.venues[f.venue].week.map(([, what]) => translate(what))]) : ''}`,
        controls: f => `${select('venue', 'Struttura', GUIDE.venues.map((v, i) => [i, v.n]), f.venue)}${GUIDE.venues[f.venue].tiers.length ? `<select data-f="tier" aria-label="Fase">${GUIDE.venues[f.venue].tiers.map((t, i) => `<option value="${i}"${String(i) === f.tier ? ' selected' : ''}>${translate(t)}</option>`).join('')}</select>` : ''}`,
        list: venueList,
    },
    oggetti: {
        label: 'Oggetti e MT', filters: { q: '', kind: '', reach: '' }, wrap: 'rows', element: 'ul',
        controls: f => `${searchBox('Cerca oggetto, MT o luogo', f.q)}${select('kind', 'Categoria', [['', 'Tutte le categorie'], ['rom', 'A terra, nascosti o in vendita'], ...Object.entries(KINDS), ['tm', 'MT e MN'], ['tutor', 'Tutor a Shard']], f.kind)}
            ${select('reach', 'Quando', [['', 'In tutto il gioco'], ...BADGE_OPTIONS.map(([n, label]) => [n, `Ottenibili con ${label}`])], f.reach)}`,
        list: f => ITEMS.filter(r => (!f.kind || (f.kind === 'rom' ? inGame(r.item) : r.kind === f.kind)) && (f.reach === '' || (r.b !== undefined && r.b <= Number(f.reach))) && has(r.text, f.q)).map(itemRow),
        empty: 'Nessun oggetto trovato. Le MT originali e i Tutor non hanno un requisito dichiarato: per vederli scegli “In tutto il gioco”.',
    },
    rari: {
        label: 'Rari', filters: { view: '', q: '', open: false }, arg: 'view', wrap: 'rows', element: 'ul',
        controls: f => `${select('view', 'Quali', [['', 'Leggendari e incontri unici'], ['storia', 'Prima della Lega'], ['shiny', 'Shiny garantiti'], ['warp', 'Warp Ride']], f.view)}
            ${f.view === 'warp' ? '' : `${searchBox('Cerca Pokémon o luogo', f.q)}${toggle('data-f="open"', 'Solo quelli da prendere', f.open)}`}`,
        intro: f => (f.view === 'warp' ? warpPage() : `<p class="prose">Spunta quelli che hai preso. <span id="saveNote">${SAVE_NOTES[SYNC.status]}</span> Tocca un Pokémon per aprire la scheda con tutte le Ball.</p>`),
        list: f => (f.view === 'warp' ? null : SPECIAL.filter(e => (f.view !== 'storia' || /badges/.test(e.needs)) && (f.view !== 'shiny' || e.shiny) && (!f.open || !caughtRare.has(rareId(e)))
            && has(`${byKey.get(e.k).n} ${e.where} ${e.how}`.toLowerCase(), f.q)).map(rareRow)),
        empty: 'Qui non manca nessuno.',
    },
    radiant: {
        label: 'Radiant', filters: { q: '', tag: '' }, wrap: 'grid',
        intro: () => `<div class="prose"><p>I Radiant sono shiny con colori disegnati apposta, esclusivi della <strong>DEFINITIVE</strong> di FariVII. Li riconosci dalla grande stella che compare all’inizio della lotta; gli shiny normali hanno le solite scintille.</p>
            <p>Un incontro selvatico adatto è Radiant <strong>1 volta su 4.096</strong>, circa 1 su 1.366 con lo Shiny Charm. Una ricerca DexNav aggiunge un tentativo, e quando il controllo shiny del DexNav riesce c’è un altro tiro da 1 su 8. <button type="button" class="link" data-go="probabilita">Calcola la tua probabilità</button></p>
            <p>Per una fusione Radiant basta che lo sia uno dei due Pokémon.</p></div>`,
        controls: f => `${searchBox('Cerca Pokémon o colorazione', f.q)}${select('tag', 'Categoria', [['', 'Tutte le categorie'], ...Object.entries(RADIANT_TAGS)], f.tag)}`,
        list: f => window.RADIANT.filter(r => (!f.tag || r.tags.includes(f.tag)) && has(`${r.n} ${byKey.get(r.k).n} ${r.skin}`.toLowerCase(), f.q)).map(radiantTile),
        empty: 'Nessun Radiant trovato: solo 293 specie ne hanno uno.',
    },
    probabilita: { label: 'Probabilità', filters: { mon: '646-0' }, arg: 'mon', page: oddsPage },
    segreti: { label: 'Segreti e fonti', filters: {}, page: secretsPage },
    ...(CLOUD.available && { sincronizza: { label: 'Sincronizza', filters: { code: '' }, arg: 'code', page: f => cloudPage(f) } }),
}

/* ---------- Navigazione ---------- */

const filters = Object.fromEntries(Object.entries(SECTIONS).map(([id, s]) => [id, { ...s.filters, ...Object.fromEntries((s.keep ?? []).map(name => [name, load(`f:${name}`, s.filters[name])])) }]))
let queue = []

// L'indirizzo è "#sezione-argomento--scheda", per esempio "#zone-12--133-0"; "#133-0" apre la scheda nel Pokédex.
// Solo lettere, cifre e trattini: sono gli unici caratteri che un artefatto conserva nel collegamento.
function hashFor() {
    const { arg } = SECTIONS[state.section]
    const page = state.section === 'pokedex' ? '' : state.section + (arg && filters[state.section][arg] !== SECTIONS[state.section].filters[arg] ? `-${filters[state.section][arg]}` : '')
    return `#${[page, state.open].filter(Boolean).join('--')}`
}

function readHash(options) {
    const parts = decodeURIComponent(location.hash.slice(1)).replace('/', '-').replace('+', '--').split('--')
    const key = parts.find(p => byKey.has(p))
    const [, section, value] = parts[0].match(/^([a-z]+)(?:-(.+))?$/) ?? []
    show(SECTIONS[section] ? section : 'pokedex', value)
    if (key) openDetail(key, options)
    else if (state.open) closeDetail()
}

function goTo(target, changes = {}) {
    const [section, value] = target.split('/')
    show(section, value, changes)
    history.pushState(null, '', hashFor())
    toTop()
}

const VALID = { map: v => MAPS.has(Number(v)), zone: v => DEX.zones[v], venue: v => GUIDE.venues[v], mon: v => byKey.has(v), code: v => CLOUD.valid(v), view: v => ['storia', 'shiny', 'warp'].includes(v) }

function show(section, value, changes = {}) {
    state.section = section
    const { arg, label } = SECTIONS[section]
    if (arg) filters[section][arg] = value && VALID[arg](value) ? value : SECTIONS[section].filters[arg]
    Object.assign(filters[section], changes)
    document.title = section === 'pokedex' ? 'Boundless Black 2' : `${label}, Boundless Black 2`
    document.querySelectorAll('#sections a').forEach(a => {
        if (a.dataset.go === section) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'center' }) }
        else a.removeAttribute('aria-current')
    })
    $('dex').hidden = section !== 'pokedex'
    $('page').hidden = section === 'pokedex'
    if (section !== 'pokedex') drawPage()
}

function drawPage() {
    const { label, controls, intro, page } = SECTIONS[state.section]
    const f = filters[state.section]
    $('page').innerHTML = `<h2 class="${['zone', 'mappe'].includes(state.section) ? 'visually-hidden' : 'page-title'}">${label}</h2>
        ${controls ? `<form class="toolbar-main" data-filters role="search">${controls(f)}</form>` : ''}${intro ? `<div id="intro">${intro(f)}</div>` : ''}<div id="pageBody"></div>`
    drawBody()
}

function drawBody() {
    const { page, list, wrap, element = 'div', empty } = SECTIONS[state.section]
    const f = filters[state.section]
    queue = []
    if (page) { $('pageBody').innerHTML = page(f); return }
    const entries = list(f)
    if (!entries) return void ($('pageBody').innerHTML = '')
    if (!entries.length) return void ($('pageBody').innerHTML = `<p class="empty">${empty}</p>`)
    $('pageBody').innerHTML = `<p class="summary" role="status">${integer(entries.length)} ${entries.length === 1 ? 'risultato' : 'risultati'}</p><${element} class="${wrap}" id="pageItems"></${element}><div id="pageEnd"></div>`
    queue = entries
    drawMore()
    pageEnd.disconnect()
    pageEnd.observe($('pageEnd'))
}

function drawMore() {
    if (!queue.length) return
    const wrap = SECTIONS[state.section].wrap
    $('pageItems').insertAdjacentHTML('beforeend', queue.splice(0, wrap === 'trainers' ? 12 : 60).join(''))
    if ($('pageEnd').getBoundingClientRect().top < innerHeight + 600) drawMore()
}
const pageEnd = new IntersectionObserver(([entry]) => entry.isIntersecting && drawMore(), { rootMargin: '600px' })

function setFilter(name, value) {
    const section = SECTIONS[state.section]
    filters[state.section][name] = value
    if (section.keep?.includes(name)) {
        save(`f:${name}`, value)
        for (const [id, s] of Object.entries(SECTIONS)) if (s.keep?.includes(name)) filters[id][name] = value
    }
    if (name === 'place') filters.mappe.map = value
    if (name === 'venue') filters.strutture.tier = '0'
    if (name === 'badges') filters.squadra.foe = '0'   // le lotte cambiano con la tappa
    // Il testo ridisegna solo i risultati, così il cursore resta nella casella; gli altri filtri possono cambiare i controlli.
    if (name === 'q') return drawBody()
    drawPage()
    if (state.section === 'mappe') centerMap()
    const control = $('page').querySelector(`[data-f="${name}"], [data-set="${name}"][data-value="${value}"]`)
    control?.focus({ preventScroll: true })
    history.replaceState(null, '', hashFor())
}

function buildSections() {
    $('sections').innerHTML = Object.entries(SECTIONS).map(([id, { label }]) => `<a href="#${id === 'pokedex' ? '' : id}" data-go="${id}"><span>${label}</span></a>`).join('')
    $('sections').addEventListener('click', e => {
        const link = e.target.closest('a')
        if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        goTo(link.dataset.go)
    })

    const page = $('page')
    page.addEventListener('submit', e => e.preventDefault())
    const typed = debounce(value => setFilter('q', value), 150)
    page.addEventListener('input', e => {
        if (e.target.dataset.f === 'q') typed(e.target.value.trim())
        onHuntInput(e.target)
        if (e.target.dataset.target === undefined) return
        // La casella con i suggerimenti: appena il nome è completo cambio Pokémon.
        const mon = DEX.mons.find(m => m.n.toLowerCase() === e.target.value.trim().toLowerCase())
        if (!mon) return
        setFilter('mon', mon.k)
        page.querySelector('[data-target]').focus({ preventScroll: true })
    })
    page.addEventListener('change', e => {
        const { f, rare } = e.target.dataset
        if (e.target.id === 'saveFile') openSave(e.target.files[0])
        if (f && f !== 'q') setFilter(f, e.target.type === 'checkbox' ? e.target.checked : e.target.value)
        if (rare) {
            if (e.target.checked) caughtRare.add(rare)
            else caughtRare.delete(rare)
            save('rari', [...caughtRare].join(','), { [rare]: e.target.checked })
            e.target.closest('li').classList.toggle('done', e.target.checked)
        }
    })
    page.addEventListener('click', e => {
        const button = e.target.closest('button')
        if (!button) return
        const { k, go, q, set, value, radiant, dexZone } = button.dataset
        if (button.dataset.cloud) cloudAction(button.dataset.cloud)
        else if (button.dataset.spot) showSpot(button.dataset.spot, button)
        else if (button.dataset.forget !== undefined) forgetSave()
        else if (radiant) { state.look = 'radiant'; state.radiant = button.dataset.name; openDetail(radiant) }
        else if (k) openDetail(k)
        else if (set) setFilter(set, value)
        else if (dexZone) { goTo('pokedex'); update({ zone: dexZone, query: '', types: [], gen: '' }) }
        else if (go) goTo(go, q ? { q, boss: false, phase: '' } : {})
    })
}
