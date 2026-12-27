// La sezione Squadra: carica il salvataggio, ne conserva squadra e box e mostra i consigli calcolati in advice.js.

// Gli id degli oggetti sono quelli di Black 2; qui solo quelli che servono ai consigli.
const EVOLUTION_ITEMS = { 80: 'Sun Stone', 81: 'Moon Stone', 82: 'Fire Stone', 83: 'Thunderstone', 84: 'Water Stone', 85: 'Leaf Stone', 107: 'Shiny Stone', 108: 'Dusk Stone', 109: 'Dawn Stone', 110: 'Oval Stone',
    221: 'King\'s Rock', 226: 'DeepSeaTooth', 227: 'DeepSeaScale', 233: 'Metal Coat', 235: 'Dragon Scale', 252: 'Up-Grade', 321: 'Protector', 322: 'Electirizer', 323: 'Magmarizer', 324: 'Dubious Disc', 325: 'Reaper Cloth', 326: 'Razor Claw', 327: 'Razor Fang', 537: 'Prism Scale' }
const BOOSTERS = { 222: ['SilverPowder', 'Bug'], 237: ['Soft Sand', 'Ground'], 238: ['Hard Stone', 'Rock'], 239: ['Miracle Seed', 'Grass'], 240: ['BlackGlasses', 'Dark'], 241: ['Black Belt', 'Fighting'], 242: ['Magnet', 'Electric'], 243: ['Mystic Water', 'Water'],
    244: ['Sharp Beak', 'Flying'], 245: ['Poison Barb', 'Poison'], 246: ['NeverMeltIce', 'Ice'], 247: ['Spell Tag', 'Ghost'], 248: ['TwistedSpoon', 'Psychic'], 249: ['Charcoal', 'Fire'], 250: ['Dragon Fang', 'Dragon'], 251: ['Silk Scarf', 'Normal'], 233: ['Metal Coat', 'Steel'] }
const HM03 = 422
// MT01–92, poi le MN, poi MT93–95.
const machineName = id => (id >= 328 && id <= 419 ? `TM${String(id - 327).padStart(2, '0')}` : id >= 420 && id <= 425 ? `HM0${id - 419}` : id >= 618 && id <= 620 ? `TM${id - 525}` : null)

let game = null
try { game = JSON.parse(load('partita', 'null')) } catch { /* salvataggio illeggibile: si ricarica il file */ }
let gameError = ''

/* ---------- La stessa squadra su ogni dispositivo (vedi sync.js) ---------- */

// Un testo unico: una squadra nuova sostituisce la vecchia per intero, senza mescolarne i Pokémon.
const teamState = () => (game ? { game: JSON.stringify(game) } : null)
const TEAM_NOTES = {
    local: 'La squadra resta su questo dispositivo.',
    synced: 'La squadra è la stessa su tutti i tuoi dispositivi.',
    failed: 'Non riesco a salvare la squadra online: per ora resta solo qui.',
}
let teamStatus = 'local'

function onTeamStatus(next) {
    teamStatus = next
    if ($('teamNote')) $('teamNote').textContent = TEAM_NOTES[next]
}

function keepTeam(text) {
    try { localStorage.setItem('partita', text) } catch { /* memoria non disponibile: vale solo ora */ }
}

function applyTeam({ game: text = '' }) {
    if (text === (teamState()?.game ?? '')) return
    try { game = text ? JSON.parse(text) : null } catch { return }
    gameError = ''
    filters.squadra.foe = '0'
    keepTeam(text)
    if (state.section === 'squadra') drawPage()
}

/* ---------- Dal salvataggio alla guida ---------- */

function owned(raw) {
    const mon = byKey.get(raw.k) ?? byKey.get(`${raw.k.split('-')[0]}-0`)
    if (!mon || raw.egg) return null
    // Il salvataggio tiene solo le ultime otto cifre binarie dell'abilità: l'id intero si ritrova fra quelle del Pokémon.
    const id = [...mon.a, mon.h].find(a => a && (a & 255) === raw.abilityByte)
    const level = raw.level ?? ADVICE.levelFromExp(raw.exp, DEX.species[mon.d].x)
    return { ...raw, mon, level, ability: DEX.abilities[id]?.[0] ?? '' }
}
const asFighter = o => ({ mon: o.mon, level: o.level, ability: o.ability, moves: o.moves, stats: ADVICE.statsAt(o.mon.s, o.level, o) })

