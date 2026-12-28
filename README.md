# Boundless Black 2, guida in italiano

Pokédex, percorso, zone, mappe con strumenti e negozi, allenatori, oggetti, Radiant Shiny, probabilità e consigli sulla squadra per la hackrom **Pokémon Boundless Black 2**.

**Sito:** https://piopoc.github.io/boundless-black-2-guida/

È HTML, CSS e JavaScript senza build: per usarla in locale basta aprire `index.html`.

## Fonti

- [Guida ufficiale di magickappy](https://magickappy.github.io/boundless-black-2/docs/), autore della hackrom
- [Radiant Dex di FariVII](https://fari-vii.github.io/radiant-dex-bb2/), per i Radiant Shiny e le loro immagini
- [Guida di B4Ya](https://b4yaa.github.io/boundless-black-2/docs/en/), per tassi del DexNav, oggetti tenuti e tutor
- La ROM italiana DEFINITIVE 1.1.0, per nomi e descrizioni italiani, effetti delle mosse, prezzi, ritratti, mappe e strumenti a terra o nascosti
- [PokéAPI](https://pokeapi.co), per descrizioni e sprite

L'elenco completo è nella sezione "Segreti e fonti" del sito.

## Privacy

Il salvataggio `.sav` viene letto nel browser e non viene mai caricato. Senza sincronizzazione i progressi restano sul dispositivo.

## Sviluppo

- `node tools/aggiorna-dati.mjs` riscarica i dati, `node tools/scarica-sprite.mjs` le immagini
- `node tools/radiant-animati.mjs <rom.nds>` rifà le animazioni dei Radiant dalla propria copia della DEFINITIVE
- `node tools/estrai-rom.mjs <rom.nds>` rifà `data/gioco.js`, `data/immagini-rom.js` e `assets/mappe/` dalla stessa ROM; serve ImageMagick. Va rilanciato dopo `aggiorna-dati.mjs`, perché segue l'ordine degli allenatori della guida
- `node --test test/` esegue i test
- `supabase/schema.sql` crea il database della sincronizzazione; indirizzo e chiave pubblica vanno in `cloud.js`

## Note

Progetto amatoriale e gratuito, non affiliato a Nintendo, Game Freak, The Pokémon Company, né agli autori della hackrom e delle patch. Nomi e immagini appartengono ai rispettivi proprietari. Se sei uno degli autori e vuoi far togliere qualcosa, apri una issue e viene rimosso.

Il repository non contiene la ROM, le patch o salvataggi.
