# VOIP/LAN — v2 untuk Windows

Ngobrol suara bareng semua perangkat di **WiFi yang sama**, langsung dari browser.
Tidak ada akun, tidak ada server luar, tidak ada database. Suara mengalir
peer-to-peer lewat **WebRTC mesh**; signaling-nya lokal lewat **WebSocket**.

Dokumen ini adalah **panduan Windows lengkap dari nol**: install Python →
install aplikasi → buka firewall → jalankan server → tes di laptop →
sambungkan HP → troubleshooting. Kalau kamu cuma mau yang cepat, ikuti
**Langkah 1–8** secara berurutan, sisanya boleh dibaca belakangan.

Folder `v2/` ini standalone: copy seluruh folder ini ke PC Windows mana pun,
ikuti langkah di bawah, langsung jalan. Program versi Linux ada di folder
induk (`server.py` + `run.sh`); frontend-nya sama persis, yang diganti cuma
lapisan Windows-nya (launcher `.bat`/`.ps1`, deteksi IP, firewall, sertifikat).

> **Cara paling cepat — auto installer (disarankan untuk pemula):**
> double-click **`install.bat`** di folder ini, lalu ikuti di layar:
> Python dicek & diinstall otomatis kalau belum ada (via `winget`, atau
> diarahkan ke python.org), venv + dependency dibuatkan, pemasangan rule
> firewall ditawarkan (klik **Yes** pada UAC), semua diverifikasi, dan
> **server langsung dijalankan** di akhir. Tidak sampai di situ saja —
> kalau nanti `venv\` terhapus atau dependency rusak, double-click
> `run.bat` akan menjalankan auto installer yang sama terlebih dulu.
> Langkah-langkah manual di bawah tetap ada sebagai penjelasan persis
> apa yang dilakukan installer itu satu per satu.

---

## Daftar isi

1. Sekilas cara kerja
2. Kebutuhan
3. Langkah 1 — Siapkan folder `v2`
4. Langkah 2 — Install & cek Python
5. Langkah 3 — Buka PowerShell di folder `v2`
6. Langkah 4 — Buat venv & install dependency
7. Langkah 5 — Buka firewall (wajib, kalau mau dibuka dari HP)
8. Langkah 6 — Jalankan server
9. Langkah 7 — Tes di laptop dulu
10. Langkah 8 — Sambungkan HP / perangkat lain
11. Cara pakai aplikasi
12. Rutinitas harian & mematikan server
13. Konfigurasi (port & opsi lain)
14. Sertifikat HTTPS (detail)
15. HTTP vs HTTPS & mikrofon
16. Room & batas 1 perangkat = 1 akun
17. Troubleshooting berdasarkan gejala
18. Keamanan & privasi
19. Struktur folder
20. Bersihkan / uninstall
21. Cheat sheet perintah
22. Catatan teknis & beda v1–v2

---

## 1. Sekilas cara kerja

```text
HP / laptop lain ── HTTPS :3443 (mic) / HTTP :3000 (dengar) ──► server.py di laptop Windows kamu
       │                                                        (hanya mengurus signaling)
       └────────────── audio WebRTC langsung antar-browser ──────────────────┘
