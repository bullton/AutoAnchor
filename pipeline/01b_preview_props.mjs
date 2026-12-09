import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { files, paths, readLayout, readVideoSpec } from "./config.mjs";
import { readMotion, resolveMotionForScene } from "./motion.mjs";
import { fetchMissingPhotos } from "./photos.mjs";
import { resolvePropsStyle } from "./style-packs.mjs";
import {
  PHOTO_EXTS,
  alignEmphasisCues,
  photoAspectOf,
  resolveAvatar,
  resolvePhoto,
  resolveSeriesTitle,
} from "./props-shared.mjs";

const slidesFile = files.slides;
if (!fs.existsSync(slidesFile)) {
  console.error(`缺少 ${slidesFile}，请先生成分镜`);
  process.exit(1);
}

const payload = JSON.parse(fs.readFileSync(slidesFile, "utf8"));
const scopedUiFile = paths.episodeDir || process.env.OD_OUTPUT_DIR ? path.join(paths.output, "ui.json") : "";
const uiFile = scopedUiFile && fs.existsSync(scopedUiFile) ? scopedUiFile : path.join(paths.root, "pipeline", "ui.json");
const ui = fs.existsSync(uiFile) ? JSON.parse(fs.readFileSync(uiFile, "utf8")) : {};
const spec = readVideoSpec();
const fps = Number(spec.fps) || 30;
const gap = Number(ui.gap ?? 0.26) || 0;
const styleId = ui.styleId || "amber";
const motionMode = ui.motion || "standard";

const scriptHash =
  payload?.meta?.scriptHash ||
  (() => {
    const speech = (Array.isArray(payload?.slides) ? payload.slides : []).map((slide) => String(slide?.speech || "")).join("");
    if (!speech.trim()) return "";
    return crypto.createHash("sha1").update(speech.replace(/\s+/g, "")).digest("hex").slice(0, 16);
  })();
const motionConfig = readMotion({ episodeDir: paths.episodeDir, scriptHash });

const photoDir = path.join(paths.root, "assets", "photos");
const photoOut = path.join(paths.remotion, "public", "photos");
const photoCache = new Map();

const avatarDir = path.join(paths.root, "assets", "avatar");
const avatarOut = path.join(paths.remotion, "public", "avatar");

function previewLayout() {
  const layout = readLayout();
  if (layout.mode === "none") return layout;
  const found = resolveAvatar(layout.avatar.src, {
    root: paths.root,
    avatarDir,
    outputDir: paths.output,
  });
  if (!found) return { ...layout, mode: "none" };
  fs.mkdirSync(avatarOut, { recursive: true });
  const name = path.basename(found);
  fs.copyFileSync(found, path.join(avatarOut, name));
  return { ...layout, avatar: { ...layout.avatar, src: `avatar/${name}` } };
}

const layout = previewLayout();
const rawSlides = Array.isArray(payload.slides) ? payload.slides : [];
const rawScenes = Array.isArray(payload.scenes) ? payload.scenes : [];
if (!rawSlides.length || !rawScenes.length) {
  console.error("分镜内容为空，无法预生成画面");
  process.exit(1);
}

const fetchRequests = [];
for (const scene of rawScenes) {
  if (scene.localPhotoPath) continue;
  const key = scene.photoKey;
  if (!key || key === "topic") continue;
  if (fetchRequests.some((item) => item.key === key)) continue;
  const exists = PHOTO_EXTS.some((ext) => fs.existsSync(path.join(photoDir, `${key}${ext}`)));
  if (!exists) fetchRequests.push({ key, query: scene.photoQuery, wikiTitle: scene.wikiTitle });
}
if (fetchRequests.length && process.env.OD_SKIP_PHOTO_FETCH !== "1") {
  console.log(`[01b] 预览补图：${fetchRequests.length} 张（${fetchRequests.map((item) => item.key).join(", ")}）`);
  try {
    const result = await fetchMissingPhotos(
      paths.root,
      fetchRequests,
      (line) => console.log(String(line).replace(/^\[03\]/, "[01b]")),
      { orientation: spec.effectiveOrientation, avoidText: spec.avoidTextPhotos },
    );
    if (result.failed.length) console.warn(`[01b] 补图失败 ${result.failed.length} 张：${result.failed.join(", ")}`);
  } catch (err) {
    console.warn(`[01b] 补图异常：${err?.message || err}`);
  }
}

let cursor = 0;
const timed = rawSlides.map((slide, index) => {
  const text = String(slide.speech || slide.title || "").replace(/\s/g, "");
  const duration = Math.max(1, text.length / 4.7) + (index < rawSlides.length - 1 ? gap : 0);
  const start = cursor;
  const end = cursor + duration;
  cursor = end;
  return {
    ...slide,
    audioStart: Number(start.toFixed(3)),
    audioEnd: Number(end.toFixed(3)),
    durationInFrames: Math.max(1, Math.round(end * fps) - Math.round(start * fps)),
  };
});

const timedById = new Map(timed.map((slide) => [slide.id, slide]));
let prevFrame = 0;
const scenes = rawScenes.map((scene, sceneIndex) => {
  const items = (scene.lineIds || []).map((id) => timedById.get(id)).filter(Boolean);
  const start = items[0]?.audioStart ?? prevFrame / fps;
  const end = items[items.length - 1]?.audioEnd ?? start;
  const frame = Math.round(end * fps);
  const durationInFrames = Math.max(1, frame - prevFrame);
  prevFrame = frame;
  const photo = resolvePhoto(scene.photoKey, { photoDir, photoOut, root: paths.root, localPath: scene.localPhotoPath });
  const cues = items.map((item) => ({
    id: item.id,
    text: item.speech,
    at: Number((item.audioStart - start).toFixed(3)),
    end: Number((item.audioEnd - start).toFixed(3)),
  }));
  const emphasisCues = alignEmphasisCues(scene, cues, end - start);
  return {
    ...scene,
    motion: resolveMotionForScene(motionConfig, sceneIndex, scene.id),
    photo,
    photoAspect: photoAspectOf(photo, { photoOut, ffprobeBin: paths.ffprobe, cache: photoCache }),
    photoFocus: scene.layout === "hero" ? "center 42%" : "center 38%",
    audioStart: Number(start.toFixed(3)),
    audioEnd: Number(end.toFixed(3)),
    durationInFrames,
    emphasis: emphasisCues.map((entry) => entry.text),
    emphasisCues,
    cues,
  };
});

const props = {
  meta: {
    ...(payload.meta || {}),
    width: spec.width,
    height: spec.height,
    fps,
    aspectRatio: spec.aspectRatio,
    photoOrientation: spec.photoOrientation,
    seriesTitle: resolveSeriesTitle(payload.meta, rawScenes),
    totalSeconds: Number(cursor.toFixed(3)),
    provider: "preview",
    credits: [],
    scriptHash,
    previewStoryboard: true,
    estimatedTiming: true,
  },
  layout,
  style: resolvePropsStyle(styleId, {
    motion: motionMode,
    mastheadMode: ["first", "pin-title", "pin-all"].includes(ui.mastheadMode) ? ui.mastheadMode : "first",
    aspectRatio: spec.aspectRatio,
    photoOrientation: spec.photoOrientation,
  }),
  slides: timed,
  scenes,
};

fs.mkdirSync(path.dirname(files.slidesTimed), { recursive: true });
fs.writeFileSync(files.slidesTimed, JSON.stringify(props, null, 2), "utf8");
console.log(
  `[01b] 分镜预生成：${scenes.length} 幕 / ${timed.length} 句 / 约 ${cursor.toFixed(1)}s -> ${files.slidesTimed}`,
);
