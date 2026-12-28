#!/usr/bin/env sh
# SysML Modelleyici - taşınabilir Windows exe'si (Linux/macOS'ta çapraz derleme)
# Gereksinim: Go 1.23+, Python 3 (pip install markdown); ilk derlemede internet
set -e
exec python3 "$(dirname "$0")/../tools/paket.py" "$@"
