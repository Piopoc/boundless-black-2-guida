// Tutte le probabilità del sito: funzioni pure, senza pagina né dati. Le fonti sono citate accanto alle formule.
const ODDS = (() => {
    /* ---------- Probabilità ripetute ---------- */

    const atLeastOnce = (p, tries) => 1 - (1 - p) ** tries
    // Tentativi necessari per arrivare a una certa sicurezza (0.5 = metà delle volte, 0.9 = quasi sempre).
    const triesFor = (p, confidence) => (p >= 1 ? 1 : p <= 0 ? Infinity : Math.ceil(Math.log(1 - confidence) / Math.log(1 - p)))

    /* ---------- Cattura: formula di quinta generazione ----------
       Fonte: https://www.dragonflycave.com/mechanics/gen-v-capturing
       La guida della hackrom non dichiara modifiche, quindi si assume la formula di Black 2. */

    // [specie catturate fino a, moltiplicatore in erba scura, moltiplicatore della cattura critica]
    const DEX_STEPS = [[30, .3, 0], [150, .5, .5], [300, .7, 1], [450, .8, 1.5], [600, .9, 2], [Infinity, 1, 2.5]]
    const STATUS = { none: 1, sleep: 2.5, other: 1.5 }

    const BALLS = [
        { n: 'Poké Ball', rate: () => 1 },
        { n: 'Great Ball', rate: () => 1.5 },
        { n: 'Ultra Ball', rate: () => 2 },
        { n: 'Quick Ball', rate: c => (c.turn === 1 ? 5 : 1), when: 'solo al primo turno' },
        { n: 'Dusk Ball', rate: c => (c.dark ? 3.5 : 1), when: 'di notte o in grotta' },
        { n: 'Timer Ball', rate: c => Math.min(4, 1 + (c.turn * 1229) / 4096), when: 'cresce a ogni turno' },
        { n: 'Repeat Ball', rate: c => (c.owned ? 3 : 1), when: 'se la specie è già registrata' },
        { n: 'Net Ball', rate: c => (c.netType ? 3 : 1), when: 'contro Water e Bug' },
        { n: 'Dive Ball', rate: c => (c.water ? 3.5 : 1), when: 'mentre sei in acqua' },
        { n: 'Nest Ball', rate: c => Math.max(1, (41 - c.level) / 10), when: 'sotto il livello 31' },
    ]

    // PS massimi a quel livello, con IV medi (15) e nessun EV: serve solo per gli arrotondamenti.
    const maxHp = (base, level) => (base === 1 ? 1 : Math.floor(((2 * base + 15) * level) / 100) + level + 10)

    /**
     * Probabilità che un singolo lancio riesca.
     * c = { rate: tasso di cattura, baseHp, level, hp: quota di PS rimasti (0-1), status, caught: specie catturate, darkGrass }
     */
    function catchChance(c, ballRate) {
        const [, grass, critical] = DEX_STEPS.find(([limit]) => c.caught <= limit)
        const max = maxHp(c.baseHp, c.level)
        const now = Math.max(1, Math.floor(max * c.hp))
        const x = (((3 * max - 2 * now) * (c.darkGrass ? grass : 1) * c.rate * ballRate) / (3 * max)) * STATUS[c.status]
        if (x >= 255) return 1
        const shake = Math.floor(65536 / (255 / x) ** .25) / 65536
        const crit = Math.floor((Math.min(255, x) * critical) / 6) / 256
        // La cattura critica fa oscillare la Ball una volta sola, quella normale tre.
        return crit * shake + (1 - crit) * shake ** 3
    }

    const rankBalls = c => BALLS.map(ball => ({ ...ball, p: catchChance(c, ball.rate(c)) }))

    /* ---------- Shiny ----------
       16 tiri da 8/65536 danno 1/512; lo Shiny Charm li triplica; il DexNav aggiunge tiri da 1/4096.
       Fonte: tabella ricavata dal codice della v1.0.9, https://b4yaa.github.io/boundless-black-2/docs/en/shiny-rates/ */

    function navRolls(search, chain) {
        const level = search < 5 ? 0 : search < 10 ? 1 : search < 25 ? 2 : search < 50 ? 3 : search < 100 ? 4 : 6
        const streak = Math.min(chain, search)   // ogni incontro in catena alza anche il livello di ricerca
        return level + (streak >= 100 ? 12 : streak >= 50 ? 4 : 0)
    }

    const NAV = 1 / 4096
    const navHit = c => (c.nav ? atLeastOnce(NAV, navRolls(c.search, c.chain)) : 0)
    const shinyChance = c => 1 - (1 - 8 / 65536) ** (c.charm ? 48 : 16) * (1 - navHit(c))

    // Radiant (solo nella DEFINITIVE di FariVII): tiri separati da 1/4096, più 1/8 quando riesce il controllo del DexNav.
    // Fonte: https://fari-vii.github.io/radiant-dex-bb2/
    const radiantChance = c => 1 - (1 - 1 / 4096) ** (1 + (c.charm ? 2 : 0) + (c.nav ? 1 : 0)) * (1 - navHit(c) / 8)

    /* ---------- Hidden Grotto ----------
       Ogni 256 passi una grotta ha il 5% di rinnovarsi; dentro c'è un Pokémon nel 20% dei casi.
       Fonte: https://www.serebii.net/black2white2/hiddengrotto.shtml (gioco originale) */
    const GROTTO = { steps: 256, refresh: .05, pokemon: .2 }
    const grottoChance = steps => atLeastOnce(GROTTO.refresh, Math.floor(steps / GROTTO.steps))

    return { atLeastOnce, triesFor, BALLS, STATUS, catchChance, rankBalls, navRolls, shinyChance, radiantChance, GROTTO, grottoChance }
})()

if (typeof module !== 'undefined') module.exports = ODDS
