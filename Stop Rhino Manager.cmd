@echo off
rem Rhino Manager: stop it.
cd /d "%~dp0"
set "RM_NODE=%~dp0runtime\node.exe"
if not exist "%RM_NODE%" set "RM_NODE=node"
"%RM_NODE%" app\launch.js stop
