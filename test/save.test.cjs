// node --test test/  (nessun salvataggio vero: i file si costruiscono qui, cifrati come fa il gioco)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const SAVE = require('../save.js')
const A = require('../advice.js')

const context = { window: {} }
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../data/boundless.js'), 'utf8'), context)
const DEX = context.window.BOUNDLESS
const mon = k => DEX.mons.find(m => m.k === k)

function crypt(bytes, seed) {
    for (let i = 0; i < bytes.length; i += 2) {
        seed = (Math.imul(seed, 0x41C64E6D) + 0x6073) >>> 0
        bytes.writeUInt16LE(bytes.readUInt16LE(i) ^ (seed >>> 16), i)
    }
}
function fakeSave({ badges = 3, pid = 0 } = {}) {
    const file = Buffer.alloc(0x80000), at = 0x18E08
    file[0x18E04] = 1
    file[0x21104] = badges
    file[0x21204] = 0xFF   // subito dopo ci sono altri dati, che non sono medaglie
    const data = Buffer.alloc(128)   // con pid 0 i blocchi restano in ordine A, B, C, D
    data.writeUInt16LE(502, 0); data.writeUInt32LE(4992, 8); data[13] = 67
    data.set([1, 2, 3, 4, 5, 6], 16)
    data.writeUInt16LE(33, 32); data.writeUInt32LE(31 << 15, 48); data[57] = 13
    data.writeUInt16LE(0xFFFF, 64)
    let sum = 0
    for (let i = 0; i < 128; i += 2) sum = (sum + data.readUInt16LE(i)) & 0xFFFF
    crypt(data, sum)
    file.writeUInt32LE(pid, at); file.writeUInt16LE(sum, at + 6); data.copy(file, at + 8)
    const battle = Buffer.alloc(84); battle[4] = 19; crypt(battle, pid); battle.copy(file, at + 136)
    return file
}
const buffer = file => file.buffer.slice(file.byteOffset, file.byteOffset + file.length)

test('legge squadra, medaglie e ordine delle statistiche', () => {
    const { party: [first], badges, boxes } = SAVE.read(buffer(fakeSave()))
    assert.deepEqual([first.k, first.level, first.exp, first.nature, badges, boxes.length], ['502-0', 19, 4992, 13, 2, 0])
    assert.deepEqual(first.evs, [1, 2, 3, 5, 6, 4])
    assert.deepEqual(first.ivs, [0, 0, 0, 0, 0, 31])
    assert.deepEqual(first.moves, [33])
})

// La hackrom aggiunge in fondo al file due copie dei suoi dati: una parte di lunghezza variabile, poi blocchi con etichetta.
function addExtra(file, at, age, blocks) {
    const parts = [Buffer.alloc(20, 7), ...Object.entries(blocks).flatMap(([name, flags]) => {
        const head = Buffer.alloc(8), data = Buffer.alloc(0x180)
        head.write(name, 0, 'latin1'); head.writeUInt16LE(1, 4); head.writeUInt16LE(data.length, 6)
        for (const bit of flags) data[bit >> 3] |= 1 << (bit & 7)
        return [head, data]
    })]
    const body = Buffer.concat(parts)
    file.write('B2DEXEXT', at, 'latin1'); file.writeUInt32LE(body.length, at + 12); file.writeUInt32LE(age, at + 20)
    body.copy(file, at + 0x80)
}

test('riconosce gli strumenti raccolti, anche quelli della hackrom', () => {
    const plain = fakeSave()
    plain[0x2025E + (1100 >> 3)] |= 1 << (1100 & 7)
    assert.deepEqual(SAVE.read(buffer(plain)).flags, [1100])

    const file = Buffer.concat([plain, Buffer.alloc(0x80000)])
    addExtra(file, 0x80000, 8, { EVNT: [0xB6], TMHM: [3], RGNF: [2] })
    addExtra(file, 0xA0000, 7, { EVNT: [1] })   // copia più vecchia: non conta
    assert.deepEqual(SAVE.read(buffer(file)).flags, [1100, 0x30B6, 0x3402])

    file.writeUInt32LE(9, 0xA0000 + 20)
    assert.deepEqual(SAVE.read(buffer(file)).flags, [1100, 0x3001])
    file.writeUInt32LE(0xFFFFFF, 0xA0000 + 12)   // lunghezza impossibile: si torna all'altra copia
    assert.deepEqual(SAVE.read(buffer(file)).flags, [1100, 0x30B6, 0x3402])
})

test('rifiuta file sbagliati o rovinati invece di inventare una squadra', () => {
    assert.throws(() => SAVE.read(new ArrayBuffer(100)), /troppo piccolo/)
    assert.throws(() => SAVE.read(new ArrayBuffer(0x80000)), /Non riconosco/)
    const broken = fakeSave()
    broken[0x18E08 + 20] ^= 1
    assert.throws(() => SAVE.read(buffer(broken)), /Non riconosco/)
})

test('statistiche e livello dall’esperienza', () => {
    // Garchomp Lv 78, l'esempio classico: Adamant, IV e EV noti.
    const known = { ivs: [24, 12, 30, 16, 23, 5], evs: [74, 190, 91, 48, 84, 23], nature: 3 }
    assert.deepEqual(A.statsAt([108, 130, 95, 80, 85, 102], 78, known), [289, 278, 193, 135, 171, 171])
    for (const [curve, exp] of [[1, 1250000], [2, 1000000], [3, 800000], [4, 1059860], [5, 600000], [6, 1640000]]) {
        assert.equal(A.levelFromExp(exp, curve), 100, `curva ${curve}`)
        assert.equal(A.levelFromExp(exp - 1, curve), 99, `curva ${curve}`)
    }
})

const fighter = (k, level, moves, ability = '') => ({ mon: mon(k), level, moves, ability, stats: A.statsAt(mon(k).s, level) })

test('tipi e abilità cambiano i danni', () => {
    const type = name => DEX.types.indexOf(name)
    assert.equal(A.effectiveness(DEX, type('Water'), fighter('58-0', 20, [])), 2)
    assert.equal(A.effectiveness(DEX, type('Electric'), { mon: mon('25-0'), ability: 'Lightning Rod' }), 0)
    assert.equal(A.effectiveness(DEX, type('Ground'), { mon: mon('25-0'), ability: 'Static / Levitate' }), 2)
    const d = A.duel(DEX, fighter('502-0', 20, [55, 33]), fighter('58-0', 20, [52]))
    assert.equal(d.attack.id, 55)
    assert.ok(d.wins && d.score > .5)
})

test('i cambi migliorano sempre il punteggio e non ripetono nessuno', () => {
    const foes = [fighter('58-0', 28, [52]), fighter('599-0', 28, [84])]
    const team = ['447-0', '714-0'].map(k => ({ fighter: A.project(DEX, { mon: mon(k), level: 20, moves: [], ability: '' }, 28, new Set(), foes) }))
    const reserves = ['502-0', '1-0', '551-0'].map(k => ({ fighter: A.project(DEX, { mon: mon(k), level: 20, moves: [], ability: '' }, 28, new Set(), foes) }))
    const found = A.swaps(DEX, team, reserves, foes)
    assert.ok(found.every(s => s.gain > 0))
    assert.equal(new Set(found.map(s => s.add)).size, found.length)
    assert.ok(reserves.every(r => r.fighter.level === 28 && r.fighter.moves.length <= 4))
})
