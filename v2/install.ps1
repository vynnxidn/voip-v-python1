# VOIP/LAN v2 - Auto installer Windows.
#
# Double-click install.bat menjalankan file ini dari awal sampai akhir:
#   1) cari Python 3.10+ (kalau tidak ada: install via winget, fallback buka python.org)
#   2) buat venv (folder `venv`) kalau belum ada / rusak
#   3) pip install -r requirements.txt (aiohttp + cryptography)
#   4) tawarkan pasang rule Windows Defender Firewall (butuh UAC/admin)
#   5) verifikasi dependency + server.py bisa dikompilasi
#   6) jalankan server (run.ps1) — kecuali pakai -NoLaunch
#
# Aman dijalankan berulang: komponen yang sudah beres dilewati.
# Contoh:
#   .\install.ps1                  (install penuh + langsung jalan)
#   .\install.ps1 -NoLaunch        (install saja, server tidak dijalankan)
#   .\install.ps1 -SkipFirewall    (install tanpa menyentuh firewall)
#   .\install.ps1 -FirewallOnly    (khusus proses elevasi internal)
#
# run.bat memanggil file ini dengan -NoLaunch kalau venv/dependency belum ada.

param(
    [switch]$NoLaunch,
    [switch]$SkipFirewall,
    [switch]$FirewallOnly,
    [ValidateSet("Private", "Public", "Domain", "Any")]
    [string]$FirewallProfile = ""
)

$ErrorActionPreference = "Continue"
$APP_DIR = $PSScriptRoot
if (-not $APP_DIR) { $APP_DIR = (Get-Location).Path }
Set-Location $APP_DIR

$VENV_DIR = Join-Path $APP_DIR "venv"
$VENV_PYTHON = Join-Path $VENV_DIR "Scripts\python.exe"
$REQUIREMENTS = Join-Path $APP_DIR "requirements.txt"
$SERVER_PY = Join-Path $APP_DIR "server.py"
$RUN_PS1 = Join-Path $APP_DIR "run.ps1"

$HTTPS_PORT = 3443
if ($env:HTTPS_PORT) { $HTTPS_PORT = [int]$env:HTTPS_PORT }
$HTTP_PORT = 3000
if ($env:HTTP_PORT) { $HTTP_PORT = [int]$env:HTTP_PORT }

# ---------------------------------------------------------------------------
# Helper kecil
# ---------------------------------------------------------------------------

function Write-Step([string]$Text) { Write-Host ""; Write-Host "  [$Text]" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  [OK] $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  [!] $Text" -ForegroundColor Yellow }

function Read-AnswerDefault([string]$Prompt, [string]$Default) {
    try {
        $answer = Read-Host $Prompt
        if ([string]::IsNullOrWhiteSpace($answer)) { return $Default }
        return $answer.Trim()
    }
    catch {
        return $Default
    }
}

function Refresh-PathFromRegistry {
    $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    $newPath = (@($machine, $user) | Where-Object { $_ }) -join ";"
    if ($newPath) { $env:Path = $newPath }
}

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ---------------------------------------------------------------------------
# Python: cari yang >= 3.10 (py launcher dulu, lalu `python` non-Store)
# ---------------------------------------------------------------------------

function Get-PythonVersionInfo {
    param(
        [string]$Exe,
        [string[]]$PrefixArgs = @()
    )
    if (-not $Exe) { return $null }
    try {
        $out = (& $Exe @PrefixArgs --version 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -ne 0) { return $null }
        if ($out -match '^Python (\d+)\.(\d+)\.(\d+)') {
            return [pscustomobject]@{
                Exe     = $Exe
                Args    = $PrefixArgs
                Version = [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])"
                Raw     = $out
            }
        }
    }
    catch { return $null }
    return $null
}

function Test-PythonUsable {
    param($Info)
    return ($null -ne $Info -and $Info.Version -ge [version]"3.10")
}

function Find-Python {
    Refresh-PathFromRegistry

    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) {
        $info = Get-PythonVersionInfo $py.Source @("-3")
        if (Test-PythonUsable $info) { return $info }
        foreach ($v in @("3.13", "3.12", "3.11", "3.10")) {
            $info = Get-PythonVersionInfo $py.Source @("-$v")
            if (Test-PythonUsable $info) { return $info }
        }
    }

    foreach ($name in @("python", "python3")) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        # Stub Microsoft Store (WindowsApps) bukan Python asli - jangan dipanggil,
        # nanti malah membuka Store. Lewati saja.
        if ($cmd.Source -like "*\WindowsApps\*") {
            Write-Warn "'$name' yang ditemukan hanyalah stub Microsoft Store - dilewati."
            continue
        }
        $info = Get-PythonVersionInfo $cmd.Source @()
        if (Test-PythonUsable $info) { return $info }
    }
    return $null
}

