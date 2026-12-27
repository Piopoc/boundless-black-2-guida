// Le regole dei consigli sulla squadra: funzioni pure, che ricevono i dati della guida e i Pokémon letti dal salvataggio.
// Un "lottatore" è { mon, level, stats, moves, ability }: mon è la voce del Pokédex, moves sono id, ability è un nome.
const ADVICE = (() => {
    /* ---------- Statistiche e livelli ---------- */

    // Ogni natura alza una statistica del 10% e ne abbassa un'altra; il gioco le ordina Atk, Def, Speed, Sp. Atk, Sp. Def.
    const NATURE_ORDER = [1, 2, 5, 3, 4]
    function natureFactor(nature, stat) {
        const up = NATURE_ORDER[Math.floor(nature / 5)], down = NATURE_ORDER[nature % 5]
        return up === down ? 1 : stat === up ? 1.1 : stat === down ? .9 : 1
    }
    const AVERAGE = { ivs: Array(6).fill(15), evs: Array(6).fill(0), nature: 0 }

    const statsAt = (base, level, { ivs, evs, nature } = AVERAGE) => base.map((value, i) => {
        const raw = Math.floor(((2 * value + ivs[i] + Math.floor(evs[i] / 4)) * level) / 100)
        if (i === 0) return value === 1 ? 1 : raw + level + 10
        return Math.floor(Math.round((raw + 5) * natureFactor(nature, i) * 10) / 10)
    })

    // Esperienza totale per arrivare a un livello, secondo le sei curve di crescita (numerate come in PokéAPI).
    const CURVES = {
        1: n => (5 * n ** 3) / 4,
        2: n => n ** 3,
        3: n => (4 * n ** 3) / 5,
        4: n => (6 * n ** 3) / 5 - 15 * n ** 2 + 100 * n - 140,
        5: n => (n <= 50 ? (n ** 3 * (100 - n)) / 50 : n <= 68 ? (n ** 3 * (150 - n)) / 100 : n <= 98 ? (n ** 3 * Math.floor((1911 - 10 * n) / 3)) / 500 : (n ** 3 * (160 - n)) / 100),
        6: n => (n ** 3 * (n <= 15 ? Math.floor((n + 1) / 3) + 24 : n <= 36 ? n + 14 : Math.floor(n / 2) + 32)) / 50,
    }
    function levelFromExp(exp, curve) {
        let level = 1
        while (level < 100 && Math.floor(CURVES[curve](level + 1)) <= exp) level++
        return level
    }

    /* ---------- Danni ---------- */

    const IMMUNE = {
        'Levitate': 'Ground', 'Earth Eater': 'Ground', 'Flash Fire': 'Fire', 'Well-Baked Body': 'Fire', 'Water Absorb': 'Water', 'Storm Drain': 'Water', 'Dry Skin': 'Water',
        'Volt Absorb': 'Electric', 'Lightning Rod': 'Electric', 'Lightningrod': 'Electric', 'Motor Drive': 'Electric', 'Sap Sipper': 'Grass',
    }
    const MULTI = new Map([
        ...['DoubleSlap', 'Comet Punch', 'Fury Attack', 'Pin Missile', 'Spike Cannon', 'Barrage', 'Fury Swipes', 'Bone Rush', 'Arm Thrust', 'Bullet Seed', 'Icicle Spear', 'Rock Blast', 'Tail Slap', 'Water Shuriken', 'Scale Shot'].map(n => [n, 3]),
        ...['Double Kick', 'Twineedle', 'Bonemerang', 'Double Hit', 'Dual Chop', 'Gear Grind', 'Dual Wingbeat', 'Double Iron Bash'].map(n => [n, 2]),
    ])
    // Un turno sì e uno no.
    const SLOW = new Set(['Fly', 'Dig', 'Dive', 'Bounce', 'SolarBeam', 'Solar Beam', 'Solar Blade', 'Sky Attack', 'Skull Bash', 'Razor Wind', 'Phantom Force', 'Shadow Force', 'Meteor Beam', 'Hyper Beam', 'Giga Impact', 'Blast Burn', 'Frenzy Plant', 'Hydro Cannon', 'Rock Wrecker', 'Roar of Time', 'Future Sight', 'Doom Desire'])
    // Funzionano solo in casi particolari, oppure mandano KO chi le usa.
    const UNRELIABLE = new Set(['Selfdestruct', 'Self-Destruct', 'Explosion', 'Misty Explosion', 'Memento', 'Dream Eater', 'Focus Punch', 'Last Resort', 'Fake Out', 'First Impression', 'Snore', 'Belch', 'Sucker Punch', 'Synchronoise', 'Steel Roller', 'Struggle'])

    // "Damp / Cloud Nine" vuol dire che la guida non sa quale delle due: conta solo se vale per entrambe.
    const has = (ability, name) => String(ability ?? '').split(' / ').every(part => part === name)

    function effectiveness(dex, type, defender) {
        const blocked = Object.entries(IMMUNE).some(([name, immune]) => dex.types[type] === immune && has(defender.ability, name))
        return blocked ? 0 : defender.mon.t.reduce((factor, t) => factor * dex.chart[type][t], 1)
    }

    const reliablePower = ([name, , category, power]) =>
        (!category || power <= 1 || UNRELIABLE.has(name) ? 0 : power * (MULTI.get(name) ?? 1) * (SLOW.has(name) ? .5 : 1))

    // Quota dei PS totali che la mossa toglie in media, precisione compresa.
    function damage(dex, attacker, id, defender) {
        const move = dex.moves[id]
        const power = move ? reliablePower(move) : 0
        if (!power) return 0
        const [, type, category, , accuracy] = move
        const factor = effectiveness(dex, type, defender)
        if (!factor) return 0
        const strong = category === 1 && (has(attacker.ability, 'Huge Power') || has(attacker.ability, 'Pure Power')) ? 2 : 1
        const attack = attacker.stats[category === 1 ? 1 : 3] * strong
        const defense = defender.stats[category === 1 ? 2 : 4]
        const raw = (Math.floor((2 * attacker.level) / 5 + 2) * power * attack) / defense / 50 + 2
        const stab = attacker.mon.t.includes(type) ? 1.5 : 1
        return (raw * stab * factor * .925 * (Math.min(accuracy || 100, 100) / 100)) / defender.stats[0]
    }

    const bestMove = (dex, attacker, defender) => attacker.moves.map(id => ({ id, share: damage(dex, attacker, id, defender) }))
        .reduce((best, move) => (move.share > best.share ? move : best), { id: null, share: 0 })

    /**
     * Confronto uno contro uno, a PS pieni e solo con mosse d'attacco.
     * score va da 0 a 1: è la parte di danno che infliggi sul totale scambiato, quindi 0.5 è una lotta alla pari.
     */
    function duel(dex, mine, foe) {
        const attack = bestMove(dex, mine, foe), threat = bestMove(dex, foe, mine)
        const turns = share => (share ? Math.ceil(1 / share) : Infinity)
        const faster = mine.stats[5] > foe.stats[5]
        const toWin = turns(attack.share), toLose = turns(threat.share)
        const wins = toWin < toLose || (toWin === toLose && toWin < Infinity && faster)
        const score = attack.share || threat.share ? attack.share / (attack.share + threat.share) : .5
        return { attack, threat, toWin, toLose, faster, wins, score }
    }

    /* ---------- Come sarà un Pokémon a un certo livello ---------- */

    const LEVEL_EVOLUTION = /^Livello (\d+)(?:, di (?:giorno|notte))?$/

    // Evoluzioni che arrivano da sole salendo di livello; con più rami si ferma, perché la scelta è del giocatore.
    function evolveTo(dex, mon, level) {
        const next = dex.edges.filter(e => !e.form && e.a === mon.k)
        if (next.length !== 1 || !(Number(next[0].how.match(LEVEL_EVOLUTION)?.[1]) <= level)) return mon
        const target = dex.mons.find(m => m.k === next[0].b)
        return target ? evolveTo(dex, target, level) : mon
    }

    const learnable = (mon, level, machines) => [...mon.lv.filter(([at]) => at <= level).map(([, id]) => id), ...mon.tm.filter(([name]) => machines.has(name)).map(([, id]) => id)]

    // Quattro mosse scelte una alla volta: ogni volta quella che aggiunge più danni contro la squadra avversaria.
    function chooseMoves(dex, fighter, pool, foes) {
        const options = [...new Set(pool)].map(id => ({ id, shares: foes.map(foe => Math.min(1, damage(dex, fighter, id, foe))) })).filter(o => o.shares.some(Boolean))
        const covered = foes.map(() => 0)
        const chosen = []
        while (chosen.length < 4 && options.length) {
            // La piccola quota sul totale serve a scegliere la mossa migliore anche quando la copertura è già completa.
            const value = o => o.shares.reduce((sum, share, i) => sum + Math.max(0, share - covered[i]) + share * .05, 0)
            const best = options.reduce((a, b) => (value(b) > value(a) ? b : a))
            options.splice(options.indexOf(best), 1)
            chosen.push(best.id)
            best.shares.forEach((share, i) => { covered[i] = Math.max(covered[i], share) })
        }
        return chosen
    }

    /** owned = { mon, level, moves, ability, ivs, evs, nature }: lo stesso Pokémon al livello indicato, con le mosse d'attacco migliori che può avere. */
    function project(dex, owned, level, machines, foes) {
        const target = Math.max(level, owned.level)
        const mon = evolveTo(dex, owned.mon, target)
        const slot = owned.mon.a.findIndex(id => dex.abilities[id]?.[0] === owned.ability)
        const ability = mon === owned.mon ? owned.ability : dex.abilities[slot < 0 ? mon.h ?? mon.a[0] : mon.a[slot] ?? mon.a[0]]?.[0]
        const fighter = { mon, level: target, ability, stats: statsAt(mon.s, target, owned.ivs ? owned : AVERAGE), moves: [] }
        fighter.moves = chooseMoves(dex, fighter, [...owned.moves, ...learnable(owned.mon, target, machines), ...learnable(mon, target, machines)], foes)
        return fighter
    }

    /* ---------- Squadra ---------- */

    // Per ogni avversario contano i due Pokémon migliori: il secondo serve se il primo va KO.
    function scoreOf(rows) {
        let sum = 0
        for (let i = 0; i < rows[0].length; i++) {
            let first = 0, second = 0
            for (const row of rows) {
                if (row[i] > first) { second = first; first = row[i] }
                else if (row[i] > second) second = row[i]
            }
            sum += first + second / 2
        }
        return sum / (rows[0].length * 1.5)
    }
    const duelRow = (dex, fighter, foes) => foes.map(foe => duel(dex, fighter, foe).score)
    const teamScore = (dex, team, foes) => scoreOf(team.map(f => duelRow(dex, f, foes)))

    /**
     * Cambi che migliorano davvero la squadra, dal più utile.
     * team e reserves: [{ fighter, … }]; ogni cambio parte dalla squadra già corretta con i precedenti.
     */
    function swaps(dex, team, reserves, foes, { limit = 3, minGain = .02 } = {}) {
        const current = [...team], free = [...reserves], found = []
        // I duelli non cambiano da uno scambio all'altro: si calcolano una volta per Pokémon.
        const rows = new Map([...team, ...reserves].map(m => [m, duelRow(dex, m.fighter, foes)]))
        while (found.length < limit) {
            const base = scoreOf(current.map(m => rows.get(m)))
            let best = null
            for (const add of free) for (const drop of current) {
                if (found.some(s => s.add === drop)) continue
                const gain = scoreOf(current.map(m => rows.get(m === drop ? add : m))) - base
                if (gain > (best?.gain ?? minGain)) best = { add, drop, gain }
            }
            if (!best) break
            found.push(best)
            current[current.indexOf(best.drop)] = best.add
            free.splice(free.indexOf(best.add), 1)
        }
        return found
    }

    // Per ogni tipo: quanti della squadra lo soffrono, quanti lo reggono, e quanti possono colpirlo con forza.
    const coverage = (dex, team) => dex.types.map((_, type) => {
        const taken = team.map(f => effectiveness(dex, type, f))
        const target = { mon: { t: [type] } }
        return {
            type, weak: taken.filter(x => x > 1).length, resist: taken.filter(x => x < 1).length,
            hit: team.filter(f => f.moves.some(id => dex.moves[id] && reliablePower(dex.moves[id]) && effectiveness(dex, dex.moves[id][1], target) > 1)).length,
        }
    })

    return { statsAt, levelFromExp, effectiveness, damage, duel, evolveTo, project, teamScore, swaps, coverage }
})()

if (typeof module !== 'undefined') module.exports = ADVICE
