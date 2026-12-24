# 🤖 Napoletano Bot — Tutte le Funzioni e Tutte le Conoscenze (ROB RUN)

Guida completa di riferimento del bot Discord **`napoletano_bot`** per il **clan NAPL** su **ROB RUN** (sviluppato da **Kefir**, Steam `AppID 4262460`).

---

## 1. Tutti i Comandi Slash (12 Comandi)

| Comando | Parametri principali | Cosa fa |
| :--- | :--- | :--- |
| `/chiedi` | `domanda` | Risponde subito usando il database locale NAPL. Se non conosce la risposta, cerca automaticamente in parallelo su **3–4 fonti affidabili** (`robrun.info`, `robrundatabase.com`, `igamemag.com`, Steam News), **incrocia i dati**, calcola l'affidabilità (`🟢 Alta` / `🟡 Media` / `🔴 Non confermata`) e mostra i link cliccabili. |
| `/voce entra` | — | Fa entrare il bot nel tuo canale vocale in ascolto della wakeword **"Napoletano"**. Risponde sia **a voce (voce neurale italiana)** sia con un embed + fonti nel canale testuale. |
| `/voce esci` | — | Scollega il bot dalla chat vocale. |
| `/voce stato` | — | Mostra canale vocale attivo, voce neurale, wakeword, provider STT (`groq`/`gemini`/`openai`/`custom`) e ultima frase ascoltata. |
| `/voce parla` | `testo` | Fa pronunciare subito una frase al bot in vocale (test audio TTS neurale). |
| `/voce timbro` | `voce` | Cambia la voce neurale italiana (Microsoft Edge Neural TTS): **Giuseppe** (default), **Diego**, **Elsa**, **Isabella**. |
| `/voce auto` *(admin)* | `attivo` | Attiva/disattiva l'**ingresso automatico** nei canali vocali appena entra 1 persona (fino a **4 canali insieme**, esce da solo dopo 8s se il canale si svuota). |
| `/raid` | `struttura`, `preset`, `fusibili_verdi`, `fusibili_viola`, `fusibili_oro`, `fusibili_rossi` | Calcola **Decoder necessari** (`Verdi 1 pt`, `Viola 3 pt`, `Oro 5 pt`) e **tempo totale** (`12s` per decoder) per tutte le 13 strutture/recinzioni. |
| `/timer` | — | Countdown live in **ora italiana** per **Wipe settimanale (Federal Raid)**, **Sit-Down Business** (ogni 4h) e **Sit-Down Distretti** (EU/NA). |
| `/sos` | `distretto`, `plot`, `dettagli` | Lancia un allarme raid base pingando il ruolo clan, con bottoni persistenti **🛡️ Sto arrivando!** e **✅ Cessato allarme**. |
| `/clan registra` | `ign`, `rango`, `anni_prigione`, `distretto`, `plot`, `note` | Salva/aggiorna la scheda membro nel database SQLite locale. |
| `/clan profilo` | `utente` | Mostra la scheda completa di un membro NAPL. |
| `/clan roster` | `rango` (opzionale) | Elenca tutti i membri registrati ordinati per rango e anni di prigione. |
| `/clan rimuovi` | `utente` | Rimuove la propria scheda (o quella di altri se admin). |
| `/party` | `attivita`, `orario` | Crea una scheda squadra rapida da **3 giocatori** (limite party in ROB RUN) con bottoni **Partecipa / Ritirati / Chiudi** e overflow automatico in riserva. |
| `/guerra` | `formato` (`3v3`/`6v6`/`12v12`), `obiettivo`, `orario` | Crea il roster per guerre clan / Sit-Down con bottoni **Titolare / Riserva / Ritirati / Chiudi**. |
| `/guida rapina` | `luogo` (`bank`, `grand_hotel`, `art_gallery`, `jewelry`) | Requisiti, strumenti/keycard, bottino, ostacoli e consigli. |
| `/guida armi` | `categoria` (`tutte`, `pistole`, `smg`, `fucili`, `pesanti`) | Elenco completo armi principali e rarità. |
| `/guida armature` | — | Tutti i livelli di armatura e note su `Steel Plates`. |
| `/guida argomento` | `tema` (`clans`, `economy`, `police`, `prison`, `lenny`, `map`) | Guide complete sulle meccaniche principali + link utili. |
| `/guida prigione` | `soldi` | Calcola gli anni di prigione stimati (`~1 anno / $500.000`, cap **40/giorno/server**). |
| `/stato` | — | Giocatori online in tempo reale su Steam + ultime 3 patch notes ufficiali. |
| `/setup` *(admin)* | `mostra` \| `canali` \| `wipe` \| `stile` | Configura canali automatici, ruolo clan, giorno/ora wipe UTC, regione (`EU`/`NA`) e stile (**Napoletano NAPL** / **Italiano Serio**). |
| `/aiuto` | — | Riepilogo rapido di tutti i comandi. |

