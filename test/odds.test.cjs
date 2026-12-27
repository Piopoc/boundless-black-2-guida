// node --test test/
const test = require('node:test')
const assert = require('node:assert/strict')
const O = require('../odds.js')

const oneIn = p => Math.round(1 / p)
const shiny = (search, chain, charm = false) => oneIn(O.shinyChance({ nav: true, search, chain, charm }))

test('gli shiny coincidono con la tabella pubblicata per la v1.0.9', () => {
    // [livello di ricerca, catena, senza Charm, con Charm]
    const table = [[0, 0, 512, 171], [5, 0, 456, 164], [10, 0, 410, 158], [25, 0, 373, 152], [50, 0, 342, 147],
        [60, 50, 256, 128], [100, 0, 293, 137], [100, 50, 228, 121], [100, 100, 158, 98]]
    for (const [search, chain, plain, charm] of table) {
        assert.ok(Math.abs(shiny(search, chain) - plain) <= 1, `ricerca ${search}, catena ${chain}: ${shiny(search, chain)} invece di ${plain}`)
        assert.ok(Math.abs(shiny(search, chain, true) - charm) <= 1, `con Charm, ricerca ${search}, catena ${chain}`)
    }
})

test('i Radiant partono da 1 su 4096 e con lo Shiny Charm da 1 su 1366', () => {
    assert.equal(oneIn(O.radiantChance({ nav: false, charm: false })), 4096)
    assert.equal(oneIn(O.radiantChance({ nav: false, charm: true })), 1366)
    assert.ok(O.radiantChance({ nav: true, search: 100, chain: 100 }) > O.radiantChance({ nav: true, search: 0, chain: 0 }))
})

const legendary = { rate: 3, baseHp: 100, level: 75, hp: 1, status: 'none', caught: 0 }

test('la cattura migliora con PS bassi, stato alterato e Ball migliori', () => {
    const base = O.catchChance(legendary, 1)
    assert.ok(O.catchChance({ ...legendary, hp: 0 }, 1) > base)
    assert.ok(O.catchChance({ ...legendary, status: 'sleep' }, 1) > O.catchChance({ ...legendary, status: 'other' }, 1))
    assert.ok(O.catchChance(legendary, 2) > base)
    assert.ok(O.catchChance({ ...legendary, darkGrass: true }, 1) < base)
    assert.ok(O.catchChance({ ...legendary, hp: 0, caught: 601 }, 3.5) > O.catchChance({ ...legendary, hp: 0 }, 3.5))
})

test('valore calcolato a mano: tasso 45, PS pieni, Poké Ball', () => {
    // X = 45/3 = 15, scossa = 32274/65536, cubo = 0,1194
    const p = O.catchChance({ rate: 45, baseHp: 100, level: 50, hp: 1, status: 'none', caught: 0 }, 1)
    assert.ok(Math.abs(p - .1194) < .0002, String(p))
})

test('la cattura è certa quando X raggiunge 255 e resta sempre tra 0 e 1', () => {
    assert.equal(O.catchChance({ rate: 255, baseHp: 40, level: 5, hp: 0, status: 'sleep', caught: 0 }, 2), 1)
    for (const rate of [3, 45, 255]) for (const hp of [0, .5, 1]) for (const { p } of O.rankBalls({ ...legendary, rate, hp, turn: 1 })) assert.ok(p > 0 && p <= 1)
})

test('tentativi per una data sicurezza', () => {
    assert.equal(O.triesFor(1 / 512, .5), 355)
    assert.equal(O.triesFor(1, .9), 1)
    assert.ok(O.atLeastOnce(.2, O.triesFor(.2, .9)) >= .9)
    assert.ok(O.atLeastOnce(.2, O.triesFor(.2, .9) - 1) < .9)
})
