@echo off
setlocal EnableExtensions
title Installazione e Avvio - napoletano_bot

cd /d "%~dp0..\.."
echo ======================================================
echo   napoletano_bot - Installazione e Avvio (Windows VPS)
echo ======================================================
echo Cartella: %CD%
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Node.js non trovato! Installa Node.js 24 LTS da https://nodejs.org/
  pause
  exit /b 1
)

for /f "tokens=1 delims=v." %%a in ('node -v') do set NODE_MAJOR=%%a
echo Versione Node rilevata:
node -v
echo.

if not exist ".env" (
  copy /Y ".env.example" ".env" >nul
  echo [INFO] Creato il file .env da .env.example.
  echo Compila DISCORD_TOKEN, DISCORD_CLIENT_ID e DISCORD_GUILD_ID nel Blocco Note,
  echo poi SALVA, CHIUDI il Blocco Note e rilancia questo script.
  start "" notepad.exe ".env"
  pause
  exit /b 0
)

findstr /B /C:"DISCORD_TOKEN=" ".env" | findstr /R "DISCORD_TOKEN=." >nul
if errorlevel 1 (
  echo [ATTENZIONE] DISCORD_TOKEN risulta vuoto nel file .env!
  echo Apro il file .env: compila i dati, salva e rilancia questo script.
  start "" notepad.exe ".env"
  pause
  exit /b 1
)

echo [1/4] Installazione dipendenze npm...
call npm ci --omit=dev
if errorlevel 1 (
  echo [INFO] Riprovo con npm install --omit=dev...
  call npm install --omit=dev
  if errorlevel 1 (
    echo [ERRORE] Installazione dipendenze fallita.
    pause
    exit /b 1
  )
)

echo.
echo [2/4] Registrazione comandi slash su Discord...
call npm run deploy
if errorlevel 1 (
  echo.
  echo [ATTENZIONE] Registrazione comandi non riuscita.
  echo Verifica di aver invitato il bot nel server con il link OAuth2 e che .env sia corretto.
  pause
  exit /b 1
)

echo.
echo [3/4] Controllo PM2...
where pm2.cmd >nul 2>nul
if errorlevel 1 (
  echo Installo PM2 globalmente...
  call npm install -g pm2
  if errorlevel 1 (
    echo [ERRORE] Impossibile installare PM2.
    pause
    exit /b 1
  )
)

echo.
echo [4/4] Avvio napoletano_bot in background 24/7 con PM2...
call pm2.cmd delete napoletano_bot >nul 2>nul
call pm2.cmd start ecosystem.config.cjs
call pm2.cmd save
echo.
echo ======================================================
echo   FATTO! Il bot e' attivo 24/7 con PM2.
echo   Log in tempo reale: pm2.cmd logs napoletano_bot
echo   Stato:              pm2.cmd status
echo ======================================================
pause
