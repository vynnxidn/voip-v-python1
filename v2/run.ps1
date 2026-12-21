# Jalankan VOIP/LAN v2 (Windows PowerShell).
# Pakai venv\Scripts\python.exe kalau ada, selain itu `py -3` / `python`.
# Otomatis membersihkan instance lama aplikasi ini di port yang sama
# (hanya server.py dari folder ini — proses lain TIDAK dibunuh).
#
# Contoh:
#   .\run.ps1
#   $env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1
#   $env:LIMIT_MODE="off"; .\run.ps1

$ErrorActionPreference = "Continue"
$APP_DIR = $PSScriptRoot
if (-not $APP_DIR) { $APP_DIR = (Get-Location).Path }
Set-Location $APP_DIR

$HTTPS_PORT = 3443
if ($env:HTTPS_PORT) { $HTTPS_PORT = [int]$env:HTTPS_PORT }
$HTTP_PORT = 3000
if ($env:HTTP_PORT) { $HTTP_PORT = [int]$env:HTTP_PORT }

# ---------------------------------------------------------------------------
# Util: cari & bersihkan sisa instance lama
# ---------------------------------------------------------------------------

function Get-PidsOnPort {
    param([int]$Port)
    $found = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
    return $found
}

function Get-ProcessInfo {
    param([int]$ProcId)
    return Get-CimInstance Win32_Process -Filter "ProcessId = $ProcId" -ErrorAction SilentlyContinue
}

function Describe-Pid {
    param([int]$ProcId)
    $info = Get-ProcessInfo $ProcId
    if ($info -and $info.CommandLine) { return $info.CommandLine }
    return "(tidak diketahui)"
}

# True kalau PID itu server.py dari folder proyek ini.
# Server yang dijalankan run.ps1 selalu pakai path absolut, jadi
# command-line-nya mengandung $APP_DIR. venv di folder ini juga diterima.
function Test-OurServer {
    param([int]$ProcId)
    $info = Get-ProcessInfo $ProcId
    if (-not $info -or -not $info.CommandLine) { return $false }
    $cmd = $info.CommandLine
    if ($cmd -notmatch 'server\.py') { return $false }
    # IndexOf (bukan -like) biar karakter wildcard di path folder user, mis. [ ], aman.
    if ($cmd.IndexOf($APP_DIR, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
    if ($info.ExecutablePath -and ($info.ExecutablePath.IndexOf($APP_DIR, [StringComparison]::OrdinalIgnoreCase) -ge 0)) { return $true }
    return $false
}

function Free-Port {
    param([int]$Port)
    $procIds = @(Get-PidsOnPort $Port)
    if ($procIds.Count -eq 0) { return $true }

    foreach ($procId in $procIds) {
        if ($procId -eq 0) { continue }
        if (Test-OurServer ([int]$procId)) {
            $cmd = Describe-Pid ([int]$procId)
            Write-Host "  [cleanup] Port ${Port}: instance lama PID ${procId} ditemukan."
            Write-Host "  [cleanup] Menghentikan: ${cmd}"
            Stop-Process -Id ([int]$procId) -ErrorAction SilentlyContinue

            # Tunggu sampai benar-benar berhenti (maks ~5 detik).
            for ($i = 0; $i -lt 25; $i++) {
                if (-not (Get-Process -Id ([int]$procId) -ErrorAction SilentlyContinue)) { break }
                Start-Sleep -Milliseconds 200
            }

            if (Get-Process -Id ([int]$procId) -ErrorAction SilentlyContinue) {
                Write-Host "  [cleanup] PID ${procId} bandel, paksa Stop-Process -Force."
                Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue
            }
        }
        else {
            $cmd = Describe-Pid ([int]$procId)
            Write-Host "  [cleanup] [!] Port ${Port} dipakai proses LAIN (PID ${procId}):"
            Write-Host "             ${cmd}"
            Write-Host "  [cleanup] Tidak dihentikan otomatis (bukan server.py proyek ini)."
            return $false
        }
    }

    if (@(Get-PidsOnPort $Port).Count -gt 0) {
        Write-Host "  [cleanup] [!] Port ${Port} masih dipakai setelah cleanup."
        return $false
    }

    Write-Host "  [cleanup] Port ${Port} sekarang bebas. Lanjut start."
    return $true
}

# ---------------------------------------------------------------------------
# Pilih Python
# ---------------------------------------------------------------------------

$PY = $null
$PY_ARGS = @()
if (Test-Path (Join-Path $APP_DIR "venv\Scripts\python.exe")) {
    $PY = Join-Path $APP_DIR "venv\Scripts\python.exe"
}
elseif (Get-Command py -ErrorAction SilentlyContinue) {
    $PY = "py"
    $PY_ARGS = @("-3")
}
elseif (Get-Command python -ErrorAction SilentlyContinue) {
    $PY = "python"
}
else {
    Write-Host ""
    Write-Host "  [!] Python tidak ditemukan."
    Write-Host "      Install Python 3.10+ dari https://www.python.org/downloads/"
    Write-Host "      Saat install centang 'Add python.exe to PATH' (atau pakai py launcher),"
    Write-Host "      lalu buka terminal baru dan jalankan lagi .\run.ps1"
    exit 1
}

# ---------------------------------------------------------------------------
# Bersihkan port lalu jalankan
# ---------------------------------------------------------------------------

Write-Host ""
Write-Host "  Memeriksa port ${HTTPS_PORT} dan ${HTTP_PORT}..."

$ports = @($HTTPS_PORT, $HTTP_PORT) | Select-Object -Unique
$allFree = $true
foreach ($port in $ports) {
    if (-not (Free-Port ([int]$port))) { $allFree = $false }
}

if (-not $allFree) {
    Write-Host ""
    Write-Host "  [!] Port masih dipakai. Hentikan proses di atas secara manual,"
    Write-Host "      atau jalankan dengan port lain:"
    Write-Host '        $env:HTTPS_PORT=3444; $env:HTTP_PORT=3001; .\run.ps1'
    Write-Host ""
    exit 1
}

$serverPath = Join-Path $APP_DIR "server.py"
if ($PY_ARGS.Count -gt 0) {
    & $PY $PY_ARGS $serverPath
}
else {
    & $PY $serverPath
}
exit $LASTEXITCODE
