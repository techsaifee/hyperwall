<div align="center">

<img src="assets/banner.png" alt="HyperWall Banner" width="100%" />

# HyperWall

**Hyprland / `swww`-style animated wallpaper switcher for the GNOME Shell top panel**

Smooth GPU-accelerated GLSL transition animations originating right from your top-bar icon, local folder cycling, and one-click random HD/4K online wallpapers filtered by genre — with zero external daemons or API keys required.

[![GNOME Shell](https://img.shields.io/badge/GNOME%20Shell-48%20%E2%80%93%2051-4A86CF?style=for-the-badge&logo=gnome&logoColor=white)](https://extensions.gnome.org/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg?style=for-the-badge)](LICENSE)
[![Wayland Ready](https://img.shields.io/badge/Wayland-Ready-2ea44f?style=for-the-badge)](https://wayland.freedesktop.org/)
[![Zero API Keys](https://img.shields.io/badge/API%20Keys-None%20Required-8957e5?style=for-the-badge)](#online-wallpaper-sources--genres)

</div>

---

## Live Demo

<p align="center">
  <img src="assets/demo.gif" alt="HyperWall live transition demo on GNOME Shell 51" width="100%" />
</p>

<p align="center">
  <em>Recorded live on Fedora 45 / GNOME Shell 51 (Wayland) • <a href="assets/demo.mp4">Watch / download full 45s HD demo video (MP4)</a></em>
</p>

---

## Screenshots

### Top-Panel Menus
| Main Menu | Transition Styles | Online Genres | Online Sources |
| :---: | :---: | :---: | :---: |
| <img src="assets/menu-main.png" alt="HyperWall Main Menu" width="220" /> | <img src="assets/menu-transitions.png" alt="Transition Style Submenu" width="200" /> | <img src="assets/menu-genres.png" alt="Online Genre Submenu" width="200" /> | <img src="assets/menu-sources.png" alt="Online Source Submenu" width="200" /> |

### Desktop Screenshot (Fedora 45 / GNOME Shell 51)
<p align="center">
  <img src="assets/desktop-preview.png" alt="HyperWall running on Fedora 45 GNOME Shell 51" width="100%" />
</p>

### Transition Animation Styles
<p align="center">
  <img src="assets/transitions.png" alt="HyperWall transition animation styles: Grow, Outer, Wipe, Wave, Fade" width="100%" />
</p>

---

## Why HyperWall?

On **Hyprland** (and other `wlr-layer-shell` compositors), daemons like `swww` / `awww` let you switch wallpapers with smooth circular reveals, wipes, and waves. GNOME's Mutter compositor does not support `wlr-layer-shell`, so `swww`/`awww` cannot run natively on GNOME.

**HyperWall** brings that exact experience directly into **GNOME Shell 48–51** across any Linux distribution using a lightweight, custom `Cogl.Pipeline` / `Clutter.PipelineNode` GLSL shader overlay synced to `Clutter.Timeline` (VSync) — including full support for **GNOME 51**, where `Shell.GLSLEffect` was removed.

---

## Features

- **Hyprland / `swww`-Style GPU Shader Transitions**
  - **Grow (Circle)** — soft-feathered expanding circle radiating directly from the top-panel icon's screen position
  - **Outer (Iris)** — closing iris revealing the new wallpaper inward from all screen edges toward the icon
  - **Wipe (Diagonal)** — smooth angled directional sweep
  - **Wave (Ripple)** — sinusoidal wavy sweep across the monitor
  - **Fade** — smooth VSync crossfade
  - **Random** — automatically picks a different animation style on each switch
  - True aspect-ratio correction so circles stay perfectly circular on `16:9`, `16:10`, and ultrawide displays
  - Aspect-fill (`cover`) UV math matching GNOME's `zoom` background scaling

- **Top-Panel Quick Controls**
  - **Left-click** opens the menu with **Next Wallpaper**, **Previous Wallpaper**, **Random Local Wallpaper**, **Random Online Wallpaper (HD/4K)**, **Transition Style**, **Online Genre**, **Online Source**, **Open Wallpapers Folder**, and **Preferences…**
  - **Middle-click** the top-panel icon to jump straight to the next wallpaper with animation
  - Subtle status header displaying local count, current wallpaper filename, or active download progress

- **Local Folder Cycling**
  - Defaults to `~/Pictures/Wallpapers` (configurable via folder picker in Preferences)
  - Supports `.jpg`, `.jpeg`, `.png`, `.webp`, `.jxl`, `.avif`, and `.bmp`
  - Natural filename sorting, Next / Previous / Random cycling, and optional auto-rotate timer (`5` to `1440` minutes)

- **Random High-Quality Online Wallpapers**
  - **Wallhaven API v1** *(no key required)* — random SFW `16:9` / `16:10` wallpapers with selectable minimum resolution (`1920x1080`, `2560x1440`, `3840x2160`)
  - **Bing UHD Daily Archive** *(no key required)* — crisp `3840x2160` (`_UHD.jpg`) landscape photography
  - **Unsplash API** *(optional free key in Preferences)* — high-res landscape photography filtered by genre/keyword (`unsplash.com/developers`)
  - **Pexels API** *(optional free key in Preferences)* — Full HD to 4K+ landscape photography filtered by genre/keyword (`pexels.com/api`)
  - **Auto Mode** — mixes all enabled sources (skips Unsplash/Pexels automatically when keys are left blank), prioritizes genre-capable sources when a genre is selected, and falls back gracefully on failure
  - **Atomic downloads & validation** — streams to a `.part` temp file, validates PNG/JPEG/WebP magic bytes, avoids duplicate downloads, and optionally saves online wallpapers straight into your local folder

- **12 Online Genres**
  - Choose right from the top panel (**Online Genre** submenu) or in **Preferences**:
    `Any (All Genres)`, `Nature & Landscapes`, `Minimal`, `Abstract`, `Space & Sci-Fi`, `Dark / AMOLED`, `Architecture`, `City & Cyberpunk`, `Cars & Vehicles`, `Anime`, `Gaming`, and `Custom Keyword`

- **Flicker-Free & Desktop-Extension Friendly**
  - Batches `picture-uri`, `picture-uri-dark`, and `picture-options` into a single atomic GSettings commit (`delay()` / `apply()`)
  - Keeps transition overlays strictly above `Meta.BackgroundActor` and **below** desktop icons/widgets (plays nicely with extensions like `blur-my-shell`, `background-logo`, and desktop widget extensions)
  - Waits for GNOME's `BackgroundManager` to finish decoding and swapping before smoothly fading out the overlay (`uOpacity` uniform)

- **Libadwaita Preferences Window**
  - Custom folder path & native GTK4 folder picker
  - Animation style, duration (`250–2500 ms`), and edge softness/feather (`0.005–0.2`)
  - Online source, preferred genre, minimum resolution, custom search keyword, optional **Unsplash** / **Pexels** API keys (masked password fields, stored locally only), save-locally toggle, and auto-rotation interval

- **Multi-Monitor Support**
  - Animates across every connected monitor simultaneously, originating smoothly from the top-panel button position

---

## Requirements

- **GNOME Shell** `48`, `49`, `50`, or `51` (Wayland or X11)
- Works on **any Linux distribution** running GNOME:
  - **Fedora:** `sudo dnf install glib2 libsoup3`
  - **Ubuntu / Debian:** `sudo apt install libglib2.0-bin gir1.2-soup-3.0`
  - **Arch Linux / EndeavourOS / Manjaro:** `sudo pacman -S glib2 libsoup3`
  - **openSUSE:** `sudo zypper install glib2-tools typelib-1_0-Soup-3_0`

*(Most GNOME desktops already have `libsoup3` and `gdk-pixbuf` pre-installed.)*

---

## Installation

### Quick Install (Recommended)

```bash
git clone https://github.com/techsaifee/hyperwall.git
cd hyperwall
./install.sh
```

`install.sh` copies the extension to `~/.local/share/gnome-shell/extensions/hyperwall@saifee.local`, compiles the GSettings schema, and enables the extension.

### Manual Install

```bash
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/hyperwall@saifee.local"
mkdir -p "$EXT_DIR/schemas"
cp extension.js genres.js metadata.json onlineRepo.js prefs.js stylesheet.css transitionEffect.js wallpaperManager.js "$EXT_DIR/"
cp schemas/org.gnome.shell.extensions.hyperwall.gschema.xml "$EXT_DIR/schemas/"
glib-compile-schemas "$EXT_DIR/schemas"
gnome-extensions enable hyperwall@saifee.local
```

> **Important (Wayland):** Log out and log back in after installing or updating so GNOME Shell loads the new extension files.

### Uninstall

```bash
./uninstall.sh
```

---

## Online Wallpaper Sources & Genres

| Genre | Source Filter |
| :--- | :--- |
| **Any (All Genres)** | All SFW general wallpapers (`Auto`: Wallhaven + Bing UHD) |
| **Nature & Landscapes** | Wallhaven `nature` tag |
| **Minimal** | Wallhaven `minimalism` tag |
| **Abstract** | Wallhaven `abstract` tag |
| **Space & Sci-Fi** | Wallhaven `space` tag |
| **Dark / AMOLED** | Wallhaven `dark` tag |
| **Architecture** | Wallhaven `architecture` tag |
| **City & Cyberpunk** | Wallhaven `city` tag |
| **Cars & Vehicles** | Wallhaven `car` tag |
| **Anime** | Wallhaven dedicated `Anime` category (`categories=010`) |
| **Gaming** | Wallhaven `gaming` tag |
| **Custom Keyword** | Your own keyword set in **Preferences → Wallhaven search keyword** |

> Tip: When a specific genre is selected while **Online Source** is set to **Auto**, HyperWall automatically prioritizes **Wallhaven** because Bing UHD does not filter by genre, and falls back to Bing only if Wallhaven fails.

---

## Project Structure

```text
hyperwall/
├── extension.js             # Top-panel indicator, menu, middle-click & auto-rotate timer
├── transitionEffect.js      # GPU GLSL shader transitions (Cogl.Pipeline / Clutter.PipelineNode)
├── wallpaperManager.js      # Local folder scanner, sorting, atomic GSettings wallpaper setter
├── onlineRepo.js            # Async Soup 3.0 downloader for Wallhaven, Bing UHD, Unsplash & Pexels
├── genres.js                # Shared online genre definitions
├── prefs.js                 # Libadwaita / GTK4 preferences window
├── stylesheet.css           # Minimal menu status styles
├── metadata.json            # GNOME Shell extension metadata (48–51)
├── schemas/                 # GSettings schema XML
├── assets/                  # README banner, transition graphic, and desktop screenshot
├── install.sh               # One-command installer & schema compiler
├── uninstall.sh             # Clean uninstaller
└── LICENSE                  # GPL-3.0 License
```

---

## Troubleshooting

- **Extension doesn't appear after install/update:** On Wayland, log out and log back in once so GNOME Shell rescans `~/.local/share/gnome-shell/extensions/`.
- **Check logs for errors:**
  ```bash
  journalctl -b --no-pager -g "hyperwall|HyperWall"
  ```
- **Local folder is empty:** Put images in `~/Pictures/Wallpapers`, point HyperWall to another folder via **Preferences → Wallpaper folder path**, or click **Random Online Wallpaper (HD/4K)** to populate it automatically.
- **No results for a custom keyword:** Lower **Minimum resolution** (e.g., to `1920x1080`) or try a broader search term.

---

## Author & License

Created by **MD SAIFEE** ([@techsaifee](https://github.com/techsaifee)) — `techsaifee@gmail.com`

Licensed under the [GNU General Public License v3.0](LICENSE).
