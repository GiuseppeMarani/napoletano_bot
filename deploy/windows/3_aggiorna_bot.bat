@echo off
setlocal EnableExtensions
title Aggiornamento - napoletano_bot

cd /d "%~dp0..\.."
echo ======================================================
echo   napoletano_bot - Aggiornamento da GitHub
echo ======================================================
git pull origin main
if errorlevel 1 (
  echo [ERRORE] git pull fallito.
  pause
  exit /b 1
)

call npm ci --omit=dev
if errorlevel 1 (
  call npm install --omit=dev
)

call npm run deploy
call pm2.cmd restart napoletano_bot
echo.
echo [OK] Bot aggiornato e riavviato!
pause