function Install-PythonViaWinget {
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if (-not $winget) {
        Write-Warn "winget tidak tersedia di PC ini (umumnya ada di Windows 10 1809+ / Windows 11)."
        return $false
    }
    Write-Host "  Menginstal Python 3.12 via winget (butuh internet, bisa beberapa menit)..."
    # Out-Host wajib: tanpa itu output native command ikut menjadi return value fungsi ini.
    & $winget.Source install -e --id Python.Python.3.12 --silent `
        --accept-package-agreements --accept-source-agreements | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Warn "Install via winget gagal / dibatalkan (exit $LASTEXITCODE)."
        return $false
    }
    Refresh-PathFromRegistry
    return [bool](Find-Python)
}

function Install-PythonManualGuide {
    Write-Warn "Python tidak ditemukan dan tidak bisa diinstall otomatis."
    Write-Host "  Membuka halaman download Python..."
    Write-Host "  PENTING saat installer Python jalan, centang:"
    Write-Host "    [x] Add python.exe to PATH"
    Write-Host "    [x] Use py launcher"
    try { Start-Process "https://www.python.org/downloads/windows/" } catch { }
    $answer = Read-AnswerDefault "Setelah Python selesai terinstall, tekan Enter untuk lanjut (atau ketik N lalu Enter untuk batal)" ""
    if ($answer -eq "N" -or $answer -eq "n") { return $false }
    Refresh-PathFromRegistry
    return [bool](Find-Python)
}

# ---------------------------------------------------------------------------
# Firewall: Defender Firewall, padanan `sudo ufw allow <port>/tcp`
# ---------------------------------------------------------------------------

function Get-FirewallItems {
    $items = @(
        @{ Name = "VOIP LAN HTTPS $HTTPS_PORT"; Port = $HTTPS_PORT }
    )
    if ($HTTP_PORT -ne $HTTPS_PORT) {
        $items += @{ Name = "VOIP LAN HTTP $HTTP_PORT"; Port = $HTTP_PORT }
    }
    return $items
}

function Test-FirewallRuleExists([string]$DisplayName) {
    $rule = Get-NetFirewallRule -DisplayName $DisplayName -ErrorAction SilentlyContinue |
        Select-Object -First 1
    return [bool]$rule
}

function Add-FirewallRules([string]$Profile) {
    $allOk = $true
    foreach ($item in (Get-FirewallItems)) {
        if (Test-FirewallRuleExists $item.Name) {
            Write-Host "  [OK] Rule sudah ada: $($item.Name)"
            continue
        }
        try {
            New-NetFirewallRule -DisplayName $item.Name -Direction Inbound -Protocol TCP `
                -LocalPort ([int]$item.Port) -Action Allow -Profile $Profile -ErrorAction Stop | Out-Null
            Write-Host "  [OK] Rule ditambahkan: $($item.Name) (port $($item.Port), profile $Profile)"
        }
        catch {
            Write-Warn "Gagal menambah rule $($item.Name): $($_.Exception.Message)"
            $allOk = $false
        }
    }
    return $allOk
}

function Invoke-ElevatedFirewall([string]$Profile) {
    # Proses ini bukan admin: minta UAC lalu jalankan ulang script ini
    # khusus firewall (-FirewallOnly) sebagai administrator.
    $argLine = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -FirewallOnly -FirewallProfile $Profile"
    Write-Host "  Menunggu konfirmasi UAC (klik Yes)..."
    try {
        $proc = Start-Process powershell.exe -ArgumentList $argLine -Verb RunAs -Wait -PassThru
        if ($null -eq $proc) {
            Write-Warn "Proses elevasi tidak starting. Rule firewall belum dipasang."
            return $false
        }
        if ($proc.ExitCode -eq 0) { return $true }
        # ExitCode Start-Process tidak selalu terisi di semua versi PowerShell:
        # verifikasi langsung keberadaan rule-nya sebagai bukti.
        foreach ($item in (Get-FirewallItems)) {
            if (-not (Test-FirewallRuleExists $item.Name)) {
                Write-Warn "Proses elevasi selesai tanpa memasang semua rule (exit $($proc.ExitCode))."
                return $false
            }
        }
        return $true
    }
    catch {
        Write-Warn "Elevasi gagal/dibatalkan: $($_.Exception.Message)"
        return $false
    }
}

