import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

import { getGenreInfo } from './genres.js';
import { ensureDir } from './wallpaperManager.js';

const USER_AGENT = 'HyperWall-GNOME/1.0 (+https://extensions.gnome.org)';
const MIN_IMAGE_BYTES = 15 * 1024;

function getCacheWallpaperDir() {
    const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'hyperwall']);
    return ensureDir(dir);
}

function sanitizeFilename(name) {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function detectImageExtension(bytes, fallbackExt = 'jpg') {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47)
        return 'png';
    if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF)
        return 'jpg';
    if (bytes.length >= 12
        && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
        return 'webp';
    return fallbackExt;
}

function isValidImagePayload(bytes) {
    if (!bytes || bytes.length < MIN_IMAGE_BYTES)
        return false;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
    const isWebp = bytes.length >= 12
        && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    return isPng || isJpg || isWebp;
}

export class OnlineWallpaperRepo {
    constructor(settings) {
        this._settings = settings;
        this._session = new Soup.Session({
            timeout: 25,
            user_agent: USER_AGENT,
        });
        this._activeCancellable = null;
    }

    cancel() {
        if (this._activeCancellable) {
            this._activeCancellable.cancel();
            this._activeCancellable = null;
        }
    }

    _fetchBytes(url, cancellable) {
        return new Promise((resolve, reject) => {
            const msg = Soup.Message.new('GET', url);
            if (!msg) {
                reject(new Error(`Invalid URL: ${url}`));
                return;
            }

            this._session.send_and_read_async(
                msg,
                GLib.PRIORITY_DEFAULT,
                cancellable,
                (session, res) => {
                    try {
                        const gbytes = session.send_and_read_finish(res);
                        const status = msg.get_status();
                        if (status < 200 || status >= 300) {
                            reject(new Error(`HTTP ${status} from ${url}`));
                            return;
                        }
                        const data = gbytes.get_data();
                        if (!data || data.length === 0) {
                            reject(new Error(`Empty response from ${url}`));
                            return;
                        }
                        resolve(data);
                    } catch (err) {
                        reject(err);
                    }
                }
            );
        });
    }

    async _fetchJson(url, cancellable) {
        const data = await this._fetchBytes(url, cancellable);
        const decoder = new TextDecoder('utf-8');
        return JSON.parse(decoder.decode(data));
    }

    async _pickWallhavenCandidate(targetDir, cancellable) {
        const minRes = (this._settings.get_string('online-min-resolution') || '1920x1080').trim();
        const genreKey = this._settings.get_string('online-genre') || 'any';
        const genre = getGenreInfo(genreKey);
        const customQuery = (this._settings.get_string('online-query') || '').trim();
        const seed = Math.random().toString(36).slice(2, 8);

        let effectiveQuery = '';
        if (genre.key === 'custom')
            effectiveQuery = customQuery;
        else if (genre.query && customQuery)
            effectiveQuery = `${genre.query} ${customQuery}`;
        else
            effectiveQuery = genre.query || customQuery;

        const params = [
            `categories=${genre.categories}`,
            'purity=100',
            'sorting=random',
            `seed=${encodeURIComponent(seed)}`,
            `atleast=${encodeURIComponent(minRes)}`,
            'ratios=16x9,16x10',
            'page=1',
        ];
        if (effectiveQuery)
            params.push(`q=${encodeURIComponent(effectiveQuery)}`);

        const apiUrl = `https://wallhaven.cc/api/v1/search?${params.join('&')}`;
        const json = await this._fetchJson(apiUrl, cancellable);
        const items = Array.isArray(json?.data) ? json.data : [];
        if (items.length === 0)
            throw new Error(`Wallhaven returned no "${genre.label}" wallpapers for the current filter`);

        // Prefer candidates not already saved locally
        const unseen = items.filter(item => {
            if (!item?.id || !item?.path)
                return false;
            const extMatch = item.path.match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
            const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
            const localPath = GLib.build_filenamev([targetDir, `wallhaven-${item.id}.${ext}`]);
            return !Gio.File.new_for_path(localPath).query_exists(null);
        });

        const pool = unseen.length > 0 ? unseen : items.filter(item => item?.id && item?.path);
        const picked = pool[Math.floor(Math.random() * pool.length)];
        const extMatch = picked.path.match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
        const genreTag = genre.key !== 'any' ? ` • ${genre.label}` : '';

        return {
            url: picked.path,
            filename: sanitizeFilename(`wallhaven-${picked.id}.${ext}`),
            label: `Wallhaven ${picked.resolution || 'HD'}${genreTag}`,
            source: 'wallhaven',
        };
    }

