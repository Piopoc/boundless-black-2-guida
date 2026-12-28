// La sezione Mappe: ogni luogo con strumenti a terra e nascosti, passaggi e negozi, presi dalla ROM da tools/estrai-rom.mjs.
// Se c'è un salvataggio, gli strumenti già raccolti si riconoscono dai segnali che il gioco accende (vedi save.js).

const MAPS = new Map(ROM.places.flatMap(place => place.maps.map(map => [map.id, { place, map }])))
const MAP_OF_ZONE = new Map([...MAPS.values()].filter(({ map }) => map.z !== undefined).map(({ map }) => [map.z, map.id]))
const PLACE_BY_EN = new Map(ROM.places.filter(p => p.en).map(p => [p.en, p]))
const JOHTO_FLAGS = 0x3400   // da qui in poi i segnali sono quelli degli strumenti di Johto

const placeName = en => PLACE_BY_EN.get(en)?.n ?? en
const spotsOf = map => (map.i ?? []).map(([item, count, x, y, hidden, flag], index) => ({ item, count, x, y, hidden: Boolean(hidden), flag, index }))

/* ---------- Dove si trova ogni strumento ---------- */

const SPOTS = Map.groupBy([...MAPS.values()].flatMap(({ place, map }) => spotsOf(map).map(s => ({ ...s, place, map }))), s => s.item)
const SALES = Map.groupBy(ROM.places.flatMap(place => (place.shops ?? []).flatMap(([file]) => ROM.shops[file].map(([item, price]) => ({ item, price, place })))), s => s.item)
// Il commesso normale: di ogni articolo conta la prima volta che compare.
const CLERK = new Map(ROM.standard.toReversed().flatMap(([badges, list]) => list.map(([item, price]) => [item, { badges, price }])))
const ITEM_FLAGS = new Set([...SPOTS.values()].flat().map(s => s.flag))

const money = price => `$${integer(price)}`
const mapLink = (id, label) => `<button type="button" class="link" data-go="mappe/${id}">${esc(label)}</button>`

// Un collegamento per luogo, con quante volte ci si trova lo strumento.
function spotLinks(spots) {
    const links = [...Map.groupBy(spots, s => s.place)].map(([place, list]) => mapLink(list[0].map.id, place.n) + (list.length > 1 ? ` (${list.length})` : ''))
    return links.length > 8 ? `${links.slice(0, 8).join(', ')} e altri ${links.length - 8} luoghi` : links.join(', ')
}

function whereInGame(item) {
    const spots = SPOTS.get(item) ?? [], clerk = CLERK.get(item)
    const sales = [...new Map((SALES.get(item) ?? []).map(s => [s.place, s])).values()].map(({ place, price }) => `${place.maps.length ? mapLink(mainMap(place).id, place.n) : esc(place.n)} ${money(price)}`)
    return [
        ['A terra', spotLinks(spots.filter(s => !s.hidden))],
        ['Nascosto', spotLinks(spots.filter(s => s.hidden))],
        ['In vendita', [clerk && `in ogni Pokémon Market ${needsText(clerk.badges).toLowerCase()} ${money(clerk.price)}`, ...sales].filter(Boolean).join(', ')],
    ].filter(([, text]) => text).map(([label, text]) => `<p class="small"><span class="muted">${label}:</span> ${text}</p>`).join('')
}

/* ---------- Pagina ---------- */

function mapLabel(place, map) {
    const part = DEX.zones[map.z]?.n.split(': ')[1]
    if (part) return part.charAt(0).toUpperCase() + part.slice(1)
    const alike = place.maps.filter(m => m.o === map.o)
    return `${map.o ? 'Esterno' : 'Interno'}${alike.length > 1 ? ` ${alike.indexOf(map) + 1}` : ''}`
}

// Di un luogo si apre la parte più utile: all'aperto se possibile, con Pokémon o strumenti.
const mainMap = place => [m => m.o && (m.i || m.z !== undefined), m => m.i || m.z !== undefined, () => true].map(good => place.maps.find(good)).find(Boolean)
const mapsByName = ROM.places.filter(p => p.maps.length).toSorted((a, b) => a.n.localeCompare(b.n, 'it', { numeric: true }))

function mapControls(f) {
    const { place } = MAPS.get(Number(f.map))
    const parts = place.maps.map(m => [m.id, `${mapLabel(place, m)}${m.i ? `, ${plural(m.i.length, 'strumento', 'strumenti')}` : ''}`])
    return `${select('place', 'Luogo', mapsByName.map(p => [mainMap(p).id, p.en ? `${p.n} (${p.en})` : p.n]), mainMap(place).id)}
        ${parts.length > 1 ? select('map', 'Parte del luogo', parts, f.map) : ''}
        ${segmented('size', 'Dimensione', [['fit', 'Intera'], ['big', 'Ingrandita']], f.size)}${game?.picked ? toggle('data-f="open"', 'Solo da prendere', f.open) : ''}`
}

function saveNote() {
    const error = gameError ? `<p class="callout" role="alert">${esc(gameError)}</p>` : ''
    if (game?.picked) return error
    return `${error}<p class="small muted">${game ? 'Il salvataggio caricato in precedenza non comprende gli strumenti raccolti: ricaricalo.' : 'Carica il salvataggio per vedere quali hai già preso. Il file viene letto qui e non viene modificato.'}</p>
        <div class="file-actions">${picker('Scegli il salvataggio')}</div>`
}

const goods = list => `<ul class="goods">${list.map(([item, price]) => `<li><span class="item-icon">${itemPicture(item)}</span><span>${esc(itemLabel(item))}</span><span class="levels">${money(price)}</span></li>`).join('')}</ul>`

