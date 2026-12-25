import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { ONLINE_GENRES } from './genres.js';
import { getDefaultWallpaperDir } from './wallpaperManager.js';

const STYLE_OPTIONS = [
    ['grow', 'Grow (Circle from panel icon)'],
    ['outer', 'Outer (Closing iris)'],
    ['wipe', 'Wipe (Diagonal sweep)'],
    ['wave', 'Wave (Ripple sweep)'],
    ['fade', 'Fade (Smooth crossfade)'],
    ['random', 'Random each time'],
];

const SOURCE_OPTIONS = [
    ['auto', 'Auto (All Enabled Sources)'],
    ['wallhaven', 'Wallhaven (HD/4K)'],
    ['bing', 'Bing UHD Daily'],
    ['unsplash', 'Unsplash (HD/4K — requires free API key)'],
    ['pexels', 'Pexels (HD/4K — requires free API key)'],
];

const MIN_RES_OPTIONS = [
    '1920x1080',
    '2560x1440',
    '3840x2160',
];

export default class HyperWallPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'HyperWall',
            icon_name: 'preferences-desktop-wallpaper-symbolic',
        });
        window.add(page);

        // Local folder group
        const folderGroup = new Adw.PreferencesGroup({
            title: 'Local Wallpapers',
            description: `Default folder: ${getDefaultWallpaperDir()}`,
        });
        page.add(folderGroup);

        const folderRow = new Adw.EntryRow({
            title: 'Wallpaper folder path (blank = ~/Pictures/Wallpapers)',
            text: settings.get_string('wallpaper-folder'),
        });
        folderRow.connect('changed', () => {
            settings.set_string('wallpaper-folder', folderRow.get_text());
        });

        const browseBtn = new Gtk.Button({
            icon_name: 'folder-open-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: 'Choose folder',
            css_classes: ['flat'],
        });
        browseBtn.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({ title: 'Select Wallpapers Folder' });
            dialog.select_folder(window, null, (dlg, res) => {
                try {
                    const folder = dlg.select_folder_finish(res);
                    if (folder) {
                        const path = folder.get_path();
                        if (path) {
                            folderRow.set_text(path);
                            settings.set_string('wallpaper-folder', path);
                        }
                    }
                } catch (_) {
                    // User cancelled dialog
                }
            });
        });
        folderRow.add_suffix(browseBtn);
        folderGroup.add(folderRow);

        const autoRow = new Adw.SpinRow({
            title: 'Auto-rotate interval (minutes)',
            subtitle: 'Set to 0 to disable automatic switching',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 1440,
                step_increment: 5,
                page_increment: 15,
            }),
        });
        settings.bind('auto-interval-minutes', autoRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        folderGroup.add(autoRow);

        // Transition animation group
        const animGroup = new Adw.PreferencesGroup({
            title: 'Transition Animation',
            description: 'Hyprland/swww-style GPU shader transitions originating from the top panel.',
        });
        page.add(animGroup);

        const styleRow = new Adw.ComboRow({
            title: 'Animation style',
            model: Gtk.StringList.new(STYLE_OPTIONS.map(([, label]) => label)),
        });
        const currentStyle = settings.get_string('transition-style');
        const styleIdx = Math.max(0, STYLE_OPTIONS.findIndex(([key]) => key === currentStyle));
        styleRow.set_selected(styleIdx);
        styleRow.connect('notify::selected', () => {
            const entry = STYLE_OPTIONS[styleRow.get_selected()];
            if (entry)
                settings.set_string('transition-style', entry[0]);
        });
        animGroup.add(styleRow);

        const durationRow = new Adw.SpinRow({
            title: 'Duration (ms)',
            adjustment: new Gtk.Adjustment({
                lower: 250,
                upper: 2500,
                step_increment: 50,
                page_increment: 200,
            }),
        });
        settings.bind('transition-duration', durationRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        animGroup.add(durationRow);

        const featherRow = new Adw.SpinRow({
            title: 'Edge softness',
            subtitle: 'Softness of the reveal edge (0.005 = sharp, 0.15 = very soft)',
            digits: 3,
            adjustment: new Gtk.Adjustment({
                lower: 0.005,
                upper: 0.2,
                step_increment: 0.005,
                page_increment: 0.02,
            }),
        });
        settings.bind('transition-feather', featherRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        animGroup.add(featherRow);

        // Online repo group
        const onlineGroup = new Adw.PreferencesGroup({
            title: 'Online High-Quality Wallpapers',
            description: 'Fetch random HD/4K wallpapers without an API key.',
        });
        page.add(onlineGroup);

        const sourceRow = new Adw.ComboRow({
            title: 'Repository source',
            model: Gtk.StringList.new(SOURCE_OPTIONS.map(([, label]) => label)),
        });
        const currentSource = settings.get_string('online-source');
        const sourceIdx = Math.max(0, SOURCE_OPTIONS.findIndex(([key]) => key === currentSource));
        sourceRow.set_selected(sourceIdx);
        sourceRow.connect('notify::selected', () => {
            const entry = SOURCE_OPTIONS[sourceRow.get_selected()];
            if (entry)
                settings.set_string('online-source', entry[0]);
        });
        onlineGroup.add(sourceRow);

        const genreRow = new Adw.ComboRow({
            title: 'Preferred genre',
            subtitle: 'Used when fetching random wallpapers online (Auto mode prioritizes Wallhaven for genres)',
            model: Gtk.StringList.new(ONLINE_GENRES.map(g => g.label)),
        });
        const currentGenre = settings.get_string('online-genre') || 'any';
        const genreIdx = Math.max(0, ONLINE_GENRES.findIndex(g => g.key === currentGenre));
        genreRow.set_selected(genreIdx);
        genreRow.connect('notify::selected', () => {
            const picked = ONLINE_GENRES[genreRow.get_selected()];
            if (picked)
                settings.set_string('online-genre', picked.key);
        });
        onlineGroup.add(genreRow);

        const resRow = new Adw.ComboRow({
            title: 'Minimum resolution (Wallhaven)',
            model: Gtk.StringList.new(MIN_RES_OPTIONS),
        });
        const currentRes = settings.get_string('online-min-resolution');
        const resIdx = Math.max(0, MIN_RES_OPTIONS.indexOf(currentRes));
        resRow.set_selected(resIdx);
        resRow.connect('notify::selected', () => {
            const picked = MIN_RES_OPTIONS[resRow.get_selected()];
            if (picked)
                settings.set_string('online-min-resolution', picked);
        });
        onlineGroup.add(resRow);

        const queryRow = new Adw.EntryRow({
            title: 'Wallhaven search keyword (optional, e.g. nature, minimal, space)',
            text: settings.get_string('online-query'),
        });
        queryRow.connect('changed', () => {
            settings.set_string('online-query', queryRow.get_text());
        });
        onlineGroup.add(queryRow);

        const saveRow = new Adw.SwitchRow({
            title: 'Save downloaded wallpapers to folder',
            subtitle: 'Keep online wallpapers in your local folder so Next Wallpaper cycles through them',
        });
        settings.bind('save-online-wallpapers', saveRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        onlineGroup.add(saveRow);

        // Optional API keys group
        const keysGroup = new Adw.PreferencesGroup({
            title: 'Optional API Keys (Unsplash & Pexels)',
            description: 'Stored locally only. Leave blank to keep using Wallhaven & Bing UHD without keys.',
        });
        page.add(keysGroup);

        const unsplashKeyRow = new Adw.PasswordEntryRow({
            title: 'Unsplash Access Key (free at unsplash.com/developers)',
            text: settings.get_string('unsplash-api-key'),
        });
        unsplashKeyRow.connect('changed', () => {
            settings.set_string('unsplash-api-key', unsplashKeyRow.get_text());
        });
        keysGroup.add(unsplashKeyRow);

        const pexelsKeyRow = new Adw.PasswordEntryRow({
            title: 'Pexels API Key (free at pexels.com/api)',
            text: settings.get_string('pexels-api-key'),
        });
        pexelsKeyRow.connect('changed', () => {
            settings.set_string('pexels-api-key', pexelsKeyRow.get_text());
        });
        keysGroup.add(pexelsKeyRow);
    }
}
