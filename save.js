// Legge un salvataggio di Boundless Black 2 (.sav, .dsv) senza modificarlo: funzioni pure, senza pagina né rete.
// Il formato è quello di Black 2 originale; gli id di Pokémon, mosse e abilità sono invece quelli della hackrom.
const SAVE = (() => {
    const PARTY = 0x18E00, BOXES = 0x400, MISC = 0x21100, TMS = 0x18A24, BAG = 0x18400
    const SLOT = 136, PARTY_SLOT = 220, BOX_COUNT = 24, BOX_SLOTS = 30
    const BLOCKS = ['ABCD', 'ABDC', 'ACBD', 'ACDB', 'ADBC', 'ADCB', 'BACD', 'BADC', 'BCAD', 'BCDA', 'BDAC', 'BDCA',
        'CABD', 'CADB', 'CBAD', 'CBDA', 'CDAB', 'CDBA', 'DABC', 'DACB', 'DBAC', 'DBCA', 'DCAB', 'DCBA']

    // I dati di ogni Pokémon sono mascherati con numeri pseudocasuali che partono da un seme noto.
    function decrypt(view, from, length, seed) {
        const out = new DataView(new ArrayBuffer(length))
        for (let i = 0; i < length; i += 2) {
            seed = (Math.imul(seed, 0x41C64E6D) + 0x6073) >>> 0
            out.setUint16(i, view.getUint16(from + i, true) ^ (seed >>> 16), true)
        }
        return out
    }

    // null: posto vuoto; { broken: true }: il checksum non torna, quindi i dati non sono affidabili.
    function readMon(view, at, inParty) {
        const pid = view.getUint32(at, true), checksum = view.getUint16(at + 6, true)
        if (!pid && !checksum) return null
        const data = decrypt(view, at + 8, 128, checksum)
        let sum = 0
        for (let i = 0; i < 128; i += 2) sum = (sum + data.getUint16(i, true)) & 0xFFFF
        if (sum !== checksum) return { broken: true }
        // I quattro blocchi sono mescolati in un ordine che dipende dal pid.
        const order = BLOCKS[((pid >>> 13) & 31) % 24]
        const [a, b, c] = [...'ABC'].map(block => order.indexOf(block) * 32)
        const species = data.getUint16(a, true)
        if (!species) return null
        const ivs = data.getUint32(b + 16, true)
        // Nel gioco la velocità viene prima delle statistiche speciali: qui l'ordine è quello della guida.
        const guideOrder = ([hp, atk, def, spe, spa, spd]) => [hp, atk, def, spa, spd, spe]
        let name = ''
        for (let i = 0; i < 11; i++) {
            const code = data.getUint16(c + i * 2, true)
            if (code === 0xFFFF || !code) break
            name += String.fromCharCode(code)
        }
        const mon = {
            k: `${species}-${data.getUint8(b + 24) >> 3}`, name, egg: Boolean((ivs >>> 30) & 1),
            item: data.getUint16(a + 2, true), exp: data.getUint32(a + 8, true), abilityByte: data.getUint8(a + 13),
            evs: guideOrder([0, 1, 2, 3, 4, 5].map(i => data.getUint8(a + 16 + i))),
            ivs: guideOrder([0, 1, 2, 3, 4, 5].map(i => (ivs >>> (i * 5)) & 31)),
            nature: data.getUint8(b + 25), moves: [0, 1, 2, 3].map(i => data.getUint16(b + i * 2, true)).filter(Boolean),
        }
        if (inParty) {
            const battle = decrypt(view, at + SLOT, PARTY_SLOT - SLOT, pid)
            mon.level = battle.getUint8(4)
            mon.stats = guideOrder([0, 1, 2, 3, 4, 5].map(i => battle.getUint16(8 + i * 2, true)))
        }
        return mon
    }

    function pocket(view, at, slots) {
        const ids = []
        for (let i = 0; i < slots; i++) {
            const id = view.getUint16(at + i * 4, true)
            if (id) ids.push(id)
        }
        return ids
    }

    /* ---------- Segnali ----------
       Ogni strumento a terra o nascosto accende un segnale quando lo si raccoglie. */

    const FLAGS = 0x2025E, FLAG_COUNT = 3064
    // La hackrom tiene i suoi in due copie in fondo al file: vale quella con il numero di salvataggio più alto.
    const EXTRA = [0x80000, 0xA0000], EXTRA_MAGIC = 'B2DEXEXT', EXTRA_HEADER = 0x80
    const EXTRA_FLAGS = { EVNT: 0x3000, RGNF: 0x3400 }   // la prima parte finisce dove comincia la seconda

    const text = (view, at, length) => String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(at + i)))
    const bits = (view, at, count, first) => Array.from({ length: count }, (_, i) => i).filter(i => (view.getUint8(at + (i >> 3)) >> (i & 7)) & 1).map(i => first + i)

    // I blocchi con etichetta stanno dopo una parte di lunghezza variabile: sono quelli che, in fila, finiscono dove finiscono i dati.
    function extraBlocks(view, start, end) {
        for (let first = start; first + 8 <= end; first += 4) {
            const blocks = new Map()
            let at = first
            while (at + 8 <= end && /^[A-Z]{4}$/.test(text(view, at, 4))) {
                const size = view.getUint16(at + 6, true)
                blocks.set(text(view, at, 4), { at: at + 8, size })
                at += 8 + size
            }
            if (blocks.size && at === end) return blocks
        }
        return new Map()
    }

    function readFlags(view) {
        const flags = bits(view, FLAGS, FLAG_COUNT, 0)
        const copies = EXTRA.filter(at => at + EXTRA_HEADER <= view.byteLength && text(view, at, 8) === EXTRA_MAGIC)
            .map(at => ({ start: at + EXTRA_HEADER, end: at + EXTRA_HEADER + view.getUint32(at + 12, true), age: view.getUint32(at + 20, true) }))
            .filter(copy => copy.end <= view.byteLength).sort((a, b) => b.age - a.age)
        if (!copies.length) return flags
        const blocks = extraBlocks(view, copies[0].start, copies[0].end)
        const own = Object.entries(EXTRA_FLAGS).flatMap(([name, first]) => (blocks.has(name) ? bits(view, blocks.get(name).at, blocks.get(name).size * 8, first) : []))
        return [...new Set([...flags, ...own])]
    }

    function read(buffer) {
        const fail = message => { throw new Error(message) }
        if (buffer.byteLength < 0x40000) fail('Il file è troppo piccolo per essere un salvataggio di Black 2.')
        const view = new DataView(buffer)
        const count = view.getUint8(PARTY + 4)
        const party = count >= 1 && count <= 6 ? Array.from({ length: count }, (_, i) => readMon(view, PARTY + 8 + i * PARTY_SLOT, true)) : []
        if (!party.length || party.some(mon => !mon || mon.broken)) fail('Non riconosco la squadra in questo file. Serve il salvataggio del gioco (.sav o .dsv), non uno stato rapido dell’emulatore.')
        const boxes = []
        let broken = 0
        for (let box = 0; box < BOX_COUNT; box++) for (let slot = 0; slot < BOX_SLOTS; slot++) {
            const mon = readMon(view, BOXES + box * 0x1000 + slot * SLOT, false)
            if (mon?.broken) broken++
            else if (mon) boxes.push({ ...mon, box: box + 1 })
        }
        const medals = view.getUint8(MISC + 4)
        return { party, boxes, broken, badges: [...medals.toString(2)].filter(bit => bit === '1').length, bag: [...pocket(view, BAG, 310), ...pocket(view, TMS, 109)], flags: readFlags(view) }
    }

    return { read }
})()

if (typeof module !== 'undefined') module.exports = SAVE
