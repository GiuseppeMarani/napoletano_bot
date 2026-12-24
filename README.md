# 🤖 Bot Discord — Clan NAPL (ROB RUN)

Bot Discord completo in **Node.js 24**, **`discord.js` v14**, **`@discordjs/voice`** e **`node:sqlite`** per il clan **NAPL** su **ROB RUN** (Kefir).

📘 **Elenco completo di tutte le funzioni, comandi e conoscenze di gioco:** vedi [FUNZIONI_E_CONOSCENZE.md](FUNZIONI_E_CONOSCENZE.md).

---

## ✨ Novità principali
- **12 Comandi Slash:** `/chiedi`, `/voce`, `/raid`, `/timer`, `/sos`, `/clan`, `/party`, `/guerra`, `/guida`, `/stato`, `/setup`, `/aiuto`.
- **Voce + Wakeword `"Napoletano"`:** entra in chat vocale con `/voce entra`, ascolta quando dici *"Napoletano..."* (con `GROQ_API_KEY` o `GEMINI_API_KEY` gratuita nel `.env`), cerca la risposta e **risponde a voce (TTS italiano)** + embed con fonti in chat.
- **Ricerca incrociata su 2–3 siti affidabili:** per domande non presenti nel DB locale interroga in parallelo `robrun.info`, `robrundatabase.com`, `igamemag.com` e Steam News, incrocia i dati e assegna un livello di affidabilità (`🟢 Alta` / `🟡 Media` / `🔴 Non confermata`).
- **Script Windows VPS senza errori PowerShell:** in `deploy/windows/` trovi file `.bat` pronti per installazione, avvio automatico Windows (`schtasks`) e aggiornamento.

---

## 🔗 Link di invito del Bot (con permessi Voce inclusi)
Apri questo link per invitare **`Napoletano`** nel server NAPL (include `Connetti`, `Parla`, `Invia messaggi`, `Incorpora link`, `Leggi cronologia`, `Menziona ruoli`):

`https://discord.com/oauth2/authorize?client_id=1585444524589842624&permissions=3361792&scope=bot%20applications.commands`

---

## 🪟 Avvio su VPS Windows (senza errori di PowerShell)

1. Installa sulla VPS:
   - **Node.js 24 LTS:** https://nodejs.org/
   - **Git for Windows:** https://git-scm.com/download/win
2. Apri il **Prompt dei comandi (`cmd`)** come Amministratore e clona la repository:
   ```bat
   mkdir C:\Bots
   cd /d C:\Bots
   git clone https://github.com/GiuseppeMarani/napoletano_bot.git
   ```
3. Entra nella cartella `C:\Bots\napoletano_bot\deploy\windows` e lancia **con doppio click** (o da `cmd`):
   1. **`1_installa_e_avvia.bat`** → la prima volta crea `.env` e apre Blocco Note: compila `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` (e opzionalmente `GROQ_API_KEY` per la wakeword vocale `"Napoletano"`), salva e rilancia `1_installa_e_avvia.bat`.
   2. **`2_avvio_automatico_windows.bat`** *(tasto destro → Esegui come amministratore)* → fa ripartire il bot in automatico anche se la VPS si riavvia.
   3. **`3_aggiorna_bot.bat`** → quando vuoi scaricare gli ultimi aggiornamenti da GitHub e riavviare.

### Comandi utili (`cmd` o PowerShell)
- Stato bot: `pm2.cmd status`
- Log in tempo reale: `pm2.cmd logs napoletano_bot`
- Riavvio manuale: `pm2.cmd restart napoletano_bot`

---

## 🎙️ Attivare l'ascolto vocale della Wakeword `"Napoletano"`
Aggiungi **una** di queste chiavi gratuite nel file `.env` sulla VPS:
- **Consigliata (veloce e gratuita):** `GROQ_API_KEY=...` (creala su https://console.groq.com/keys — usa Whisper `whisper-large-v3-turbo` + sintesi Llama 3.3).
- **Alternativa gratuita:** `GEMINI_API_KEY=...` (creala su https://aistudio.google.com/apikey).
- **Altre opzioni:** `OPENAI_API_KEY=...` oppure `STT_API_URL=...` (Whisper locale).

Poi riavvia il bot con `pm2.cmd restart napoletano_bot`.

---

## 🐧 Deploy Linux / Docker (opzionale)
```bash
docker compose build
docker compose run --rm napl-bot npm run deploy
docker compose up -d
```

## 🧪 Test automatici
```bash
npm test
```