function Install-FirewallStep {
    Write-Step "4/6 Firewall Windows Defender"

    $missing = @()
    foreach ($item in (Get-FirewallItems)) {
        if (-not (Test-FirewallRuleExists $item.Name)) { $missing += $item.Name }
    }
    if ($missing.Count -eq 0) {
        Write-Ok "Rule firewall sudah terpasang - dilewati."
        return
    }

    Write-Host "  Rule firewall belum ada untuk: $($missing -join ', ')"
    Write-Host "  Tanpa rule ini halaman bisa dibuka dari laptop sendiri (localhost),"
    Write-Host "  tetapi TIDAK bisa dibuka dari HP. Ini sekali saja, normalnya 10 detik."
    $answer = Read-AnswerDefault "  Pasang rule firewall sekarang? [Y/n]" "Y"
    if ($answer -eq "N" -or $answer -eq "n") {
        Write-Warn "Dilewati. Nanti dari HP tidak akan bisa membuka halaman."
        Write-Host "  Pasang manual kapan saja (PowerShell as Administrator):"
        Write-Host "    New-NetFirewallRule -DisplayName `"VOIP LAN HTTPS $HTTPS_PORT`" -Direction Inbound -Protocol TCP -LocalPort $HTTPS_PORT -Action Allow -Profile Private"
        Write-Host "    New-NetFirewallRule -DisplayName `"VOIP LAN HTTP $HTTP_PORT`" -Direction Inbound -Protocol TCP -LocalPort $HTTP_PORT -Action Allow -Profile Private"
        Write-Host "  Detail lengkap: README.md section 'Langkah 5 - Buka firewall'."
        return
    }

    $profile = $FirewallProfile
    if (-not $profile) {
        Write-Host "  Profile jaringan Windows (WiFi rumah umumnya Private, kampus sering Public):"
        Write-Host "    [1] Private saja (disarankan)"
        Write-Host "    [2] Any / semua profile (untuk WiFi kampus yang terdeteksi Public)"
        $choice = Read-AnswerDefault "  Pilih [1/2] (Enter = 1)" "1"
        if ($choice -eq "2") { $profile = "Any" } else { $profile = "Private" }
    }

    if (Test-IsAdmin) {
        [void](Add-FirewallRules $profile)
    }
    else {
        [void](Invoke-ElevatedFirewall $profile)
    }
}

if ($FirewallOnly) {
    Write-Host "  VOIP/LAN - memasang rule firewall (elevated)..."
    if (-not (Test-IsAdmin)) {
        Write-Warn "Proses ini harus Administrator."
        exit 1
    }
    $profile = $FirewallProfile
    if (-not $profile) { $profile = "Private" }
    $ok = Add-FirewallRules $profile
    if ($ok) { exit 0 } else { exit 1 }
}

# ---------------------------------------------------------------------------
# Alur utama
# ---------------------------------------------------------------------------

Write-Host ""
Write-Host "  ============================================================"
Write-Host "   VOIP/LAN v2 - AUTO INSTALLER (Windows)"
Write-Host "   Folder: $APP_DIR"
Write-Host "  ============================================================"

