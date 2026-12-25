#!/usr/bin/env bash
set -euo pipefail

UUID="hyperwall@saifee.local"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

if ! command -v glib-compile-schemas >/dev/null 2>&1; then
    echo "Error: glib-compile-schemas is required but not installed." >&2
    echo "Install it via your package manager:" >&2
    echo "  Fedora:        sudo dnf install glib2" >&2
    echo "  Ubuntu/Debian: sudo apt install libglib2.0-bin" >&2
    echo "  Arch Linux:    sudo pacman -S glib2" >&2
    exit 1
fi

echo "Installing HyperWall to ${EXT_DIR}..."
mkdir -p "${EXT_DIR}/schemas"

for file in extension.js genres.js metadata.json onlineRepo.js prefs.js stylesheet.css transitionEffect.js wallpaperManager.js; do
    cp -f "${REPO_DIR}/${file}" "${EXT_DIR}/${file}"
done

cp -f "${REPO_DIR}/schemas/org.gnome.shell.extensions.hyperwall.gschema.xml" "${EXT_DIR}/schemas/"
glib-compile-schemas "${EXT_DIR}/schemas"

if command -v gnome-extensions >/dev/null 2>&1; then
    if gnome-extensions info "${UUID}" >/dev/null 2>&1; then
        gnome-extensions enable "${UUID}" || true
    elif command -v gsettings >/dev/null 2>&1; then
        CURRENT="$(gsettings get org.gnome.shell enabled-extensions)"
        if [[ "${CURRENT}" != *"'${UUID}'"* ]]; then
            if [[ "${CURRENT}" == "@as []" || "${CURRENT}" == "[]" ]]; then
                gsettings set org.gnome.shell enabled-extensions "['${UUID}']" || true
            else
                UPDATED="${CURRENT%]*}, '${UUID}']"
                gsettings set org.gnome.shell enabled-extensions "${UPDATED}" || true
            fi
        fi
    fi
fi

echo "Done! HyperWall has been installed and enabled."
echo "Note: On Wayland, log out and log back in to load or reload the extension."
