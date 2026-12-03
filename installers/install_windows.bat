@echo off
setlocal enabledelayedexpansion
echo ============================================================
echo   WardMesh Standalone Local Installer (Windows)
echo   Designed by IFixBrokeStuff ^| Coded by Gemini
echo ============================================================
echo.

cd /d "%~dp0\.."

where python >nul 2>nul
if %errorlevel%==0 (
  echo [1/4] Creating Python virtual environment (.venv)...
  if not exist ".venv" python -m venv .venv
  call .venv\Scripts\activate.bat
  echo [2/4] Installing OpenCV, NumPy, Shapely, and Trimesh...
  pip install --upgrade pip >nul
  pip install -r python\requirements.txt
) else (
  echo [WARN] Python 3 not found in PATH. Skipping Python CLI environment setup.
)

where node >nul 2>nul
if %errorlevel%==0 (
  echo [3/4] Installing Node modules and building standalone offline Web Studio...
  call npm install
  call npm run build
  echo [4/4] Creating Desktop Launcher (WardMesh.bat)...
  set "LAUNCHER=%USERPROFILE%\Desktop\WardMesh Studio.bat"
  (
    echo @echo off
    echo cd /d "%CD%"
    echo start "" http://127.0.0.1:4173
    echo node scripts\launch_standalone.mjs
  ) > "!LAUNCHER!"
  echo.
  echo Installation complete!
  echo - Launch desktop studio: Double-click "WardMesh Studio.bat" on your Desktop
  echo - Run Python CLI:        .venv\Scripts\python.exe python\key_to_stl.py key.jpg -o key.stl
) else (
  echo [WARN] Node.js not found. Python CLI setup finished. Install Node.js 20+ for the desktop Web Studio.
)

pause
