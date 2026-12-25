import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const TRANSITION_STYLES = ['grow', 'outer', 'wipe', 'wave', 'fade', 'random'];

const CONCRETE_MODES = {
    grow: 0,
    wipe: 1,
    wave: 2,
    outer: 3,
    fade: 4,
};

const CONCRETE_STYLE_KEYS = Object.keys(CONCRETE_MODES);

const FRAGMENT_DECLARATIONS = `
uniform float uProgress;
uniform float uOpacity;
uniform float uOriginX;
uniform float uOriginY;
uniform float uWidth;
uniform float uHeight;
uniform float uImgWidth;
uniform float uImgHeight;
uniform float uMode;
uniform float uAngle;
uniform float uFeather;
`;

const FRAGMENT_BODY = `
vec2 uv = cogl_tex_coord_in[0].xy;

// Aspect-fill (cover) UV matching GNOME's zoom background mode
float imgAspect = uImgWidth / max(uImgHeight, 1.0);
float monAspect = uWidth / max(uHeight, 1.0);
vec2 texUV = uv;
if (imgAspect > monAspect) {
    float scale = monAspect / imgAspect;
    texUV.x = (uv.x - 0.5) * scale + 0.5;
} else {
    float scale = imgAspect / monAspect;
    texUV.y = (uv.y - 0.5) * scale + 0.5;
}

vec4 color = texture2D(cogl_sampler0, texUV);

// Aspect-corrected coordinates so grow/outer circles remain true circles
vec2 p = vec2(uv.x * monAspect, uv.y);
vec2 o = vec2(uOriginX * monAspect, uOriginY);

float feather = max(uFeather, 0.004);
float t = clamp(uProgress, 0.0, 1.0);
float edge = t * (1.0 + feather * 2.0) - feather;
float alpha = 1.0;

if (uMode < 0.5) {
    // 0: grow — circle expanding from top-panel icon (swww grow)
    float maxDist = max(
        max(length(o - vec2(0.0, 0.0)), length(o - vec2(monAspect, 0.0))),
        max(length(o - vec2(0.0, 1.0)), length(o - vec2(monAspect, 1.0)))
    );
    float d = length(p - o) / max(maxDist, 0.001);
    alpha = 1.0 - smoothstep(edge - feather, edge + feather, d);
} else if (uMode < 1.5) {
    // 1: wipe — angled directional sweep (swww wipe)
    vec2 dir = vec2(cos(uAngle), sin(uAngle));
    float proj = dot(uv - vec2(0.5, 0.5), dir);
    float extent = 0.5 * (abs(dir.x) + abs(dir.y));
    float d = (proj + extent) / max(2.0 * extent, 0.001);
    alpha = 1.0 - smoothstep(edge - feather, edge + feather, d);
} else if (uMode < 2.5) {
    // 2: wave — sinusoidal wavy sweep (swww wave)
    vec2 dir = vec2(cos(uAngle), sin(uAngle));
    vec2 perp = vec2(-dir.y, dir.x);
    float along = dot(uv - vec2(0.5, 0.5), dir);
    float across = dot(uv - vec2(0.5, 0.5), perp);
    float waveOffset = 0.055 * sin(across * 16.0 + t * 5.0);
    float extent = 0.5 * (abs(dir.x) + abs(dir.y)) + 0.06;
    float d = (along + waveOffset + extent) / max(2.0 * extent, 0.001);
    alpha = 1.0 - smoothstep(edge - feather, edge + feather, d);
} else if (uMode < 3.5) {
    // 3: outer — closing iris from screen edges toward top-panel icon (swww outer)
    float maxDist = max(
        max(length(o - vec2(0.0, 0.0)), length(o - vec2(monAspect, 0.0))),
        max(length(o - vec2(0.0, 1.0)), length(o - vec2(monAspect, 1.0)))
    );
    float d = 1.0 - (length(p - o) / max(maxDist, 0.001));
    alpha = 1.0 - smoothstep(edge - feather, edge + feather, d);
} else {
    // 4: fade — smooth crossfade
    alpha = t;
}

alpha = clamp(alpha * clamp(uOpacity, 0.0, 1.0), 0.0, 1.0);
cogl_color_out = vec4(color.rgb * alpha, alpha);
`;