const stageNow = () => Number(filters.percorso.badges)
const capNow = () => GUIDE.caps[stageNow()]?.lv ?? 100
const battlesNow = () => {
    const boss = GUIDE.caps[stageNow()]?.boss
    const list = GUIDE.trainers.filter(t => isBoss(t) && (boss ? t.cap === `Pre-${boss}` : t.p === 'johto'))
    // Con la lotta che chiude la tappa in cima: è quella per cui prepararsi.
    return boss ? list.toSorted((a, b) => (b.n === boss) - (a.n === boss)) : list
}

function foesOf(trainer, mode) {
    return teamsOf(trainer, { mode, starter: filters.allenatori.starter })[0].team.flatMap(([key, level, delta, ability, , , moves]) => {
        const mon = byKey.get(key)
        const lv = shownLevel(level, delta, mode)
        return mon ? [{ mon, level: lv, ability, moves, stats: ADVICE.statsAt(mon.s, lv) }] : []
    })
}

// Un luogo è raggiungibile se ci si incontra almeno un allenatore di questa tappa o di una precedente.
const STAGE_OF = new Map()
for (const t of GUIDE.trainers) {
    const stage = t.p === 'pre' ? Math.max(0, GUIDE.caps.findIndex(c => c.boss && t.cap === `Pre-${c.boss}`)) : 9
    const place = placeOf(t.z)
    STAGE_OF.set(place, Math.min(STAGE_OF.get(place) ?? 9, stage))
}

/* ---------- Testi ---------- */

const moveName = id => DEX.moves[id]?.[0] ?? `Mossa ${id}`
const strike = ({ id, share }) => (id ? `${esc(moveName(id))}, ${share >= 1 ? 'KO in un colpo' : `circa ${Math.max(1, Math.round(share * 100))}% dei PS`}` : 'nessuna mossa utile')
const names = list => list.map(n => `<strong>${esc(n)}</strong>`).join(', ').replace(/, ([^,]*)$/, ' e $1')
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function verdict(d) {
    if (d.wins) return ['good', d.score > .65 ? 'In vantaggio' : 'Di poco avanti']
    return d.score >= .45 ? ['even', 'Alla pari'] : ['bad', 'In svantaggio']
}

function battleList(team, foes) {
    const rows = foes.map(foe => {
        const ranked = team.map(o => ({ o, d: ADVICE.duel(DEX, asFighter(o), foe) })).sort((a, b) => b.d.wins - a.d.wins || b.d.score - a.d.score)
        const [{ o, d }] = ranked
        const [tone, label] = verdict(d)
        const danger = ranked.filter(r => r.d.toLose === 1).map(r => r.o.mon.n)
        return `<li><div class="versus">${smallMon(foe.mon.k)}<span class="small muted">Lv ${foe.level}</span></div>
            <div class="versus"><span class="small muted">Manda</span>${smallMon(o.mon.k)}<strong class="verdict ${tone}">${label}</strong></div>
            <p class="small">Fai ${strike(d.attack)}.<br>Subisci ${strike(d.threat)}.${danger.length ? ` Un solo colpo può mandare KO ${names(danger)}.` : ''}</p></li>`
    })
    return `<ul class="battle">${rows.join('')}</ul>`
}

function evolutionTips(o, cap, bag) {
    const next = DEX.edges.filter(e => !e.form && e.a === o.mon.k)
    return next.slice(0, 3).map(e => {
        const into = `<strong>${esc(byKey.get(e.b).n)}</strong>`
        const at = Number(e.how.match(/^Livello (\d+)/)?.[1])
        if (at) return at <= o.level ? `Può già evolversi in ${into}: ${esc(e.how.toLowerCase())}.` : `Diventa ${into}: ${esc(e.how.toLowerCase())}${at <= cap ? ', dentro il tetto attuale' : `, oltre il tetto attuale di ${cap}`}.`
        const need = (e.items ?? []).filter(n => DEX.items[n])
        const have = need.find(n => bag.has(n))
        const where = need[0] && DEX.items[need[0]]
        return `Diventa ${into}: ${esc(e.how.charAt(0).toLowerCase() + e.how.slice(1))}.${have ? ` <strong>Hai già ${esc(have)}.</strong>` : where ? ` <span class="muted">${badges(where.b)}${esc(where.w)}</span>` : ''}`
    })
}

