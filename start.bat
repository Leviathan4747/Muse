@echo off
rem BrokeBeats launcher: serves this folder on port 8765 and opens http://localhost:8765 in Chrome.
rem It must be "localhost": YouTube blocks most music videos on pages served from 127.0.0.1.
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

start "" chrome.exe --app="http://localhost:%PORT%/brokebeats.html" --start-maximized
exit