```

- **Server** (di laptop Windows ini) hanya mengurus *signaling*: siapa masuk
  room, siapa keluar, dan tukar-menukar data koneksi WebRTC.
- **Audio tidak lewat server** — suara mengalir langsung antar-browser di WiFi
  yang sama (peer-to-peer).
- Browser cuma mengizinkan mikrofon di **HTTPS** (atau `localhost`), makanya
  server membuatkan sertifikat HTTPS self-signed **otomatis**. Kamu tidak
  perlu install OpenSSL atau mengatur sertifikat apa pun secara manual.

Hal yang **tidak** dilakukan aplikasi ini: membuka port internet, membuat
akun/password, merekam suara, menyimpan riwayat room. Room hilang kalau
server dimatikan — memang begitu dari sananya.

---

## 2. Kebutuhan

- **Windows 10 atau 11** (PowerShell 5.1 bawaan sudah cukup).
- **Python 3.10 atau lebih baru** — cara installnya di Langkah 2.
- **Browser modern** dengan WebRTC: Chrome, Edge, Firefox, atau Safari terbaru.
- **Satu WiFi yang sama** untuk laptop server dan semua HP/perangkat lain.
  Koneksi internet hanya dibutuhkan **sekali** saat install Python &
  dependency (Langkah 2 dan 4); setelah itu aplikasi jalan offline di LAN.

---

## 3. Langkah 1 — Siapkan folder `v2`

1. Copy/extract seluruh folder `v2` ke disk, misalnya ke
   `C:\Users\<nama-kamu>\Documents\voip-v2` atau Desktop.
   Jangan menjalankan dari dalam file ZIP — extract dulu.
2. Isi folder harus seperti ini (folder `venv/` dan `certs/` belum ada,
   itu dibuat sendiri oleh langkah berikutnya):

   ```text
   v2\
   ├── server.py
   ├── run.bat
   ├── run.ps1
   ├── requirements.txt
   ├── README.md
   └── public\index.html, style.css, app.js, qr.js
   ```

---

## 4. Langkah 2 — Install & cek Python

> Pakai `install.bat`? Langkah ini (termasuk install Python otomatis)
> sudah dikerjakan untukmu — bagian ini penjelasan manualnya perihal.

### 2a. Install Python (sekali saja)

1. Download Python dari <https://www.python.org/downloads/> lalu jalankan installer-nya.
2. Di layar pertama installer, **centang**:
   - **Add python.exe to PATH**
   - **Use py launcher** (biasanya sudah tercentang)
3. Klik **Install Now**.
4. Kalau installer menawarkan *Disable path length limit*, klik saja — tidak wajib.

> Sudah pernah install Python sebelumnya? Langkah ini boleh dilewati,
> langsung cek versi di 2b.

### 2b. Cek Python sudah dikenal terminal

Tutup semua terminal yang sedang terbuka, buka **terminal baru** (Langkah 3
menjelaskan caranya), lalu jalankan:

```powershell
py -3 --version
```

Berhasil kalau keluar tulisan seperti `Python 3.12.x`. Varian lain yang juga
berhasil:

```powershell
python --version
```

Catatan jebakan Windows yang sering bikin bingung:

- **`'py' is not recognized` / `'python' is not recognized`** → Python belum
  terinstall atau belum masuk PATH. Ulangi 2a (pastikan dicentang), lalu
  **tutup terminal lama dan buka terminal baru** — terminal yang sudah terbuka
  tidak otomatis membaca PATH baru.
- **Ketik `python` malah membuka Microsoft Store** → itu stub bawaan Windows
  saat Python asli belum terinstall. Install Python dari python.org (2a), dan
  pakai `py -3` (langkah-langkah di dokumen ini memang memakai `py -3`).
  Stub-nya boleh dimatikan di Settings → Apps → Advanced app settings →
  App execution aliases.

---

## 5. Langkah 3 — Buka PowerShell di folder `v2`

Hampir semua perintah di panduan ini dijalankan dari **PowerShell** yang
posisinya sudah di dalam folder `v2`. Cara paling gampang:

- **Cara A (disarankan):** buka File Explorer ke folder `v2`, klik kolom
  alamat (address bar) di atas, ketik `powershell`, tekan **Enter**.
- **Cara B:** di folder `v2`, **Shift + klik kanan** pada area kosong →
  *Open PowerShell window here* / *Open in Terminal*.

Di CMD juga bisa, tapi contoh di dokumen ini memakai PowerShell. Kalau
kamu sudah terlanjur membuka PowerShell di folder lain, pindah folder dengan:

```powershell
cd "C:\path\menuju\v2"
```

(ganti sesuai lokasimu; tanda kutip wajib kalau path mengandung spasi).

Cek kamu sudah di folder yang benar — prompt PowerShell harus menunjukkan
path folder `v2`, dan ini harus menampilkan file `run.bat`, `run.ps1`, `server.py`:

```powershell
Get-ChildItem
```

> **Penting soal `.\` (titik-garis miring):** di PowerShell, perintah untuk
> menjalankan file di folder saat ini harus diawali `.\`, misalnya
> `.\run.ps1` dan `.\venv\Scripts\python.exe`. Mengetik `run.ps1` saja akan
> error "not recognized" — itu normal di PowerShell, bukan masalah install.

---

## 6. Langkah 4 — Buat venv & install dependency

> `install.bat` mengerjakan langkah ini otomatis (beserta Langkah 2 dan
> tawaran firewall di Langkah 5), dan aman dijalankan ulang —
> komponen yang sudah beres dilewati.

*Venv* adalah folder Python terpisah khusus aplikasi ini, supaya tidak
berbenturan dengan Python lain di laptopmu. Cukup dibuat sekali.

### 4a. Buat venv

```powershell
py -3 -m venv venv
```

Kalau `py` tidak dikenal tapi `python` jalan (lihat Langkah 2b), gantinya:

```powershell
python -m venv venv
```

Tidak ada output apa pun = berhasil. Folder `venv\` akan muncul. Cek cepat:

```powershell
.\venv\Scripts\python.exe --version
```

> Kamu **tidak perlu** menjalankan `Activate.ps1`. Aktivasi venv itu opsional
> dan `Activate.ps1` justru sering diblokir execution policy — semua perintah
> di sini memakai path lengkap `.\venv\Scripts\python.exe`, sama seperti yang
> dilakukan `run.bat`/`run.ps1` otomatis.

### 4b. Install dependency

```powershell
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

Ini mengunduh `aiohttp` (server) dan `cryptography` (pembuat sertifikat
HTTPS) dari internet — **perlu internet sekali ini saja**. Berhasil kalau
terakhir muncul tulisan `Successfully installed ...`.

Kalau gagal karena tidak ada internet / WiFi bermasalah: sambungkan internet,
ulangi perintah yang sama. Kalau gagal karena versi Python: pastikan
`py -3 --version` menunjukkan 3.10 atau lebih baru.

---

## 7. Langkah 5 — Buka firewall (wajib kalau mau dibuka dari HP)

Di Linux v1 langkah ini memakai UFW (`sudo ufw allow 3443/tcp`). **UFW tidak
ada di Windows** — penggantinya **Windows Defender Firewall**, yang sudah
bawaan Windows (tidak perlu install apa pun). Fungsinya sama: mengizinkan
koneksi masuk ke port aplikasi di jaringan lokal.

Kenapa ini wajib: kalau firewall belum dibuka, halaman **akan tetap jalan
dari laptop sendiri** (`localhost` tidak difilter firewall), tapi **dari HP
tidak akan terbuka sama sekali**. Itu gejala paling klasik — nanti dibahas
lagi di Troubleshooting.

Ada dua cara, pilih **salah satu** (tidak perlu dua-duanya).

### Cara A — Klik dialog yang muncul sendiri (paling gampang)

Saat server pertama kali jalan dan *listen* di port, Windows Defender
Firewall biasanya menampilkan dialog **Allow access**:

1. Centang **Private**.
2. Klik **Allow access**.

Selesai — Windows membuatkan rule untuk `python.exe`-mu. Cara ini tidak
perlu administrator.

