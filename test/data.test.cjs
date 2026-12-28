// node --test test/  (i dati estratti dalla ROM devono andare d'accordo con quelli della guida)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const root = path.join(__dirname, '..')
const context = { window: {} }
for (const name of ['boundless', 'guide', 'gioco', 'immagini-rom']) vm.runInNewContext(fs.readFileSync(path.join(root, `data/${name}.js`), 'utf8'), context)
const { BOUNDLESS: DEX, GUIDE, GAME, ROM_IMAGES } = context.window
const maps = GAME.places.flatMap(place => place.maps.map(map => ({ place, map })))
const spots = maps.flatMap(({ place, map }) => (map.i ?? []).map(([item, count, x, y, hidden, flag]) => ({ place, map, item, count, x, y, hidden, flag })))

test('ogni mossa e abilità della guida ha nome e descrizione italiani', () => {
    for (const [kind, size] of [['moves', 700], ['abilities', 300]]) {
        const ids = Object.keys(DEX[kind])
        assert.ok(ids.length > size)
        assert.deepEqual(ids.filter(id => !GAME[kind][id]?.[0] || !GAME[kind][id][1]), [], kind)
    }
})

test('gli allenatori sono nello stesso ordine della guida', () => {
    assert.equal(GAME.trainers.length, GUIDE.trainers.length)
    // I nomi comuni non sono tradotti: se l'ordine si sposta anche di un posto quasi nessuno coincide più.
    const common = GUIDE.trainers.map((t, i) => [t.n, GAME.trainers[i][2]]).filter(([name]) => name !== 'Grunt')
    const same = common.filter(([english, italian]) => english === italian).length
    assert.ok(same / common.length > .85, `${same} nomi uguali su ${common.length}`)
    for (const [face, , , items, prize] of GAME.trainers) {
        assert.ok(face === null || ROM_IMAGES.faces[face], `ritratto ${face}`)
        for (const id of [...items, prize].filter(Boolean)) assert.ok(GAME.items[id], `strumento ${id}`)
    }
})

test('ogni strumento sulle mappe e nei negozi ha nome, icona, posto e segnale', () => {
    const sold = [...Object.values(GAME.shops), ...GAME.standard.map(([, list]) => list)].flat()
    assert.ok(sold.every(([, price]) => price > 0 && price <= 300000), 'prezzi')
    for (const id of new Set([...spots.map(s => s.item), ...sold.map(([item]) => item)])) assert.ok(GAME.items[id]?.[0] && ROM_IMAGES.items[id], `strumento ${id}`)
    for (const { map: { id, s: [width, height] }, x, y } of spots) assert.ok(x === null || (x >= 0 && y >= 0 && x < width && y < height), `fuori dalla mappa ${id}`)
    assert.equal(new Set(spots.map(s => s.flag)).size, spots.length, 'due strumenti con lo stesso segnale')
})

test('ogni mappa ha la sua immagine e i passaggi portano a mappe esistenti', () => {
    const ids = new Set(maps.map(({ map }) => map.id)), files = new Set(fs.readdirSync(path.join(root, 'assets/mappe')))
    assert.deepEqual([...ids].filter(id => !files.has(`${id}.webp`)), [])
    assert.equal(files.size, ids.size)
    for (const { map } of maps) for (const [to] of map.d ?? []) assert.ok(ids.has(to), `da ${map.id} a ${to}`)
})

test('i prezzi letti dalla ROM sono quelli scritti nella guida', () => {
    const prices = Map.groupBy([...Object.values(GAME.shops), ...GAME.standard.map(([, list]) => list)].flat(), ([item]) => item)
    // La Meowthite G si compra da un personaggio, non in un negozio.
    const rows = GUIDE.kit.flatMap(s => s.rows).filter(r => /\$[\d,]+/.test(r.w) && r.n !== 'Meowthite G')
    assert.ok(rows.length > 100)
    for (const { n, w } of rows) for (const [, price] of w.matchAll(/\$([\d,]+)/g)) {
        assert.ok(prices.get(GAME.names[n])?.some(([, p]) => p === Number(price.replaceAll(',', ''))), `${n}: ${w}`)
    }
})