try {
    # --- 1) Python ---------------------------------------------------------
    Write-Step "1/6 Cek Python 3.10+"
    $venvInfo = Get-PythonVersionInfo $VENV_PYTHON @()
    $venvUsable = Test-PythonUsable $venvInfo

    $pythonInfo = Find-Python
    if ($pythonInfo) {
        Write-Ok "Python ditemukan: $($pythonInfo.Raw) ($($pythonInfo.Exe))"
    }
    elseif ($venvUsable) {
        Write-Ok "Python sistem tidak ditemukan, tapi venv yang ada bisa dipakai: $($venvInfo.Raw)"
    }
    else {
        Write-Warn "Python 3.10+ belum ditemukan. Mencoba install otomatis..."
        if (Install-PythonViaWinget) {
            $pythonInfo = Find-Python
            Write-Ok "Python terinstall via winget: $($pythonInfo.Raw)"
        }
        else {
            if (Install-PythonManualGuide) {
                $pythonInfo = Find-Python
                Write-Ok "Python ditemukan setelah install manual: $($pythonInfo.Raw)"
            }
        }
    }
    if (-not $pythonInfo -and -not $venvUsable) {
        throw "Python 3.10+ tidak ditemukan. Install dari https://www.python.org/downloads/ (centang 'Add python.exe to PATH'), lalu jalankan install.bat lagi."
    }

    # --- 2) venv -----------------------------------------------------------
    Write-Step "2/6 Siapkan venv"
    if ($venvUsable) {
        Write-Ok "venv sudah ada dan sehat ($($venvInfo.Raw)) - dilewati."
    }
    else {
        if (Test-Path $VENV_DIR) {
            $broken = Join-Path $APP_DIR ("venv.broken-" + (Get-Date -Format "yyyyMMddHHmmss"))
            Write-Warn "Folder venv ada tapi tidak sehat. Memindahkannya ke: $broken"
            Move-Item -LiteralPath $VENV_DIR -Destination $broken -ErrorAction Stop
        }
        Write-Host "  Membuat venv dengan $($pythonInfo.Raw)..."
        $pyArgs = $pythonInfo.Args
        & $pythonInfo.Exe @pyArgs -m venv $VENV_DIR
        if ($LASTEXITCODE -ne 0) {
            throw "Gagal membuat venv (exit $LASTEXITCODE). Coba jalankan lagi install.bat, atau buat manual: py -3 -m venv venv"
        }
        if (-not (Test-Path $VENV_PYTHON)) {
            throw "venv dibuat tapi $VENV_PYTHON tidak ditemukan."
        }
        Write-Ok "venv berhasil dibuat."
    }

    # --- 3) Dependency -----------------------------------------------------
    Write-Step "3/6 Install dependency (aiohttp + cryptography)"
    & $VENV_PYTHON -c "import aiohttp, cryptography" *> $null
    $depsOk = ($LASTEXITCODE -eq 0)
    if ($depsOk) {
        Write-Ok "Dependency sudah terinstall - dilewati."
    }
    else {
        Write-Host "  pip install -r requirements.txt (butuh internet)..."
        $installed = $false
        for ($attempt = 1; $attempt -le 2; $attempt++) {
            & $VENV_PYTHON -m pip install -r $REQUIREMENTS
            if ($LASTEXITCODE -eq 0) { $installed = $true; break }
            if ($attempt -lt 2) {
                Write-Warn "pip gagal (exit $LASTEXITCODE), mencoba sekali lagi..."
                Start-Sleep -Seconds 3
            }
        }
        if (-not $installed) {
            throw "pip install gagal. Pastikan internet tersambung, lalu jalankan install.bat lagi."
        }
        & $VENV_PYTHON -c "import aiohttp, cryptography" *> $null
        if ($LASTEXITCODE -ne 0) {
            throw "Dependency terinstall tapi belum bisa diimpor. Jalankan lagi install.bat."
        }
        Write-Ok "Dependency berhasil terinstall."
    }

    # --- 4) Firewall -------------------------------------------------------
    if ($SkipFirewall) {
        Write-Step "4/6 Firewall Windows Defender"
        Write-Warn "Dilewati (-SkipFirewall). Dari HP halaman tidak akan terbuka sampai rule dipasang - lihat README Langkah 5."
    }
    else {
        Install-FirewallStep
    }

    # --- 5) Verifikasi -----------------------------------------------------
    Write-Step "5/6 Verifikasi"
    & $VENV_PYTHON -m py_compile $SERVER_PY
    if ($LASTEXITCODE -ne 0) {
        throw "server.py tidak bisa dikompilasi (exit $LASTEXITCODE) - file proyek mungkin rusak."
    }
    $versions = (& $VENV_PYTHON -c "import aiohttp, cryptography; print('aiohttp ' + aiohttp.__version__); print('cryptography ' + cryptography.__version__)" 2>$null | Out-String).Trim()
    Write-Ok "server.py OK. Versi: $($versions -replace "`r`n", ', ')"

    # --- 6) Selesai / jalan ------------------------------------------------
    Write-Step "6/6 Selesai"
    Write-Host "  Instalasi BERHASIL. Semua sudah siap."
    if ($NoLaunch) {
        Write-Host "  Server belum dijalankan (-NoLaunch). Jalankan dengan: .\run.ps1"
        exit 0
    }
    Write-Host "  Menjalankan server sekarang (run.ps1). Tekan Ctrl+C untuk berhenti."
    Write-Host "  Saat server jalan, dialog firewall 'Allow access' mungkin muncul - klik Allow + centang Private."
    $powershellExe = Join-Path $PSHOME "powershell.exe"
    & $powershellExe -NoProfile -ExecutionPolicy Bypass -File $RUN_PS1
    exit $LASTEXITCODE
}
catch {
    Write-Host ""
    Write-Host "  [GAGAL] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "  Perbaiki penyebab di atas lalu jalankan install.bat lagi - aman, yang sudah beres dilewati."
    Write-Host "  Panduan lengkap ada di README.md (Troubleshooting)."
    exit 1
}