### Cara B — Tambah rule manual lewat PowerShell as Administrator

Kalau dialog di atas tidak muncul / terlewat / kamu pakai port khusus:

1. Tekan **Start**, ketik `PowerShell`, **klik kanan** →
   **Run as administrator**, klik **Yes** pada UAC.
   (Jendela admin ditandai judul *Windows PowerShell (Administrator)*.)
2. Jalankan:

   ```powershell
   New-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow -Profile Private
   New-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"  -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```

   Ini padanan persis `sudo ufw allow 3443/tcp` dan `sudo ufw allow 3000/tcp`.

### Jebakan profile jaringan: Private vs Public

Windows mengkategorikan setiap jaringan WiFi sebagai **Private**,
**Public**, atau **Domain**. Rule `-Profile Private` **hanya berlaku** saat
jaringan yang sedang dipakai Windows anggap *Private*. WiFi rumah biasanya
Private, tapi **WiFi kampus/hotspot publik sering terdeteksi Public** —
gejalanya: rule sudah ada, tapi HP tetap tidak bisa membuka halaman.

Cek kategori jaringanmu saat ini (PowerShell biasa, tidak perlu admin):

```powershell
Get-NetConnectionProfile
```

Lihat baris `NetworkCategory`. Kalau isinya `Public`, pilih salah satu:

- **Opsi 1 (disarankan di jaringan terpercaya):** ubah kategorinya jadi
  Private lewat GUI: **Settings → Network & internet → WiFi → klik jaringan
  yang tersambung → Network profile type → Private**.
- **Opsi 2:** buat rule-nya untuk semua profile:

  ```powershell
  New-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow -Profile Any
  New-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"  -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any
  ```

Alternatif GUI penuh: jalankan `wf.msc` → **Inbound Rules** → **New Rule** →
*Port* → TCP → *Specific local ports:* `3443` (ulangi untuk `3000`) →
*Allow the connection* → centang *Private* → beri nama. Hasilnya sama.

### Cek & hapus rule firewall

Cek rule yang sudah dibuat (padanan `sudo ufw status`):

```powershell
Get-NetFirewallRule -DisplayName "VOIP LAN *" | Format-Table Name, Enabled, Direction, Action, Profile
```

Hapus rule (butuh PowerShell as Administrator):

```powershell
Remove-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443"
Remove-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"
```

Catatan firewall:

- Kalau kamu ganti port (Langkah 13), sesuaikan `-LocalPort`. Kalau
  `HTTP_MODE=off`, port HTTP tidak perlu dibuka.
- Kalau laptop memakai firewall dari antivirus pihak ketiga, rule
  Defender di atas mungkin tidak cukup — izinkan juga `python.exe` / port
  3443 & 3000 di firewall antivirus tersebut.
- **`run.ps1` sengaja tidak membuat rule firewall otomatis.** Itu butuh
  elevation/UAC dan cukup dilakukan sekali secara manual di atas.
- **Jangan** membuat *port forwarding* di router atau membuka port ini ke
  internet. Aplikasi ini khusus LAN.

---

## 8. Langkah 6 — Jalankan server

Kalau kamu sampai di sini lewat `install.bat`, server **sudah jalan** —
langsung lanjut ke Langkah 7 (tes di laptop). Untuk menjalankan ulang
di lain waktu:

- **Double-click `run.bat`** (paling gampang di Windows). Kalau
  `venv\`/dependency belum ada atau rusak, `run.bat` menjalankan
  auto installer (`install.ps1 -NoLaunch`) terlebih dulu, baru server jalan; atau
- Dari PowerShell di folder `v2`:

  ```powershell
  .\run.ps1
  ```

Yang terjadi saat jalan:

1. `run.ps1` memilih Python: `venv\Scripts\python.exe` kalau ada, selain
   itu `py -3`, selain itu `python`.
2. Port `3443`/`3000` diperiksa. Kalau sedang dipakai instance lama
   `server.py` **dari folder ini**, instance itu dihentikan otomatis
   (diberi kesempatan berhenti dulu ~5 detik, lalu dipaksa). Kalau yang
   memakai port adalah **aplikasi lain**, aplikasi itu **tidak** dimatikan —
   kamu diberi tahu PID & nama prosesnya dan disarankan pindah port
   (lihat Troubleshooting).
3. Server mencetak banner berisi link, kira-kira seperti ini:

   ```text
   Di laptop ini (mic)    : https://localhost:3443/?room=utama
   Perangkat lain (mic)   : https://192.168.1.6:3443/?room=utama
   Perangkat lain (dengar): http://192.168.1.6:3000/?room=utama
   ```

   `192.168.1.6` hanya contoh — **selalu pakai IP yang tercetak di
   layarmu sendiri**. IP `localhost` hanya bisa dibuka dari laptop ini.

Selama server jalan, **jendela terminal ini jangan ditutup** (boleh
diminimalkan). Hentikan dengan **Ctrl+C**. Jangan biarkan laptop
*sleep* saat dipakai — koneksi akan putus.

> Error `run.ps1 cannot be loaded because running scripts is disabled`?
> Itu execution policy PowerShell. Solusinya: double-click `run.bat`
> (isinya sudah `-ExecutionPolicy Bypass` untuk proses itu saja), atau
> jalankan `powershell -ExecutionPolicy Bypass -File .\run.ps1`.
> Kamu tidak perlu mengubah execution policy secara permanen.

---

## 9. Langkah 7 — Tes di laptop dulu

Sebelum mengutak-atik HP, pastikan dari laptop server sendiri jalan:

1. Buka browser di laptop, buka link HTTPS dari banner:
   `https://localhost:3443/?room=utama`
