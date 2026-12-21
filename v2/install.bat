@echo off
rem VOIP/LAN v2 (Windows) - AUTO INSTALLER satu klik.
rem Double-click file ini: Python dicek/diinstall, venv + dependency dibuat,
rem firewall ditawarkan, lalu server langsung dijalankan.
rem Semua logika ada di install.ps1; file ini cuma jembatan + jaga jendela
rem tetap terbuka di akhir biar pesannya kebaca.
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title VOIP/LAN v2 - Auto Installer

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set EXITCODE=%ERRORLEVEL%

echo.
if not "%EXITCODE%"=="0" (
    echo Auto installer berhenti dengan exit code %EXITCODE%.
    echo Perbaiki penyebabnya di atas, lalu double-click install.bat lagi.
    echo Aman: komponen yang sudah beres akan dilewati.
)
pause
exit /b %EXITCODE%
