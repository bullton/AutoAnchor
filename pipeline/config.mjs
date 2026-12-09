import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { privatePaths } from "./private.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, "..");

const episodeDir = process.env.OD_EPISODE_DIR
  ? path.resolve(ROOT, process.env.OD_EPISODE_DIR)
  : "";

const outputRoot = process.env.OD_OUTPUT_DIR
  ? path.resolve(ROOT, process.env.OD_OUTPUT_DIR)
  : episodeDir
    ? path.join(episodeDir, "artifacts")
    : path.join(ROOT, "output");

const local = privatePaths();

export const paths = {
  root: ROOT,
  input: path.join(ROOT, "input"),
  output: outputRoot,
  episodeDir,
  remotion: path.join(ROOT, "remotion"),
  python: local.python,
  voiceRef: local.voiceRef,
  models: local.modelsRoot,
  vendor: local.vendorRoot,
  ffmpeg: local.ffmpeg,
  ffprobe: local.ffprobe,
};

export const video = {
  width: 1080,
  height: 1920,
  fps: 30,
};

export const ASPECT_PRESETS = {
  "9:16": { id: "9:16", label: "9:16 竖屏", width: 1080, height: 1920, orientation: "portrait" },
  "3:4": { id: "3:4", label: "3:4 竖屏", width: 1080, height: 1440, orientation: "portrait" },
  "16:9": { id: "16:9", label: "16:9 横屏", width: 1920, height: 1080, orientation: "landscape" },
  "4:3": { id: "4:3", label: "4:3 横屏", width: 1440, height: 1080, orientation: "landscape" },
  "1:1": { id: "1:1", label: "1:1 方形", width: 1080, height: 1080, orientation: "square" },
};

export const ASPECT_RATIOS = Object.keys(ASPECT_PRESETS);
export const PHOTO_ORIENTATIONS = ["match", "portrait", "landscape", "any"];

export function aspectTag(aspectRatio = "9:16") {
  const clean = String(aspectRatio || "9:16").trim().replaceAll(":", "x").replace(/[^a-zA-Z0-9_-]/g, "");
  return clean || "9x16";
}

export function masterArtifactPaths(outDir = paths.output, tag = "") {
  const base = path.resolve(outDir || paths.output);
  const cleanTag = String(tag || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleanTag) {
    return {
      props: path.join(base, "props.json"),
      subtitlesAss: path.join(base, "subtitles.ass"),
      subtitlesSrt: path.join(base, "subtitles.srt"),
      silentVideo: path.join(base, "slides.mp4"),
      finalVideo: path.join(base, "final.mp4"),
      qaReport: path.join(base, "qa-report.json"),
      qaContactSheet: path.join(base, "qa-contact-sheet.jpg"),
      qaSceneSheet: path.join(base, "qa-scene-sheet.jpg"),
      coverFrame0: path.join(base, "cover-frame0.jpg"),
    };
  }
  return {
    props: path.join(base, `props.${cleanTag}.json`),
    subtitlesAss: path.join(base, `subtitles.${cleanTag}.ass`),
    subtitlesSrt: path.join(base, `subtitles.${cleanTag}.srt`),
    silentVideo: path.join(base, `slides.${cleanTag}.mp4`),
    finalVideo: path.join(base, `video_${cleanTag}.mp4`),
    qaReport: path.join(base, `qa-report.${cleanTag}.json`),
    qaContactSheet: path.join(base, `qa-contact-sheet.${cleanTag}.jpg`),
    qaSceneSheet: path.join(base, `qa-scene-sheet.${cleanTag}.jpg`),
    coverFrame0: path.join(base, `cover-frame0.${cleanTag}.jpg`),
  };
}

export function resolveVideoSpec(aspectRatio = "9:16") {
  const key = Object.prototype.hasOwnProperty.call(ASPECT_PRESETS, String(aspectRatio || ""))
    ? String(aspectRatio)
    : "9:16";
  const preset = ASPECT_PRESETS[key];
  return {
    aspectRatio: preset.id,
    width: preset.width,
    height: preset.height,
    fps: video.fps,
    orientation: preset.orientation,
  };
}

