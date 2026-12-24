@echo off
setlocal EnableExtensions
cd /d "%~dp0..\.."
:loop
echo [%DATE% %TIME%] Avvio napoletano_bot...
node src/index.js
echo [%DATE% %TIME%] Processo terminato (codice %ERRORLEVEL%). Riavvio tra 5 secondi...
timeout /t 5 /nobreak >nul
goto loop
