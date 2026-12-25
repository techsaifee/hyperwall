#!/usr/bin/env bash
set -euo pipefail

UUID="hyperwall@saifee.local"
EXT_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "${UUID}" >/dev/null 2>&1 || true
fi

if [[ -d "${EXT_DIR}" ]]; then
    rm -rf "${EXT_DIR}"
    echo "Removed ${EXT_DIR}"
else
    echo "HyperWall is not installed at ${EXT_DIR}"
fi

echo "Uninstall complete. Log out and log back in to finalize removal on Wayland."
