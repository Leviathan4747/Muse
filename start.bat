@echo off
rem Muse launcher. Runs server.py, which serves this folder on port 8765
rem and reads pasted Spotify playlist links, then opens http://localhost:8765 in Chrome.
rem It must be "localhost": YouTube blocks most music videos on pages served from 127.0.0.1.
rem Works from wherever the Muse folder lives.
cd /d "%~dp0"
set "PORT=8765"
set "PY=py"
where py >nul 2>nul || set "PY=python"

rem A Muse server that's already running this same server.py is left running, so downloads
rem in progress carry on. It's replaced only when server.py changed (or it doesn't answer).
rem The running server reports a fingerprint of its server.py; this compares it with the file.
set "STATE=none"
for /f %%s in ('powershell -NoProfile -Command "try { $r = Invoke-RestMethod -TimeoutSec 2 http://127.0.0.1:%PORT%/api/ping; $h = (Get-FileHash -Algorithm SHA1 server.py).Hash.Substring(0,12).ToLower(); if ($r.build -eq $h) { 'same' } else { 'old' } } catch { 'none' }"') do set "STATE=%%s"
if "%STATE%"=="same" goto open

rem Close the older server: its "Muse Server" window, or else a Python process on this port
rem (an earlier Muse server), together with any download it started (/T), so no
rem half-written file stays locked.
rem Songs still waiting to download are saved, and the new server carries on with them.
set "STOPPED="
taskkill /FI "WINDOWTITLE eq Muse Server*" /T /F >nul 2>nul && set "STOPPED=1"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:"127.0.0.1:%PORT% .*LISTENING"') do (
  tasklist /FI "PID eq %%p" | findstr /I "python py.exe" >nul && (
    taskkill /PID %%p /T /F >nul 2>nul
    set "STOPPED=1"
  )
)
if defined STOPPED ping 127.0.0.1 -n 2 >nul

rem If the server stops with an error (Python missing a piece, the port taken by another
rem program), its window stays open to show why instead of vanishing.
start "Muse Server" /min cmd /c "%PY% server.py %PORT% || pause"

rem Chrome opens once the server answers (it reads the saved downloads list first).
powershell -NoProfile -Command "for ($i = 0; $i -lt 60; $i++) { try { Invoke-RestMethod -TimeoutSec 1 http://127.0.0.1:%PORT%/api/ping | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 250 } }; exit 1"
if errorlevel 1 (
  echo Muse's server didn't start. Open the "Muse Server" window on the taskbar to see why,
  echo or check that Python is installed ^(python.org^), then run start.bat again.
  pause
  exit /b 1
)

:open
start "" chrome.exe --app="http://localhost:%PORT%/muse.html" --start-maximized
exit