// Cache compiled base snippet so pipelines stay lightweight
let _cachedFragmentSnippet = null;

function getFragmentSnippet() {
    if (!_cachedFragmentSnippet) {
        _cachedFragmentSnippet = Cogl.Snippet.new(
            Cogl.SnippetHook.FRAGMENT,
            FRAGMENT_DECLARATIONS,
            null
        );
        _cachedFragmentSnippet.set_replace(FRAGMENT_BODY);
    }
    return _cachedFragmentSnippet;
}

function easeOutCubic(x) {
    const inv = 1.0 - x;
    return 1.0 - inv * inv * inv;
}

function easeInOutSine(x) {
    return -(Math.cos(Math.PI * x) - 1.0) / 2.0;
}

const HyperWallOverlayActor = GObject.registerClass({
    GTypeName: 'HyperWallOverlayActor',
}, class HyperWallOverlayActor extends Clutter.Actor {
    _init(pipeline, width, height, imgWidth, imgHeight, mode, originX, originY, angle, feather) {
        super._init({
            reactive: false,
            width,
            height,
            clip_to_allocation: true,
        });

        this._pipeline = pipeline;
        this._progress = 0.0;
        this._opacityFactor = 1.0;
        this._width = width;
        this._height = height;
        this._imgWidth = imgWidth;
        this._imgHeight = imgHeight;
        this._mode = mode;
        this._originX = originX;
        this._originY = originY;
        this._angle = angle;
        this._feather = feather;

        this._uniforms = {
            progress: pipeline.get_uniform_location('uProgress'),
            opacity: pipeline.get_uniform_location('uOpacity'),
            originX: pipeline.get_uniform_location('uOriginX'),
            originY: pipeline.get_uniform_location('uOriginY'),
            width: pipeline.get_uniform_location('uWidth'),
            height: pipeline.get_uniform_location('uHeight'),
            imgWidth: pipeline.get_uniform_location('uImgWidth'),
            imgHeight: pipeline.get_uniform_location('uImgHeight'),
            mode: pipeline.get_uniform_location('uMode'),
            angle: pipeline.get_uniform_location('uAngle'),
            feather: pipeline.get_uniform_location('uFeather'),
        };

        this._applyUniforms();
    }

    _setFloat(loc, value) {
        if (loc >= 0)
            this._pipeline.set_uniform_1f(loc, value);
    }

    _applyUniforms() {
        if (!this._pipeline)
            return;
        const u = this._uniforms;
        this._setFloat(u.progress, this._progress);
        this._setFloat(u.opacity, this._opacityFactor);
        this._setFloat(u.originX, this._originX);
        this._setFloat(u.originY, this._originY);
        this._setFloat(u.width, this._width);
        this._setFloat(u.height, this._height);
        this._setFloat(u.imgWidth, this._imgWidth);
        this._setFloat(u.imgHeight, this._imgHeight);
        this._setFloat(u.mode, this._mode);
        this._setFloat(u.angle, this._angle);
        this._setFloat(u.feather, this._feather);
    }

    setProgress(value) {
        this._progress = value;
        this._setFloat(this._uniforms.progress, value);
        this.queue_redraw();
    }

    setOpacityFactor(value) {
        this._opacityFactor = value;
        this._setFloat(this._uniforms.opacity, value);
        this.queue_redraw();
    }

    vfunc_paint_node(rootNode) {
        if (!this._pipeline)
            return;

        const alloc = this.get_allocation_box();
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0)
            return;

        const box = new Clutter.ActorBox({
            x1: 0,
            y1: 0,
            x2: width,
            y2: height,
        });

        const drawNode = Clutter.PipelineNode.new(this._pipeline);
        drawNode.add_rectangle(box);
        rootNode.add_child(drawNode);
    }

    clearPipeline() {
        this._pipeline = null;
    }
});

