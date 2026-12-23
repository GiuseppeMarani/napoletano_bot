# 🤖 Bot Discord — Clan NAPL (ROB RUN)

Bot Discord completo in **Node.js 24**, **`discord.js` v14** e **`node:sqlite`** integrato per gestire il clan **NAPL** su **ROB RUN** (Kefir).

---

## ✨ Funzionalità incluse

| Comando | Cosa fa |
| :--- | :--- |
| `/raid` | Calcolatore Decoder (`Verdi 1 pt`, `Viola 3 pt`, `Oro 5 pt`) e tempo totale (`12s` a decoder) per tutte le 13 strutture/recinzioni, con preset (`Vuota`, `Full Legendary`, `Full Exotic`) o fusibili manuali. |
| `/timer` | Countdown live in **ora italiana** per **Wipe settimanale (Federal Raid)**, **Sit-Down Business** (ogni 4h) e **Sit-Down Distretti** (EU/NA). |
| `/sos` | Allarme raid base con ping al ruolo clan e bottoni persistenti **🛡️ Sto arrivando!** e **✅ Cessato allarme**. |
| `/clan registra \| profilo \| roster \| rimuovi` | Schede membri persistenti in SQLite: nickname in-game, rango (`Leader`, `Officer`, `Fighter`, `Recruit`), anni di prigione, distretto/plot e note. |
| `/party` | Crea una squadra rapida da **3 giocatori** (limite di ROB RUN) con bottoni **Partecipa / Ritirati / Chiudi**. |
| `/guerra` | Crea il roster per guerre/Sit-Down (**3v3**, **6v6**, **12v12**) con lista **Titolari** e **Riserve** persistente ai riavvii. |
| `/guida rapina \| armi \| armature \| argomento \| prigione` | Database rapido (Looty Bay Bank, Grand Hotel, Art Gallery, Gioiellerie, armi, armature, clan, economia, polizia, prigione, Lenny, mappa) + calcolatore anni di prigione. |
| `/stato` | Giocatori online su Steam e ultime 3 patch notes ufficiali di ROB RUN (`AppID 4262460`). |
| `/setup mostra \| canali \| wipe \| stile` | Configurazione admin: canali automatici, ruolo clan, giorno/ora wipe UTC, regione (`EU`/`NA`) e stile (**Napoletano NAPL** o **Italiano Serio**). |
| `/aiuto` | Elenco riepilogativo di tutti i comandi. |

### Alert automatici in background
Quando configurati con `/setup canali` e `/setup wipe`, il bot controlla automaticamente:
- **Patch Notes Steam:** pubblica subito le nuove note ufficiali (senza spammare le vecchie al primo avvio).
- **Sit-Down Business & Distretti:** avvisa **15 minuti prima** dell'apertura.
- **Wipe settimanale (Federal Raid):** avvisa **60 minuti prima** ricordando di riciclare il bottino.

---

## 🚀 Come mettere il bot online