2. Akan muncul peringatan sertifikat (ini normal, sertifikatnya self-signed):
   klik **Advanced → Proceed** (Chrome/Edge), atau
   **Accept the Risk and Continue** (Firefox).
3. Halaman harus tampil. Isi nama → **Masuk & Gabung** → klik
   **Allow/Izinkan** saat browser meminta mikrofon → coba bicara,
   indikator bicara di daftar peserta harus menyala.
4. Health check opsional dari PowerShell (pakai `curl.exe`, **bukan** `curl`
   saja — di PowerShell lama `curl` adalah alias yang berbeda):

   ```powershell
   curl.exe -k https://localhost:3443/healthz
   ```

   Hasil yang benar: `{"ok": true}`.

Kalau langkah ini gagal, **berhenti dulu di sini** dan lihat
Troubleshooting bagian *"Halaman tidak terbuka — dari laptop sendiri"*.
Jangan lanjut ke HP sebelum tes laptop beres, supaya masalahnya jelas.

---

## 10. Langkah 8 — Sambungkan HP / perangkat lain

### 8a. Cara cepat (Proceed)

1. Pastikan HP tersambung ke **WiFi yang sama** dengan laptop. Matikan VPN
   di HP kalau sedang menyala. (Data seluler tidak perlu dimatikan, tapi
   pastikan halaman dibuka lewat alamat IP WiFi, bukan nama host.)
2. Di HP, buka link **HTTPS** dari banner server, misalnya
   `https://192.168.1.6:3443/?room=utama`. Perhatikan: **`https` dan port
   `3443`** — jangan tertukar dengan link HTTP.
3. Terima peringatan sertifikat: **Advanced → Proceed** (Chrome/Android),
   **Accept the Risk and Continue** (Firefox), atau
   **Show Details → visit this website** (Safari iOS).
4. Isi nama, pastikan kode room sama dengan laptop (default: `utama`),
   klik **Masuk & Gabung**, lalu izinkan mikrofon saat diminta.
5. Kamu sudah bisa bicara dua arah. Dari laptop, setiap request HP akan
   tercatat di terminal server sebagai baris `[req] ...`.

Untuk **hanya mendengar** (tanpa mikrofon), buka link HTTP-nya:
`http://192.168.1.6:3000/?room=utama`. Mikrofon memang diblokir browser
di HTTP LAN — aplikasi otomatis beralih ke mode dengar.

Link room yang sedang aktif juga bisa dibagikan dari dalam aplikasi
tombol **SALIN / BAGIKAN** atau scan **QR** dari kamera HP.

### 8b. Cara andal: install sertifikat sebagai CA (kalau mic tetap diblokir)

Di sebagian browser/versi Chrome Android, klik *Proceed* saja tidak cukup —
browser masih menganggap origin tidak aman sehingga mikrofon diblokir.
Solusinya install sertifikat server sebagai CA di HP **sekali saja**:

1. Di laptop (folder `v2`), ubah `certs\cert.pem` menjadi format DER dengan
   Python proyek ini sendiri — OpenSSL **tidak** perlu diinstall:

   ```powershell
   .\venv\Scripts\python.exe -c "from cryptography import x509; from cryptography.hazmat.primitives.serialization import Encoding; c=x509.load_pem_x509_certificate(open('certs/cert.pem','rb').read()); open('voip-ca.der','wb').write(c.public_bytes(Encoding.DER))"
   ```

   Ini menghasilkan file `voip-ca.der` di folder `v2`.
2. Kirim `voip-ca.der` ke HP (kabel USB, chat, atau file sharing di LAN).
   Yang boleh dibagikan hanya file sertifikat ini / `cert.pem`.
   **Jangan pernah membagikan `certs\key.pem`** (private key).
3. **Android:** Settings → Security → **Encryption & credentials** →
   **Install a certificate → CA certificate** → pilih `voip-ca.der` →
   setujui. Cek hasilnya di **Trusted credentials → User**.
4. **iOS:** buka file cert → **Profile Downloaded** → Install, lalu
   Settings → General → About → **Certificate Trust Settings** →
   aktifkan trust penuh untuk sertifikat tersebut.
5. Tutup dan buka ulang browser, manual lagi link HTTPS-nya. Peringatan
   sertifikat hilang dan mikrofon bisa dipakai.

