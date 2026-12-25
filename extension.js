import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { ONLINE_GENRES, getGenreInfo } from './genres.js';
import { OnlineWallpaperRepo } from './onlineRepo.js';
import { WallpaperTransitionRunner } from './transitionEffect.js';
import { WallpaperManager } from './wallpaperManager.js';

const STYLE_LABELS = {
    grow: 'Grow (Circle)',
    outer: 'Outer (Iris)',
    wipe: 'Wipe (Diagonal)',
    wave: 'Wave (Ripple)',
    fade: 'Fade',
    random: 'Random',
};

const SOURCE_LABELS = {
    auto: 'Auto (All Enabled Sources)',
    wallhaven: 'Wallhaven (HD/4K)',
    bing: 'Bing UHD Daily',
    unsplash: 'Unsplash (HD/4K)',
    pexels: 'Pexels (HD/4K)',
};

const HyperWallIndicator = GObject.registerClass({
    GTypeName: 'HyperWallIndicator',
}, class HyperWallIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'HyperWall');

        this._extension = extension;
        this._settings = extension.getSettings();
        this._wallpaperManager = new WallpaperManager(this._settings);
        this._onlineRepo = new OnlineWallpaperRepo(this._settings);
        this._transition = new WallpaperTransitionRunner();
        this._isFetchingOnline = false;
        this._autoTimerId = 0;

        this._icon = new St.Icon({
            icon_name: 'preferences-desktop-wallpaper-symbolic',
            style_class: 'system-status-icon',
        });
        this.add_child(this._icon);

        this._buildMenu();
        this._connectSettings();
        this._capturedEventId = this.connect('captured-event', (_actor, event) => {
            if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() === 2) {
                this.nextLocalWallpaper(1);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._restartAutoTimer();
        this._refreshStatus();
    }

    _buildMenu() {
        // Header status block
        const statusItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });
        const statusBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'hyperwall-status-box',
        });
        this._statusTitle = new St.Label({
            text: 'HyperWall',
            style_class: 'hyperwall-status-title',
        });
        this._statusSubtitle = new St.Label({
            text: 'Ready',
            style_class: 'hyperwall-status-subtitle',
        });
        statusBox.add_child(this._statusTitle);
        statusBox.add_child(this._statusSubtitle);
        statusItem.add_child(statusBox);
        this.menu.addMenuItem(statusItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Primary actions
        this._nextItem = new PopupMenu.PopupImageMenuItem(
            'Next Wallpaper',
            'media-skip-forward-symbolic'
        );
        this._nextItem.connect('activate', () => this.nextLocalWallpaper(1));
        this.menu.addMenuItem(this._nextItem);

        this._prevItem = new PopupMenu.PopupImageMenuItem(
            'Previous Wallpaper',
            'media-skip-backward-symbolic'
        );
        this._prevItem.connect('activate', () => this.nextLocalWallpaper(-1));
        this.menu.addMenuItem(this._prevItem);

        this._randomLocalItem = new PopupMenu.PopupImageMenuItem(
            'Random Local Wallpaper',
            'media-playlist-shuffle-symbolic'
        );
        this._randomLocalItem.connect('activate', () => this.randomLocalWallpaper());
        this.menu.addMenuItem(this._randomLocalItem);

        this._onlineItem = new PopupMenu.PopupImageMenuItem(
            'Random Online Wallpaper (HD/4K)',
            'folder-download-symbolic'
        );
        this._onlineItem.connect('activate', () => this.randomOnlineWallpaper());
        this.menu.addMenuItem(this._onlineItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Transition style submenu
        this._styleSubmenu = new PopupMenu.PopupSubMenuMenuItem('Transition Style');
        this._styleItems = new Map();
        for (const [key, label] of Object.entries(STYLE_LABELS)) {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => {
                this._settings.set_string('transition-style', key);
                this._updateCheckmarks();
            });
            this._styleItems.set(key, item);
            this._styleSubmenu.menu.addMenuItem(item);
        }
        this.menu.addMenuItem(this._styleSubmenu);

        // Online genre submenu
        this._genreSubmenu = new PopupMenu.PopupSubMenuMenuItem('Online Genre');
        this._genreItems = new Map();
        for (const genre of ONLINE_GENRES) {
            const item = new PopupMenu.PopupMenuItem(genre.label);
            item.connect('activate', () => {
                this._settings.set_string('online-genre', genre.key);
                this._updateCheckmarks();
                if (genre.key === 'custom' && !(this._settings.get_string('online-query') || '').trim()) {
                    Main.notify('HyperWall', 'Set your custom keyword in HyperWall Preferences.');
                    this._extension.openPreferences();
                }
            });
            this._genreItems.set(genre.key, item);
            this._genreSubmenu.menu.addMenuItem(item);
        }
        this.menu.addMenuItem(this._genreSubmenu);

        // Online source submenu
        this._sourceSubmenu = new PopupMenu.PopupSubMenuMenuItem('Online Source');
        this._sourceItems = new Map();
        for (const [key, label] of Object.entries(SOURCE_LABELS)) {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => {
                this._settings.set_string('online-source', key);
                this._updateCheckmarks();
                if (key === 'unsplash' && !(this._settings.get_string('unsplash-api-key') || '').trim()) {
                    Main.notify('HyperWall', 'Add your free Unsplash Access Key in HyperWall Preferences.');
                    this._extension.openPreferences();
                } else if (key === 'pexels' && !(this._settings.get_string('pexels-api-key') || '').trim()) {
                    Main.notify('HyperWall', 'Add your free Pexels API Key in HyperWall Preferences.');
                    this._extension.openPreferences();
                }
            });
            this._sourceItems.set(key, item);
            this._sourceSubmenu.menu.addMenuItem(item);
        }
        this.menu.addMenuItem(this._sourceSubmenu);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Folder & preferences
        const openFolderItem = new PopupMenu.PopupImageMenuItem(
            'Open Wallpapers Folder',
            'folder-pictures-symbolic'
        );
        openFolderItem.connect('activate', () => {
            try {
                this._wallpaperManager.openWallpaperFolder();
            } catch (err) {
                Main.notify('HyperWall', `Could not open wallpapers folder: ${err.message || err}`);
            }
        });
        this.menu.addMenuItem(openFolderItem);

        const prefsItem = new PopupMenu.PopupImageMenuItem(
            'Preferences…',
            'preferences-system-symbolic'
        );
        prefsItem.connect('activate', () => {
            this._extension.openPreferences();
        });
        this.menu.addMenuItem(prefsItem);

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen) {
                this._refreshStatus();
                this._updateCheckmarks();
            }
        });

        this._updateCheckmarks();
    }

    _connectSettings() {
        this._settingsIds = [
            this._settings.connect('changed::transition-style', () => this._updateCheckmarks()),
            this._settings.connect('changed::online-source', () => this._updateCheckmarks()),
            this._settings.connect('changed::online-genre', () => this._updateCheckmarks()),
            this._settings.connect('changed::auto-interval-minutes', () => this._restartAutoTimer()),
            this._settings.connect('changed::wallpaper-folder', () => this._refreshStatus()),
        ];
    }

    _restartAutoTimer() {
        if (this._autoTimerId) {
            GLib.Source.remove(this._autoTimerId);
            this._autoTimerId = 0;
        }

        const minutes = this._settings.get_int('auto-interval-minutes');
        if (minutes <= 0)
            return;

        this._autoTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, minutes * 60, () => {
            const hasLocal = this._wallpaperManager.listWallpapers().length > 0;
            if (hasLocal)
                this.nextLocalWallpaper(1);
            else
                this.randomOnlineWallpaper();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _updateCheckmarks() {
        const activeStyle = this._settings.get_string('transition-style') || 'grow';
        for (const [key, item] of this._styleItems.entries()) {
            item.setOrnament(
                key === activeStyle ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }

        const activeGenre = this._settings.get_string('online-genre') || 'any';
        for (const [key, item] of this._genreItems.entries()) {
            item.setOrnament(
                key === activeGenre ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }
        const genreInfo = getGenreInfo(activeGenre);
        if (this._genreSubmenu?.label) {
            this._genreSubmenu.label.text = activeGenre === 'any'
                ? 'Online Genre'
                : `Online Genre: ${genreInfo.label}`;
        }

        const activeSource = this._settings.get_string('online-source') || 'auto';
        for (const [key, item] of this._sourceItems.entries()) {
            item.setOrnament(
                key === activeSource ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }
    }

    _refreshStatus(customSubtitle = null) {
        if (customSubtitle !== null) {
            this._statusSubtitle.text = customSubtitle;
            return;
        }

        const count = this._wallpaperManager.listWallpapers().length;
        const current = this._wallpaperManager.getCurrentWallpaperPath();
        const currentName = current ? GLib.path_get_basename(current) : '';
        const folderName = GLib.path_get_basename(this._wallpaperManager.getWallpaperDir());

        if (this._isFetchingOnline) {
            this._statusSubtitle.text = 'Downloading high-res wallpaper…';
            return;
        }

        if (count === 0) {
            this._statusSubtitle.text = `${folderName} is empty — try Online Wallpaper`;
        } else if (currentName) {
            const shortName = currentName.length > 34
                ? `${currentName.slice(0, 31)}…`
                : currentName;
            this._statusSubtitle.text = `${count} local • ${shortName}`;
        } else {
            this._statusSubtitle.text = `${count} wallpapers in ${folderName}`;
        }
    }

    _getButtonOrigin() {
        try {
            const [x, y] = this.get_transformed_position();
            const [w, h] = this.get_size();
            return {
                originX: x + w / 2,
                originY: y + h / 2,
            };
        } catch (_) {
            const mon = Main.layoutManager.primaryMonitor;
            return {
                originX: mon ? mon.x + mon.width * 0.85 : 0,
                originY: mon ? mon.y : 0,
            };
        }
    }

    _applyWithTransition(filePath) {
        const origin = this._getButtonOrigin();
        const options = {
            style: this._settings.get_string('transition-style') || 'grow',
            duration: this._settings.get_int('transition-duration') || 850,
            feather: this._settings.get_double('transition-feather') || 0.04,
            originX: origin.originX,
            originY: origin.originY,
        };

        this._transition.animateToWallpaper(
            filePath,
            options,
            appliedPath => {
                try {
                    this._wallpaperManager.applyWallpaper(appliedPath);
                    this._refreshStatus();
                } catch (err) {
                    log(`[HyperWall] Failed to apply wallpaper ${appliedPath}: ${err}`);
                }
            }
        ).catch(err => {
            log(`[HyperWall] Transition error: ${err}`);
            this._wallpaperManager.applyWallpaper(filePath);
            this._refreshStatus();
        });
    }

    nextLocalWallpaper(step = 1) {
        const picked = this._wallpaperManager.pickNext(step);
        if (!picked) {
            const dir = this._wallpaperManager.getWallpaperDir();
            Main.notify(
                'HyperWall',
                `No wallpapers found in ${dir}. Use "Random Online Wallpaper (HD/4K)" or add images to that folder.`
            );
            this._refreshStatus();
            return;
        }
        this._applyWithTransition(picked);
    }

    randomLocalWallpaper() {
        const picked = this._wallpaperManager.pickRandom();
        if (!picked) {
            const dir = this._wallpaperManager.getWallpaperDir();
            Main.notify(
                'HyperWall',
                `No wallpapers found in ${dir}. Use "Random Online Wallpaper (HD/4K)" or add images to that folder.`
            );
            this._refreshStatus();
            return;
        }
        this._applyWithTransition(picked);
    }

    async randomOnlineWallpaper() {
        if (this._isFetchingOnline)
            return;

        const genreInfo = getGenreInfo(this._settings.get_string('online-genre') || 'any');
        const fetchingText = genreInfo.key === 'any'
            ? 'Downloading high-res wallpaper…'
            : `Downloading ${genreInfo.label} wallpaper…`;

        this._isFetchingOnline = true;
        this._icon.opacity = 135;
        this._onlineItem.setSensitive(false);
        this._onlineItem.label.text = 'Fetching Online Wallpaper…';
        this._refreshStatus(fetchingText);

        try {
            const saveDir = this._wallpaperManager.getWallpaperDir();
            const result = await this._onlineRepo.fetchRandomWallpaper(saveDir);
            this._applyWithTransition(result.path);
            this._refreshStatus(`Applied: ${result.label}`);
        } catch (err) {
            if (!err.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                log(`[HyperWall] Online download failed: ${err}`);
                Main.notify(
                    'HyperWall',
                    `Failed to fetch online wallpaper: ${err.message || err}`
                );
                this._refreshStatus('Online download failed');
            }
        } finally {
            this._isFetchingOnline = false;
            this._icon.opacity = 255;
            this._onlineItem.setSensitive(true);
            this._onlineItem.label.text = 'Random Online Wallpaper (HD/4K)';
        }
    }

    destroy() {
        if (this._autoTimerId) {
            GLib.Source.remove(this._autoTimerId);
            this._autoTimerId = 0;
        }

        if (this._capturedEventId) {
            this.disconnect(this._capturedEventId);
            this._capturedEventId = 0;
        }

        if (this._settingsIds) {
            for (const id of this._settingsIds)
                this._settings.disconnect(id);
            this._settingsIds = [];
        }

        this._onlineRepo?.destroy();
        this._onlineRepo = null;

        this._transition?.destroy();
        this._transition = null;

        this._wallpaperManager?.destroy();
        this._wallpaperManager = null;

        super.destroy();
    }
});

export default class HyperWallExtension extends Extension {
    enable() {
        this._indicator = new HyperWallIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
