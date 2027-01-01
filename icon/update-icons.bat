@echo off
cd /d "%~dp0"
if not exist node_modules\sharp call npm install
node place-icon.js
pause