Catatan: kalau IP laptop berubah atau folder `certs\` dibuat ulang,
sertifikatnya ikut baru — HP harus *trust* ulang (ulangi 8b). Sebagian
Chrome Android mengabaikan CA dari user; kalau begitu coba Firefox Android.

---

## 11. Cara pakai aplikasi

| Aksi | Cara |
|---|---|
| Masuk room | Isi nama + kode room → **Masuk & Gabung** → izinkan mikrofon (kalau mau bicara) |
| Mute / unmute | Tombol **Mute/Unmute** setelah masuk |
| Cuma mau dengar | Centang **Hanya mendengar** sebelum masuk (di link HTTP ini otomatis tercentang) |
| Dengar → ikut bicara | Tombol **Ikut Bicara** (hanya muncul di link HTTPS) |
| Keluar | Tombol **Keluar** |
| Lihat siapa saja di room | Panel **Di Dalam Room** — badge `ON`/`MUTE`/`DENGAR`, bar menyala saat seseorang bicara |
| Bagikan link / QR | Panel **Bagikan Link Room**, atau scan QR dari HP lain |

Kode room: huruf/angka/`_`/`-`, maksimal 32 karakter, tidak peduli huruf
besar-kecil (`Utama` = `utama`). Yang kodenya sama = room yang sama.

---

## 12. Rutinitas harian & mematikan server

Urutan yang benar setiap kali mau memakai:

1. Sambungkan laptop ke WiFi yang mau dipakai **dulu**.
2. Jalankan `run.bat` (double-click) atau `.\run.ps1`.
3. Pakai link yang dicetak banner (IP-nya bisa berubah tiap pindah WiFi —
   sertifikat ikut dibuat ulang otomatis saat start kalau IP baru belum
   tercatat).
4. Selesai: tekan **Ctrl+C** di jendela server.

Firewall (Langkah 5) dan install (Langkah 4) **tidak perlu diulang** —
itu sekali saja, kecuali kalau kamu menghapus folder `venv\` atau
mengganti port.

---

## 13. Konfigurasi (port & opsi lain)

Semua diatur lewat *environment variable* di terminal yang sama, sebelum
server dijalankan. Di PowerShell sintaksisnya `$env:NAMA="nilai";` —
**bukan** gaya Bash/Linux:

```powershell
$env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1
$env:LIMIT_MODE="off"; .\run.ps1          # tanpa batas 1 perangkat (mode test)
$env:HTTP_MODE="redirect"; .\run.ps1      # port HTTP hanya me-redirect ke HTTPS
$env:MAX_ROOM=6; .\run.ps1
```

Di CMD:

```cmd
set HTTPS_PORT=3444 && set HTTP_PORT=3001 && run.bat
```

Double-click `run.bat` dari Explorer selalu memakai default, karena
variabel di atas hanya hidup di sesi terminal tempat kamu mengetiknya.

| Variable | Default | Fungsi |
|---|---|---|
| `HTTPS_PORT` | `3443` | Port HTTPS (aplikasi + mikrofon) |
| `HTTP_PORT` | `3000` | Port HTTP (aplikasi tanpa mikrofon) |
| `MAX_ROOM` | `8` | Maksimal peserta per room |
| `LIMIT_MODE` | `ip` | `ip` = 1 perangkat per IP, `device` = 1 per deviceId browser, `off` = tanpa batas |
| `HTTP_MODE` | `serve` | `serve` = HTTP menyajikan app, `redirect` = redirect ke HTTPS, `off` = port HTTP mati |

Hal yang perlu diperhatikan:

- `HTTPS_PORT` dan `HTTP_PORT` sebaiknya berbeda; kalau sama, hanya HTTPS yang dibuka.
- `HTTP_MODE` hanya berpengaruh kalau HTTPS berhasil aktif. Kalau sertifikat
  gagal dibuat, server tetap menyajikan aplikasi lewat HTTP saja.
- Port baru = rule firewall baru (Langkah 5, sesuaikan `-LocalPort`).

---

## 14. Sertifikat HTTPS (detail)

Tidak wajib dibaca untuk pemakaian normal — sertifikat dibuat/dirawat
otomatis oleh server. Bagian ini untuk yang mau paham atau bermasalah.

Kenapa perlu: browser hanya mengizinkan mikrofon di *secure context*
(`https://...` atau `http://localhost` / `http://127.0.0.1`).
`http://192.168.x.x` **bukan** secure context dan `getUserMedia` bahkan
tidak tersedia di sana. Tidak ada trik JavaScript yang bisa mengakali ini.

Yang dibuat otomatis saat server start:

1. Folder `certs\` dibuat kalau belum ada.
2. Kalau `key.pem` + `cert.pem` + `meta.json` ada **dan** semua IP LAN
   sekarang sudah tercatat di `meta.json` → sertifikat **dipakai ulang**.
3. Kalau belum ada, atau ada IP LAN baru yang belum tercatat
   (misalnya pindah dari WiFi rumah ke WiFi kampus) → sertifikat **baru**
   dibuat: RSA 2048, `CA:TRUE`, masa berlaku 10 tahun, SAN berisi
   `localhost`, `voip.local`, `127.0.0.1`, dan semua IP LAN saat ini.
   Di Windows sertifikat ini dibuat Python (`cryptography`), jadi
   OpenSSL **tidak** perlu diinstall; `openssl` hanya dipakai sebagai
   fallback kalau `cryptography` gagal dan binary-nya ada di PATH.
4. Pengecekan hanya terjadi **saat server start**. IP berubah saat server
   sedang jalan tidak memperbarui sertifikat sampai kamu restart.

File hasil generate:

```text
certs\
├── key.pem      # private key — JANGAN dibagikan / di-commit (.gitignore)
├── cert.pem     # sertifikat (PEM) — boleh dibagikan untuk di-trust
└── meta.json    # daftar IP + waktu generate
```

Paksa generate sertifikat baru: matikan server, lalu dari PowerShell di
folder `v2`:

```powershell
Remove-Item -Recurse -Force .\certs
```

…lalu jalankan server lagi. HP yang sudah trust sertifikat lama harus
trust ulang (Langkah 8b), dan ingat: siapa pun yang memegang `key.pem`
bisa membuat sertifikat lain yang ikut dipercaya HP — simpan baik-baik.
Kalau `key.pem` pernah terlanjur terbagi, hapus folder `certs\` dan
restart: pasangan key+cert baru langsung dibuat.

---

## 15. HTTP vs HTTPS & mikrofon

| Link | Halaman | Mikrofon | Cocok untuk |
|---|---|---|---|
| `https://<IP>:3443` | ✅ | ✅ (setelah trust + izin) | Bicara |
| `http://<IP>:3000` | ✅ | ❌ (diblokir browser) | Mendengar saja |
| `http://localhost:3000` (di laptop) | ✅ | ✅ (localhost = secure) | Tes di laptop |
| `https://localhost:3443` (di laptop) | ✅ | ✅ | Bicara di laptop |

