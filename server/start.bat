@echo off
cd /d "%~dp0"
if not exist config.json copy config.beispiel.json config.json
start "" http://localhost:8080
node server.js
pause
