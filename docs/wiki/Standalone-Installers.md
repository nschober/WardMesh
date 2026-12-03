# Standalone Installers & Offline Usage

WardMesh runs completely offline with zero internet dependency. Choose whichever installation method fits your workflow:

## Option 1: Installable Standalone Web App (PWA)

1. Open WardMesh in Chromium/Edge/Chrome/Safari.
2. Click **Install App** (or **Standalone Installer**) in the workspace toolbar, or select the browser address-bar install icon.
3. WardMesh caches all application assets, WebAssembly/Canvas metrology scripts, and Three.js shaders in a local Service Worker so it opens like a native desktop window even with Wi-Fi disabled.

## Option 2: Windows One-Click Installer

Run from Command Prompt or double-click in Explorer:

```bat
installers\install_windows.bat
```

This script:
1. Creates an isolated Python `.venv` and installs `opencv-python`, `numpy`, `shapely`, and `trimesh`.
2. Installs Node packages and builds the production offline bundle (`dist/`).
3. Places a **WardMesh Studio.bat** launcher onto your Desktop that starts a local loopback server on `127.0.0.1:4173` and opens the standalone studio.

## Option 3: macOS / Linux Installer

```bash
bash installers/install_unix.sh
```

Sets up `.venv`, compiles `dist/`, creates `./wardmesh-studio.sh` (plus a Linux `.desktop` application entry if `~/.local/share/applications` exists), or lets you run directly anytime with:

```bash
npm run standalone
```

## Option 4: Single-File Python CLI Binary (PyInstaller)

If you want to distribute the CLI to machines without Python installed:

```bash
python installers/build_python_binary.py
```

Outputs a self-contained binary inside `dist-cli/wardmesh-cli` (or `dist-cli/wardmesh-cli.exe`).
