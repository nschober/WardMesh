#!/usr/bin/env python3
"""
Builds a single-file standalone executable for the WardMesh OpenCV + Trimesh CLI
using PyInstaller so end users can run `wardmesh-cli` without installing Python.
Designed by IFixBrokeStuff | Coded by Gemini
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLI_ENTRY = ROOT / "python" / "key_to_stl.py"
DIST_DIR = ROOT / "dist-cli"


def main() -> None:
    try:
        import PyInstaller  # noqa: F401
    except ImportError:
        print("Installing PyInstaller into current Python environment...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "pyinstaller"])

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--onefile",
        "--name",
        "wardmesh-cli",
        "--distpath",
        str(DIST_DIR),
        "--clean",
        str(CLI_ENTRY),
    ]
    print("Running:", " ".join(cmd))
    subprocess.check_call(cmd)
    print(f"\nStandalone CLI binary generated inside: {DIST_DIR}")


if __name__ == "__main__":
    main()