function shopSection(place) {
    const shops = (place.shops ?? []).map(([file, label]) =>
        `<details${place.shops.length === 1 ? ' open' : ''}><summary>${esc(label || 'Negozio')}, ${plural(ROM.shops[file].length, 'articolo', 'articoli')}</summary>${goods(ROM.shops[file])}</details>`)
    if (place.std) {
        const now = Number(filters.percorso.badges)
        const [badges, list] = ROM.standard.findLast(([needed]) => needed <= now)
        const next = ROM.standard.find(([needed]) => needed > now)
        shops.push(`<details><summary>Commesso del Pokémon Market, uguale in ogni città</summary>
            <p class="small muted">${needsText(badges)}.${next ? ` L’assortimento cresce con ${plural(next[0], 'medaglia', 'medaglie')}.` : ''}</p>${goods(list)}</details>`)
    }
    return shops.length ? `<h3>Negozi</h3>${shops.join('')}` : ''
}

function mapDrawing({ place, map }, spots, picked, size) {
    const [width, height] = map.s
    const at = (x, y) => `left:${((x + .5) / width) * 100}%;top:${((y + .5) / height) * 100}%`
    const doors = (map.d ?? []).map(([to, x, y]) => {
        const target = MAPS.get(to)
        const label = esc(target.place === place ? mapLabel(place, target.map) : target.place.n)
        return `<button type="button" class="door" style="${at(x, y)}" data-go="mappe/${to}" title="${label}" aria-label="Vai a ${label}"></button>`
    })
    const pins = spots.filter(s => s.x !== null).map(s => {
        const name = esc(itemLabel(s.item)), taken = picked.has(s.flag)
        return `<button type="button" class="pin${s.hidden ? ' hidden-item' : ''}${taken ? ' taken' : ''}" style="${at(s.x, s.y)}" data-spot="${s.index}"
            title="${name}" aria-label="${name}${s.hidden ? ', nascosto' : ''}${taken ? ', preso' : ''}">${itemPicture(s.item)}</button>`
    })
    return `<div class="map-view ${size}" tabindex="0" role="group" aria-label="Mappa di ${esc(place.n)}"><div class="map-sheet" style="--w:${width};--h:${height}">
            <img src="assets/mappe/${map.id}.webp" width="${width * 8}" height="${height * 8}" alt="">${doors.join('')}${pins.join('')}</div></div>
        <p class="small muted map-key">${map.i ? '<span class="key"></span> a terra <span class="key hidden-item"></span> nascosto' : ''}${doors.length ? ' <span class="key way"></span> passaggio' : ''}</p>`
}

function spotRow(s, taken) {
    const name = esc(itemLabel(s.item))
    return `<li id="spot${s.index}"${taken ? ' class="taken"' : ''}>${s.x === null ? `<span class="item-icon">${itemPicture(s.item)}</span>` : `<button type="button" class="item-icon" data-spot="${s.index}" aria-label="Mostra ${name} sulla mappa">${itemPicture(s.item)}</button>`}
        <div><strong>${name}</strong>${s.count > 1 ? ` ×${s.count}` : ''}<p class="small muted">${esc(ROM.items[s.item][1])}</p></div>
        <span class="small muted when">${s.hidden ? 'Nascosto' : 'A terra'}${taken ? '<br><strong>Preso</strong>' : ''}</span></li>`
}

function mapsPage(f) {
    const here = MAPS.get(Number(f.map)), { place, map } = here
    const all = spotsOf(map), picked = new Set(game?.picked)
    const spots = f.open && game?.picked ? all.filter(s => !picked.has(s.flag)) : all
    const zone = map.z ?? DEX.zones.findIndex(z => placeOf(z.n) === place.en)
    const trainers = GUIDE.trainers.filter(t => placeOf(t.z) === place.en).length
    const about = [esc(place.en ?? ''), place.maps.length > 1 ? esc(mapLabel(place, map)) : '',
        zone >= 0 ? `<button type="button" class="link" data-go="zone/${zone}">Pokémon selvatici</button>` : '',
        trainers ? `<button type="button" class="link" data-go="allenatori" data-q="${esc(place.en)}">${plural(trainers, 'allenatore', 'allenatori')}</button>` : '']
    const items = all.length ? `<h3>Strumenti${game?.picked ? `, presi ${all.filter(s => picked.has(s.flag)).length} di ${all.length}` : ''}</h3>${saveNote()}
        ${game?.picked && all.some(s => s.flag >= JOHTO_FLAGS) ? '<p class="small muted">Per Johto il riconoscimento degli strumenti presi non è ancora stato provato su una partita arrivata fin lì.</p>' : ''}
        ${spots.length ? `<ul class="rows">${spots.map(s => spotRow(s, picked.has(s.flag))).join('')}</ul>` : '<p>Qui hai già preso tutto.</p>'}`
        : '<p class="small muted">Qui non ci sono strumenti a terra o nascosti.</p>'
    return `<h2>${esc(place.n)}</h2><p class="muted">${about.filter(Boolean).join('. ')}</p>${mapDrawing(here, spots, picked, f.size)}${items}${shopSection(place)}`
}

// Ingrandita, la mappa esce dal riquadro: si parte dal centro e non dall'angolo.
function centerMap() {
    const view = $('page').querySelector('.map-view')
    view.scrollTo((view.scrollWidth - view.clientWidth) / 2, (view.scrollHeight - view.clientHeight) / 2)
}

// Dal segnaposto alla riga e viceversa: si evidenziano entrambi e si porta a vista quello che non si è toccato.
function showSpot(index, button) {
    const pin = $('page').querySelector(`.pin[data-spot="${index}"]`), row = $(`spot${index}`)
    $('page').querySelectorAll('.found').forEach(el => el.classList.remove('found'))
    for (const el of [pin, row]) el.classList.add('found')
    ;(button === pin ? row : pin).scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
}
