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

## 🔗 Link di invito del Bot (con permessi Voce, Sposta Membri e Gestisci Ruoli)
Apri questo link per invitare/aggiornare i permessi di **`Napoletano`** nel server NAPL (include `Connetti`, `Parla`, `Sposta membri`, `Gestisci ruoli`, `Invia messaggi`, `Incorpora link`, `Leggi cronologia`, `Menziona ruoli`):

`https://discord.com/oauth2/authorize?client_id=1585444524589842624&permissions=288573440&scope=bot%20applications.commands`

*(Ricorda di trascinare il ruolo `Napoletano` sopra i ruoli che vuoi assegnare in Impostazioni server → Ruoli!)*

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

## 🎙️ Voce Neurale & Wakeword `"Napoletano"`
- **Voce neurale gratuita di default:** `it-IT-GiuseppeMultilingualNeural` (Microsoft Edge Neural TTS con fallback automatico Google TTS). Puoi cambiarla in qualsiasi momento con **`/voce timbro`** (*Giuseppe*, *Diego*, *Elsa*, *Isabella*).
- **UX vocale e risparmio token:** filtro rumore RMS locale, blocco allucinazioni Whisper, barge-in (*"Napoletano stop/basta/zitto"*), cache risposte da 10 minuti e prompt gaming ROB RUN concreto/anti-censura (`max_tokens: 160`).
- **Riconoscimento vocale wakeword `"Napoletano"` pronto subito (0 chiavi API!):** con `STT_PROVIDER=auto` (default), se non metti chiavi cloud, il bot usa automaticamente **Whisper locale integrato** (`@huggingface/transformers` + `onnx-community/whisper-base`, salvato in `data/models` al primo utilizzo — **non ti chiede mai Groq!**).
- **Opzionale (solo se vuoi trascrizione cloud ultra-veloce o sintesi LLM):** `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY` oppure `STT_API_URL`.

- **Auto-ingresso in fino a 4 canali vocali insieme:** attivo di default (`AUTO_VOICE_MAX_CHANNELS=4`, gestibile con **`/voce auto`**). Appena almeno 1 persona entra in un canale vocale (escluso AFK), un worker libero entra da solo con la propria sessione isolata (usando la chat testuale integrata di quel canale vocale) ed esce automaticamente dopo 8 secondi quando tutti se ne vanno.
- **Sessioni separate & più canali vocali contemporaneamente:** ogni canale testuale e vocale ha memoria, coda audio e ascolto separati. Discord limita 1 canale vocale per singolo account bot: per avere Napoletano in **2+ canali vocali nello stesso momento** nel server NAPL, crea 1 o più bot secondari nel Developer Portal, invitali nel server e inserisci i loro token nel `.env` così:
  ```env
  VOICE_WORKER_TOKENS=token_bot_2,token_bot_3
  ```
  Il bot gestirà tutti i worker dallo stesso processo (`pm2.cmd restart napoletano_bot`). Controlla lo stato di tutti i canali con **`/voce stato`**.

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
