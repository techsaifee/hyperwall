import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'jxl', 'avif', 'bmp']);

export function getDefaultWallpaperDir() {
    const picturesDir = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES)
        || GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']);
    return GLib.build_filenamev([picturesDir, 'Wallpapers']);
}

export function resolveWallpaperDir(configuredPath) {
    const trimmed = (configuredPath ?? '').trim();
    if (!trimmed)
        return getDefaultWallpaperDir();
    if (trimmed === '~')
        return GLib.get_home_dir();
    if (trimmed.startsWith('~/'))
        return GLib.build_filenamev([GLib.get_home_dir(), trimmed.slice(2)]);
    return trimmed;
}

export function ensureDir(dirPath) {
    const file = Gio.File.new_for_path(dirPath);
    if (!file.query_exists(null))
        file.make_directory_with_parents(null);
    return dirPath;
}

function isImageFilename(name) {
    if (!name || name.startsWith('.'))
        return false;
    const dot = name.lastIndexOf('.');
    if (dot < 0 || dot === name.length - 1)
        return false;
    const ext = name.slice(dot + 1).toLowerCase();
    return IMAGE_EXTENSIONS.has(ext);
}

function naturalCompare(a, b) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export class WallpaperManager {
    constructor(settings) {
        this._settings = settings;
        this._bgSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.background' });
    }

    getWallpaperDir() {
        return resolveWallpaperDir(this._settings.get_string('wallpaper-folder'));
    }

    ensureWallpaperDir() {
        return ensureDir(this.getWallpaperDir());
    }

    listWallpapers() {
        const dirPath = this.getWallpaperDir();
        const dir = Gio.File.new_for_path(dirPath);
        if (!dir.query_exists(null))
            return [];

        const files = [];
        let enumerator = null;
        try {
            enumerator = dir.enumerate_children(
                'standard::name,standard::type',
                Gio.FileQueryInfoFlags.NONE,
                null
            );

            let info;
            while ((info = enumerator.next_file(null)) !== null) {
                const fileType = info.get_file_type();
                if (fileType !== Gio.FileType.REGULAR && fileType !== Gio.FileType.SYMBOLIC_LINK)
                    continue;
                const name = info.get_name();
                if (isImageFilename(name))
                    files.push(GLib.build_filenamev([dirPath, name]));
            }
        } catch (err) {
            log(`[HyperWall] Error scanning ${dirPath}: ${err}`);
        } finally {
            try {
                enumerator?.close(null);
            } catch (_) {
                // ignore
            }
        }

        files.sort((a, b) => naturalCompare(GLib.path_get_basename(a), GLib.path_get_basename(b)));
        return files;
    }

    getCurrentWallpaperPath() {
        const last = this._settings.get_string('last-wallpaper-path');
        if (last)
            return last;

        try {
            const uri = this._bgSettings.get_string('picture-uri-dark')
                || this._bgSettings.get_string('picture-uri');
            if (uri?.startsWith('file://'))
                return GLib.filename_from_uri(uri)[0];
        } catch (_) {
            // ignore
        }
        return '';
    }

    pickNext(step = 1) {
        const list = this.listWallpapers();
        if (list.length === 0)
            return null;
        if (list.length === 1)
            return list[0];

        const current = this.getCurrentWallpaperPath();
        const idx = list.indexOf(current);
        if (idx < 0)
            return step >= 0 ? list[0] : list[list.length - 1];

        const nextIdx = (idx + step + list.length) % list.length;
        return list[nextIdx];
    }

    pickRandom() {
        const list = this.listWallpapers();
        if (list.length === 0)
            return null;
        if (list.length === 1)
            return list[0];

        const current = this.getCurrentWallpaperPath();
        const candidates = list.filter(p => p !== current);
        const pool = candidates.length > 0 ? candidates : list;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    applyWallpaper(filePath) {
        const file = Gio.File.new_for_path(filePath);
        const uri = file.get_uri();

        // Batch all background updates into a single atomic dconf write so GNOME Shell,
        // blur-my-shell, and desktop widget extensions only refresh once instead of twice.
        this._bgSettings.delay();

        if (this._bgSettings.get_string('picture-uri') !== uri)
            this._bgSettings.set_string('picture-uri', uri);
        if (this._bgSettings.get_string('picture-uri-dark') !== uri)
            this._bgSettings.set_string('picture-uri-dark', uri);

        const options = this._bgSettings.get_string('picture-options');
        if (options === 'none' || options === 'wallpaper')
            this._bgSettings.set_string('picture-options', 'zoom');

        this._bgSettings.apply();
        this._settings.set_string('last-wallpaper-path', filePath);
    }

    openWallpaperFolder() {
        const dirPath = this.ensureWallpaperDir();
        const uri = Gio.File.new_for_path(dirPath).get_uri();
        Gio.AppInfo.launch_default_for_uri(uri, null);
    }

    destroy() {
        this._bgSettings = null;
        this._settings = null;
    }
}
