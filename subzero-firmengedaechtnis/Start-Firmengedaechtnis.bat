@echo off
rem SUB ZERO Firmengedaechtnis auf diesem Windows-PC starten (Demo / Buero-Netz)
cd /d "%~dp0"
where node >nul 2>nul || (echo Bitte zuerst Node.js 22 installieren: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo Erstinstallation ... & call npm install --omit=dev)
start "" cmd /c "timeout /t 5 >nul & start http://localhost:3000"
echo Firmengedaechtnis laeuft. Dieses Fenster offen lassen. Beenden mit Strg+C.
echo Handy: im selben WLAN die unten angezeigte Adresse "Auf dem Handy ..." im Browser oeffnen.
echo Fragt Windows nach der Firewall: "Private Netzwerke" zulassen.
call npm start
pause