export function resolvePhotoOrientation(photoOrientation = "match", aspectRatio = "9:16") {
  const raw = String(photoOrientation || "match");
  const mode = PHOTO_ORIENTATIONS.includes(raw) ? raw : "match";
  if (mode === "portrait" || mode === "landscape" || mode === "any") return mode;
  const spec = resolveVideoSpec(aspectRatio);
  if (spec.orientation === "portrait") return "portrait";
  if (spec.orientation === "landscape") return "landscape";
  return "any";
}

export function readVideoSpec() {
  const scopedUi = paths.episodeDir || process.env.OD_OUTPUT_DIR ? path.join(paths.output, "ui.json") : "";
  const uiFile = scopedUi && fs.existsSync(scopedUi) ? scopedUi : path.join(ROOT, "pipeline", "ui.json");
  let ui = {};
  if (fs.existsSync(uiFile)) {
    try {
      ui = JSON.parse(fs.readFileSync(uiFile, "utf8").replace(/^\uFEFF/, ""));
    } catch {}
  }
  const spec = resolveVideoSpec(ui?.aspectRatio);
  const photoOrientation = PHOTO_ORIENTATIONS.includes(String(ui?.photoOrientation || ""))
    ? String(ui.photoOrientation)
    : "match";
  return {
    ...spec,
    photoOrientation,
    effectiveOrientation: resolvePhotoOrientation(photoOrientation, spec.aspectRatio),
    avoidTextPhotos: ui?.avoidTextPhotos !== false,
  };
}

const AVATAR_MODES = new Set(["none", "image", "video"]);
const AVATAR_SHAPES = new Set(["rounded", "circle", "ellipse", "square", "diamond", "hexagon"]);
const AVATAR_FITS = new Set(["contain", "cover"]);
const AVATAR_MOTIONS = new Set(["none", "float", "breathe"]);
const SUBTITLE_PLACEMENTS = new Set(["auto", "top", "middle", "bottom"]);
const SUBTITLE_ALIGNS = new Set(["left", "center", "right"]);

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export const shapeRatio = (shape, naturalAspect = 0.75) => {
  if (shape === "ellipse") return 1 / 1.22;
  if (shape === "hexagon") return 1 / 0.92;
  if (shape === "rounded") return clamp(naturalAspect, 0.2, 3, 0.75);
  return 1;
};