    async _pickBingCandidate(targetDir, cancellable) {
        const idx = Math.random() < 0.5 ? 0 : 8;
        const apiUrl = `https://www.bing.com/HPImageArchive.aspx?format=js&idx=${idx}&n=8&mkt=en-US`;
        const json = await this._fetchJson(apiUrl, cancellable);
        const items = Array.isArray(json?.images) ? json.images : [];
        if (items.length === 0)
            throw new Error('Bing UHD archive returned no wallpapers');

        const candidates = items
            .filter(item => item?.urlbase)
            .map(item => {
                const baseName = item.urlbase.split('OHR.').pop() || item.startdate || 'daily';
                const filename = sanitizeFilename(`bing-${item.startdate || 'uhd'}-${baseName}.jpg`);
                return {
                    url: `https://www.bing.com${item.urlbase}_UHD.jpg`,
                    filename,
                    label: item.title || 'Bing UHD',
                    source: 'bing',
                };
            });

        const unseen = candidates.filter(c => {
            const localPath = GLib.build_filenamev([targetDir, c.filename]);
            return !Gio.File.new_for_path(localPath).query_exists(null);
        });

        const pool = unseen.length > 0 ? unseen : candidates;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    async _downloadCandidate(candidate, targetDir, cancellable) {
        const bytes = await this._fetchBytes(candidate.url, cancellable);
        if (!isValidImagePayload(bytes))
            throw new Error(`Downloaded file from ${candidate.source} was not a valid high-res image`);

        const detectedExt = detectImageExtension(bytes);
        const dot = candidate.filename.lastIndexOf('.');
        const base = dot >= 0 ? candidate.filename.slice(0, dot) : candidate.filename;
        const finalPath = GLib.build_filenamev([targetDir, `${base}.${detectedExt}`]);
        const tmpPath = `${finalPath}.part`;

        const tmpFile = Gio.File.new_for_path(tmpPath);
        const finalFile = Gio.File.new_for_path(finalPath);

        const stream = tmpFile.replace(null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, cancellable);
        stream.write_all(bytes, cancellable);
        stream.close(cancellable);
        tmpFile.move(finalFile, Gio.FileCopyFlags.OVERWRITE, cancellable, null);

        return {
            path: finalPath,
            label: candidate.label,
            source: candidate.source,
        };
    }

    async fetchRandomWallpaper(saveDir) {
        this.cancel();
        const cancellable = new Gio.Cancellable();
        this._activeCancellable = cancellable;

        const saveLocally = this._settings.get_boolean('save-online-wallpapers');
        const targetDir = saveLocally ? ensureDir(saveDir) : getCacheWallpaperDir();
        const preferred = this._settings.get_string('online-source') || 'auto';
        const genreKey = this._settings.get_string('online-genre') || 'any';
        const hasSpecificGenre = genreKey !== 'any';

        let order;
        if (preferred === 'wallhaven') {
            order = ['wallhaven', 'bing'];
        } else if (preferred === 'bing') {
            order = ['bing', 'wallhaven'];
        } else if (hasSpecificGenre) {
            // Prioritize Wallhaven when a specific genre is chosen (Bing UHD has no genre filter)
            order = ['wallhaven', 'bing'];
        } else {
            order = Math.random() < 0.7 ? ['wallhaven', 'bing'] : ['bing', 'wallhaven'];
        }

        const errors = [];
        try {
            for (const source of order) {
                if (cancellable.is_cancelled())
                    throw new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED, 'Cancelled');
                try {
                    const candidate = source === 'wallhaven'
                        ? await this._pickWallhavenCandidate(targetDir, cancellable)
                        : await this._pickBingCandidate(targetDir, cancellable);
                    return await this._downloadCandidate(candidate, targetDir, cancellable);
                } catch (err) {
                    if (err.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        throw err;
                    errors.push(`${source}: ${err.message || err}`);
                    log(`[HyperWall] Online source ${source} failed: ${err}`);
                }
            }
            throw new Error(errors.join(' | '));
        } finally {
            if (this._activeCancellable === cancellable)
                this._activeCancellable = null;
        }
    }

    destroy() {
        this.cancel();
        this._session?.abort();
        this._session = null;
        this._settings = null;
    }
}
