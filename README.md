# VOIP/LAN — Python + Brutalism

Ngobrol suara bareng semua perangkat di **WiFi yang sama**, langsung dari browser.
Tidak ada akun, tidak ada server luar, tidak ada database. Suara mengalir
peer-to-peer lewat **WebRTC mesh**; signaling-nya lokal lewat **WebSocket**.

![stack](https://img.shields.io/badge/backend-aiohttp%20%2B%20WebSocket-black)
![frontend](https://img.shields.io/badge/frontend-WebRTC%20mesh-c8ff00)
![style](https://img.shields.io/badge/UI-brutalism-ff5c00)

---

## Daftar isi

1. [Ringkasan cepat](#ringkasan-cepat)
2. [Arsitektur](#arsitektur)
3. [Fitur](#fitur)
4. [Otomatis vs manual](#otomatis-vs-manual) ← **baca ini dulu**
5. [Kebutuhan sistem](#kebutuhan-sistem)
6. [Instalasi](#instalasi)
7. [Menjalankan server](#menjalankan-server)
8. [Konfigurasi (environment variable)](#konfigurasi-environment-variable)
9. [Port & firewall](#port--firewall)
10. [Sertifikat HTTPS (detail)](#sertifikat-https-detail)
11. [HTTP vs HTTPS & mikrofon](#http-vs-https--mikrofon)
12. [Batas 1 perangkat = 1 akun](#batas-1-perangkat--1-akun)
13. [Room](#room)
14. [Cara pakai](#cara-pakai)
15. [Troubleshooting](#troubleshooting)
16. [Health check & API](#health-check--api)
17. [Log](#log)
18. [Struktur proyek](#struktur-proyek)
19. [Catatan teknis](#catatan-teknis)
20. [Keamanan & privasi](#keamanan--privasi)
21. [FAQ](#faq)
22. [Cheat sheet](#cheat-sheet)

---

## Ringkasan cepat

```bash
cd voip-v-python1
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./run.sh
```

Server mencetak link seperti ini (IP menyesuaikan WiFi kamu):

```
Di laptop ini (mic)    : https://localhost:3443/?room=utama
Perangkat lain (mic)   : https://192.168.1.6:3443/?room=utama
Perangkat lain (dengar): http://192.168.1.6:3000/?room=utama
```

- **Bicara dari HP** → buka link **HTTPS**, terima peringatan sertifikat, izinkan mikrofon.
- **Hanya mendengar** → buka link **HTTP** (mikrofon memang diblokir browser di HTTP LAN).
- Semua perangkat harus di **WiFi yang sama** dan memakai kode `?room=` yang sama.

> `192.168.1.6` hanya contoh. Selalu pakai IP yang dicetak server.

---

## Arsitektur

```
┌────────────┐        WSS /ws (signaling)        ┌──────────────────┐
│  HP / PC   │ ────────────────────────────────► │  server.py       │
│  browser   │ ◄──────────────────────────────── │  aiohttp         │
└─────┬──────┘                                   │  - HTTPS 3443    │
      │                                          │  - HTTP  3000    │
      │        WebRTC audio (P2P mesh)           └──────────────────┘
      └──────────────────┬───────────────────────────────┘
                         │
                  ┌──────▼──────┐
                  │  HP / PC    │
                  │  browser    │
                  └─────────────┘
```

- **Server hanya mengurus signaling** (siapa masuk, siapa keluar, offer/answer/ICE).
- **Audio tidak lewat server** — langsung antar-browser (peer-to-peer).
- Server menyajikan halaman (`index.html`, `style.css`, `app.js`) lewat HTTPS/HTTP.

---

## Fitur

- **Voice chat banyak orang** dalam satu room (maksimal **8** peserta).
- **WebRTC mesh** — tiap peserta terhubung langsung ke peserta lain.
- **Room berbasis kode** — cukup bagikan link; semua yang buka ikut masuk.
- **Mute / unmute** dan indikator siapa yang sedang bicara.
- **Mode hanya mendengar** (tanpa mikrofon), bisa di-upgrade jadi ikut bicara.
- **Roster real-time** — peserta masuk/keluar langsung terlihat.
- **Auto-reconnect** kalau koneksi WebSocket putus.
- **1 perangkat = 1 akun (default per IP)** — tab kedua dari HP/IP yang sama ditolak.
- **HTTPS self-signed otomatis** — dibuat/dirawat server, wajib untuk mikrofon di LAN.
- **Auto-cleanup port** — `run.sh` mematikan instance lama aplikasi ini sebelum start.
- **Log request** — setiap request dari perangkat lain tercetak di terminal.
- **UI brutalism** — border tebal, shadow offset, warna neon, tanpa sudut bulat.

---

## Otomatis vs manual

Ini bagian yang paling sering bikin bingung. Ringkasnya:

> **Server, sertifikat, port, room, dan pembatas peserta = otomatis.**
> **Mikrofon, kepercayaan sertifikat di HP, firewall, dan menyalakan server = manual.**

### A. Jaringan & server

| Bagian | Otomatis? | Kapan / oleh siapa | Catatan |
|--------|-----------|--------------------|---------|
| Deteksi IP LAN laptop | ✅ Ya | Saat server start | 3 metode: hostname, rute default, `ip addr` |
| Pilih port default | ✅ Ya | Saat start | HTTPS `3443`, HTTP `3000` |
| Ganti port | ❌ Manual | Kamu | `HTTPS_PORT=... HTTP_PORT=...` |
| Sajikan aplikasi di HTTP `3000` | ✅ Ya | Default `HTTP_MODE=serve` | Tanpa mikrofon; port kedua saat HTTPS aktif |
| Redirect HTTP → HTTPS | ❌ Manual | Kamu | `HTTP_MODE=redirect`; hanya kalau HTTPS aktif |
| Matikan HTTP `3000` | ❌ Manual | Kamu | `HTTP_MODE=off`; hanya kalau HTTPS aktif |
| Bersihkan instance lama di port | ✅ Ya | `run.sh` | Hanya `server.py` dari folder proyek ini |
| Bunuh aplikasi lain yang pakai port | ❌ Tidak | Kamu | `run.sh` menolak; ia hanya memberi info |
| Pilih Python venv | ✅ Ya | `run.sh` | Pakai `venv/bin/python` kalau ada |
| Install dependency (`aiohttp`) | ❌ Manual | Kamu | `pip install -r requirements.txt` |
| Buka port di firewall (UFW) | ❌ Manual | Kamu | `sudo ufw allow 3443/tcp` dsb. |
| Start / stop server | ❌ Manual | Kamu | `./run.sh` / `Ctrl+C` |
| Deteksi IP berubah saat server jalan | ❌ Tidak | — | Perlu **restart** server |
| Simpan state saat server mati | ❌ Tidak | — | Room hilang; memang in-memory |

### B. Sertifikat HTTPS

| Bagian | Otomatis? | Kapan / oleh siapa | Catatan |
|--------|-----------|--------------------|---------|
| Buat folder `certs/` | ✅ Ya | Start pertama | |
| Generate sertifikat + key | ✅ Ya | Start pertama / IP berubah | Butuh `openssl` |
| Isi SAN otomatis | ✅ Ya | Saat generate | `localhost`, `voip.local`, `127.0.0.1`, semua IP LAN |
| Pakai ulang sertifikat | ✅ Ya | Start berikutnya | Dicek lewat `certs/meta.json` |
| Regenerate saat IP berubah | ✅ Ya | Saat **start** berikutnya | Key ikut baru |
| Set permission key `600` | ✅ Ya | Saat generate | |
| Aktifkan HTTPS | ✅ Ya | Kalau cert berhasil dibuat | |
| Fallback ke HTTP saja | ✅ Ya | Kalau `openssl` gagal | Mikrofon hanya di localhost |
| Percaya sertifikat di HP | ❌ Manual | Kamu | **Proceed** atau **install CA** |
| Izinkan mikrofon di browser | ❌ Manual | Kamu | Tap **Allow / Izinkan** |
| Trust ulang setelah IP berubah | ❌ Manual | Kamu | Cert baru = warning baru |
| Perpanjang cert (10 tahun) | ❌ Manual | Kamu | Hapus `certs/` lalu restart |
| Resolusi `voip.local` | ❌ Tidak | — | Tetap pakai IP; mDNS tidak disetup |

### C. Suara & browser

| Bagian | Otomatis? | Kapan / oleh siapa | Catatan |
|--------|-----------|--------------------|---------|
| WebSocket signaling | ✅ Ya | Setelah halaman dibuka | `/ws` |
| WebRTC mesh & offer/answer | ✅ Ya | Setelah join | |
| Roster, mute, indikator bicara | ✅ Ya | Real-time | |
| Auto-reconnect | ✅ Ya | Kalau WS putus | |
| Auto pilih mode listener di HTTP | ✅ Ya | Saat halaman dibuka | Karena mic diblokir |
| Pilihan speaker/listener | ❌ Manual | Kamu | Checkbox **Hanya mendengar** |
| Izinkan mikrofon | ❌ Manual | Kamu | Tidak bisa diakali lewat kode |
| Pakai HTTPS untuk mic | ❌ Manual | Kamu | Aturan browser |
| Satu WiFi yang sama | ❌ Manual | Kamu | HP dan laptop harus separingan |
| Bagikan link ke HP lain | ❌ Manual | Kamu | Tombol salin/bagikan |
| Headphone (hindari feedback) | ❌ Manual | Kamu | Sangat disarankan |
| Isi nama & room | ❌ Manual | Kamu | |
| Batas 8 peserta | ✅ Ya | Server | `MAX_ROOM` |
| Batas 1 IP = 1 akun | ✅ Ya | Server | `LIMIT_MODE=ip` default |
| STUN Google | ✅ Ya | Browser | Best-effort; LAN tetap jalan tanpa internet |

### D. Yang **tidak** dilakukan otomatis (sering disangka otomatis)

- ❌ Membuka port di UFW/firewall.
- ❌ Mempercayai sertifikat di HP.
- ❌ Memberi izin mikrofon.
- ❌ Menyalakan server saat laptop baru boot.
- ❌ Menjalankan server di background / systemd.
- ❌ Mengubah IP di link kalau IP laptop berubah (link lama jadi mati).
- ❌ Memperbarui sertifikat saat IP berubah **tanpa restart**.
- ❌ Menyimpan room/riwayat setelah server dimatikan.
- ❌ Menembus **client isolation** di WiFi publik/kantor.
- ❌ Menjamin mikrofon jalan hanya dengan klik “Proceed” di semua browser.

---

## Kebutuhan sistem

- **Linux** (diuji di Arch Linux). `run.sh` memakai Bash + `ss`/`lsof`/`fuser`.
- **Python 3.10+** (di mesin ini 3.14).
- **OpenSSL** — untuk membuat sertifikat HTTPS otomatis.
- Satu package Python: **aiohttp**.
- **Browser modern dengan WebRTC** — Chrome/Edge/Firefox/Safari versi terbaru.
  Browser tanpa `RTCPeerConnection` akan menampilkan pesan error.

Cek:

```bash
python3 --version
openssl version
```

Kalau `openssl` belum ada (Debian/Ubuntu):

```bash
sudo apt install openssl
```

Arch:

```bash
sudo pacman -S openssl
```

> Tanpa `openssl`, server tetap jalan tapi **hanya HTTP**. Mikrofon di perangkat
> lain tidak akan bisa dipakai (hanya `localhost`).

---

## Instalasi

```bash
cd voip-v-python1

# 1. Virtual environment
python3 -m venv venv

# 2. Dependency
./venv/bin/pip install -r requirements.txt
```

`venv/` tidak perlu di-commit. Kalau `python3 -m venv` sudah membawa pip,
tidak perlu install pip terpisah.

---

## Menjalankan server

Cara utama:

```bash
./run.sh
```

Atau langsung tanpa auto-cleanup:

```bash
./venv/bin/python server.py
```

Saat start, server akan:

1. Mendeteksi IP LAN.
2. Cek / buat / pakai ulang sertifikat.
3. Membersihkan port lama (khusus `run.sh`).
4. Listen di `0.0.0.0:3443` (HTTPS) dan `0.0.0.0:3000` (HTTP).
5. Mencetak link yang bisa dibuka.

Hentikan dengan **Ctrl+C**. Kalau terminal ditutup, server ikut mati.

Simpan log ke file (opsional):

```bash
./run.sh 2>&1 | tee voip.log
```

### Auto-cleanup port (`run.sh`)

Sebelum start, `run.sh` mengecek `HTTPS_PORT` dan `HTTP_PORT`:

1. Cari PID yang listen di port itu (`ss`, fallback `lsof`/`fuser`).
2. Pastikan itu **`server.py` dari folder proyek ini** (cek `/proc/PID/cmdline` + `cwd`).
3. Kalau instance lama kita: **SIGTERM**, tunggu ~5 detik, lalu **SIGKILL** kalau bandel.
4. Verifikasi port benar-benar bebas.
5. Kalau yang pakai port adalah **aplikasi lain**, `run.sh` **tidak membunuhnya**.
   Ia menampilkan PID/perintahnya dan menyarankan port lain:

```bash
HTTPS_PORT=3444 HTTP_PORT=3001 ./run.sh
```

---

## Konfigurasi (environment variable)

Semua bisa dipasang di depan perintah, misalnya
`LIMIT_MODE=device HTTPS_PORT=3444 ./run.sh`.

| Variable | Default | Fungsi |
|----------|---------|--------|
| `HTTPS_PORT` | `3443` | Port HTTPS (aplikasi + mikrofon) |
| `HTTP_PORT` | `3000` | Port HTTP (aplikasi tanpa mikrofon) |
| `MAX_ROOM` | `8` | Maksimal peserta per room |
| `LIMIT_MODE` | `ip` | `ip` = 1 perangkat/IP, `device` = 1 deviceId, `off` = tanpa batas |
| `HTTP_MODE` | `serve` | `serve` = HTTP menyajikan app, `redirect` = redirect ke HTTPS, `off` = mati |

Contoh:

```bash
HTTPS_PORT=3444 HTTP_PORT=3001 MAX_ROOM=6 ./run.sh
LIMIT_MODE=off ./run.sh          # untuk test multi-peer dari satu mesin
HTTP_MODE=redirect ./run.sh      # HTTP 3000 hanya redirect ke HTTPS
```

> `HTTPS_PORT` dan `HTTP_PORT` sebaiknya berbeda. Kalau sama, server hanya
> membuka satu port (HTTPS).
>
> `HTTP_MODE` hanya berpengaruh kalau **HTTPS berhasil aktif**. Kalau sertifikat
> gagal dibuat (mis. `openssl` tidak ada), server tetap listen di `HTTP_PORT`
> dan menyajikan aplikasi lewat HTTP, apa pun nilai `HTTP_MODE`.

---

## Port & firewall

| Protokol | Port default | Isi |
|----------|--------------|-----|
| HTTPS | `3443` | Aplikasi + mikrofon (utama) |
| HTTP | `3000` | Aplikasi tanpa mikrofon (listener / preview) |

**Cek IP laptop** (pakai yang muncul di banner server):

```bash
hostname -I          # cepat, bisa menampilkan beberapa IP
ip -4 addr show      # detail per interface
ip route get 1.1.1.1 # IP yang dipakai untuk rute default
```

**Firewall tidak dibuka otomatis.** Di UFW:

```bash
sudo ufw allow 3443/tcp
sudo ufw allow 3000/tcp
sudo ufw status
```

Kalau memakai port lain:

```bash
sudo ufw allow 3444/tcp
sudo ufw allow 3001/tcp
HTTPS_PORT=3444 HTTP_PORT=3001 ./run.sh
```

Catatan:

- UFW hanya perlu kalau firewall aktif.
- Beberapa WiFi (kantor/kos/publik) memakai **client isolation** — antar-perangkat
  tidak bisa saling connect walau port terbuka. Solusi: WiFi lain / hotspot.
- Jangan expose port ini ke internet. Ini untuk LAN.

---

## Sertifikat HTTPS (detail)

### Kenapa perlu?

Browser hanya mengizinkan mikrofon di **secure context**:

- `https://...`, atau
- `http://localhost` / `http://127.0.0.1`.

`http://192.168.x.x` **bukan** secure context. Di situ `navigator.mediaDevices`
bahkan tidak ada. Tidak ada trik JavaScript yang bisa melewatinya.

### Apa yang dibuat otomatis

Saat start, `ensure_cert()`:

1. Membuat folder `certs/` kalau belum ada.
2. Kalau `certs/key.pem`, `certs/cert.pem`, dan `certs/meta.json` ada **dan**
   semua IP LAN saat ini sudah tercatat di `meta.json` → **pakai ulang**.
3. Kalau belum / IP berubah → generate sertifikat baru:

   ```text
   openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 \
     -keyout certs/key.pem -out certs/cert.pem \
     -subj /CN=voip.local \
     -addext subjectAltName=DNS:localhost,DNS:voip.local,IP:127.0.0.1,IP:<semua IP LAN>
   ```

4. `key.pem` di-`chmod 600`.
5. Menulis `certs/meta.json` berisi daftar IP + waktu generate.
6. Kalau `openssl` gagal → server jalan **HTTP saja** (tanpa HTTPS).

> Perintah aslinya mencoba `-noenc` dulu, lalu fallback ke `-nodes` supaya
> kompatibel dengan OpenSSL lama. Yang penting hasilnya: `key.pem` tanpa
> passphrase, agar server bisa start otomatis tanpa menanyakan password.

Sertifikat berlaku **10 tahun**. Sertifikat ini **self-signed** dan memiliki
`CA:TRUE`, sehingga **bisa diinstal sebagai CA** di HP (lihat bawah).

### File

```
certs/
├── key.pem      # private key — JANGAN dibagikan
├── cert.pem     # sertifikat (PEM) — boleh dibagikan untuk di-trust
└── meta.json    # daftar IP + waktu generate
```

### Kapan dibuat ulang?

- `certs/` dihapus.
- Ada IP LAN baru yang belum tercatat di `meta.json` (misalnya pindah WiFi).
- File cert/key hilang.

**Penting:** pengecekan hanya saat **server start**. Kalau IP laptop berubah
saat server sedang jalan, sertifikat **tidak** ikut berubah sampai kamu restart.

### Cek sertifikat

```bash
openssl x509 -in certs/cert.pem -noout -subject -issuer -dates
openssl x509 -in certs/cert.pem -noout -ext subjectAltName
openssl x509 -in certs/cert.pem -noout -fingerprint -sha256
```

Contoh SAN yang benar:

```
DNS:localhost, DNS:voip.local, IP Address:127.0.0.1, IP Address:192.168.1.6
```

### Paksa generate ulang

```bash
# stop server dulu (Ctrl+C)
rm -rf certs
./run.sh
```

### Cara membuat HP percaya (dua pilihan)

#### Pilihan 1 — Klik “Proceed” (cepat, tanpa install)

Saat membuka `https://<IP>:3443`:

- **Chrome / Edge desktop:** Advanced → Proceed to `<IP>` (unsafe)
- **Chrome Android:** Advanced → Proceed
- **Firefox:** Advanced → Accept the Risk and Continue
- **Safari iOS:** Show Details → visit this website

Ini cukup untuk membuka halaman. **Tapi** di sebagian browser/versi, Chrome
masih menganggap origin itu tidak aman sehingga **mikrofon tetap bisa diblokir**.
Kalau mic tetap tidak muncul, pakai Pilihan 2.

#### Pilihan 2 — Install cert sebagai CA (paling andal)

Ambil `certs/cert.pem`. Untuk Android, format **DER** lebih aman:

```bash
openssl x509 -in certs/cert.pem -outform DER -out voip-ca.der
```

Pindahkan file itu ke HP (USB, email, chat, atau file sharing di LAN).

**Android:**

1. Settings → Security → **Encryption & credentials** →
   **Install a certificate** → **CA certificate**.
2. Pilih `voip-ca.der` / `voip-ca.crt`.
3. Setujui peringatan → install. (Butuh PIN/pattern/lock screen.)
4. Cek di **Trusted credentials → User**.
5. Tutup dan buka ulang Chrome, lalu buka `https://<IP>:3443`.

**iOS:**

1. Buka file cert → **Profile Downloaded** → Install.
2. Settings → General → About → **Certificate Trust Settings**.
3. Aktifkan **full trust** untuk sertifikat tersebut.
4. Buka `https://<IP>:3443` di Safari.

Setelah itu tidak ada warning, dan mikrofon bisa dipakai.

Catatan penting:

- Kalau IP laptop berubah / cert di-generate ulang, **HP harus install ulang**.
- Sebagian versi Chrome Android bisa mengabaikan CA user. Kalau begitu, coba
  **Firefox Android**, atau pakai tunnel HTTPS (Cloudflare Tunnel / Tailscale).
- Jangan pernah membagikan `certs/key.pem`. Yang dibagikan hanya `cert.pem`.
- Sertifikat ini `CA:TRUE`; siapa pun yang memegang private key-nya bisa membuat
  cert lain yang dipercaya HP. Simpan `key.pem` baik-baik.

---

## HTTP vs HTTPS & mikrofon

| Link                 | Halaman       | Mikrofon | Cocok untuk |
|----------------------|--------------|----------|-------------|
| `https://<IP>:3443` | ✅           | ✅ (setelah trust + izin) | Bicara |
| `http://<IP>:3000` | ✅           | ❌ (diblokir browser) | Mendengar saja |
| `http://localhost:3000` (di laptop) | ✅ | ✅ (localhost = secure) | Tes di laptop |
| `https://localhost:3443` (di laptop) | ✅ | ✅ | Bicara di laptop |

- Di **HTTP LAN**, aplikasi otomatis:
  - menampilkan peringatan non-HTTPS,
  - mencentang **“Hanya mendengar”**,
  - tetap bisa menerima audio WebRTC.
- Kalau memaksa klik mic di HTTP, muncul pesan error yang jelas dan tetap listener.
- Untuk benar-benar bicara dari HP, **wajib HTTPS yang dipercaya**.

---

## Batas 1 perangkat = 1 akun

Default `LIMIT_MODE=ip`:

- Kunci pembatas = **alamat IP** perangkat.
- **1 IP = 1 peserta aktif** (global, lintas room).
- Tab kedua / incognito / browser lain dari HP yang sama → **ditolak**.
- HP/perangkat lain (IP berbeda) → boleh.
- Slot bebas lagi saat tab lama ditutup / koneksi putus.

Pesan yang muncul:

> “Perangkat ini (IP yang sama) sudah bergabung. 1 perangkat hanya boleh 1 akun.
> Tutup tab lain dulu, lalu coba lagi.”

Mode lain:

```bash
LIMIT_MODE=ip ./run.sh       # default
LIMIT_MODE=device ./run.sh   # per deviceId browser (localStorage)
LIMIT_MODE=off ./run.sh      # tanpa batas (test)
```

> Catatan: kalau dua perangkat berada di balik NAT/proxy yang sama, server bisa
> melihat IP yang sama. Di LAN biasa, tiap perangkat punya IP sendiri.

---

## Room

- Kode room diambil dari `?room=...`, default **`utama`**.
- Sanitasi room: huruf/angka/`_`/`-`, maksimal 32 karakter, huruf kecil.
- Nama peserta disanitasi: karakter `<` dan `>` dibuang, maksimal 24 karakter,
  default **`Anonim`** kalau kosong.
- Room dibuat otomatis saat peserta pertama join.
- Semua peserta harus memakai kode **yang sama persis**.
- Maksimal **8** peserta per room (`MAX_ROOM`).
- State hanya di memori: **hilang saat server dimatikan**.

Contoh:

```
https://192.168.1.6:3443/?room=utama
https://192.168.1.6:3443/?room=kelas
https://192.168.1.6:3443/?room=rapat-1
```

---

## Cara pakai

### Di laptop (server)

1. `./run.sh`
2. Buka `https://localhost:3443/?room=utama`.
3. Terima warning cert kalau muncul → Advanced → Proceed.
4. Isi nama → masuk → izinkan mikrofon.

### Di HP yang mau bicara

1. Pastikan HP di **WiFi yang sama** (Family, bukan VVIP/data seluler).
2. **Tutup tab HTTP** dulu (kalau ada), karena batas 1 IP = 1 akun.
3. Buka `https://<IP-LAPTOP>:3443/?room=utama`.
4. Warning cert → **Advanced → Proceed** (atau install CA sekali).
5. Isi nama → **Gabung**.
6. Tap **Allow / Izinkan** saat browser minta mikrofon.
7. Bicara. Tombol mic = mute/unmute. Tombol keluar = leave.

### Di HP yang hanya mendengar

1. Buka `http://<IP-LAPTOP>:3000/?room=utama`.
2. Isi nama → masuk. **“Hanya mendengar”** otomatis tercentang.
3. Bisa dengar; mic tidak bisa dipakai (batasan browser).

### Mengajak peserta lain

1. Dari laptop, klik **SALIN LINK / BAGIKAN**.
2. Kirim link **HTTPS** ke peserta yang mau bicara.
3. Kirim link **HTTP** ke peserta yang hanya mau mendengar.
4. Semua harus memakai kode `?room=` yang sama.

Saran: pakai **headphone** supaya tidak feedback/echo.

---

## Troubleshooting

| Masalah | Penyebab & solusi |
|---------|-------------------|
| Halaman tidak terbuka dari HP | HP tidak satu WiFi; IP salah; server mati; firewall |
| `localhost` tidak jalan di HP | `localhost` hanya untuk laptop server — pakai IP LAN |
| Halaman HTTPS malah error | Pastikan pakai `https://` dan port `3443` (bukan `http://`) |
| Warning sertifikat terus muncul | Self-signed: Proceed, atau install CA di HP |
| Sudah Proceed tapi mic tetap diblokir | Chrome masih anggap tidak aman → install CA (Pilihan 2) |
| Mic tidak muncul sama sekali | Tutup tab HTTP; pastikan HTTPS; bukan mode “Hanya mendengar” |
| “Izin mikrofon ditolak” | Klik ikon gembok/mic di address bar → Allow |
| “Perangkat ini (IP yang sama) sudah bergabung” | Tutup tab/browser VoIP lain di HP itu |
| Room penuh | Maksimal 8 peserta per room |
| Tidak saling dengar | Client isolation / beda WiFi / firewall; coba hotspot |
| Suara echo | Pakai headphone; kecilkan speaker |
| Satu arah saja | Firewall/NAT/client isolation; cek kedua sisi |
| Audio tidak keluar di HP | Tap layar sekali (autoplay policy), cek volume |
| Port `address already in use` | `./run.sh` (auto-cleanup) atau ganti port |
| Port dipakai aplikasi lain | `run.sh` tidak membunuhnya; pakai `HTTPS_PORT=3444 HTTP_PORT=3001` |
| IP berubah, link mati | Cek banner server; pakai IP baru; cert dibuat ulang saat restart |
| Cert baru, HP warning lagi | Install ulang CA / Proceed lagi |
| Chrome Android abaikan CA | Coba Firefox Android, atau tunnel HTTPS |
| iPhone tetap tidak trust | Aktifkan **Certificate Trust Settings → full trust** |
| Server mati saat laptop sleep | Jangan sleep / jalankan ulang `./run.sh` |
| Room hilang setelah restart | Memang in-memory; tidak ada database |

---

## Health check & API

| Endpoint | Fungsi |
|----------|--------|
| `GET /` | Halaman aplikasi |
| `GET /style.css`, `/app.js`, `/favicon.ico` | Asset statis |
| `GET /healthz` | `{"ok": true}` |
| `GET /api/network` | IP, port, scheme, origin |
| `GET /ws` | WebSocket signaling |

Contoh:

```bash
curl -k https://localhost:3443/healthz
curl -k https://192.168.1.6:3443/api/network
curl -s http://127.0.0.1:3000/api/network
```

Contoh respons `/api/network`:

```json
{"ips":["192.168.1.6"],"port":3443,"scheme":"https","origin":"https://192.168.1.6:3443"}
```

---

## Log

Setiap request dicetak ke terminal:

```
[req] 192.168.1.4 GET /?room=utama -> 200
[req] 192.168.1.4 GET /app.js -> 200
[req] 192.168.1.4 GET /ws -> 101
```

- `101` = WebSocket berhasil terhubung.
- Kalau HP membuka halaman tapi tidak ada baris `[req]`, request tidak sampai
  (WiFi/firewall/IP).
- Kalau ada `[req]` tapi tidak bisa join, biasanya kena limit IP / room penuh.

---

## Struktur proyek

```
voip-v-python1/
├── server.py            # aiohttp: HTTPS + WebSocket signaling + static + cert
├── requirements.txt     # aiohttp
├── run.sh               # launcher + auto-cleanup port
├── public/
│   ├── index.html       # markup
│   ├── style.css        # tema brutalism
│   └── app.js           # WebRTC mesh + UI + reconnect + limit deviceId
├── certs/               # dibuat otomatis: key.pem, cert.pem, meta.json
└── venv/                # virtual environment (lokal, tidak di-commit)
```

---

## Catatan teknis

- **Signaling:** satu WebSocket `/ws`, pesan JSON:
  `join`, `mute`, `signal`, `leave`, `ping`/`pong`.
- **Offer/answer:** hanya peer dengan ID lebih kecil yang membuat offer
  (mencegah glare).
- **ICE:** STUN Google publik (`stun.l.google.com`, `stun1.l.google.com`).
  Di LAN, host candidate biasanya cukup; audio tetap P2P.
- **Heartbeat WebSocket:** 10 detik; max message 1 MB.
- **Mesh:** tiap peserta punya koneksi ke tiap peserta lain. Makin banyak
  peserta, makin berat — karena itu default maksimal 8.
- **State:** hanya di memori (`rooms`, `limit_slots`); tidak ada database.
- **Room & nama** disanitasi di server (bukan hanya di UI).
- **Pembatas peserta** dicek di server, jadi tidak bisa diakali dari UI.
- **Port HTTP & HTTPS** memakai app yang sama; `/ws` jalan di keduanya.
- **HTTP fallback:** kalau cert gagal dibuat, server hanya listen HTTP dan
  memberi peringatan di banner.

---

## Keamanan & privasi

- **Tidak ada server luar** untuk audio; media WebRTC peer-to-peer.
- **STUN Google** hanya membantu NAT traversal; tidak menerima audio.
- **Signaling** lewat WSS saat memakai HTTPS; lewat WS polos saat HTTP.
- **HTTP `3000` tidak terenkripsi** — pakai hanya di LAN tepercaya.
- **Kode room bukan password.** Siapa pun di LAN yang tahu kodenya bisa join.
- **Tidak ada autentikasi.** Pembatas IP hanya mencegah satu perangkat buka
  banyak akun, bukan menggantikan keamanan.
- **Sertifikat self-signed** dan private key ada di laptop. Jangan bagikan
  `certs/key.pem`. `certs/cert.pem` boleh dibagikan untuk di-trust.
- **Jangan expose port 3000/3443 ke internet.** Ini aplikasi LAN.
- **Rekaman?** Aplikasi ini tidak merekam dan tidak menyimpan audio.

---

## FAQ

**Butuh internet?**
Tidak untuk audio di LAN. STUN Google bersifat best-effort; kalau internet mati,
WebRTC tetap bisa memakai host candidate di LAN.

**Apakah suara lewat server?**
Tidak. Server hanya signaling. Audio langsung antar-browser (P2P).

**Kenapa HP lain tidak bisa buka?**
Biasanya beda WiFi, IP salah, server mati, atau firewall. Cek log `[req]`.

**Kenapa mic hanya bisa di HTTPS?**
Aturan browser (secure context). `http://localhost` juga diizinkan, tapi itu
hanya di laptop server.

**Kenapa cert warning muncul lagi?**
IP berubah → cert dibuat ulang; atau browser/HP belum trust sertifikat baru.

**Bisa berapa orang?**
8 per room (mesh). Bisa dibuat lebih lewat `MAX_ROOM`, tapi berat.

**Bisa banyak room?**
Bisa. Tiap kode room terpisah. Tapi satu perangkat hanya boleh satu sesi aktif
(default per IP).

**Apakah state tersimpan?**
Tidak. Server restart = room kosong.

**Bisa jalan di Windows/Mac?**
`server.py` portabel, tapi `run.sh` berbasis Bash dan auto-cleanup memakai
`/proc` + `ss` (Linux). Di OS lain, jalankan `python server.py` manual.

**Kenapa `voip.local` tidak bisa dibuka?**
Cert mencantumkan `voip.local`, tapi belum ada mDNS/DNS yang membuat nama itu
resolve. Pakai IP LAN.

---

## Cheat sheet

```bash
# install
python3 -m venv venv
./venv/bin/pip install -r requirements.txt

# jalan
./run.sh

# jalan dengan opsi
LIMIT_MODE=device ./run.sh
HTTP_MODE=redirect ./run.sh
HTTPS_PORT=3444 HTTP_PORT=3001 ./run.sh
MAX_ROOM=6 ./run.sh

# cek server
curl -k https://localhost:3443/healthz
curl -k https://192.168.1.6:3443/api/network

# cek sertifikat
openssl x509 -in certs/cert.pem -noout -subject -dates
openssl x509 -in certs/cert.pem -noout -ext subjectAltName

# bikin file CA untuk Android
openssl x509 -in certs/cert.pem -outform DER -out voip-ca.der

# paksa cert baru
# (stop server dulu)
rm -rf certs
./run.sh

# buka firewall
sudo ufw allow 3443/tcp
sudo ufw allow 3000/tcp

# stop
Ctrl+C
```

---

Dibuat untuk tugas praktek: VoIP LAN, Python + aiohttp + WebRTC, UI brutalism.



Alurnya:
Datang ke kampus → sambungkan laptop ke WiFi kampus dulu.
Baru jalankan ./run.sh.
run.sh cek port, lalu menjalankan server.py.
server.py mendeteksi IP LAN kampus saat itu.
Karena IP kampus belum ada di certs/meta.json (misalnya cert lama masih berisi IP rumah), sertifikat otomatis dibuat ulang.
Server mencetak link baru, misalnya https://10.x.x.x:3443/?room=utama.
HP yang mau ikut harus tersambung ke WiFi kampus yang sama, lalu buka link HTTPS itu dan Proceed/install CA.
Jadi urutannya memang: sambung WiFi → baru ./run.sh. Jangan jalankan server dulu di rumah, lalu pindah WiFi tanpa restart, karena cert-nya masih cert lama.
Tapi ada catatan penting khusus WiFi kampus:
Client isolation / AP isolation sering aktif. Walaupun cert benar dan port terbuka, HP tidak bisa connect ke laptop. Ciri-ciri: dari HP halaman tidak terbuka, dan di terminal tidak muncul log [req].
Firewall jaringan kampus bisa memblokir port masuk 3000/3443.
Captive portal kadang membuat koneksi antar-perangkat dibatasi.
IP kampus bisa berubah sewaktu-waktu (DHCP lease). Kalau IP berubah saat server jalan, cert tidak ikut berubah sampai restart.
voip.local tetap tidak resolve; pakai IP yang dicetak server.
Kalau di kampus ternyata terisolasi, solusi paling praktis: pakai hotspot HP atau router sendiri, lalu semua perangkat tersambung ke situ. Cert tetap otomatis dibuat ulang saat ./run.sh dijalankan.



  █▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█
  █  █ █  █ █▀▀▀ █  █ █    █  █ █  █ █▀▀▀
  ▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀

  Session   Siaran VoIP lewat browser
  Continue  opencode -s ses_db4807e90ffeFtat2ZpUHEVVG6