---

## 2. Come Funziona la Voce Neurale con Wakeword `"Napoletano"`
1. Lancia `/voce entra` mentre sei in un canale vocale.
2. **Filtro rumore locale (0 sprechi token):** l'audio silenzioso o troppo basso (`RMS < 320`) e le allucinazioni classiche di Whisper (`"sottotitoli creati"`, `"grazie per la visione"`, ecc.) vengono scartati prima di fare chiamate API.
3. **Trascrizione & Wakeword (0 chiavi API obbligatorie):** con `STT_PROVIDER=auto` (default), se non inserisci chiavi cloud il bot usa automaticamente **Whisper locale integrato** (`onnx-community/whisper-base` in `data/models`). Facoltativamente puoi mettere `GROQ_API_KEY` / `GEMINI_API_KEY` / `OPENAI_API_KEY` per velocizzare su cloud. Riconosce **`Napoletano`** (e varianti fonetiche `napoletan`, `napulitano`, `ehi napoletano`).
4. **Comportamento smart in vocale:**
   - **Domanda diretta:** *"Napoletano, quanti decoder servono per una mansion full legendary?"* → risponde subito (risposta concreta *headline-first*, senza giri di parole) sia **a voce** sia in chat con le fonti.
   - **Solo chiamata:** *"Napoletano!"* → risponde *"Dimmi uagliò."* e resta in ascolto diretto per **12 secondi**.
   - **Barge-in / Stop immediato:** *"Napoletano stop"* (oppure *basta*, *zitto*, *silenzio*, *fermati*) interrompe subito l'audio.
   - **Cooldown crosstalk:** 2,5 secondi per utente per evitare doppie attivazioni.