### 1. Crea l'applicazione su Discord Developer Portal
1. Vai su [discord.com/developers/applications](https://discord.com/developers/applications) e clicca **New Application** (es. `NAPL Bot`).
2. In **General Information**, copia **Application ID** (`DISCORD_CLIENT_ID`).
3. Nella sezione **Bot**, clicca **Reset Token** e copia il token (`DISCORD_TOKEN`).
   - *Non serve attivare Privileged Intents speciali*: il bot usa solo `Guilds`.
4. Vai su **OAuth2 → URL Generator**:
   - Scopes: `bot` e `applications.commands`
   - Bot Permissions: `Send Messages`, `Embed Links`, `Read Message History`, `Mention Everyone` (o `Use Slash Commands`).
5. Apri il link generato e invita il bot nel server del clan NAPL.

### 2. Configura il file `.env`
Copia `.env.example` in `.env` e compila i campi:

```env
DISCORD_TOKEN=il_tuo_token
DISCORD_CLIENT_ID=il_tuo_application_id
DISCORD_GUILD_ID=id_del_server_napl
STEAM_APP_ID=4262460
DB_PATH=./data/napl-bot.sqlite
POLL_INTERVAL_SECONDS=60
```

> **Come trovare `DISCORD_GUILD_ID`:** in Discord attiva *Impostazioni → Avanzate → Modalità sviluppatore*, poi tasto destro sul nome del server NAPL → **Copia ID server**. Lasciarlo impostato fa comparire subito i comandi slash.

### 3. Registra i comandi e avvia il bot
```bash
npm install
npm run deploy
npm start
```

### 4. Configura il server NAPL da Discord
Come admin del server esegui:
- `/setup canali notifiche:#avvisi-robrun sos:#sos-raid patch:#patch-notes ruolo_clan:@NAPL`
- `/setup wipe giorno:Martedì ora_utc:17 minuto_utc:0 server:EU-XX regione:EU`
- `/setup stile modalita:napoletano` (oppure `serio`)

---

## 📦 Caricare la Repository su GitHub e Avviare su VPS

Il progetto è già inizializzato come repository Git sul branch `main` (con `.env`, `node_modules/` e `/data` esclusi dal commit tramite `.gitignore`).

### 1. Carica la repository su GitHub
1. Vai su [github.com/new](https://github.com/new) e crea una nuova repository vuota chiamata **`napoletano_bot`** (consigliata **Privata**), senza README/.gitignore.
2. Nel terminale dentro questa cartella esegui:
   ```powershell
   git remote add origin https://github.com/TUO_UTENTE/napoletano_bot.git
   git push -u origin main
   ```

### 2. Avvio 24/7 su VPS Windows (PowerShell + PM2)
Connettiti via Desktop Remoto (`mstsc`), installa **Node.js 24 LTS** e **Git for Windows**, poi apri PowerShell come Amministratore:
```powershell
mkdir C:\Bots
cd C:\Bots
git clone https://github.com/TUO_UTENTE/napoletano_bot.git
cd C:\Bots\napoletano_bot
Copy-Item .env.example .env
notepad .env
```
Inserisci `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` e `DISCORD_GUILD_ID`, salva e chiudi. Poi esegui:
```powershell
npm ci --omit=dev
npm run deploy
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
npm install -g pm2-windows-startup
pm2-startup install
```
Comandi utili su Windows: `pm2 status`, `pm2 logs napoletano_bot`, `pm2 restart napoletano_bot`.

### 3. Avvio 24/7 su VPS Linux (opzionale)
Connettiti via SSH e clona la repository:
```bash
git clone https://github.com/TUO_UTENTE/napoletano_bot.git
cd napoletano_bot
cp .env.example .env
nano .env
```

#### Opzione A (Consigliata): Docker Compose
Non richiede Node.js installato sulla VPS e mantiene i dati SQLite nel volume persistente `napl_data`:
```bash
docker compose build
docker compose run --rm napl-bot npm run deploy
docker compose up -d
docker compose logs -f
```

#### Opzione B: Node.js 24 + PM2
```bash
npm ci --omit=dev
npm run deploy
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

#### Opzione C: `systemd`
Modifica `YOUR_LINUX_USER` e il percorso `/opt/napoletano_bot` nel file [deploy/napl-bot.service](deploy/napl-bot.service), poi:
```bash
sudo cp deploy/napl-bot.service /etc/systemd/system/napl-bot.service
sudo systemctl daemon-reload
sudo systemctl enable --now napl-bot
sudo journalctl -u napl-bot -f
```

### 4. Aggiornare il bot sulla VPS in futuro
- **VPS Windows (PM2):**
  ```powershell
  cd C:\Bots\napoletano_bot
  git pull
  npm ci --omit=dev
  npm run deploy
  pm2 restart napoletano_bot
  ```
- **VPS Linux (Docker Compose):**
  ```bash
  git pull && docker compose build && docker compose up -d
  ```
- **VPS Linux (PM2):**
  ```bash
  git pull && npm ci --omit=dev && npm run deploy && pm2 restart napoletano_bot
  ```
- **VPS Linux (`systemd`):**
  ```bash
  git pull && npm ci --omit=dev && npm run deploy && sudo systemctl restart napl-bot
  ```

---

## 🧪 Test automatici
```bash
npm test
```

---

## ⚠️ Note e limiti noti
- Kefir non espone al momento API ufficiali in-game per raid live, cassa clan o stato dei singoli server: `/sos`, `/clan`, `/party` e `/guerra` funzionano in modo manuale tramite comandi e bottoni su Discord.
- I dati di gioco (difese basi, requisiti rapine, armi, orari Sit-Down) sono centralizzati in [`src/data/robrunData.js`](src/data/robrunData.js) così puoi aggiornarli facilmente dopo nuove patch di Early Access.
