#!/usr/bin/env bash
# Jalankan VOIP/LAN (Python). Pakai venv kalau ada.
# Otomatis membersihkan instance lama aplikasi ini di port yang sama.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

HTTPS_PORT="${HTTPS_PORT:-3443}"
HTTP_PORT="${HTTP_PORT:-3000}"

# ---------------------------------------------------------------------------
# Util: cari & bersihkan sisa instance lama
# ---------------------------------------------------------------------------

pids_on_port() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltnpH "sport = :${port}" 2>/dev/null \
      | grep -oE 'pid=[0-9]+' | cut -d= -f2 || true
  elif command -v lsof >/dev/null 2>&1; then
    lsof -tiTCP:"${port}" -sTCP:LISTEN 2>/dev/null || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser -n tcp "${port}" 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+$' || true
  fi
}

describe_pid() {
  tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null || echo "(tidak diketahui)"
}

# True kalau PID itu server.py dari folder proyek ini.
is_our_server() {
  local pid="$1" cmd cwd
  [ -r "/proc/$pid/cmdline" ] || return 1

  cmd="$(describe_pid "$pid")"
  [[ "$cmd" == *server.py* ]] || return 1

  cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
  [[ "$cwd" == "$APP_DIR" ]] && return 0
  [[ "$cmd" == *"$APP_DIR"* ]] && return 0
  return 1
}

free_port() {
  local port="$1" pids pid cmd
  pids="$(pids_on_port "$port")"
  [ -z "$pids" ] && return 0

  while IFS= read -r pid; do
    [ -n "$pid" ] || continue

    if is_our_server "$pid"; then
      cmd="$(describe_pid "$pid")"
      echo "  [cleanup] Port ${port}: instance lama PID ${pid} ditemukan."
      echo "  [cleanup] Menghentikan: ${cmd}"
      kill "$pid" 2>/dev/null || true

      # Tunggu sampai benar-benar berhenti (maks ~5 detik).
      for _ in $(seq 1 25); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
      done

      if kill -0 "$pid" 2>/dev/null; then
        echo "  [cleanup] PID ${pid} bandel, paksa SIGKILL."
        kill -9 "$pid" 2>/dev/null || true
        sleep 0.3
      fi
    else
      cmd="$(describe_pid "$pid")"
      echo "  [cleanup] [!] Port ${port} dipakai proses LAIN (PID ${pid}):"
      echo "             ${cmd}"
      echo "  [cleanup] Tidak dihentikan otomatis (bukan server.py proyek ini)."
      return 1
    fi
  done <<< "$pids"

  if [ -n "$(pids_on_port "$port")" ]; then
    echo "  [cleanup] [!] Port ${port} masih dipakai setelah cleanup."
    return 1
  fi

  echo "  [cleanup] Port ${port} bebas. Lanjut start."
  return 0
}

# ---------------------------------------------------------------------------
# Pilih Python
# ---------------------------------------------------------------------------

if [ -x "venv/bin/python" ]; then
  PY="venv/bin/python"
else
  PY="python3"
fi

# ---------------------------------------------------------------------------
# Bersihkan port lalu jalankan
# ---------------------------------------------------------------------------

echo ""
echo "  Memeriksa port ${HTTPS_PORT} dan ${HTTP_PORT}..."

if ! free_port "$HTTPS_PORT" || ! free_port "$HTTP_PORT"; then
  echo ""
  echo "  [!] Port masih dipakai. Hentikan proses di atas secara manual,"
  echo "      atau jalankan dengan port lain:"
  echo "        HTTPS_PORT=3444 HTTP_PORT=3001 ./run.sh"
  echo ""
  exit 1
fi

exec "$PY" server.py
