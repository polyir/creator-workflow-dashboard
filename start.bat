@echo off
rem Windows: starts the dashboard and opens it in the browser.
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul && goto run
echo Node.js 22 or newer is needed. It is free and installed once.
where winget >nul 2>nul || goto manual
choice /m "Install Node.js now"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS -e
echo.
echo When it has finished, close this window and double-click start.bat again.
pause
exit /b 0
:manual
start https://nodejs.org/en/download
echo Install Node.js from the page that opened, then double-click start.bat again.
pause
exit /b 1
:run
node server.mjs --open
pause
