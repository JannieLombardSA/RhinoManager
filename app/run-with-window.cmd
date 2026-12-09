@echo off
rem Rhino Manager with its messages on screen, for finding problems. Close this window to stop it.
cd /d "%~dp0.."
title Rhino Manager
set "RM_NODE=%CD%\runtime\node.exe"
if not exist "%RM_NODE%" set "RM_NODE=node"
"%RM_NODE%" app\launch.js window
pause