// Solo le mosse che, contro almeno un avversario, fanno nettamente più danni di quelle già note o appena consigliate.
function moveTips(o, best, machines, foes) {
    const known = [...o.moves]
    const fresh = best.moves.filter(id => {
        if (known.includes(id)) return false
        const better = foes.some(foe => ADVICE.damage(DEX, best, id, foe) > 1.15 * Math.max(...known.map(m => ADVICE.damage(DEX, best, m, foe))))
        if (better) known.push(id)
        return better
    })
    return fresh.map(id => {
        const [, type, category, power] = DEX.moves[id]
        const machine = o.mon.tm.find(([n, m]) => m === id && machines.has(n)) ?? best.mon.tm.find(([n, m]) => m === id && machines.has(n))
        const at = [...o.mon.lv, ...best.mon.lv].filter(([, m]) => m === id).map(([lv]) => lv).sort((a, b) => a - b)[0]
        const how = at !== undefined && at <= o.level ? 'dal ricorda mosse, nel menu della squadra' : at !== undefined ? `a livello ${at}` : machine ? `con ${machine[0]}, che hai già` : ''
        return `<li>${typeBadge(type)} <strong>${esc(moveName(id))}</strong> <span class="small muted">${DEX.cats[category]}, potenza ${power}, ${how}</span></li>`
    })
}

function memberCard(o, best, cap, bag, machines, foes) {
    const gap = cap - o.level
    const tips = [gap > 0 && cap < 100 ? `Può salire ancora di ${plural(gap, 'livello', 'livelli')} prima del tetto.` : '', ...evolutionTips(o, cap, bag)].filter(Boolean)
    const moves = moveTips(o, best, machines, foes)
    return `<li class="member advice"><button type="button" class="member-face" data-k="${o.mon.k}" aria-label="Apri ${esc(o.mon.n)}">${sprite(o.mon)}</button>
        <div><p><strong>${esc(o.mon.n)}</strong> <span class="levels">Lv ${o.level}</span></p>${typeBadges(o.mon.t)}
        <p class="small muted">${esc(o.ability)}</p>
        <ul class="moves">${o.moves.map(id => `<li style="--type:${TYPE_COLORS[DEX.moves[id]?.[1]]}">${esc(moveName(id))}</li>`).join('')}</ul>
        ${tips.map(t => `<p class="small">${t}</p>`).join('')}
        ${moves.length ? `<p class="small">Mosse d’attacco da aggiungere:</p><ul class="plain">${moves.join('')}</ul>` : '<p class="small muted">Ha già le mosse d’attacco migliori per questa lotta.</p>'}</div></li>`
}

const bestAgainst = (fighter, foes) => foes.filter(foe => ADVICE.duel(DEX, fighter, foe).wins).map(f => f.mon.n)
const grown = c => (c.fighter.mon.k === c.o.mon.k ? '' : ` (diventa ${esc(c.fighter.mon.n)})`)

function swapRows(found, foes) {
    return found.map(({ add, drop }) => {
        const wins = bestAgainst(add.fighter, foes)
        return `<li>${smallMon(add.o.mon.k)}<div><strong>Al posto di ${esc(drop.o.mon.n)}</strong>
            <p class="small muted">${add.where}</p>
            <p class="small">${wins.length ? `Al livello ${add.fighter.level}${grown(add)} vince lo scambio con ${wins.length === foes.length ? 'tutta la squadra avversaria' : names([...new Set(wins)])}` : `Al livello ${add.fighter.level}${grown(add)} regge meglio gli scambi`}, con ${names(add.fighter.moves.slice(0, 3).map(moveName))}.</p></div></li>`
    }).join('')
}

// Pokémon selvatici che si possono prendere adesso, ognuno già portato al tetto di livello come quelli che hai.
function catchable(cap, machines, foes, mine) {
    const surf = game.bag.includes(HM03)
    const families = new Set(mine.flatMap(o => [...evolutionFamily(o.mon.k)]))
    return Object.entries(DEX.wild).flatMap(([k, encounters]) => {
        if (families.has(k)) return []
        const open = encounters.filter(e => (STAGE_OF.get(placeOf(DEX.zones[e.z].n)) ?? 9) <= stageNow() && e.o >= 5 && e.l[0] <= cap
            && e.m.some(m => /^Erba/.test(m) || (surf && /^Surf/.test(m))))
        if (!open.length) return []
        const spot = open.reduce((a, b) => (b.o > a.o ? b : a))
        const mon = byKey.get(k)
        const o = { mon, level: spot.l[0], moves: [], ability: DEX.abilities[mon.a[0]]?.[0] }
        const method = spot.m.filter(m => surf || !/^Surf/.test(m)).join(', ')
        const where = `<button type="button" class="link" data-go="zone/${spot.z}">${esc(DEX.zones[spot.z].n)}</button>, ${spot.o}% (${esc(method.toLowerCase())}), ${levels(spot.l)}${spot.s ? `, solo in ${spot.s.map(i => SEASONS[i]).join(', ')}` : ''}.`
        return [{ o, where, fighter: ADVICE.project(DEX, o, cap, machines, foes) }]
    })
}

