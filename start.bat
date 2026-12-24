@echo off
rem Windows: starts the dashboard and opens it in the browser.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or newer from https://nodejs.org and run this again. & pause & exit /b 1)
node server.mjs --open
pause
