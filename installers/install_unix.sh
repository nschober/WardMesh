#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  WardMesh Standalone Local Installer (macOS / Linux)"
echo "  Designed by IFixBrokeStuff | Coded by Gemini"
echo "============================================================"
echo ""

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if command -v python3 >/dev/null 2>&1; then
  echo "[1/4] Setting up isolated Python environment (.venv)..."
  if [ ! -d ".venv" ]; then
    python3 -m venv .venv
  fi
  # shellcheck disable=SC1091
  source .venv/bin/activate
  echo "[2/4] Installing OpenCV, NumPy, Shapely, and Trimesh..."
  python -m pip install --upgrade pip >/dev/null
  pip install -r python/requirements.txt
else
  echo "[WARN] python3 not found. Skipping Python CLI environment setup."
fi

if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
  echo "[3/4] Building standalone offline WardMesh Studio..."
  npm install
  npm run build

  echo "[4/4] Creating standalone launcher script (wardmesh-studio)..."
  cat > "$ROOT_DIR/wardmesh-studio.sh" <<EOF
#!/usr/bin/env bash
cd "$ROOT_DIR"
if command -v xdg-open >/dev/null 2>&1; then
  (sleep 1 && xdg-open "http://127.0.0.1:4173") &
elif command -v open >/dev/null 2>&1; then
  (sleep 1 && open "http://127.0.0.1:4173") &
fi
exec node "$ROOT_DIR/scripts/launch_standalone.mjs"
EOF
  chmod +x "$ROOT_DIR/wardmesh-studio.sh"

  # Create XDG Desktop Entry on Linux if Desktop dir exists
  if [ -d "$HOME/.local/share/applications" ]; then
    cat > "$HOME/.local/share/applications/wardmesh.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=WardMesh
Comment=Local Optical Key Metrology & Watertight STL Studio
Exec=$ROOT_DIR/wardmesh-studio.sh
Icon=$ROOT_DIR/public/pwa-512x512.png
Terminal=false
Categories=Graphics;Engineering;3DGraphics;
EOF
  fi

  echo ""
  echo "Installation complete!"
  echo "  - Run standalone Web Studio: ./wardmesh-studio.sh  (or npm run standalone)"
  echo "  - Run Python CLI:            .venv/bin/python python/key_to_stl.py key.jpg -o key.stl"
else
  echo "[WARN] Node.js/npm not found. Install Node.js 20+ to run the standalone Web Studio."
fi
