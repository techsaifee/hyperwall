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

    _fetchBytes(url, cancellable, headers = null) {
        return new Promise((resolve, reject) => {
            const msg = Soup.Message.new('GET', url);
            if (!msg) {
                reject(new Error(`Invalid URL: ${url}`));
                return;
            }

            if (headers) {
                const reqHeaders = msg.get_request_headers();
                for (const [key, value] of Object.entries(headers))
                    reqHeaders.append(key, value);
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

    async _fetchJson(url, cancellable, headers = null) {
        const data = await this._fetchBytes(url, cancellable, headers);
        const decoder = new TextDecoder('utf-8');
        return JSON.parse(decoder.decode(data));
    }

    _getEffectiveQuery() {
        const genreKey = this._settings.get_string('online-genre') || 'any';
        const genre = getGenreInfo(genreKey);
        const customQuery = (this._settings.get_string('online-query') || '').trim();

        let query = '';
        if (genre.key === 'custom')
            query = customQuery;
        else if (genre.key === 'anime')
            query = customQuery ? `anime ${customQuery}` : 'anime';
        else if (genre.query && customQuery)
            query = `${genre.query} ${customQuery}`;
        else
            query = genre.query || customQuery;

        return { genre, query };
    }

    _getMinWidth() {
        const minRes = (this._settings.get_string('online-min-resolution') || '1920x1080').trim();
        const width = parseInt(minRes.split('x')[0], 10);
        return Number.isFinite(width) && width >= 1280 ? width : 1920;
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

    async _pickUnsplashCandidate(targetDir, cancellable) {
        const apiKey = (this._settings.get_string('unsplash-api-key') || '').trim();
        if (!apiKey)
            throw new Error('Missing Unsplash Access Key — add it in HyperWall Preferences.');

        const { genre, query } = this._getEffectiveQuery();
        const minWidth = this._getMinWidth();
        const targetWidth = minWidth >= 3840 ? 3840 : 2560;

        const params = [
            'orientation=landscape',
            'content_filter=high',
            'count=1',
        ];
        if (query)
            params.push(`query=${encodeURIComponent(query)}`);

        const apiUrl = `https://api.unsplash.com/photos/random?${params.join('&')}`;
        const json = await this._fetchJson(apiUrl, cancellable, {
            Authorization: `Client-ID ${apiKey}`,
            'Accept-Version': 'v1',
        });

        const item = Array.isArray(json) ? json[0] : json;
        if (!item?.id || !item?.urls)
            throw new Error(`Unsplash returned no "${genre.label}" wallpapers for the current filter`);

        const downloadUrl = item.urls.raw
            ? `${item.urls.raw}&w=${targetWidth}&fm=jpg&q=90&fit=max`
            : (item.urls.full || item.urls.regular);
        if (!downloadUrl)
            throw new Error('Unsplash photo had no usable download URL');

        const resText = item.width && item.height ? `${item.width}x${item.height}` : 'HD';
        const genreTag = genre.key !== 'any' ? ` • ${genre.label}` : '';

        return {
            url: downloadUrl,
            filename: sanitizeFilename(`unsplash-${item.id}.jpg`),
            label: `Unsplash ${resText}${genreTag}`,
            source: 'unsplash',
        };
    }

    async _pickPexelsCandidate(targetDir, cancellable) {
        const apiKey = (this._settings.get_string('pexels-api-key') || '').trim();
        if (!apiKey)
            throw new Error('Missing Pexels API Key — add it in HyperWall Preferences.');

        const { genre, query } = this._getEffectiveQuery();
        const minWidth = this._getMinWidth();

        let apiUrl;
        if (query) {
            const page = Math.floor(Math.random() * 5) + 1;
            apiUrl = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=landscape&size=large&per_page=15&page=${page}`;
        } else {
            const page = Math.floor(Math.random() * 8) + 1;
            apiUrl = `https://api.pexels.com/v1/curated?per_page=20&page=${page}`;
        }

        const json = await this._fetchJson(apiUrl, cancellable, {
            Authorization: apiKey,
        });
        const photos = Array.isArray(json?.photos) ? json.photos : [];
        if (photos.length === 0)
            throw new Error(`Pexels returned no "${genre.label}" wallpapers for the current filter`);

        // Strictly prefer landscape high-resolution wallpapers
        const landscape = photos.filter(p => p?.id && p?.src?.original && p.width > p.height);
        const hiRes = landscape.filter(p => p.width >= minWidth);
        const candidates = hiRes.length > 0 ? hiRes : (landscape.length > 0 ? landscape : photos.filter(p => p?.id && p?.src?.original));

        const unseen = candidates.filter(p => {
            const localPath = GLib.build_filenamev([targetDir, sanitizeFilename(`pexels-${p.id}.jpg`)]);
            return !Gio.File.new_for_path(localPath).query_exists(null);
        });

        const pool = unseen.length > 0 ? unseen : candidates;
        const picked = pool[Math.floor(Math.random() * pool.length)];
        const resText = picked.width && picked.height ? `${picked.width}x${picked.height}` : 'HD';
        const genreTag = genre.key !== 'any' ? ` • ${genre.label}` : '';

        return {
            url: picked.src.original,
            filename: sanitizeFilename(`pexels-${picked.id}.jpg`),
            label: `Pexels ${resText}${genreTag}`,
            source: 'pexels',
        };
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
        const hasUnsplashKey = Boolean((this._settings.get_string('unsplash-api-key') || '').trim());
        const hasPexelsKey = Boolean((this._settings.get_string('pexels-api-key') || '').trim());

        const genreSources = ['wallhaven'];
        if (hasUnsplashKey)
            genreSources.push('unsplash');
        if (hasPexelsKey)
            genreSources.push('pexels');

        const shuffle = list => {
            const copy = [...list];
            for (let i = copy.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [copy[i], copy[j]] = [copy[j], copy[i]];
            }
            return copy;
        };

        let order;
        if (preferred === 'wallhaven') {
            order = ['wallhaven', ...shuffle(genreSources.filter(s => s !== 'wallhaven')), 'bing'];
        } else if (preferred === 'bing') {
            order = ['bing', ...shuffle(genreSources)];
        } else if (preferred === 'unsplash') {
            if (!hasUnsplashKey)
                throw new Error('Add your free Unsplash Access Key in HyperWall Preferences to use Unsplash.');
            order = ['unsplash', ...shuffle(genreSources.filter(s => s !== 'unsplash')), 'bing'];
        } else if (preferred === 'pexels') {
            if (!hasPexelsKey)
                throw new Error('Add your free Pexels API Key in HyperWall Preferences to use Pexels.');
            order = ['pexels', ...shuffle(genreSources.filter(s => s !== 'pexels')), 'bing'];
        } else if (hasSpecificGenre) {
            // Prioritize genre-capable sources when a specific genre is chosen (Bing UHD has no genre filter)
            order = [...shuffle(genreSources), 'bing'];
        } else {
            order = shuffle([...genreSources, 'bing']);
        }

        const errors = [];
        try {
            for (const source of order) {
                if (cancellable.is_cancelled())
                    throw new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED, 'Cancelled');
                try {
                    let candidate;
                    if (source === 'wallhaven')
                        candidate = await this._pickWallhavenCandidate(targetDir, cancellable);
                    else if (source === 'unsplash')
                        candidate = await this._pickUnsplashCandidate(targetDir, cancellable);
                    else if (source === 'pexels')
                        candidate = await this._pickPexelsCandidate(targetDir, cancellable);
                    else
                        candidate = await this._pickBingCandidate(targetDir, cancellable);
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