5. **Voce neurale italiana gratuita (`msedge-tts`):** usa **Microsoft Edge Neural TTS** (default `it-IT-GiuseppeMultilingualNeural`; cambiabile con `/voce timbro` tra *Giuseppe*, *Diego*, *Elsa*, *Isabella*) con **fallback automatico a Google TTS** in caso di errore.
6. **Cache 10 minuti + prompt gaming anti-censura:** le domande ripetute usano la cache locale (**0 token sprecati**); il prompt dichiara esplicitamente il contesto videoludico di **ROB RUN** (armi, rapine, raid, riciclaggio, polizia in gioco) evitando falsi rifiuti e limitando le sintesi a **160 token** concisi e concreti (`BLOCK_ONLY_HIGH` su Gemini).
7. **Sessioni separate per canale & multi-canale simultaneo (`VOICE_WORKER_TOKENS`):** ogni canale testuale (`text:<id>`) e ogni canale vocale (`voice:<id>`) ha una **sessione completamente isolata** (coda audio, stato wakeword, contesto degli ultimi 2 scambi). Su Discord un singolo account bot può stare in 1 solo canale vocale per server: per far parlare Napoletano in **2, 3 o più canali vocali contemporaneamente nello stesso server**, basta aggiungere altri token bot gratuiti in `VOICE_WORKER_TOKENS=token2,token3` nel `.env` e invitarli nel server — verranno gestiti tutti dallo stesso processo!
8. **Azioni vocali server (fuzzy, nessun nome esatto richiesto!):**
   - **Spostare nel canale sotto/sopra:** *"Napoletano, sposta Ciro nel canale sotto"* / *"qui sopra"* (segue l'ordine reale della barra laterale di Discord).
   - **Spostare TIZIO da CAIO:** *"Napoletano, sposta Ciro da Gennaro"*.
   - **Spostare in un canale per nome approssimato:** *"Napoletano, sposta fire in vocale due"*.
   - **Gestire ruoli:** *"Napoletano, dai il ruolo fighter a Ciro"* / *"togli il ruolo officer a Marco"* (controlla permessi del chiamante e gerarchia ruoli).
   - **Consegnare messaggi vocali in altri canali:** *"Napoletano, dici a Ciro che gli voglio bene"* → entra/parla nel canale di Ciro dicendo ***"<TuoNome> ha detto che ti vuole bene, Ciro."***!

---

## 3. Come Funziona la Ricerca Incrociata su 2–3 Siti Affidabili
Quando fai una domanda (via `/chiedi` o in vocale con `"Napoletano"`):
1. **Controllo locale immediato (0 latenza):** raid/decoder, timer wipe/Sit-Down, rapine, armi, armature, polizia, prigione, economia, clan, Lenny, giocatori online Steam.
2. **Se la domanda non è coperta localmente → ricerca parallela su 4 fonti pubbliche verificate:**
   - **`robrun.info`** (sitemap + pagina più pertinente)
   - **`robrundatabase.com`** (sitemap + pagina più pertinente)
   - **`igamemag.com`** (API WordPress filtrata rigorosamente per articoli su ROB RUN)
   - **`store.steampowered.com`** (ultime 15 patch notes / news ufficiali di Kefir)
3. **Traduzione automatica termini IT → EN:** parole come *banca*, *elicottero*, *chiave*, *prigione*, *fusibili*, *riciclaggio*, *armature*, ecc. vengono espanse nei termini inglesi per trovare i risultati migliori.
4. **Incrocio dati & punteggio affidabilità:**
   - `🟢 Alta` → almeno **2 domini distinti** concordano su parole/numeri chiave.
   - `🟡 Media` → 1 sola fonte trovata o bassa sovrapposizione tra fonti.
   - `🔴 Non confermata` → nessuna fonte affidabile trovata.
5. *(Opzionale)* Se hai impostato `GROQ_API_KEY`, `GEMINI_API_KEY` o `OPENAI_API_KEY`, un LLM sintetizza **esclusivamente** ciò che dicono le 2–3 fonti (senza inventare nulla). Altrimenti il bot genera un riepilogo deterministico pulito con gli estratti originali.

---

## 4. Alert Automatici in Background
- **Patch Notes Steam:** memorizza l'ultima news al primo avvio (niente spam) e pubblica subito ogni nuovo aggiornamento di Kefir.
- **Sit-Down Business & Distretti:** avviso **15 minuti prima** dell'apertura.
- **Wipe settimanale (Federal Raid):** avviso **60 minuti prima** ricordando di riciclare il bottino.

---

## 5. Tutto ciò che il Bot SA su ROB RUN (Database Locale)

### Mappa
- **Deserto (10 distretti):**
  - *Livello III:* **Highlands** (Shadow Governor)
  - *Livello II:* Rivertown, Fallrock, El Peso
  - *Livello I:* Dustbowl, Redstone, Fairfield, Rustvale, Loneford, Cascadas
- **Looty Bay (4 quartieri su 3 isole):**
  - *Loraine Hills* (ville/cottage), *Sunny Beach* (Grand Hotel), *Palmside* (Polizia & Art Gallery), *Downtown* (Banca & negozi)
- **Hub esterni:** Lenny's Motel, Sales Center, Prison.

### Clan & Sit-Down
- **Costo creazione:** 5.000 monete di soldi puliti (dal conto in banca), nome 4–16 caratteri, tag 4 caratteri (`NAPL`).
- **Limiti:** party max **3**, clan max **100** (alcune patch 50–100), cooldown uscita **8 ore**, lock per server.
- **Ranghi:** `Leader`, `Officer`, `Fighter`, `Recruit`.
- **Sit-Down Business (22 punti):** ogni **4h** (`01:00, 05:00, 09:00, 13:00, 17:00, 21:00 UTC`, durata ~2h30m).
- **Sit-Down Distretti:** giornaliero (`07:00 UTC` EU / `15:00 UTC` NA). Formati scontro: **3v3, 6v6, 12v12**.
- **Shadow Governor:** leader del clan che controlla Highlands (tasse sull'intera mappa e riciclaggio più veloce).

### Tabella Raid (Decoder & Fusibili)
- **Decoder (12s l'uno):** Uncommon `1 pt` • Epic `3 pt` • Legendary `5 pt`. Formula: `ceil(Difesa Totale / Potenza Decoder)`. Casseforti interne: serve **Master Key**.
- **Fusibili:** Uncommon `+1` • Epic `+3` • Legendary `+5` • Exotic `+20` (solo loot).

| Struttura | Base | Slot Fusibili | Max (all Legendary) | Max (all Exotic) |
| :--- | :---: | :---: | :---: | :---: |
| Chemical Laboratory | 3 | 6 | 33 | 123 |
| Car Garage | 4 | 6 | 34 | 124 |
| Trailer / Workshop / Grow Room | 5 | 9 | 50 | 185 |
| Large Car Garage | 6 | 12 | 66 | 246 |
| Warehouse | 10 | 15 | 85 | 310 |
| Small House | 15 | 27 | 150 | 555 |
| Mansion | 30 | 42 | 240 | 870 |
| Mesh Fence | 2 | 3 | 17 | 62 |
| Metal Fence | 5 | 6 | 35 | 125 |
| Concrete Fence | 10 | 9 | 55 | 190 |
| Farm Fence | Non hackerabile | — | — | — |

### Rapine (Looty Bay)
- **Looty Bay Bank (Downtown):** Drill / Mini Drill, Bank ID Card, USB Hacking Tools.
- **Grand Hotel (Sunny Beach):** Grand Hotel Gold Keycard, Jammer (per auto Buletti), Lockpicks / Mini Drill.
- **Art Gallery (Palmside):** Art Gallery Keycard, Glass Cutter.
- **Gioiellerie & Negozi:** Lockpicks, chiavi locali, Mini Drill.

### Armi & Armature
- **Armi:** `DP-9`, `MC-10`, `CB45`, `AP Scalar` (Mk1–Mk3, fino a 1.000 RPM), `KL-545`, `STAR-H`, `RC 5.56`, `DRM-14`, `SR Reaper`, `LM 249 Mk2` (200 colpi), Shotgun, Granate Frag/Gas.
- **Armature (ripristinabili con `Steel Plates`, non riparabili se rotte):** Light (1 seg.), Medium (2 seg.), Assault (3 seg.), Heavy/Gold (4 seg.), **Bastion/Red** (Exotic, 100 punti + 25% mitigazione extra).

### Economia, Polizia, Wipe, Prigione & Lenny
- **Economia:** soldi sporchi → **Laundering Desk** → banca (sicuri dai raid offline). **Collection Table/Crates** allo Smuggler (`+$400.000` sui set unici).
- **Polizia & Wanted (max 10):** civile NPC ucciso `+4`, player pacifico `+1`, a `10/10` sei Most Wanted. Tangente dal conto fino a **$200.000**.
- **Wipe & Prigione:** wipe settimanale ogni 7 giorni (**Federal Raid**). Jail Time permanente: `~1 anno / $500.000` sequestrati (cap `40/giorno/server`), sblocca 20 spedizioni di Lenny, 23 tatuaggi/Autorità, chat (a 3 anni) e server di tier più alto.
- **Albero di Lenny (Trade Laptop):** 172 oggetti in 8 categorie (Documenti, Veicoli, Costruzione, Armi, Arredi, Equipaggiamento, Produzione, Gadget).

---

## 6. Cosa non c'è (limiti noti)
- **Nessuna API ufficiale in-game di Kefir** per leggere automaticamente allarmi raid live, saldo clan o giocatori del singolo server: `/sos`, `/clan`, `/party`, `/guerra` sono coordinati manualmente con bottoni Discord.
- Per l'**ascolto vocale continuo** serve una chiave STT esterna gratuita nel `.env` (`GROQ_API_KEY` consigliata oppure `GEMINI_API_KEY`). Senza chiave, la voce TTS (`/voce parla`) funziona comunque subito.
