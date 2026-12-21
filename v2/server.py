#!/usr/bin/env python3
r"""
VOIP / LAN - Python edition (aiohttp) — v2 untuk Windows

WebRTC mesh voice chat untuk perangkat di WiFi yang sama.
- HTTPS self-signed (supaya getUserMedia jalan di LAN).
  Sertifikat dibuat otomatis: pakai `cryptography` kalau terpasang
  (default dari requirements.txt, jadi OpenSSL TIDAK wajib di Windows),
  fallback ke `openssl` kalau ada di PATH.
- WebSocket signaling
- Static frontend

Jalankan (Windows):
    run.bat                      (atau: powershell -File run.ps1)
    venv\Scripts\python server.py

PowerShell, ganti port:
    $env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1
"""

import asyncio
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Console Windows (cp1252) sering garbled untuk banner unicode — paksa UTF-8.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError, OSError):
        pass

try:
    from aiohttp import WSMsgType, web
except ImportError:
    print("")
    print("  [!] Package 'aiohttp' belum terpasang.")
    print("      Jalankan auto installer dulu (double-click), atau:")
    print(r"        install.bat")
    print(r"        venv\Scripts\pip install -r requirements.txt")
    print("")
    sys.exit(1)

HTTP_PORT = int(os.environ.get("HTTP_PORT", "3000"))
HTTPS_PORT = int(os.environ.get("HTTPS_PORT", "3443"))
MAX_ROOM = int(os.environ.get("MAX_ROOM", "8"))
DEFAULT_ROOM = "utama"

# Batas peserta: ip (default) = 1 perangkat/IP, device = 1 per deviceId, off = tanpa batas.
LIMIT_MODE = os.environ.get("LIMIT_MODE", "ip").strip().lower()
if LIMIT_MODE not in ("ip", "device", "off"):
    LIMIT_MODE = "ip"

# serve    = port HTTP menyajikan aplikasi juga (tanpa mic di perangkat lain)
# redirect = port HTTP dialihkan ke HTTPS (perilaku lama)
# off      = port HTTP tidak dipakai
HTTP_MODE = os.environ.get("HTTP_MODE", "serve").strip().lower()
if HTTP_MODE not in ("serve", "redirect", "off"):
    HTTP_MODE = "serve"

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
CERT_DIR = BASE_DIR / "certs"
KEY_PATH = CERT_DIR / "key.pem"
CERT_PATH = CERT_DIR / "cert.pem"
META_PATH = CERT_DIR / "meta.json"


# ---------------------------------------------------------------------------
# Util
# ---------------------------------------------------------------------------

def _usable_ip(raw):
    """Return string IP kalau layak jadi alamat LAN, else None.

    Yang ditolak: loopback, unspecified, link-local, multicast, reserved,
    dan input yang bukan IPv4 valid.
    """
    try:
        ip = ipaddress.ip_address(str(raw).strip())
    except ValueError:
        return None
    if (
        ip.version != 4
        or ip.is_loopback
        or ip.is_unspecified
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
    ):
        return None
    return str(ip)


