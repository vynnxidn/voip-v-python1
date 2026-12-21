@echo off
rem VOIP/LAN v2 (Windows) - double-click launcher.
rem Semua logika ada di run.ps1; file ini cuma jembatan + jaga jendela tetap
rem terbuka kalau ada error, biar pesannya kebaca.
setlocal
chcp 65001 >nul
cd /d "%~dp0"

rem Auto-install: kalau venv / dependency belum ada, install dulu
rem (Python + venv + pip + tawaran firewall), baru jalankan server.
if exist "%~dp0venv\Scripts\python.exe" (
    "%~dp0venv\Scripts\python.exe" -c "import aiohttp, cryptography" >nul 2>&1
    if not errorlevel 1 goto :run_server
)
echo Dependency belum lengkap - menjalankan auto installer dulu...
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -NoLaunch
if errorlevel 1 goto :install_failed
echo.
echo Instalasi selesai, menjalankan server...
echo.

:run_server
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
set EXITCODE=%ERRORLEVEL%
goto :finish

:install_failed
set EXITCODE=%ERRORLEVEL%
echo.
echo Auto installer gagal. Pesan error ada di atas.
echo Atau jalankan manual: double-click install.bat

:finish

if not "%EXITCODE%"=="0" (
    echo.
    echo Server berhenti dengan exit code %EXITCODE%.
    pause
)
exit /b %EXITCODE%