Di HTTP LAN, aplikasi otomatis mencentang **Hanya mendengar**, menampilkan
peringatan, dan tetap bisa menerima audio WebRTC.

---

## 16. Room & batas 1 perangkat = 1 akun

- Kode room diambil dari `?room=...`, default **`utama`**. Disanitasi di
  server: huruf/angka/`_`/`-`, huruf kecil, maksimal 32 karakter.
- Nama peserta maksimal 24 karakter, karakter `<`/`>` dibuang,
  kosong → `Anonim`.
- Room dibuat otomatis saat peserta pertama join; maksimal **8** peserta
  per room (mesh WebRTC — makin banyak peserta makin berat, makanya dibatasi).
- State hanya di memori: restart server = semua room hilang.
- **Default `LIMIT_MODE=ip`: 1 IP = 1 peserta aktif** (global, lintas room).
  Tab kedua / browser kedua dari perangkat yang sama ditolak:
  *"Perangkat ini (IP yang sama) sudah bergabung..."* — tutup tab lama
  dulu. Perangkat lain (IP berbeda) boleh. Slot bebas lagi setelah tab lama
  ditutup.
- Mode lain: `$env:LIMIT_MODE="device"` (per deviceId browser) atau
  `$env:LIMIT_MODE="off"` (tanpa batas, untuk tes multi-tab dari satu mesin).

---

## 17. Troubleshooting berdasarkan gejala

### A. Terminal & Python

| Gejala | Penyebab & solusi |
|---|---|
| `'py' is not recognized` / `'python' is not recognized` | Python belum terinstall / belum masuk PATH. Ulangi Langkah 2a (centang *Add python.exe to PATH*), lalu **tutup terminal dan buka terminal baru**. |
| Ketik `python` membuka Microsoft Store | Stub Windows saat Python asli belum ada. Install dari python.org; gunakan `py -3`. Stub boleh dimatikan di Settings → Apps → Advanced app settings → App execution aliases. |
| `.\run.ps1 cannot be loaded because running scripts is disabled` | Execution policy PowerShell. Pakai double-click `run.bat`, atau `powershell -ExecutionPolicy Bypass -File .\run.ps1`. Tidak perlu mengubah policy permanen. |
| `run.ps1 is not recognized` | Di PowerShell, file di folder saat ini wajib diawali `.\` → ketik `.\run.ps1`. |
| `install.bat` / auto installer gagal di tengah | Baca baris merah `[GAGAL]` + alasannya di layar, perbaiki (biasanya internet untuk `pip`), lalu double-click `install.bat` **lagi** — aman, komponen yang sudah selesai dilewati, yang gagal diulang. Jangan hapus folder apa pun dulu. |
| Installer minta UAC / klik Yes | Itu proses elevasi khusus memasang rule firewall (butuh admin). Klik **Yes** kalau kamu memang mau firewall dipasang sekarang; klik **No** juga boleh — server tetap jalan di `localhost`, pasang rule-nya belakangan dari Langkah 5. |

### B. Install dependency gagal

| Gejala | Penyebab & solusi |
|---|---|
| `venv\Scripts\python.exe` tidak ditemukan | Langkah 4 belum dijalankan / venv terhapus. Ulangi: `py -3 -m venv venv` lalu install lagi. Tanpa venv, `run.ps1` sebenarnya fallback ke `py -3`/`python`, tapi install dependency tetap harus dilakukan. |
| Banner: *"Package 'aiohttp' belum terpasang"* | Dependency belum terinstall. `.\venv\Scripts\python.exe -m pip install -r requirements.txt` (perlu internet). |
| `pip install` error jaringan/SSL | Sambungkan internet dulu, ulangi perintah yang sama. |
| HTTPS tidak aktif, mic cuma bisa di localhost | Dependency belum lengkap (`cryptography`). Install ulang dari `requirements.txt`, lalu restart. Tanpa sertifikat server jalan HTTP saja — cek banner-nya. |

### C. Server tidak mau start / port sudah dipakai

- `run.ps1` **hanya** mematikan instance lama `server.py` **dari folder
  `v2` ini**. Kalau yang memakai port adalah aplikasi lain, `run.ps1`
  menampilkan PID + command-line-nya dan berhenti, lalu menyarankan port lain.
- Cari tahu aplikasi apa yang memakai port (PowerShell):

  ```powershell
  Get-NetTCPConnection -LocalPort 3443 -State Listen | Select-Object LocalAddress, OwningProcess
  Get-CimInstance Win32_Process -Filter "ProcessId=<PID>" | Select-Object ExecutablePath, CommandLine
  ```

  (ganti `<PID>` dengan angka `OwningProcess` di atas).
- Atau pindah port — jangan lupa rule firewall untuk port baru:

  ```powershell
  $env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1
  ```

### D. Halaman tidak terbuka

Periksa dari yang paling dekat dulu: **laptop sendiri → HP**.

1. **Dari laptop sendiri juga tidak bisa** → server belum jalan (jendela
   `run.bat` masih terbuka menghadapmu?), port/scheme salah ketik, atau
   server gagal start karena port dipakai aplikasi lain (bagian C).
   Tes: `curl.exe -k https://localhost:3443/healthz` harus membalas
   `{"ok": true}`.
2. **Dari laptop bisa, dari HP tidak bisa sama sekali** → ini hampir selalu
   salah satu dari:
   - HP tidak di WiFi yang sama (cek juga VPN yang aktif di HP);
   - alamat yang dibuka `localhost` — itu hanya untuk laptop server,
     dari HP pakai **IP LAN dari banner**;
   - **firewall belum dibuka / profile tidak cocok** — ulangi Langkah 5,
     terutama cek `Get-NetConnectionProfile` (Public vs Private);
   - WiFi memakai **client isolation / AP isolation** (umum di WiFi
     kampus/kantor): perangkat tidak bisa saling terhubung walau IP dan
     firewall sudah benar. Coba hotspot HP/router sendiri sebagai tes;
   - server di laptop sedang *sleep* atau pindah jaringan setelah start
     (IP di banner sudah basi) → restart server.