def lan_ips():
    ips = set()

    def add(raw):
        ip = _usable_ip(raw)
        if ip:
            ips.add(ip)

    # 1) Resolusi hostname (portable, termasuk Windows)
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            add(ip)
    except OSError:
        pass

    # 2) Interface dengan rute default (portable — ini yang paling penting di WiFi)
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        add(s.getsockname()[0])
        s.close()
    except OSError:
        pass

    if os.name == "nt":
        # 3a) Windows: PowerShell Get-NetIPAddress (bawaan Windows 10/11).
        ps = shutil.which("powershell") or shutil.which("pwsh")
        if ps:
            try:
                out = subprocess.check_output(
                    [
                        ps, "-NoProfile", "-Command",
                        "(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue)"
                        " | Select-Object -ExpandProperty IPAddress",
                    ],
                    text=True, timeout=5,
                )
                for line in out.splitlines():
                    add(line)
            except (OSError, subprocess.SubprocessError, ValueError):
                pass
        # 3b) Fallback Windows: `ipconfig`, hanya baris berlabel IPv4
        #     (baris Subnet Mask / Gateway sengaja tidak diambil).
        ipconfig = shutil.which("ipconfig")
        if ipconfig:
            try:
                out = subprocess.check_output(
                    [ipconfig], text=True, timeout=5, errors="replace",
                )
                for line in out.splitlines():
                    if "ipv4" not in line.lower():
                        continue
                    m = re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", line)
                    if m:
                        add(m.group(0))
            except (OSError, subprocess.SubprocessError, ValueError):
                pass
    else:
        # 3) `ip -4 addr` (Linux) untuk semua interface — tetap jalan di Linux/macOS yg punya `ip`
        try:
            out = subprocess.check_output(["ip", "-4", "-o", "addr", "show"], text=True, timeout=3)
            for line in out.splitlines():
                parts = line.split()
                if "inet" in parts:
                    add(parts[parts.index("inet") + 1].split("/")[0])
        except (OSError, subprocess.SubprocessError, ValueError):
            pass

    return sorted(ips)


def sanitize_room(raw):
    room = str(raw or "").lower().strip()
    room = "".join(ch for ch in room if ch.isalnum() or ch in "_-")[:32]
    return room or DEFAULT_ROOM


def sanitize_name(raw):
    name = "".join(ch for ch in str(raw or "") if ch >= " " and ch not in "<>").strip()[:24]
    return name or "Anonim"


# ---------------------------------------------------------------------------
# Sertifikat HTTPS self-signed
# ---------------------------------------------------------------------------