function weakText(team) {
    const all = ADVICE.coverage(DEX, team)
    const shared = all.filter(c => c.weak >= 3 || (c.weak >= 2 && !c.resist)).sort((a, b) => b.weak - b.resist - a.weak + a.resist)
    const blind = all.filter(c => !c.hit)
    return `<ul class="rows">${shared.map(c => `<li>${typeBadge(c.type)}<div>${plural(c.weak, 'Pokémon lo soffre', 'Pokémon lo soffrono')}, ${c.resist ? plural(c.resist, 'lo regge', 'lo reggono') : 'nessuno lo regge'}.</div></li>`).join('')}</ul>
        ${shared.length ? '' : '<p>Nessun tipo mette in difficoltà più Pokémon insieme.</p>'}
        ${blind.length ? `<p>Con le mosse attuali non colpisci in modo superefficace: ${typeBadges(blind.map(c => c.type))}</p>` : '<p>Con le mosse attuali colpisci ogni tipo in modo superefficace.</p>'}`
}

/* ---------- Pagina ---------- */

const picker = label => `<label class="file-pick"><input type="file" id="saveFile"><span>${label}</span></label>`

function teamPage(f) {
    const error = gameError ? `<p class="callout" role="alert">${esc(gameError)}</p>` : ''
    if (!game) return `${error}<div class="prose"><p>Carica il salvataggio e ti dico come sei messo contro la prossima lotta importante, chi conviene far entrare dai box e cosa migliorare subito.</p>
        <p>Salva dal menu del gioco, poi scegli il file <strong>.sav</strong> dell’emulatore (.dsv con DeSmuME), non uno stato rapido. Il file viene letto qui e non viene modificato. <span id="teamNote">${TEAM_NOTES[teamStatus]}</span></p></div>${picker('Scegli il salvataggio')}`
    const team = game.party.map(owned).filter(Boolean)
    const box = game.boxes.map(owned).filter(Boolean)
    const battles = battlesNow()
    const trainer = battles[Number(f.foe)] ?? battles[0]
    const cap = capNow()
    const foes = trainer ? foesOf(trainer, filters.allenatori.mode) : []
    const head = `${error}<p class="callout">${plural(stageNow() === 9 ? 8 : stageNow(), 'medaglia', 'medaglie')}, ${team.length} in squadra e ${box.length} nei box.${cap < 100 ? ` Il tetto è il <strong>livello ${cap}</strong>.` : ''} Letto il ${esc(game.date)}.</p>
        <div class="file-actions">${picker('Carica un salvataggio più recente')}<button type="button" class="link" data-forget>Togli questo salvataggio</button></div><p class="small muted" id="teamNote">${TEAM_NOTES[teamStatus]}</p>
        ${game.broken ? `<p class="small muted">${plural(game.broken, 'Pokémon nei box non è leggibile', 'Pokémon nei box non sono leggibili')} e non entra nei consigli.</p>` : ''}`
    if (!foes.length || !team.length) return `${head}<p class="empty">Per questa tappa non ho una squadra avversaria con cui confrontarti.</p>`

    const machines = new Set(game.bag.map(machineName).filter(Boolean))
    const bag = new Set(game.bag.map(id => EVOLUTION_ITEMS[id]).filter(Boolean))
    const ready = list => list.map(o => ({ o, where: o.box ? `Nel box ${o.box}, ora a Lv ${o.level}.` : '', fighter: ADVICE.project(DEX, o, cap, machines, foes) }))
    const mine = ready(team), reserves = ready(box)
    const fromBox = ADVICE.swaps(DEX, mine, reserves, foes)
    const improved = mine.map(m => fromBox.find(s => s.drop === m)?.add ?? m)
    const fromWild = ADVICE.swaps(DEX, improved, catchable(cap, machines, foes, [...team, ...box]), foes)
    const bare = team.filter(o => !o.item)
    // Ogni strumento a chi ha la mossa più forte di quel tipo.
    const boosts = game.bag.filter(id => BOOSTERS[id]).map(id => {
        const [name, type] = BOOSTERS[id]
        const force = o => Math.max(0, ...o.moves.map(m => DEX.moves[m]).filter(m => m?.[2] && DEX.types[m[1]] === type).map(m => m[3] * (o.mon.t.includes(m[1]) ? 1.5 : 1)))
        const [who] = bare.toSorted((a, b) => force(b) - force(a))
        return { name, type, who: who && force(who) > 1 ? [who.mon.n] : [] }
    }).filter(b => b.who.length)

    return `${head}
        <h3>Contro ${esc(trainer.n)}, con la squadra di adesso</h3><p class="small muted">${esc(trainer.z)}. Livelli in modalità ${MODES[filters.allenatori.mode].toLowerCase()}.</p>
        ${battleList(team, foes)}
        <h3>Cambi dai box</h3>${fromBox.length ? `<ul class="rows">${swapRows(fromBox, foes)}</ul>` : `<p>${box.length ? 'Nessuno nei box migliora la squadra per questa lotta.' : 'I box sono vuoti.'}</p>`}
        <h3>Chi catturare</h3>${fromWild.length ? `<p class="small muted">Selvatici nelle zone di questa tappa o delle precedenti. Una parte della zona può essere ancora chiusa.</p><ul class="rows">${swapRows(fromWild, foes)}</ul>` : '<p>Nelle zone già aperte non c’è un selvatico che migliori la squadra per questa lotta.</p>'}
        <h3>Cosa migliorare</h3>
        ${bare.length ? `<p>${bare.length === team.length ? 'Nessuno in squadra tiene un oggetto' : `${names(bare.map(o => o.mon.n))} senza oggetto`}.${boosts.map(b => ` Hai <strong>${esc(b.name)}</strong>, che potenzia le mosse ${b.type}: va bene su ${names(b.who)}.`).join('')}</p>` : ''}
        <ul class="team">${mine.map(m => memberCard(m.o, m.fighter, cap, bag, machines, foes)).join('')}</ul>
        <h3>Punti deboli della squadra</h3>${weakText(team.map(asFighter))}
        ${box.length ? `<h3>Nei box</h3><div class="chips">${box.map(o => `<span>${smallMon(o.mon.k)}<span class="small muted">Lv ${o.level}, box ${o.box}</span></span>`).join('')}</div>` : ''}
        <h3>Come leggere i consigli</h3><p class="prose small muted">Sono stime uno contro uno, a PS pieni: contano statistiche, tipi, precisione e le abilità che annullano un tipo. Restano fuori mosse di stato, meteo, oggetti e cambi. Per i Pokémon nei box e selvatici considero il livello del tetto, le evoluzioni per livello e le MT che hai già. Gli avversari hanno IV medi, perché la guida non li dichiara.</p>`
}

