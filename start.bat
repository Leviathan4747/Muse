@echo off
rem BrokeBeats launcher: serves this folder at http://127.0.0.1:8765 and opens it in Chrome.
rem Works from wherever the BrokeBeats folder lives.
cd /d "%~dp0"
set "PORT=8765"
set "PY=py"
where py >nul 2>nul || set "PY=python"

rem Start the local server only if it is not already running.
netstat -ano | findstr /R /C:"127.0.0.1:%PORT% .*LISTENING" >nul
if errorlevel 1 (
  start "BrokeBeats Server" /min %PY% -m http.server %PORT% --bind 127.0.0.1
  ping 127.0.0.1 -n 2 >nul
)

start "" chrome.exe --app="http://127.0.0.1:%PORT%/brokebeats.html" --start-maximized
exit
