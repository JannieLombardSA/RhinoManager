@echo off
rem Rhino Manager: start it (in the background) and open it in the browser.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node app\launch.js check
if errorlevel 1 goto oldnode
start "" /min node app\launch.js
exit /b 0
:nonode
echo Rhino Manager needs Node.js, which is not installed on this PC.
echo Install the LTS version from the page that opens now, then double-click Rhino Manager again.
start "" https://nodejs.org/en/download
pause
exit /b 1
:oldnode
start "" https://nodejs.org/en/download
pause
exit /b 1
