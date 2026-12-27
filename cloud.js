// Sincronizzazione del sito pubblico con Supabase, senza account: i dispositivi con lo stesso codice condividono i dati.
// Espone lo stesso piccolo contratto del database degli artefatti (doc → onSnapshot, set, update), così sync.js non distingue i due casi.
const CLOUD = (() => {
    // Valori pubblici per natura: la protezione sta nelle funzioni di supabase/schema.sql.
    const PROJECT_URL = 'https://cvrfdzzjdbveiztoihja.supabase.co'
    const PUBLIC_KEY = 'sb_publishable_iZZyWQzuIEoS1NJPrDdbQw_bZeZ7Dwm'
    const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'   // senza i, l, o, 0, 1, che si confondono
    const EVERY = 30000

    let code = load('syncCode', '')
    let timer = null
    let since = null       // data dell'ultima novità ricevuta
    let docs = {}
    let failed = false
    let writes = 0

    const clean = text => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    const valid = text => clean(text).length === 20 && [...clean(text)].every(c => LETTERS.includes(c))
    const pretty = text => clean(text).replace(/(.{4})(?=.)/g, '$1-')

    function newCode() {
        let out = ''
        // Si scartano i byte oltre l'ultimo multiplo di 31, altrimenti alcune lettere uscirebbero più spesso.
        while (out.length < 20) for (const byte of crypto.getRandomValues(new Uint8Array(32))) if (byte < 248 && out.length < 20) out += LETTERS[byte % 31]
        return out
    }

    async function call(name, body) {
        let response
        try {
            response = await fetch(`${PROJECT_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: { 'apikey': PUBLIC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        } catch { throw { code: 'unavailable' } }
        if (response.status >= 500 || response.status === 429) throw { code: 'unavailable' }
        if (!response.ok) throw { code: 'rejected' }
        return response.status === 204 ? null : response.json()
    }

    const snapshot = data => ({ exists: data !== undefined, data: () => data, metadata: { fromCache: false } })

    async function refresh() {
        const asked = code, before = writes, first = since === null
        if (!asked || document.hidden || !Object.keys(docs).length) return
        try {
            const changed = await call('sync_read', { p_code: asked, p_since: since })
            if (asked !== code) return
            // Nel frattempo ho scritto io: la risposta può essere già vecchia, quindi si richiede.
            if (writes !== before) return void refresh()
            for (const [name, { data, at }] of Object.entries(changed)) {
                if (since === null || at > since) since = at
                if (docs[name]) docs[name].data = data
            }
            since ??= new Date(0).toISOString()
            // La prima volta, e dopo un guasto, tutti devono sapere che il collegamento c'è, anche senza novità.
            const again = first || failed
            failed = false
            for (const [name, doc] of Object.entries(docs)) if (again || changed[name]) doc.next(snapshot(doc.data))
        } catch (error) {
            if (asked !== code) return
            failed = true
            for (const doc of Object.values(docs)) doc.fail(error)
        }
    }

    function open() {
        const using = code
        since = null
        docs = {}
        clearInterval(timer)
        timer = setInterval(refresh, EVERY)
        setTimeout(refresh)   // dopo che entrambi i documenti si sono iscritti
        return {
            doc(path) {
                const name = path.split('/')[1]
                const write = async fields => {
                    const { data } = await call('sync_write', { p_code: using, p_doc: name, p_fields: fields })
                    writes++
                    if (using === code && docs[name]) docs[name].data = data
                }
                return { set: write, update: write, onSnapshot(next, fail) { docs[name] = { next, fail, data: undefined } } }
            },
        }
    }

    document.addEventListener('visibilitychange', refresh)

    return {
        available: Boolean(PROJECT_URL && PUBLIC_KEY) && !self.claude,
        open, valid, clean, pretty, newCode,
        get code() { return code },
        exists: async text => Object.keys(await call('sync_read', { p_code: clean(text), p_since: null })).length > 0,
        connect(text) { code = clean(text); save('syncCode', code) },
        disconnect() { code = ''; clearInterval(timer); docs = {}; save('syncCode', '') },
        remove: () => call('sync_delete', { p_code: code }),
    }
})()
