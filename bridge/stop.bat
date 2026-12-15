@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please right-click this file and choose "Run as administrator".
  pause
  exit /b 1
)
cd /d "%~dp0"
powershell -NoProfile -Command "Stop-ScheduledTask -TaskName 'ShamsTex Muhtaseb Bridge' -ErrorAction SilentlyContinue"
if exist "%~dp0logs\bridge.pid" (
  set /p PID=<"%~dp0logs\bridge.pid"
  call taskkill /F /PID %%PID%% >nul 2>&1
  del "%~dp0logs\bridge.pid" >nul 2>&1
)
echo Bridge stopped.
pause
