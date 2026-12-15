@echo off
rem Runs the bridge and restarts it if it stops. Started by the scheduled task.
cd /d "%~dp0"
:loop
"%~dp0node\node.exe" "%~dp0src\index.js"
timeout /t 15 /nobreak >nul
goto loop
