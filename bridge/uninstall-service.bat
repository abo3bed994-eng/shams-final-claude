@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please right-click this file and choose "Run as administrator".
  pause
  exit /b 1
)
call "%~dp0stop.bat" <nul
powershell -NoProfile -Command "Unregister-ScheduledTask -TaskName 'ShamsTex Muhtaseb Bridge' -Confirm:$false -ErrorAction SilentlyContinue"
echo Bridge removed from startup.
pause
