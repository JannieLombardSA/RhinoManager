@echo off
rem Rhino Manager: start it (in the background) and open it in the browser.
rem The Node.js in the runtime folder is used when it is there; otherwise the PC's own.
cd /d "%~dp0"
set "RM_NODE=%~dp0runtime\node.exe"
if exist "%RM_NODE%" goto havenode
set "RM_NODE=node"
where node >nul 2>nul
if errorlevel 1 goto nonode
:havenode
"%RM_NODE%" app\launch.js check
if errorlevel 1 goto oldnode
start "" /min "%RM_NODE%" app\launch.js
exit /b 0
:nonode
echo Rhino Manager needs Node.js, which is not in its runtime folder or on this PC.
echo Download the package "with Node.js" from the Rhino Manager release page, or install
echo the LTS version of Node.js from the page that opens now, then double-click Rhino Manager again.
start "" https://nodejs.org/en/download
pause
exit /b 1
:oldnode
start "" https://nodejs.org/en/download
pause
exit /b 1
