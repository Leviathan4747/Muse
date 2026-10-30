@echo off
cd /d "%~dp0"
set "PY=py"
where py >nul 2>nul || set "PY=python"

for /f %%s in ('powershell -NoProfile -Command "try { $r = Invoke-RestMethod -TimeoutSec 2 http://127.0.0.1:8765/api/ping; $h = (Get-FileHash -Algorithm SHA1 server.py).Hash.Substring(0,12).ToLower(); if ($r.build -eq $h) { 'same' } } catch { }"') do if "%%s"=="same" goto open

set "STOPPED="
taskkill /FI "WINDOWTITLE eq Muse Server*" /T /F >nul 2>nul && set "STOPPED=1"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:"127.0.0.1:8765 .*LISTENING"') do (
  tasklist /FI "PID eq %%p" | findstr /I "python py.exe" >nul && (
    taskkill /PID %%p /T /F >nul 2>nul
    set "STOPPED=1"
  )
)
if defined STOPPED ping 127.0.0.1 -n 2 >nul

start "Muse Server" /min cmd /c "%PY% server.py || pause"
powershell -NoProfile -Command "for ($i = 0; $i -lt 60; $i++) { try { Invoke-RestMethod -TimeoutSec 1 http://127.0.0.1:8765/api/ping | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 250 } }; exit 1"
if errorlevel 1 (
  echo Muse's server didn't start. Open the "Muse Server" window on the taskbar to see why,
  echo or check that Python is installed ^(python.org^), then run start.bat again.
  pause
  exit /b 1
)

:open
start "" chrome.exe --app="http://localhost:8765/muse.html" --start-maximized
exit
