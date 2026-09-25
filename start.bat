@echo off
rem BrokeBeats launcher. Runs brokebeats-server.py, which serves this folder on port 8765
rem and reads pasted Spotify playlist links, then opens http://localhost:8765 in Chrome.
rem It must be "localhost": YouTube blocks most music videos on pages served from 127.0.0.1.
rem Works from wherever the BrokeBeats folder lives.
cd /d "%~dp0"
set "PORT=8765"
set "PY=py"
where py >nul 2>nul || set "PY=python"

rem Always start a fresh server, so changes to brokebeats-server.py take effect.
rem Only a Python process on this port (an earlier BrokeBeats server) is closed.
set "STOPPED="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:"127.0.0.1:%PORT% .*LISTENING"') do (
  tasklist /FI "PID eq %%p" | findstr /I "python py.exe" >nul && (
    taskkill /PID %%p /F >nul 2>nul
    set "STOPPED=1"
  )
)
if defined STOPPED ping 127.0.0.1 -n 2 >nul

start "BrokeBeats Server" /min %PY% "%~dp0brokebeats-server.py" %PORT%
ping 127.0.0.1 -n 2 >nul

start "" chrome.exe --app="http://localhost:%PORT%/brokebeats.html" --start-maximized
exit
