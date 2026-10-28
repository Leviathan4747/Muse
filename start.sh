#!/usr/bin/env bash
# Muse launcher for Linux (start.bat does the same on Windows). Runs server.py, which serves
# this folder on port 8765 and reads pasted Spotify playlist links, then opens
# http://localhost:8765 in Chrome.
# It must be "localhost": YouTube blocks most music videos on pages served from 127.0.0.1.
# Works from wherever the Muse folder lives. Run it in a terminal:  bash start.sh
# Muse Server then runs in that terminal: keep it open while you use Muse, and close it
# (or press Ctrl+C) to stop the server.

cd "$(dirname "$(readlink -f "$0")")" || exit 1
PORT=8765
URL="http://localhost:$PORT/muse.html"

# Like start.bat's pause: a message stays readable when the terminal would close at the end.
pause() {
  if [ -t 0 ]; then
    read -r -p "Press Enter to close. " _
  fi
}

# Python 3.8 or newer runs the server (most Linux systems already have it).
PY=""
for p in python3 python; do
  if command -v "$p" >/dev/null 2>&1 && "$p" -c 'import sys; sys.exit(sys.version_info < (3, 8))' 2>/dev/null; then
    PY=$p
    break
  fi
done
if [ -z "$PY" ]; then
  echo "Muse needs Python 3.8 or newer. Install it with your package manager"
  echo "(for example: sudo apt install python3), then run start.sh again."
  pause
  exit 1
fi

# Small checks against the server, in Python (which the server needs anyway):
#   muse_check state   prints "same" when a Muse server running this same server.py answers,
#                      "old" when another version of it answers, "none" when nothing does
#   muse_check wait    waits until the server answers (up to about 15 seconds)
muse_check() {
  "$PY" - "$1" "$PORT" <<'EOF'
import hashlib, json, sys, time, urllib.request

what, port = sys.argv[1], sys.argv[2]
# Straight to this computer, never through a proxy set up for the internet.
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def ping(timeout):
    with opener.open(f"http://127.0.0.1:{port}/api/ping", timeout=timeout) as r:
        return json.load(r)

if what == "state":
    # The running server reports a fingerprint of its server.py; this compares it with the file.
    try:
        build = ping(2).get("build")
    except Exception:
        print("none")
    else:
        mine = hashlib.sha1(open("server.py", "rb").read()).hexdigest()[:12]
        print("same" if build == mine else "old")
else:
    for _ in range(60):
        try:
            ping(1)
            sys.exit(0)
        except Exception:
            time.sleep(0.25)
    sys.exit(1)
EOF
}

# Starts a program on its own, so closing this terminal or pressing Ctrl+C here leaves it open.
detach() {
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" >/dev/null 2>&1 </dev/null &
  else
    nohup "$@" >/dev/null 2>&1 </dev/null &
  fi
}

# Muse in its own Chrome window (an app window, as start.bat opens it), or else in the
# default browser.
open_muse() {
  local b
  for b in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$b" >/dev/null 2>&1; then
      detach "$b" --app="$URL" --start-maximized
      return
    fi
  done
  # Chrome or Chromium installed from Flathub
  if command -v flatpak >/dev/null 2>&1; then
    for b in com.google.Chrome org.chromium.Chromium; do
      if flatpak info "$b" >/dev/null 2>&1; then
        detach flatpak run "$b" --app="$URL" --start-maximized
        return
      fi
    done
  fi
  if command -v xdg-open >/dev/null 2>&1; then
    echo "Chrome isn't installed, so Muse is opening in your default browser. Muse is made for Chrome."
    detach xdg-open "$URL"
    return
  fi
  echo "Open $URL in Chrome."
}

# The process listening on Muse's port, if any. ss comes with Linux; lsof and fuser are
# tried when it can't tell.
port_pid() {
  local pid=""
  if command -v ss >/dev/null 2>&1; then
    pid=$(ss -ltnp "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -n 1 | cut -d= -f2)
  fi
  if [ -z "$pid" ] && command -v lsof >/dev/null 2>&1; then
    pid=$(lsof -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -n 1)
  fi
  if [ -z "$pid" ] && command -v fuser >/dev/null 2>&1; then
    pid=$(fuser -n tcp "$PORT" 2>/dev/null | awk '{ print $1 }')
  fi
  echo "$pid"
}

# A process and everything it started (a download in progress), like taskkill /T.
tree_pids() {
  local child
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do
    tree_pids "$child"
  done
}

# A Muse server that's already running this same server.py is left running, so downloads in
# progress carry on. It's replaced only when server.py changed (or it doesn't answer).
state=$(muse_check state)
if [ "$state" = "same" ]; then
  open_muse
  exit 0
fi

# Close the older server (an earlier Muse server on this port), together with any download it
# started, so no half-written file is left behind. Songs still waiting to download are saved,
# and the new server carries on with them.
pid=$(port_pid)
if [ -n "$pid" ]; then
  if [ "$state" != "old" ] && ! tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -q 'server\.py'; then
    echo "Port $PORT is in use by another program, so Muse can't start."
    echo "Close that program, then run start.sh again."
    pause
    exit 1
  fi
  pids=$(tree_pids "$pid")      # collected first: once the server stops, its downloads lose their parent
  kill -INT "$pid" 2>/dev/null  # like Ctrl+C: the server saves its downloads list, then stops
  for _ in $(seq 12); do        # up to 3 seconds
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.25
  done
  # Still there (it isn't answering): stop it outright, like taskkill /F.
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL "$pid"
  fi
  # shellcheck disable=SC2086  # one process id per word
  kill -TERM $pids 2>/dev/null
elif [ "$state" = "old" ]; then
  echo "An older Muse Server is still running. Close its terminal (or stop it), then run start.sh again."
  pause
  exit 1
fi

# Muse opens in Chrome once the server answers (it reads the saved downloads list first).
(muse_check wait && open_muse) &

# Muse Server runs in this terminal until the terminal is closed or Ctrl+C is pressed.
"$PY" server.py "$PORT"
status=$?
# The browser opener, if it's still waiting for a server that stopped early.
for p in $(jobs -rp); do
  # shellcheck disable=SC2046  # one process id per word
  kill $(tree_pids "$p") 2>/dev/null
done
# 0: stopped with Ctrl+C. Over 128: stopped from outside (a newer start.sh replaced it).
# Anything else is an error, such as Python missing a piece or the port taken by another
# program, and the reason is shown above.
if [ "$status" -ne 0 ] && [ "$status" -le 128 ]; then
  echo
  echo "Muse's server stopped with an error (shown above). Check that Python works and that"
  echo "no other program uses port $PORT, then run start.sh again."
  pause
  exit 1
fi