3. **Baca log terminal server** — ini alat diagnosis terbaik:
   - **Tidak muncul baris `[req]` sama sekali** saat HP membuka halaman →
     request tidak pernah sampai: masalah jaringan/firewall/IP/isolation
     (poin 2). Firewall-lah yang paling sering jadi biang.
   - Muncul `[req] ... GET / -> 200` tapi HP tidak bisa masuk room →
     masalahnya di dalam aplikasi: batas 1 IP, room penuh, atau kode room
     berbeda (bagian F & G).
4. **Salah skema/port**: link mic harus `https://<IP>:3443`, link dengar
   `http://<IP>:3000`. `https` ke port `3000` (atau sebaliknya) akan error.

Cek IP LAN laptop secara manual kapan pun:

```powershell
ipconfig
(Get-NetIPAddress -AddressFamily IPv4).IPAddress
```

### E. Sertifikat & mikrofon

| Gejala | Penyebab & solusi |
|---|---|
| Peringatan sertifikat terus muncul di HP | Normal untuk self-signed. Klik Proceed, atau install CA (Langkah 8b) supaya permanen. IP berubah = sertifikat baru = peringatan baru. |
| Sudah Proceed, tapi mikrofon tetap diblokir | Browser masih menganggap origin tidak aman. Install sertifikat sebagai CA (Langkah 8b), lalu buka ulang browser. |
| "Izin mikrofon ditolak" | Klik ikon gembok/mikrofon di address bar browser → Allow. Di laptop Windows juga cek Settings → Privacy & security → **Microphone** (izinkan akses mikrofon untuk app & browser). |
| "Mikrofon tidak ditemukan" / sedang dipakai aplikasi lain | Pilih mikrofon yang benar di browser; tutup aplikasi lain yang memakai mic (Zoom/Meet/OBS/dll). |
| Mic jalan di laptop, tidak di HP | HP membuka link HTTP — mic memang diblokir di HTTP LAN. Buka link HTTPS dari banner. |

### F. Sudah masuk, tapi suara bermasalah

| Gejala | Penyebab & solusi |
|---|---|
| Tidak saling dengar (satu/dua arah) | Cek client isolation & firewall (bagian D). Di HP, tap layar sekali (kebijakan autoplay), cek volume/output audio, pastikan tidak dalam mode *Hanya mendengar* kalau mau bicara. |
| Suara echo/feedback | Pakai headphone/headset — wajib hukumnya untuk ruangan yang sama. |
| Hanya dengar, tidak bisa upgrade bicara | Tombol *Ikut Bicara* hanya muncul di HTTPS; klik izinkan mic saat browser bertanya. |
| HP/perangkat lain tidak lihat kamu, atau sebaliknya | Kode `?room=` harus sama persis (huruf besar/kecil tidak masalah). Cek banner link yang kamu bagikan. |

### G. Room & batas peserta

| Gejala | Penyebab & solusi |
|---|---|
| "Perangkat ini (IP yang sama) sudah bergabung" | Ada tab/browser VoIP lain yang masih terbuka di perangkat itu (limit 1 IP = 1 akun). Tutup semuanya, lalu coba lagi. |
| "Room penuh" | Maksimal 8 peserta per room. Keluar dari room lain / naikkan `MAX_ROOM` (Langkah 13). |
| Sebagian teman tidak ketemu di room yang sama | Kode room berbeda, atau sebagian membuka link HTTP dan sebagian HTTPS dengan kode lain. Samakan kodenya. |

### H. Lain-lain

| Gejala | Penyebab & solusi |
|---|---|
| IP berubah, link lama mati | DHCP WiFi memang bisa mengubah IP. Pakai IP dari banner terbaru; restart server supaya sertifikat ikut IP baru. HP trust ulang kalau sertifikat baru terbit. |
| Karakter banner aneh/garbled di terminal lama | Pakai Windows Terminal atau PowerShell terbaru. `run.bat` sudah `chcp 65001` dan server memaksa stdout UTF-8. |
| Tidak ada internet sama sekali | Tidak masalah untuk audio di LAN (install di Langkah 2 & 4 yang butuh internet). STUN Google bersifat *best-effort*; di LAN host candidate biasanya cukup. |

---

## 18. Keamanan & privasi

- **Jangan expose port 3000/3443 ke internet** (tidak ada port forwarding).
  Ini aplikasi LAN untuk jaringan yang kamu percaya.
- **Kode room bukan password** — siapa pun di WiFi yang sama dan tahu
  kodenya bisa ikut. Limit per IP hanya untuk mencegah satu perangkat
  membuka banyak akun, bukan pengaman.
- **Jangan bagikan `certs\key.pem`** dan jangan commit folder itu
  (`.gitignore` sudah mengabaikannya). File yang boleh dibagikan hanya
  `cert.pem` / `voip-ca.der`.
- Tidak ada autentikasi, tidak ada database, tidak ada rekaman: audio
  WebRTC peer-to-peer antar-browser, server hanya signaling.
- Link HTTP (`:3000`) tidak terenkripsi — pakai hanya di LAN tepercaya,
  dan untuk bicara pakailah HTTPS.

---

## 19. Struktur folder

