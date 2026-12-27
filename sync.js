// I progressi (Rari, medaglie, difficoltà…) e la squadra si ritrovano su ogni dispositivo: nell'artefatto di Claude con il suo
// database, sul sito pubblico con un codice (cloud.js). Senza nessuno dei due resta la memoria del browser.
const SYNC = (() => {
    const SHARED = { rari: 'rari', caught: 'caught', definitive: 'definitive', 'f:badges': 'badges', 'f:mode': 'mode', 'f:starter': 'starter' }
    const merge = (into, from) => ({ ...into, ...from, ...((into.rari || from.rari) && { rari: { ...into.rari, ...from.rari } }) })
    let status = 'local'   // local | synced | failed, per i progressi

    /**
     * Un documento condiviso. apply riceve ciò che c'è online, con sopra le modifiche locali non ancora salvate;
     * whole dà il contenuto completo per crearlo; firstTime, se c'è, dice cosa salvare quando online non esiste ancora nulla.
     */
    function channel({ path, apply, whole, firstTime, onStatus = () => {} }) {
        let ref = null
        let ready = false      // vero solo dopo una risposta certa del database: prima non si sa cosa c'è già salvato
        let exists = false
        let sending = null     // la scrittura in corso
        let pending = {}

        function push(fields) {
            if (!self.claude && !CLOUD.code) return
            pending = merge(pending, fields)
            flush()
        }

        // Una scrittura alla volta; ciò che cambia nel frattempo parte con la successiva.
        async function flush() {
            if (!ready || sending || !Object.keys(pending).length) return
            const mine = ref
            sending = pending
            pending = {}
            let next = flush
            try {
                await (exists ? ref.update(sending) : ref.set(merge(whole(), sending)))
                if (ref !== mine) return void (sending = null)   // scollegato nel frattempo
                exists = true
                onStatus('synced')
            } catch (error) {
                if (ref !== mine) return void (sending = null)
                pending = merge(sending, pending)
                next = error?.code === 'unavailable' ? () => setTimeout(flush, 4000) : () => {}
                onStatus('failed')
            }
            sending = null
            next()
        }

        function start(db) {
            const mine = db.doc(path)
            ref = mine
            ready = false
            exists = false
            ref.onSnapshot(snap => {
                if (ref !== mine) return
                if (snap.exists) apply(merge(merge(snap.data(), sending ?? {}), pending))
                if (snap.metadata.fromCache) return
                ready = true
                exists = snap.exists
                if (!exists && firstTime && !sending) pending = merge(firstTime() ?? {}, pending)
                onStatus('synced')
                flush()
            }, () => {
                if (ref !== mine) return
                ready = false
                onStatus('failed')
            })
        }

        function stop() {
            ref = null
            ready = false
            pending = {}
            onStatus('local')
        }
        return { push, start, stop }
    }

    const progress = channel({
        path: 'progressi/partita', apply: data => applySync(data), whole: () => syncState(),
        onStatus: next => { status = next; onSyncStatus() },
    })
    // In un documento a parte: se la squadra non si salva, spunte e medaglie continuano a farlo.
    const team = channel({ path: 'progressi/squadra', apply: data => applyTeam(data), whole: () => ({}), firstTime: () => teamState(), onStatus: next => onTeamStatus(next) })

    async function start() {
        const db = self.claude ? await self.claude.use?.('db') : CLOUD.available && CLOUD.code ? CLOUD.open() : null
        if (!db) return
        progress.start(db)
        team.start(db)
    }

    // Un codice nuovo riceve tutto; entrando in uno esistente vince ciò che è online, ma le spunte fatte qui si aggiungono.
    function connect(code, { fresh }) {
        CLOUD.connect(code)
        const mine = syncState()
        progress.push(fresh ? mine : { rari: mine.rari })
        return start()
    }
    function disconnect() {
        CLOUD.disconnect()
        progress.stop()
        team.stop()
    }

    return {
        start, connect, disconnect, push: (key, value) => SHARED[key] && progress.push({ [SHARED[key]]: value }), pushTeam: () => team.push(teamState() ?? { game: '' }),
        get status() { return status },
    }
})()