const teamControls = f => (game ? `${select('foe', 'Lotta', battlesNow().map((t, i) => [i, `${t.n}, ${t.z}`]), f.foe)}
    ${select('badges', 'A che punto sei', BADGE_OPTIONS, f.badges)}${segmented('mode', 'Difficoltà', Object.entries(MODES), f.mode)}` : '')

async function openSave(file) {
    if (!file) return
    gameError = ''
    try {
        const read = SAVE.read(await file.arrayBuffer())
        // Nome e statistiche si ricavano dalla guida: conservarli raddoppierebbe quasi lo spazio.
        const slim = ({ name, stats, ...mon }) => mon
        game = { ...read, party: read.party.map(slim), boxes: read.boxes.map(slim), date: new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) }
        keepTeam(teamState().game)
        SYNC.pushTeam()
        filters.squadra.foe = '0'
        // Il salvataggio conta le medaglie ma non dice se hai vinto la Lega: chi l'ha già segnata resta Campione.
        const known = filters.percorso.badges
        setFilter('badges', known === '9' && game.badges === 8 ? '9' : String(game.badges))
    } catch (error) {
        gameError = error.message
        drawPage()
    }
}

function forgetSave() {
    game = null
    gameError = ''
    keepTeam('')
    SYNC.pushTeam()
    drawPage()
}