def _generate_cert_cryptography(ips):
    """Generate self-signed cert (CA:TRUE, 10 tahun) pakai `cryptography`.

    Menghasilkan file yang sama persis dengan jalur openssl:
    certs/key.pem + certs/cert.pem, SAN localhost/voip.local/127.0.0.1 + IP LAN.
    Return False kalau package-nya tidak terpasang (caller fallback ke openssl).
    """
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.x509.oid import NameOID
    except ImportError:
        return False

    try:
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "voip.local")])

        san = [
            x509.DNSName("localhost"),
            x509.DNSName("voip.local"),
            x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
        ]
        for raw in ips:
            ip = _usable_ip(raw)
            if ip:
                san.append(x509.IPAddress(ipaddress.ip_address(ip)))

        now = datetime.now(timezone.utc)
        cert = (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(name)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            # mundur 1 hari buat toleransi jam HP/laptop yang agak meleset
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=3650))
            .add_extension(x509.SubjectAlternativeName(san), critical=False)
            .add_extension(
                x509.BasicConstraints(ca=True, path_length=None), critical=True
            )
            .add_extension(
                x509.KeyUsage(
                    digital_signature=False,
                    content_commitment=False,
                    key_encipherment=False,
                    data_encipherment=False,
                    key_agreement=False,
                    key_cert_sign=True,
                    crl_sign=True,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(
                x509.SubjectKeyIdentifier.from_public_key(key.public_key()),
                critical=False,
            )
            .add_extension(
                x509.AuthorityKeyIdentifier.from_issuer_public_key(key.public_key()),
                critical=False,
            )
            .sign(key, hashes.SHA256())
        )

        KEY_PATH.write_bytes(
            key.private_bytes(
                encoding=serialization.Encoding.PEM,
                format=serialization.PrivateFormat.PKCS8,
                encryption_algorithm=serialization.NoEncryption(),
            )
        )
        CERT_PATH.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        return True
    except (OSError, ValueError, TypeError):
        return False


def ensure_cert(ips):
    CERT_DIR.mkdir(parents=True, exist_ok=True)

    meta = None
    try:
        meta = json.loads(META_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        meta = None

    up_to_date = (
        KEY_PATH.exists()
        and CERT_PATH.exists()
        and isinstance(meta, dict)
        and isinstance(meta.get("ips"), list)
        and all(ip in meta["ips"] for ip in ips)
    )
    if up_to_date:
        return True

    # 1) Jalur utama Windows: `cryptography` (terpasang via requirements.txt).
    #    Jadi user Windows tidak perlu install OpenSSL manual.
    generated = _generate_cert_cryptography(ips)

    # 2) Fallback: `openssl` binary kalau ada di PATH (Linux/macOS/Windows+Git).
    if not generated and shutil.which("openssl"):
        san_str = ",".join(
            ["DNS:localhost", "DNS:voip.local", "IP:127.0.0.1"] + [f"IP:{ip}" for ip in ips]
        )

        def args(enc_flag):
            return [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256", enc_flag,
                "-keyout", str(KEY_PATH), "-out", str(CERT_PATH),
                "-days", "3650",
                "-subj", "/CN=voip.local",
                "-addext", f"subjectAltName={san_str}",
            ]

        for flag in ("-noenc", "-nodes"):
            try:
                subprocess.run(
                    args(flag),
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=30,
                )
                generated = True
                break
            except (OSError, subprocess.SubprocessError):
                continue

    if not generated:
        return False

    # Di Windows tidak ada chmod 600 POSIX — permission ikut ACL folder user.
    if os.name != "nt":
        try:
            os.chmod(KEY_PATH, 0o600)
        except OSError:
            pass

    META_PATH.write_text(
        json.dumps(
            {"ips": ips, "generatedAt": datetime.now(timezone.utc).isoformat()},
            indent=2,
        ),
        encoding="utf-8",
    )
    return True


# ---------------------------------------------------------------------------
# State room
# ---------------------------------------------------------------------------

rooms = {}  # room -> {client_id: client}
limit_slots = {}  # kunci batas (ip/device) -> client aktif


def limit_key_of(client, msg):
    """Kunci pembatas peserta aktif. None berarti tidak dibatasi."""
    if LIMIT_MODE == "off":
        return None

    if LIMIT_MODE == "ip":
        ip = client.get("ip")
        return f"ip:{ip}" if ip else None

    # LIMIT_MODE == "device"
    raw = msg.get("deviceId")
    if not isinstance(raw, str):
        return None
    key = "".join(ch for ch in raw if ch.isalnum() or ch in "_-")[:64]
    return f"device:{key}" if len(key) >= 8 else None


def limit_message():
    if LIMIT_MODE == "ip":
        return (
            "Perangkat ini (IP yang sama) sudah bergabung. "
            "1 perangkat hanya boleh 1 akun. Tutup tab lain dulu, lalu coba lagi."
        )
    return (
        "Perangkat ini sudah dipakai untuk bergabung di tab/aplikasi lain. "
        "Tutup tab lain dulu, lalu coba lagi."
    )


def roster_of(room):
    members = rooms.get(room) or {}
    ordered = sorted(members.values(), key=lambda c: c["joined_at"])
    return [
        {
            "id": c["id"],
            "name": c["name"],
            "muted": c["muted"],
            "listening": c["listening"],
        }
        for c in ordered
    ]


async def send(client, payload):
    ws = client.get("ws")
    if ws is None or ws.closed:
        return
    try:
        await ws.send_json(payload)
    except (ConnectionError, RuntimeError):
        pass


async def broadcast(room, payload, exclude=None):
    members = rooms.get(room) or {}
    for client in list(members.values()):
        if exclude and client["id"] == exclude:
            continue
        await send(client, payload)


async def leave_room(client):
    slot = client.get("limit")
    if slot and limit_slots.get(slot) is client:
        limit_slots.pop(slot, None)
        client["limit"] = None

    room = client.get("room")
    if not room:
        return

    client["room"] = None
    members = rooms.get(room)
    if not members:
        return

    member = members.pop(client["id"], None)
    if not members:
        rooms.pop(room, None)
        return

    await broadcast(room, {"type": "roster", "members": roster_of(room)})
    if member:
        await broadcast(
            room,
            {"type": "system", "text": f"{member['name']} keluar", "kind": "leave"},
        )


# ---------------------------------------------------------------------------
# Handler pesan signaling
# ---------------------------------------------------------------------------

async def handle_join(client, msg):
    room = sanitize_room(msg.get("room"))
    name = sanitize_name(msg.get("name"))
    listening = bool(msg.get("listening"))
    req_id = msg.get("reqId")

    current = client.get("room")
    if current and current != room:
        await leave_room(client)

    # Re-join room yang sama: update data saja.
    if client.get("room") == room:
        existing = (rooms.get(room) or {}).get(client["id"])
        if existing:
            existing["name"] = name
            existing["listening"] = listening
            await send(
                client,
                {
                    "type": "joined",
                    "reqId": req_id,
                    "ok": True,
                    "selfId": client["id"],
                    "room": room,
                    "roster": roster_of(room),
                    "max": MAX_ROOM,
                },
            )
            await broadcast(room, {"type": "roster", "members": roster_of(room)})
            return

    # Batasi 1 peserta aktif per kunci (default: per IP).
    slot_key = limit_key_of(client, msg)
    if slot_key:
        holder = limit_slots.get(slot_key)
        if holder is not None and holder is not client:
            holder_ws = holder.get("ws")
            if holder_ws is not None and not holder_ws.closed:
                await send(
                    client,
                    {
                        "type": "joined",
                        "reqId": req_id,
                        "ok": False,
                        "error": limit_message(),
                    },
                )
                return
        limit_slots[slot_key] = client
        client["limit"] = slot_key

    members = rooms.setdefault(room, {})
    if len(members) >= MAX_ROOM:
        if slot_key and limit_slots.get(slot_key) is client:
            limit_slots.pop(slot_key, None)
            client["limit"] = None
        await send(
            client,
            {
                "type": "joined",
                "reqId": req_id,
                "ok": False,
                "error": f"Room penuh (maksimal {MAX_ROOM} peserta).",
            },
        )
        return

    client.update(
        {
            "room": room,
            "name": name,
            "muted": False,
            "listening": listening,
            "joined_at": time.time(),
        }
    )
    members[client["id"]] = client

    await send(
        client,
        {
            "type": "joined",
            "reqId": req_id,
            "ok": True,
            "selfId": client["id"],
            "room": room,
            "roster": roster_of(room),
            "max": MAX_ROOM,
        },
    )
    await broadcast(room, {"type": "roster", "members": roster_of(room)})
    await broadcast(
        room,
        {"type": "system", "text": f"{name} bergabung", "kind": "join"},
        exclude=client["id"],
    )


async def handle_mute(client, msg):
    room = client.get("room")
    if not room:
        return
    member = (rooms.get(room) or {}).get(client["id"])
    if not member:
        return
    member["muted"] = bool(msg.get("muted"))
    await broadcast(room, {"type": "roster", "members": roster_of(room)})


async def handle_signal(client, msg):
    room = client.get("room")
    if not room:
        return

    kind = msg.get("kind")
    if kind not in ("offer", "answer", "ice"):
        return

    to = msg.get("to")
    if not to or to == client["id"]:
        return

    target = (rooms.get(room) or {}).get(to)
    if not target:
        return

    await send(
        target,
        {
            "type": "signal",
            "from": client["id"],
            "kind": kind,
            "data": msg.get("data"),
        },
    )


async def handle_message(client, msg):
    kind = msg.get("type")
    if kind == "join":
        await handle_join(client, msg)
    elif kind == "mute":
        await handle_mute(client, msg)
    elif kind == "leave":
        await leave_room(client)
        await send(client, {"type": "left"})
    elif kind == "signal":
        await handle_signal(client, msg)
    elif kind == "ping":
        await send(client, {"type": "pong"})


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=10, max_msg_size=1_000_000)
    await ws.prepare(request)

    client = {
        "id": secrets.token_hex(4),
        "ws": ws,
        "room": None,
        "name": "Anonim",
        "muted": False,
        "listening": False,
        "joined_at": 0.0,
        "limit": None,
        "ip": request.remote or "-",
    }

    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    data = json.loads(msg.data)
                except (ValueError, TypeError):
                    continue
                if isinstance(data, dict):
                    await handle_message(client, data)
            elif msg.type == WSMsgType.ERROR:
                break
    finally:
        await leave_room(client)

    return ws


# ---------------------------------------------------------------------------
# HTTP routes
# ---------------------------------------------------------------------------

async def index(request):
    return web.FileResponse(
        PUBLIC_DIR / "index.html", headers={"Cache-Control": "no-store"}
    )


async def stylesheet(request):
    return web.FileResponse(
        PUBLIC_DIR / "style.css", headers={"Cache-Control": "no-store"}
    )


async def javascript(request):
    return web.FileResponse(
        PUBLIC_DIR / "app.js", headers={"Cache-Control": "no-store"}
    )


async def qr_javascript(request):
    return web.FileResponse(
        PUBLIC_DIR / "qr.js", headers={"Cache-Control": "no-store"}
    )


async def favicon(request):
    return web.Response(status=204)


async def healthz(request):
    return web.json_response({"ok": True})


async def network_info(request):
    ips = request.app["ips"]
    scheme = request.scheme
    host = request.url.host or "localhost"
    port = request.url.port

    # Kalau dibuka lewat localhost, beri link LAN supaya bisa dibagikan.
    if host in ("localhost", "127.0.0.1", "::1") and ips:
        host = ips[0]

    origin = f"{scheme}://{host}"
    if port:
        origin = f"{origin}:{port}"

    return web.json_response(
        {"ips": ips, "port": port, "scheme": scheme, "origin": origin},
        headers={"Cache-Control": "no-store"},
    )


@web.middleware
async def request_logger(request, handler):
    """Cetak setiap request supaya kelihatan saat perangkat lain masuk."""
    peer = request.remote or "-"
    try:
        response = await handler(request)
        status = response.status
    except web.HTTPException as exc:
        status = exc.status
        print(f"  [req] {peer} {request.method} {request.path_qs} -> {status}", flush=True)
        raise
    except Exception as exc:  # noqa: BLE001
        print(f"  [req] {peer} {request.method} {request.path_qs} -> 500 ({exc})", flush=True)
        raise
    print(f"  [req] {peer} {request.method} {request.path_qs} -> {status}", flush=True)
    return response


def build_app(ips):
    app = web.Application(middlewares=[request_logger])
    app["ips"] = ips

    app.router.add_get("/", index)
    app.router.add_get("/style.css", stylesheet)
    app.router.add_get("/app.js", javascript)
    app.router.add_get("/qr.js", qr_javascript)
    app.router.add_get("/favicon.ico", favicon)
    app.router.add_get("/healthz", healthz)
    app.router.add_get("/api/network", network_info)
    app.router.add_get("/ws", ws_handler)
    return app


async def redirect_handler(request):
    host = request.host.split(":")[0] or "localhost"
    raise web.HTTPPermanentRedirect(f"https://{host}:{HTTPS_PORT}{request.path_qs}")


# ---------------------------------------------------------------------------
# Start
# ---------------------------------------------------------------------------

def banner(ips, using_https):
    room = DEFAULT_ROOM
    print("")
    print("  ██████████████████████████████████████████████████████")
    print("   VOIP / LAN  —  PYTHON + BRUTALISM")
    print("  ██████████████████████████████████████████████████████")
    print("")
    if using_https:
        print(f"  Di laptop ini (mic)    : https://localhost:{HTTPS_PORT}/?room={room}")
        if ips:
            for ip in ips:
                print(f"  Perangkat lain (mic)   : https://{ip}:{HTTPS_PORT}/?room={room}")
                if HTTP_MODE == "serve" and HTTP_PORT != HTTPS_PORT:
                    print(f"  Perangkat lain (dengar): http://{ip}:{HTTP_PORT}/?room={room}")
        else:
            print("  [!] Tidak ada IP LAN terdeteksi. Pastikan WiFi tersambung.")
        print("")
        if HTTP_MODE == "serve" and HTTP_PORT != HTTPS_PORT:
            print(f"  HTTP :{HTTP_PORT} menyajikan aplikasi TANPA mikrofon (hanya mendengar).")
            print("  Browser memblokir mic di HTTP LAN. Untuk bicara, pakai link HTTPS.")
        elif HTTP_MODE == "redirect" and HTTP_PORT != HTTPS_PORT:
            print(f"  HTTP :{HTTP_PORT} dialihkan otomatis ke HTTPS :{HTTPS_PORT}.")
        print("  Sertifikat self-signed: browser akan menampilkan peringatan.")
        print("  Chrome/Edge : Advanced -> Proceed")
        print("  Safari iOS  : Show Details -> visit this website")
    else:
        print(f"  Di laptop ini          : http://localhost:{HTTP_PORT}/?room={room}")
        if ips:
            for ip in ips:
                print(f"  Perangkat lain         : http://{ip}:{HTTP_PORT}/?room={room}")
        else:
            print("  [!] Tidak ada IP LAN terdeteksi. Pastikan WiFi tersambung.")
        print("")
        print("  [!] HTTPS tidak aktif. Mikrofon hanya bisa dipakai di localhost.")
        print(r"      Install dependency dulu (venv\Scripts\pip install -r requirements.txt)")
        print("      lalu restart server. OpenSSL hanya perlu kalau `cryptography` gagal.")
    print("")
    limit_label = {
        "ip": "1 perangkat/IP = 1 akun",
        "device": "1 browser/perangkat = 1 akun",
        "off": "tanpa batas perangkat (mode test)",
    }.get(LIMIT_MODE, LIMIT_MODE)
    print(f"  Batas peserta: {limit_label}.")
    print(f"  Maksimal {MAX_ROOM} peserta per room. Tekan Ctrl+C untuk berhenti.")
    print("")
    sys.stdout.flush()


async def amain():
    ips = lan_ips()
    cert_ok = ensure_cert(ips)
    using_https = cert_ok

    app = build_app(ips)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()

    try:
        if using_https:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(str(CERT_PATH), str(KEY_PATH))
            site = web.TCPSite(runner, "0.0.0.0", HTTPS_PORT, ssl_context=ctx)
            await site.start()
        else:
            site = web.TCPSite(runner, "0.0.0.0", HTTP_PORT)
            await site.start()
    except OSError as exc:
        main_port = HTTPS_PORT if using_https else HTTP_PORT
        print("")
        print(f"  [!] Port {main_port} gagal dipakai: {exc}")
        print(f"      Hentikan aplikasi lain, atau jalankan dengan port lain:")
        print(f"      PowerShell: $env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\\run.ps1")
        print(f"      CMD       : set HTTPS_PORT=3444 && set HTTP_PORT=3001 && run.bat")
        print("")
        await runner.cleanup()
        return

    # Port HTTP kedua: sajikan aplikasi juga, atau redirect ke HTTPS.
    if using_https and HTTP_PORT != HTTPS_PORT and HTTP_MODE != "off":
        if HTTP_MODE == "serve":
            try:
                http_site = web.TCPSite(runner, "0.0.0.0", HTTP_PORT)
                await http_site.start()
            except OSError as exc:
                print(f"  [http] Port {HTTP_PORT} gagal dipakai: {exc}")
        else:
            # HTTP_MODE == "redirect"
            redirect_app = web.Application()
            redirect_app.router.add_route("*", "/{tail:.*}", redirect_handler)
            redirect_runner = web.AppRunner(redirect_app, access_log=None)
            await redirect_runner.setup()
            try:
                redirect_site = web.TCPSite(redirect_runner, "0.0.0.0", HTTP_PORT)
                await redirect_site.start()
            except OSError:
                print(f"  [http] Redirect :{HTTP_PORT} gagal jalan (port dipakai).")

    banner(ips, using_https)

    try:
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()


def main():
    try:
        asyncio.run(amain())
    except KeyboardInterrupt:
        print("\n  Berhenti.")


if __name__ == "__main__":
    main()
