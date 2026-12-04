@echo off
rem Rhino Manager: stop it.
cd /d "%~dp0"
node app\launch.js stop