/** 兼容旧版（layout: full / avatar-bottom + avatarHeight）并归一化新布局配置 */
export function normalizeLayout(raw = {}) {
  const legacyBottom = raw.layout === "avatar-bottom";
  const mode = AVATAR_MODES.has(raw.mode)
    ? raw.mode
    : legacyBottom && raw.avatarVideo
      ? "video"
      : "none";
  const a = raw.avatar && typeof raw.avatar === "object" ? raw.avatar : {};
  const m = raw.masthead && typeof raw.masthead === "object" ? raw.masthead : {};
  const t = raw.titleBar && typeof raw.titleBar === "object" ? raw.titleBar : {};
  const b = raw.body && typeof raw.body === "object" ? raw.body : {};
  const s = raw.subtitle && typeof raw.subtitle === "object" ? raw.subtitle : {};
  const width = clamp(a.width, 0.1, 1, legacyBottom ? 0.62 : 0.34);
  const height = clamp(a.aspect, 0.2, 3, 0.75); // width / height
  return {
    mode,
    avatar: {
      src: typeof a.src === "string" ? a.src : (typeof raw.avatarVideo === "string" ? raw.avatarVideo : ""),
      width: Math.round(width * 1000) / 1000,
      x: clamp(a.x, 0, 1, 0.5),
      y: clamp(a.y, 0, 1, legacyBottom ? 0.8 : 0.76),
      aspect: Math.round(height * 1000) / 1000,
      shape: AVATAR_SHAPES.has(a.shape) ? a.shape : "rounded",
      fit: AVATAR_FITS.has(a.fit) ? a.fit : "contain",
      frame: a.frame !== false,
      motion: AVATAR_MOTIONS.has(a.motion) ? a.motion : "float",
      borderWidth: Math.round(clamp(a.borderWidth, 0, 32, 4)),
      borderColor: /^#[0-9a-fA-F]{6}$/.test(a.borderColor) ? a.borderColor : "#e8a33d",
    },
    avoid: raw.avoid !== false,
    gap: clamp(raw.gap, 0, 160, 24),
    masthead: {
      scale: Math.round(clamp(m.scale, 0.5, 1.8, 1) * 100) / 100,
      offsetX: Math.round(clamp(m.offsetX, -320, 320, 0)),
      offsetY: Math.round(clamp(m.offsetY, -120, 480, 0)),
    },
    titleBar: {
      scale: Math.round(clamp(t.scale, 0.5, 1.8, 1) * 100) / 100,
      offsetX: Math.round(clamp(t.offsetX, -320, 320, 0)),
      offsetY: Math.round(clamp(t.offsetY, -280, 360, 0)),
    },
    body: {
      scale: Math.round(clamp(b.scale, 0.5, 2, 1) * 100) / 100,
      offsetX: Math.round(clamp(b.offsetX, -540, 540, 0)),
      offsetY: Math.round(clamp(b.offsetY, -960, 960, 0)),
      width: Math.round(clamp(b.width, 40, 120, 100)),
    },
    subtitle: {
      placement: SUBTITLE_PLACEMENTS.has(s.placement) ? s.placement : "auto",
      align: SUBTITLE_ALIGNS.has(s.align) ? s.align : "center",
      offsetX: Math.round(clamp(s.offsetX, -300, 300, 0)),
      offsetY: Math.round(clamp(s.offsetY, -360, 360, 0)),
      fontSize: Math.round(clamp(s.fontSize, 34, 80, 54)),
      font: typeof s.font === "string" ? s.font.replace(/[,\r\n]/g, "").trim().slice(0, 80) : "",
    },
  };
}

export function readLayout() {
  const scopedFile = paths.episodeDir || process.env.OD_OUTPUT_DIR ? path.join(paths.output, "layout.json") : "";
  const file = scopedFile && fs.existsSync(scopedFile) ? scopedFile : path.join(ROOT, "pipeline", "layout.json");
  let raw = {};
  if (fs.existsSync(file)) {
    raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  }
  return normalizeLayout(raw);
}

/** 头像在成片中的像素占位（左上角 + 宽高） */
export function avatarRect(layout, canvasW = video.width, canvasH = video.height) {
  const width = Math.min(canvasW, Math.max(120, layout.avatar.width * canvasW));
  const height = width / shapeRatio(layout.avatar.shape, layout.avatar.aspect);
  const cx = Math.min(canvasW, Math.max(0, layout.avatar.x * canvasW));
  const cy = Math.min(canvasH, Math.max(0, layout.avatar.y * canvasH));
  return {
    x: Math.round(cx - width / 2),
    y: Math.round(cy - height / 2),
    width: Math.round(width),
    height: Math.round(height),
  };
}

const episodeScript = paths.episodeDir ? path.join(paths.episodeDir, "script.txt") : "";

export const files = {
  script: episodeScript && fs.existsSync(episodeScript) ? episodeScript : path.join(paths.input, "script.txt"),
  slides: path.join(paths.output, "slides.json"),
  slidesTimed: path.join(paths.output, "props.json"),
  ttsDir: path.join(paths.output, "tts"),
  voice: path.join(paths.output, "voice.wav"),
  timeline: path.join(paths.output, "timeline.json"),
  subtitlesAss: path.join(paths.output, "subtitles.ass"),
  subtitlesSrt: path.join(paths.output, "subtitles.srt"),
  silentVideo: path.join(paths.output, "slides.mp4"),
  finalVideo: path.join(paths.output, "final.mp4"),
  qaReport: path.join(paths.output, "qa-report.json"),
  qaContactSheet: path.join(paths.output, "qa-contact-sheet.jpg"),
};