function loadPixbufAsync(filePath, targetWidth, targetHeight, cancellable) {
    return new Promise((resolve, reject) => {
        const file = Gio.File.new_for_path(filePath);
        file.read_async(GLib.PRIORITY_DEFAULT, cancellable, (obj, res) => {
            let stream;
            try {
                stream = obj.read_finish(res);
            } catch (err) {
                reject(err);
                return;
            }

            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream,
                targetWidth,
                targetHeight,
                true,
                cancellable,
                (_pixObj, pixRes) => {
                    try {
                        stream.close_async(GLib.PRIORITY_LOW, null, () => {});
                        let pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(pixRes);
                        const orient = pixbuf.apply_embedded_orientation();
                        if (orient)
                            pixbuf = orient;
                        resolve(pixbuf);
                    } catch (err) {
                        reject(err);
                    }
                }
            );
        });
    });
}

function createImageContent(pixbuf) {
    const formats = [
        Cogl.PixelFormat.G_8,
        Cogl.PixelFormat.RG_88,
        Cogl.PixelFormat.RGB_888,
        Cogl.PixelFormat.RGBA_8888,
    ];

    const nChannels = pixbuf.get_n_channels();
    let working = pixbuf;
    if (nChannels < 3 || nChannels > 4)
        working = pixbuf.add_alpha(false, 0, 0, 0);

    const width = working.get_width();
    const height = working.get_height();
    const rowstride = working.get_rowstride();
    const format = formats[working.get_n_channels() - 1];
    const pixels = working.get_pixels();

    const imageContent = St.ImageContent.new_with_preferred_size(width, height);
    const coglContext = global.stage.context.get_backend().get_cogl_context();
    imageContent.set_data(coglContext, pixels, format, width, height, rowstride);
    return { imageContent, width, height };
}

export class WallpaperTransitionRunner {
    constructor() {
        this._overlays = [];
        this._timeline = null;
        this._fadeTimeline = null;
        this._cleanupTimeoutId = 0;
        this._bgGroup = null;
        this._bgChildAddedId = 0;
        this._raisingOverlays = false;
        this._cancellable = null;
        this._lastRandomStyle = null;
        this._generation = 0;
    }

    _pickStyle(requestedStyle) {
        if (requestedStyle !== 'random' && Object.hasOwn(CONCRETE_MODES, requestedStyle))
            return requestedStyle;

        const choices = CONCRETE_STYLE_KEYS.filter(s => s !== this._lastRandomStyle);
        const picked = choices[Math.floor(Math.random() * choices.length)] ?? 'grow';
        this._lastRandomStyle = picked;
        return picked;
    }

    cancel() {
        this._generation++;

        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        if (this._timeline) {
            this._timeline.stop();
            this._timeline = null;
        }

        if (this._fadeTimeline) {
            this._fadeTimeline.stop();
            this._fadeTimeline = null;
        }

        if (this._cleanupTimeoutId) {
            GLib.Source.remove(this._cleanupTimeoutId);
            this._cleanupTimeoutId = 0;
        }

        if (this._bgGroup && this._bgChildAddedId) {
            try {
                this._bgGroup.disconnect(this._bgChildAddedId);
            } catch (_) {
                // Background group may already be disposed during shell shutdown
            }
            this._bgChildAddedId = 0;
        }
        this._bgGroup = null;
        this._raisingOverlays = false;

        for (const actor of this._overlays) {
            try {
                actor.clearPipeline?.();
                if (actor.get_parent())
                    actor.get_parent().remove_child(actor);
                actor.destroy();
            } catch (_) {
                // Actor may already have been destroyed by layout teardown
            }
        }
        this._overlays = [];
    }

