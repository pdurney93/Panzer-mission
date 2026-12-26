@echo off
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python start-local.py
  goto :end
)
py -3 start-local.py
:end
pause
