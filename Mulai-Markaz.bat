@echo off
setlocal
cd /d "%~dp0"
echo.
echo ==========================================
echo       MARKAZ AT-TA'ALLUM - LOCAL SERVER
echo ==========================================
echo.

where node >nul 2>&1
if %errorlevel%==0 (
  echo Menjalankan server dengan Node.js...
  start "Markaz Local Server" cmd /k "cd /d ""%~dp0"" && node server.js"
  goto OPEN_SITE
)

where py >nul 2>&1
if %errorlevel%==0 (
  echo Menjalankan server dengan Python...
  start "Markaz Local Server" cmd /k "cd /d ""%~dp0"" && py -m http.server 8088 --bind 127.0.0.1"
  goto OPEN_SITE
)

where python >nul 2>&1
if %errorlevel%==0 (
  echo Menjalankan server dengan Python...
  start "Markaz Local Server" cmd /k "cd /d ""%~dp0"" && python -m http.server 8088 --bind 127.0.0.1"
  goto OPEN_SITE
)

echo Node.js atau Python belum terpasang.
echo Pasang Node.js LTS atau Python, lalu jalankan file ini kembali.
pause
exit /b 1

:OPEN_SITE
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8088"
echo.
echo Markaz dibuka di browser.
echo Jangan tutup jendela server selama website digunakan.
echo.