    async animateToWallpaper(filePath, options, onCommitWallpaper) {
        this.cancel();
        const generation = this._generation;

        const styleKey = this._pickStyle(options.style ?? 'grow');
        const mode = CONCRETE_MODES[styleKey];
        const durationMs = Math.max(250, Math.min(2500, options.duration ?? 850));
        const feather = Math.max(0.005, Math.min(0.2, options.feather ?? 0.04));

        const monitors = Main.layoutManager.monitors;
        if (!monitors || monitors.length === 0) {
            onCommitWallpaper(filePath);
            return styleKey;
        }

        // Scale decode target to largest monitor (capped for fast GPU upload)
        const scaleFactor = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
        let maxW = 1920;
        let maxH = 1080;
        for (const mon of monitors) {
            maxW = Math.max(maxW, Math.round(mon.width * scaleFactor));
            maxH = Math.max(maxH, Math.round(mon.height * scaleFactor));
        }
        maxW = Math.min(maxW, 3840);
        maxH = Math.min(maxH, 2160);

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;

        let pixbuf;
        try {
            pixbuf = await loadPixbufAsync(filePath, maxW, maxH, cancellable);
        } catch (err) {
            if (generation === this._generation) {
                if (!err.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                    log(`[HyperWall] Transition decode failed, applying directly: ${err}`);
                    onCommitWallpaper(filePath);
                }
            }
            return styleKey;
        }

        if (generation !== this._generation)
            return styleKey;

        this._cancellable = null;

        let imageData;
        try {
            imageData = createImageContent(pixbuf);
        } catch (err) {
            log(`[HyperWall] Texture upload failed, applying directly: ${err}`);
            onCommitWallpaper(filePath);
            return styleKey;
        }

        const coglContext = global.stage.context.get_backend().get_cogl_context();
        const coglTexture = imageData.imageContent.get_texture();
        if (!coglTexture) {
            onCommitWallpaper(filePath);
            return styleKey;
        }

        const backgroundGroup = Main.layoutManager._backgroundGroup;
        if (!backgroundGroup) {
            onCommitWallpaper(filePath);
            return styleKey;
        }

        // Random pleasant angle for wipe/wave (biased downward-diagonal from top bar)
        const angleChoices = [
            Math.PI * 0.16,
            Math.PI * 0.35,
            Math.PI * 0.5,
            Math.PI * 0.65,
            Math.PI * 0.84,
        ];
        const angle = styleKey === 'wipe' || styleKey === 'wave'
            ? angleChoices[Math.floor(Math.random() * angleChoices.length)]
            : Math.PI * 0.25;

        const stageOriginX = options.originX ?? (monitors[0].x + monitors[0].width * 0.85);
        const stageOriginY = options.originY ?? monitors[0].y;

        const overlays = [];
        try {
            const snippet = getFragmentSnippet();
            for (const mon of monitors) {
                const pipeline = Cogl.Pipeline.new(coglContext);
                pipeline.set_layer_texture(0, coglTexture);
                pipeline.set_layer_filters(
                    0,
                    Cogl.PipelineFilter.LINEAR,
                    Cogl.PipelineFilter.LINEAR
                );
                pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
                pipeline.set_blend('RGBA = ADD(SRC_COLOR, DST_COLOR * (1 - SRC_COLOR[A]))');
                pipeline.add_snippet(snippet);

                const normX = Math.max(0.0, Math.min(1.0, (stageOriginX - mon.x) / Math.max(mon.width, 1)));
                const normY = Math.max(0.0, Math.min(1.0, (stageOriginY - mon.y) / Math.max(mon.height, 1)));

                const actor = new HyperWallOverlayActor(
                    pipeline,
                    mon.width,
                    mon.height,
                    imageData.width,
                    imageData.height,
                    mode,
                    normX,
                    normY,
                    angle,
                    feather
                );
                actor.set_position(mon.x, mon.y);
                backgroundGroup.add_child(actor);
                overlays.push(actor);
            }
        } catch (err) {
            log(`[HyperWall] Shader overlay setup failed, applying directly: ${err}`);
            for (const a of overlays) {
                if (a.get_parent())
                    a.get_parent().remove_child(a);
                a.destroy();
            }
            onCommitWallpaper(filePath);
            return styleKey;
        }

        this._overlays = overlays;
        this._bgGroup = backgroundGroup;

        const positionOverlayAboveBgActors = () => {
            if (this._raisingOverlays)
                return;
            this._raisingOverlays = true;
            try {
                // Find the topmost Meta.BackgroundActor so we hide GNOME's swap/fade
                // WITHOUT covering desktop icons/widgets (e.g. macos-desktop, background-logo)
                let topmostBgActor = null;
                for (const child of backgroundGroup.get_children()) {
                    if (child instanceof Meta.BackgroundActor)
                        topmostBgActor = child;
                }
                for (const overlay of this._overlays) {
                    if (overlay.get_parent() !== backgroundGroup)
                        continue;
                    if (topmostBgActor)
                        backgroundGroup.set_child_above_sibling(overlay, topmostBgActor);
                    else
                        backgroundGroup.set_child_below_sibling(overlay, null);
                }
            } catch (_) {
                // Ignore if actor teardown is in progress
            } finally {
                this._raisingOverlays = false;
            }
        };

        // Ensure initial stacking is strictly above Meta.BackgroundActor and below widgets/icons
        positionOverlayAboveBgActors();

        // Keep our opaque overlays strictly above newly swapped Meta.BackgroundActors
        this._bgChildAddedId = backgroundGroup.connect('child-added', (_grp, child) => {
            if (child instanceof Meta.BackgroundActor)
                positionOverlayAboveBgActors();
        });

        const timeline = new Clutter.Timeline({
            duration: durationMs,
            actor: overlays[0],
        });
        this._timeline = timeline;

        const useSineEase = styleKey === 'fade' || styleKey === 'wave';

        timeline.connect('new-frame', () => {
            if (generation !== this._generation)
                return;
            const raw = timeline.get_progress();
            const eased = useSineEase ? easeInOutSine(raw) : easeOutCubic(raw);
            for (const actor of this._overlays)
                actor.setProgress(eased);
        });

        timeline.connect('completed', () => {
            if (generation !== this._generation)
                return;
            for (const actor of this._overlays)
                actor.setProgress(1.0);
            this._timeline = null;

            // Snapshot current native background actors before committing the new URI
            const bgManagers = Main.layoutManager._bgManagers || [];
            const prevActors = bgManagers.map(mgr => mgr?.backgroundActor || null);
            const commitStartMs = GLib.get_monotonic_time() / 1000;

            // Commit the real GNOME wallpaper behind our opaque overlay
            onCommitWallpaper(filePath);

            const startOverlayFadeOut = () => {
                if (generation !== this._generation)
                    return;
                if (this._overlays.length === 0) {
                    this.cancel();
                    return;
                }

                const fadeTimeline = new Clutter.Timeline({
                    duration: 180,
                    actor: this._overlays[0],
                });
                this._fadeTimeline = fadeTimeline;

                fadeTimeline.connect('new-frame', () => {
                    if (generation !== this._generation)
                        return;
                    const factor = 1.0 - easeInOutSine(fadeTimeline.get_progress());
                    for (const actor of this._overlays)
                        actor.setOpacityFactor(factor);
                });

                fadeTimeline.connect('completed', () => {
                    if (generation === this._generation)
                        this.cancel();
                });

                fadeTimeline.start();
            };

            // Wait until GNOME's background manager finishes decoding, swapping, and fading
            const checkReady = () => {
                if (generation !== this._generation)
                    return GLib.SOURCE_REMOVE;

                const elapsed = (GLib.get_monotonic_time() / 1000) - commitStartMs;

                let allReady = false;
                if (bgManagers.length > 0) {
                    allReady = bgManagers.every((mgr, idx) => {
                        const actor = mgr?.backgroundActor;
                        if (!actor)
                            return false;
                        const swapped = actor !== prevActors[idx] || elapsed >= 1800;
                        const noPendingSwap = !mgr._newBackgroundActor;
                        const fullyOpaque = actor.opacity === 255;
                        const bgContent = actor.content?.background;
                        const isLoaded = bgContent?.is_loaded !== false;
                        return swapped && noPendingSwap && fullyOpaque && isLoaded;
                    });
                } else {
                    allReady = elapsed >= 1400;
                }

                if ((allReady && elapsed >= 160) || elapsed >= 4000) {
                    this._cleanupTimeoutId = 0;
                    // One short settle beat so the native texture is painted before crossfading out
                    this._cleanupTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                        this._cleanupTimeoutId = 0;
                        startOverlayFadeOut();
                        return GLib.SOURCE_REMOVE;
                    });
                    return GLib.SOURCE_REMOVE;
                }

                return GLib.SOURCE_CONTINUE;
            };

            this._cleanupTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, checkReady);
        });

        timeline.start();
        return styleKey;
    }

    destroy() {
        this.cancel();
    }
}