```text
v2\
├── server.py            # aiohttp: HTTPS + WebSocket signaling + static + cert
├── install.bat          # AUTO INSTALLER satu klik (double-click) → install.ps1
├── install.ps1          # Python + venv + dependency + firewall + verifikasi, lalu jalan
├── run.bat              # buat double-click → auto-install kalau perlu, lalu run.ps1
├── run.ps1              # launcher PowerShell: pilih Python + bersih-bersih port lama
├── requirements.txt     # aiohttp + cryptography
├── README.md            # dokumen ini
├── .gitignore           # venv/, certs/, __pycache__/ tidak ikut git
├── public\
│   ├── index.html       # halaman aplikasi
│   ├── style.css        # tampilan brutalism
│   ├── app.js           # WebRTC mesh + UI + reconnect
│   └── qr.js            # pembuat QR link room
├── venv\                # dibuat Langkah 4a (Python khusus proyek ini)
└── certs\               # dibuat otomatis: key.pem, cert.pem, meta.json
```

---

## 20. Bersihkan / uninstall

1. Matikan server (**Ctrl+C** di jendelanya).
2. Hapus rule firewall (PowerShell as Administrator):

   ```powershell
   Remove-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443"
   Remove-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"
   ```

3. (Opsional) Hapus kepercayaan CA di HP: Android — Settings → Security →
   *Trusted credentials → User* → hapus sertifikatnya; iOS — Settings →
   General → VPN & Device Management → hapus profilnya.
4. Hapus folder `v2\` seluruhnya (termasuk `venv\` dan `certs\` di dalamnya)
   lewat File Explorer, atau dari terminal **di luar** folder itu:

   ```powershell
   Remove-Item -Recurse -Force "C:\path\menuju\v2"
   ```

Hanya mau mengulang dari awal tanpa menghapus folder? Hapus saja folder
`venv\` (install ulang Langkah 4) dan/atau folder `certs\`
(sertifikat dibuat ulang saat server start berikutnya).

---

## 21. Cheat sheet perintah

Jalankan di PowerShell **di dalam folder `v2`**, kecuali yang ditandai
*"Admin"* (klik kanan PowerShell → *Run as administrator*):

```powershell
# Install otomatis — PALING GAMPANG: double-click install.bat di File Explorer.
# Cara terminalnya:
.\install.ps1            # install penuh, lalu server langsung jalan
.\install.ps1 -NoLaunch  # install saja, server tidak dijalankan

# Install manual (sekali saja, sama dengan yang dilakukan installer)
py -3 -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt

# Jalan (pilih salah satu)
.\run.ps1
# atau double-click run.bat di File Explorer
# (run.bat otomatis menjalankan auto installer dulu bila venv/dependency belum ada)

# Cek server hidup
curl.exe -k https://localhost:3443/healthz

# Cek IP LAN & profile jaringan
ipconfig
Get-NetConnectionProfile

# Port kustom (sesi terminal ini saja)
$env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1

# [Admin] Buka firewall (sekali saja)
New-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"  -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private

# [Admin] Cek / hapus rule firewall
Get-NetFirewallRule -DisplayName "VOIP LAN *" | Format-Table Name, Enabled, Direction, Action, Profile
Remove-NetFirewallRule -DisplayName "VOIP LAN HTTPS 3443"
Remove-NetFirewallRule -DisplayName "VOIP LAN HTTP 3000"

# Stop server: Ctrl+C di jendela server
```

---

## 22. Catatan teknis & beda v1–v2

Untuk yang penasaran — pengguna biasa tidak perlu membaca ini.

| Bagian | v1 (Linux) | v2 (Windows) |
|---|---|---|
| Launcher | `run.sh` (Bash + `ss`/`lsof`/`fuser` + `/proc`) | `run.bat` / `run.ps1` (`Get-NetTCPConnection` + `Win32_Process`) |
| Auto install | manual (`venv` + `pip` sendiri) | `install.bat` satu klik: Python (winget) → venv → pip → firewall → verifikasi → jalan; `run.bat` memicunya bila dependency hilang |
| Python | `venv/bin/python` | `venv\Scripts\python.exe`, fallback `py -3` / `python` |
| Deteksi IP LAN | `ip -4 addr show` | `Get-NetIPAddress` via PowerShell, fallback `ipconfig` |
| Generate sertifikat | binary `openssl` | `cryptography` (dari `requirements.txt`); `openssl` fallback |
| Izin `key.pem` | `chmod 600` | ACL folder user Windows |
| Firewall | `sudo ufw allow ...` | Windows Defender Firewall (`New-NetFirewallRule`) |

Teknis aplikasi (sama di kedua versi):

- **Signaling:** satu WebSocket `/ws`, pesan JSON `join`, `mute`, `signal`,
  `leave`, `ping`/`pong`. Heartbeat 10 detik, pesan maks 1 MB.
- **Offer/answer:** hanya peer dengan ID lebih kecil yang membuat offer
  (mencegah glare); peer yang *polite* me-rollback saat tabrakan.
- **ICE:** STUN Google publik (`stun.l.google.com`, `stun1.l.google.com`)
  bersifat best-effort; di LAN, host candidate biasanya sudah cukup.
- **Mesh:** tiap peserta terhubung langsung ke tiap peserta lain — makin
  banyak peserta makin berat, karena itu default maksimal 8 per room.
- **HTTP & HTTPS** memakai aplikasi yang sama; `/ws` jalan di keduanya.
  Kalau pembuatan sertifikat gagal total, server hanya listen di HTTP
  (mikrofon hanya bisa di `localhost`).
- `server.py` v2 sebenarnya portable (tetap bisa jalan di Linux), tapi
  launcher dan seluruh panduan di folder ini khusus Windows.
