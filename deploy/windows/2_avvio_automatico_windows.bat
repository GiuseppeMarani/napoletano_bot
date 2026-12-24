@echo off
setlocal EnableExtensions
title Avvio Automatico Windows - napoletano_bot

cd /d "%~dp0..\.."
set "LAUNCHER=%~dp0avvia_diretto.bat"

net session >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Esegui questo file con "Esegui come amministratore" (tasto destro)!
  pause
  exit /b 1
)

echo Creo attivita pianificata Windows "NapoletanoBot" all'avvio della VPS...
schtasks /Create /TN "NapoletanoBot" /SC ONSTART /RU SYSTEM /RL HIGHEST /F /TR "cmd.exe /c \"\"%LAUNCHER%\"\""
if errorlevel 1 (
  echo [ERRORE] Impossibile creare il task di avvio automatico.
  pause
  exit /b 1
)

echo.
echo [OK] Task "NapoletanoBot" creato!
echo Il bot ripartira automaticamente ad ogni riavvio della VPS Windows.
echo Per testarlo o rimuoverlo:
echo   schtasks /Query /TN "NapoletanoBot"
echo   schtasks /Delete /TN "NapoletanoBot" /F
echo.
pause
