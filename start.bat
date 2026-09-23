@echo off
set "APP=%USERPROFILE%\Documents\BrokeBeats"
cd /d "%APP%"
start "BrokeBeats Server" /min py -m http.server 8765 --bind 127.0.0.1
ping 127.0.0.1 -n 2 >nul
start "" chrome.exe --new-window --start-fullscreen "http://localhost:8765/brokebeats.html"
exit
