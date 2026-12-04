@echo off
rem Rhino Manager with its messages on screen, for finding problems. Close this window to stop it.
cd /d "%~dp0.."
title Rhino Manager
node app\launch.js window
pause
