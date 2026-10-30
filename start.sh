#!/usr/bin/env bash
cd "$(dirname "$(readlink -f "$0")")" || exit 1
PORT=8765
URL="http://localhost:$PORT/muse.html"

pause() {
  if [ -t 0 ]; then
    read -r -p "Press Enter to close. " _
  fi
}

PY=""
for p in python3 python; do
  if "$p" -c 'import sys; sys.exit(sys.version_info < (3, 8))' 2>/dev/null; then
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

muse_check() {
  "$PY" - "$1" "$PORT" <<'EOF'
import hashlib, json, sys, time, urllib.request

what, port = sys.argv[1], sys.argv[2]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def ping(timeout):
    with opener.open(f"http://127.0.0.1:{port}/api/ping", timeout=timeout) as r:
        return json.load(r)

if what == "state":
    try:
        build = ping(2).get("build")
    except Exception:
        print("none")
    else:
        print("same" if build == hashlib.sha1(open("server.py", "rb").read()).hexdigest()[:12] else "old")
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

detach() {
  if command -v setsid >/dev/null; then
    setsid "$@" >/dev/null 2>&1 </dev/null &
  else
    nohup "$@" >/dev/null 2>&1 </dev/null &
  fi
}

open_muse() {
  local b
  for b in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$b" >/dev/null; then
      detach "$b" --app="$URL" --start-maximized
      return
    fi
  done
  for b in com.google.Chrome org.chromium.Chromium; do
    if flatpak info "$b" >/dev/null 2>&1; then
      detach flatpak run "$b" --app="$URL" --start-maximized
      return
    fi
  done
  if command -v xdg-open >/dev/null; then
    echo "Chrome isn't installed, so Muse is opening in your default browser. Muse is made for Chrome."
    detach xdg-open "$URL"
  else
    echo "Open $URL in Chrome."
  fi
}

port_pid() {
  local pid
  pid=$(ss -ltnp "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -n 1 | cut -d= -f2)
  [ -z "$pid" ] && pid=$(lsof -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -n 1)
  [ -z "$pid" ] && pid=$(fuser -n tcp "$PORT" 2>/dev/null | awk '{ print $1 }')
  echo "$pid"
}

tree_pids() {
  local child
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do
    tree_pids "$child"
  done
}

state=$(muse_check state)
if [ "$state" = "same" ]; then
  open_muse
  exit 0
fi

pid=$(port_pid)
if [ -n "$pid" ]; then
  if [ "$state" != "old" ] && ! tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -q 'server\.py'; then
    echo "Port $PORT is in use by another program, so Muse can't start."
    echo "Close that program, then run start.sh again."
    pause
    exit 1
  fi
  pids=$(tree_pids "$pid")
  kill -INT "$pid" 2>/dev/null
  for _ in $(seq 12); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.25
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL "$pid"
  fi
  kill -TERM $pids 2>/dev/null
elif [ "$state" = "old" ]; then
  echo "An older Muse Server is still running. Close its terminal (or stop it), then run start.sh again."
  pause
  exit 1
fi

(muse_check wait && open_muse) &
"$PY" server.py "$PORT"
status=$?
for p in $(jobs -rp); do
  kill $(tree_pids "$p") 2>/dev/null
done
if [ "$status" -ne 0 ] && [ "$status" -le 128 ]; then
  echo
  echo "Muse's server stopped with an error (shown above). Check that Python works and that"
  echo "no other program uses port $PORT, then run start.sh again."
  pause
  exit 1
fi
