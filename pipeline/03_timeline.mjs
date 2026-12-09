import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  files,
  masterArtifactPaths,
  normalizeLayout,
  paths,
  readLayout,
  readVideoSpec,
  resolvePhotoOrientation,
  resolveVideoSpec,
  shapeRatio,
} from "./config.mjs";
import { fetchMissingPhotos } from "./photos.mjs";
import { readMotion, resolveMotionForScene } from "./motion.mjs";
import { resolveSubtitleFont } from "./fonts.mjs";
import { refineCaptionCuesWithWords, runAsrAlignment } from "./asr.mjs";
import { resolvePropsStyle } from "./style-packs.mjs";
import { resolveSafeZone } from "./safe-zones.mjs";
import {
  alignEmphasisCues,
  photoAspectOf,
  resolveAvatar,
  resolvePhoto,
  resolveSeriesTitle,
} from "./props-shared.mjs";

const slidesPayload = JSON.parse(fs.readFileSync(files.slides, "utf8"));
const timeline = JSON.parse(fs.readFileSync(files.timeline, "utf8"));

const normalizeText = (text) => String(text || "").replace(/^\uFEFF/, "").replace(/\s+/g, "");
const hashText = (text) => crypto.createHash("sha1").update(normalizeText(text)).digest("hex").slice(0, 16);

const episodeScript = paths.episodeDir ? path.join(paths.episodeDir, "script.txt") : "";
const jobScript = process.env.OD_OUTPUT_DIR ? path.join(paths.output, "script.txt") : "";
const scriptFile =
  episodeScript && fs.existsSync(episodeScript)
    ? episodeScript
    : jobScript && fs.existsSync(jobScript)
      ? jobScript
      : files.script;
const currentHash = fs.existsSync(scriptFile) ? hashText(fs.readFileSync(scriptFile, "utf8")) : "";
const slidesHash = String(slidesPayload?.meta?.scriptHash || "");
const slidesCorpusHash = hashText(
  (Array.isArray(slidesPayload.slides) ? slidesPayload.slides : []).map((slide) => slide.speech || "").join(""),
);
const scriptHash = slidesHash || slidesCorpusHash || currentHash;

if (!scriptHash) {
  console.error("[03] 无法确定分镜对应的文案哈希，请先重新生成分镜。");
  process.exit(1);
}
if (slidesHash && currentHash && slidesHash !== currentHash) {
  console.error(
    `[03] 分镜与文案不一致：slides.json=${slidesHash}，当前文案=${currentHash}。请先重新生成分镜，拒绝写入旧分镜。`,
  );
  process.exit(1);
}

function cliArg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

const byId = new Map(timeline.items.map((item) => [item.id, item]));
const baseSpec = readVideoSpec();
const aspectOverride = cliArg("aspect", "");
const tagArg = cliArg("tag", "");
const safeZoneArg = cliArg("safe-zone", "");
const spec = aspectOverride
  ? {
      ...baseSpec,
      ...resolveVideoSpec(aspectOverride),
      effectiveOrientation: resolvePhotoOrientation(baseSpec.photoOrientation, aspectOverride),
    }
  : baseSpec;
const outArtifacts = masterArtifactPaths(paths.output, tagArg);

let prevFrame = 0;
const timed = slidesPayload.slides.map((slide) => {
  const item = byId.get(slide.id);
  if (!item) throw new Error(`时间轴缺少分镜 ${slide.id}`);
  const frame = Math.round(item.end * spec.fps);
  const durationInFrames = Math.max(1, frame - prevFrame);
  prevFrame = frame;
  return { ...slide, audioStart: item.start, audioEnd: item.end, durationInFrames };
});

const scopedUiFile = paths.episodeDir || process.env.OD_OUTPUT_DIR ? path.join(paths.output, "ui.json") : "";
const uiFile = scopedUiFile && fs.existsSync(scopedUiFile) ? scopedUiFile : path.join(paths.root, "pipeline", "ui.json");
const ui = fs.existsSync(uiFile) ? JSON.parse(fs.readFileSync(uiFile, "utf8")) : {};

// ---------- 幕级时间轴（语音驱动） ----------

const photoDir = path.join(paths.root, "assets", "photos");
const photoOut = path.join(paths.remotion, "public", "photos");

function readPhotoManifest() {
  const file = path.join(photoDir, "manifest.json");
  if (!fs.existsSync(file)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

let photoManifest = readPhotoManifest();
const usedCredits = [];
const missingPhotos = new Set();

// ---------- AI 指定了检索词但本地没有图时，自动补齐 ----------
const fetchRequests = [];
for (const scene of slidesPayload.scenes || []) {
  if (scene.localPhotoPath) continue;
  const key = scene.photoKey;
  if (!key || key === "topic") continue;
  if (fetchRequests.some((item) => item.key === key)) continue;
  if (scene.photoQuery || scene.wikiTitle) fetchRequests.push({ key, query: scene.photoQuery, wikiTitle: scene.wikiTitle });
}
if (fetchRequests.length && process.env.OD_SKIP_PHOTO_FETCH !== "1") {
  console.log(`[03] 配图检查：${fetchRequests.length} 个主题 ${fetchRequests.map((i) => i.key).join(", ")}`);
  try {
    const result = await fetchMissingPhotos(paths.root, fetchRequests, (line) => console.log(line), {
      orientation: spec.effectiveOrientation,
      avoidText: spec.avoidTextPhotos,
    });
    if (result.fetched.length) console.log(`[03] 新抓取 ${result.fetched.length} 张：${result.fetched.join(", ")}`);
    if (result.failed.length) console.log(`[03] 抓取失败 ${result.failed.length} 张：${result.failed.join(", ")}`);
  } catch (err) {
    console.warn(`[03] 自动补图异常：${err?.message || err}`);
  }
  // 补图会写入新的版权信息，这里重新读取，避免新图在片尾署名里缺失
  photoManifest = readPhotoManifest();
}

const photoAspectCache = new Map();

let sceneCursor = 0;

// TTS 的分句可能比文案多（逗号/分号也会断句），把没被任何幕认领的句子并到最后一幕，避免成片被截短
const plannedIds = new Set((slidesPayload.scenes || []).flatMap((scene) => scene.lineIds));
const orphanIds = timeline.items.map((item) => item.id).filter((id) => !plannedIds.has(id));
if (orphanIds.length && slidesPayload.scenes?.length) {
  const last = slidesPayload.scenes[slidesPayload.scenes.length - 1];
  last.lineIds = [...last.lineIds, ...orphanIds];
  console.log(`[03] ${orphanIds.length} 句未被分镜认领，并入 ${last.id}：${orphanIds.join(", ")}`);
}

const scenesPlan = slidesPayload.scenes || [];

// 幕太短（气口、引导句）会一闪而过，直接并进相邻幕
const timelineById = new Map(timeline.items.map((item) => [item.id, item]));
const spanOf = (scene) => {
  const list = scene.lineIds.map((id) => timelineById.get(id)).filter(Boolean);
  return list.length ? list[list.length - 1].end - list[0].start : 0;
};
function mergeSceneEmphasis(drop, target, prepend) {
  const toItems = (sc) =>
    Array.isArray(sc?.emphasisCues) && sc.emphasisCues.length
      ? sc.emphasisCues
      : (Array.isArray(sc?.emphasis) ? sc.emphasis : []).map((text) => ({ text }));
  const merged = prepend ? [...toItems(drop), ...toItems(target)] : [...toItems(target), ...toItems(drop)];
  const seen = new Set();
  const out = [];
  for (const entry of merged) {
    const text = String(typeof entry === "string" ? entry : entry?.text || "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ text });
    if (out.length >= 6) break;
  }
  target.emphasis = out.map((e) => e.text);
  target.emphasisCues = out;
}

for (let i = scenesPlan.length - 1; i >= 0; i -= 1) {
  if (scenesPlan.length <= 1) break;
  if (spanOf(scenesPlan[i]) >= 0.8) continue;
  const drop = scenesPlan[i];
  const target = scenesPlan[i + 1] || scenesPlan[i - 1];
  const prepend = i + 1 < scenesPlan.length;
  target.lineIds = prepend ? [...drop.lineIds, ...target.lineIds] : [...target.lineIds, ...drop.lineIds];
  mergeSceneEmphasis(drop, target, prepend);
  console.log(`[03] ${drop.id} 仅 ${spanOf(drop).toFixed(2)}s，并入 ${target.id}`);
  scenesPlan.splice(i, 1);
}

scenesPlan.forEach((scene, i) => {
  scene.total = scenesPlan.length;
  scene.kicker = `${String(i + 1).padStart(2, "0")} / ${String(scenesPlan.length).padStart(2, "0")}`;
});

const motionConfig = readMotion({ episodeDir: paths.episodeDir, scriptHash });

// ---------- 可选 ASR 词级对齐（仅当 --asr / ui.asrAlign / OD_ASR_ALIGN=1 启用，或已有 output/asr.json 时） ----------
const asrOutFile = path.join(paths.output, "asr.json");
const wantAsr =
  process.argv.includes("--asr") ||
  ui.asrAlign === true ||
  process.env.OD_ASR_ALIGN === "1";
let asrWords = [];
let asrEngine = "";
if (wantAsr && fs.existsSync(files.voice)) {
  const asr = runAsrAlignment({
    audioFile: files.voice,
    outFile: asrOutFile,
    pythonBin: paths.python,
  });
  if (asr.ok && asr.words.length) {
    asrWords = asr.words;
    asrEngine = asr.engine || "asr";
    console.log(`[03] ASR 词级对齐（${asrEngine}）：${asrWords.length} 词`);
  } else if (asr.reason) {
    console.log(`[03] ASR 对齐跳过：${asr.reason}`);
  }
} else if (fs.existsSync(asrOutFile)) {
  try {
    const cached = JSON.parse(fs.readFileSync(asrOutFile, "utf8"));
    if (cached?.ok && Array.isArray(cached.words) && cached.words.length) {
      asrWords = cached.words;
      asrEngine = String(cached.engine || "asr");
    }
  } catch {}
}

const scenes = scenesPlan.map((scene, sceneIndex) => {
  const items = scene.lineIds.map((id) => {
    const item = byId.get(id);
    if (!item) throw new Error(`时间轴缺少句子 ${id}`);
    return item;
  });

  const start = items[0].start;
  const end = items[items.length - 1].end;
  const frame = Math.round(end * spec.fps);
  const durationInFrames = Math.max(1, frame - sceneCursor);
  sceneCursor = frame;

  const cues = items.map((item) => ({
    id: item.id,
    text: item.speech,
    at: Number((item.start - start).toFixed(3)),
    end: Number((item.end - start).toFixed(3)),
  }));

  const photo = resolvePhoto(scene.photoKey, {
    photoDir,
    photoOut,
    root: paths.root,
    localPath: scene.localPhotoPath,
    manifest: photoManifest,
    onCredit: (credit) => usedCredits.push(credit),
    onMissing: (key) => missingPhotos.add(key),
  });
  const emphasisCues = alignEmphasisCues(scene, cues, end - start, {
    words: asrWords,
    sceneStart: start,
  });

  return {
    ...scene,
    motion: resolveMotionForScene(motionConfig, sceneIndex, scene.id),
    photo,
    photoAspect: photoAspectOf(photo, { photoOut, ffprobeBin: paths.ffprobe, cache: photoAspectCache }),
    photoFocus: scene.layout === "hero" ? "center 42%" : "center 38%",
    audioStart: start,
    audioEnd: end,
    durationInFrames,
    emphasis: emphasisCues.map((entry) => entry.text),
    emphasisCues,
    cues,
  };
});

for (let i = 0; i < scenes.length; i += 1) {
  if (scenes[i].photo) continue;
  let donor = null;
  for (let d = 1; d < scenes.length && !donor; d += 1) {
    for (const j of [i - d, i + d]) {
      if (scenes[j] && scenes[j].photo) {
        donor = scenes[j];
        break;
      }
    }
  }
  if (donor) {
    scenes[i].photo = donor.photo;
    scenes[i].photoAspect = donor.photoAspect;
    scenes[i].photoKey = donor.photoKey;
    console.log(`[03] ${scenes[i].id} 配图缺失，借用 ${donor.id} 的图（${donor.photoKey}）`);
  }
}

if (scenes.length && sceneCursor !== prevFrame) {
  console.warn(`[03] 幕总帧 ${sceneCursor} 与页总帧 ${prevFrame} 不一致，以幕为准`);
}

const sceneLayoutFile = path.join(paths.root, "pipeline", "scene-layouts.json");
if (fs.existsSync(sceneLayoutFile)) {
  try {
    const savedLayouts = JSON.parse(fs.readFileSync(sceneLayoutFile, "utf8").replace(/^\uFEFF/, ""));
    if (savedLayouts?.scriptHash === scriptHash && savedLayouts.layouts && typeof savedLayouts.layouts === "object") {
      let applied = 0;
      for (const scene of scenes) {
        const chapter = String(scene.chapter || "").trim();
        const key = chapter && chapter !== "未分章" ? `chapter:${chapter}` : `scene:${scene.id || ""}`;
        const layout = savedLayouts.layouts[key];
        scene.layoutStyle = layout || null;
        if (layout) applied += 1;
      }
      if (applied) console.log(`[03] 应用自定义画面布局：${applied} 幕`);
    }
  } catch (err) {
    console.warn(`[03] 读取画面布局失败：${err?.message || err}`);
  }
}

// ---------- 头像 / 数字人素材 ----------

const avatarDir = path.join(paths.root, "assets", "avatar");
const avatarOut = path.join(paths.remotion, "public", "avatar");

function readDigitalHuman() {
  const file = path.join(paths.output, "digital-human.json");
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const video = data?.video && fs.existsSync(data.video) ? data.video : path.join(paths.output, "avatar.mp4");
    if (!fs.existsSync(video)) return null;
    return { ...data, video };
  } catch {
    return null;
  }
}

function readLayoutOverride() {
  const file = path.join(paths.output, "layout-override.json");
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
  } catch {
    return null;
  }
}

const layoutOverride = readLayoutOverride();

function prepareLayout() {
  const base = readLayout();
  const layout = layoutOverride
    ? normalizeLayout({
        ...base,
        ...layoutOverride,
        avatar: { ...(base.avatar || {}), ...(layoutOverride.avatar || {}) },
        subtitle: { ...(base.subtitle || {}), ...(layoutOverride.subtitle || {}) },
        masthead: { ...(base.masthead || {}), ...(layoutOverride.masthead || {}) },
        titleBar: { ...(base.titleBar || {}), ...(layoutOverride.titleBar || {}) },
      })
    : base;
  const digital = readDigitalHuman();
  if (digital) layout.mode = "video";
  if (layout.mode === "none") {
    console.log("[03] 布局：纯文案");
    return layout;
  }
  const legacyFile = path.join(paths.output, "avatar.mp4");
  const avatarOpts = { root: paths.root, avatarDir, outputDir: paths.output };
  const found = layout.mode === "video"
    ? digital?.video || resolveAvatar(layout.avatar.src, avatarOpts) || (fs.existsSync(legacyFile) ? legacyFile : null)
    : resolveAvatar(layout.avatar.src, avatarOpts);
  if (!found) {
    console.log(`[03] 布局：${layout.mode === "video" ? "动画+数字人" : "动画+静态头像"} · 未找到素材，降级纯文案`);
    return { ...layout, mode: "none" };
  }
  fs.mkdirSync(avatarOut, { recursive: true });
  const name = path.basename(found);
  fs.copyFileSync(found, path.join(avatarOut, name));
  const label = digital
    ? "动画+AI数字人（口型同步）"
    : layout.mode === "video"
      ? "动画+参考视频循环小窗（未开启AI口型生成）"
      : "动画+静态头像";
  const aspect = Number(digital?.aspect) > 0 ? Number(digital.aspect) : layout.avatar.aspect;
  console.log(
    `[03] 布局：${label} · ${name} · 占比 ${Math.round(layout.avatar.width * 100)}% ` +
      `· 位置 (${Math.round(layout.avatar.x * 100)}, ${Math.round(layout.avatar.y * 100)}) ` +
      `· 避让${layout.avoid ? "开" : "关"}`,
  );
  return { ...layout, avatar: { ...layout.avatar, aspect, src: `avatar/${name}` } };
}

const layoutProps = prepareLayout();

function readChannelSafeZone() {
  if (!paths.episodeDir) return "";
  try {
    const ep = JSON.parse(fs.readFileSync(path.join(paths.episodeDir, "episode.json"), "utf8"));
    const chId = String(ep?.channelId || "").trim();
    if (!chId) return "";
    const chFile = path.join(paths.root, "channels", `${chId}.json`);
    if (!fs.existsSync(chFile)) return "";
    const ch = JSON.parse(fs.readFileSync(chFile, "utf8"));
    return String(ch?.safeZone || "");
  } catch {
    return "";
  }
}

const resolvedSafeZoneId = safeZoneArg || layoutOverride?.safeZone || ui.safeZone || readChannelSafeZone() || "tri-platform";
const safeZoneSpec = resolveSafeZone(resolvedSafeZoneId, spec.width, spec.height, spec.aspectRatio);

function subtitlePlacement() {
  const s = layoutProps.subtitle || {};
  const placement = ["auto", "top", "middle", "bottom"].includes(s.placement) ? s.placement : "auto";
  const align = ["left", "center", "right"].includes(s.align) ? s.align : "center";
  const offsetX = Math.round(Number(s.offsetX) || 0);
  const offsetY = Math.round(Number(s.offsetY) || 0);
  const scaleY = spec.height / 1920;
  const defaultFontSize =
    spec.width === 1080 && spec.height === 1920
      ? 54
      : Math.round(54 * Math.max(0.82, Math.min(1, spec.height / 1600)));
  const baseMarginV = spec.height === 1920 ? 240 : Math.round(240 * scaleY);
  const defaultMarginV =
    safeZoneSpec.id !== "none" ? Math.max(baseMarginV, safeZoneSpec.subtitleMinMarginV) : baseMarginV;
  const defaultMarginL = safeZoneSpec.id !== "none" ? Math.max(80, safeZoneSpec.insets.left) : 80;
  const defaultMarginR = safeZoneSpec.id !== "none" ? Math.max(80, safeZoneSpec.subtitleMarginR) : 80;
  const defaultMaxChars =
    spec.width === 1080 ? 15 : Math.round(15 * Math.min(1.5, Math.max(1, spec.width / 1080)));
  const fontSize = Math.round(Math.min(80, Math.max(34, Number(s.fontSize) || defaultFontSize)));
  const custom =
    placement !== "auto" || align !== "center" || offsetX !== 0 || offsetY !== 0 || fontSize !== defaultFontSize;
  const base = {
    alignment: 2,
    marginL: defaultMarginL,
    marginR: defaultMarginR,
    marginV: defaultMarginV,
    maxChars: defaultMaxChars,
    fontSize,
  };
  const anchors = {
    left: { top: 7, middle: 4, bottom: 1 },
    center: { top: 8, middle: 5, bottom: 2 },
    right: { top: 9, middle: 6, bottom: 3 },
  };
  const bandX = () =>
    align === "left"
      ? defaultMarginL + offsetX
      : align === "right"
        ? spec.width - defaultMarginR + offsetX
        : Math.round(spec.width / 2 + offsetX);
  const safePadY = Math.round(120 * scaleY);
  const safeY = (value) => Math.round(Math.min(spec.height - safePadY, Math.max(safePadY, value)));

  if (placement !== "auto") {
    const baseY =
      placement === "top"
        ? Math.round(300 * scaleY)
        : placement === "middle"
          ? spec.height / 2
          : spec.height - Math.round(270 * scaleY);
    return {
      alignment: anchors[align][placement],
      marginL: defaultMarginL,
      marginR: defaultMarginR,
      marginV: 0,
      maxChars: base.maxChars,
      fontSize,
      pos: { x: bandX(), y: safeY(baseY + offsetY) },
    };
  }

  if (layoutProps.mode === "none" || !layoutProps.avoid) {
    if (!custom) return base;
    return {
      ...base,
      alignment: anchors[align].bottom,
      pos: { x: bandX(), y: safeY(spec.height - base.marginV + offsetY) },
    };
  }

  const a = layoutProps.avatar;
  const gap = Math.max(0, Number(layoutProps.gap) || 0);
  const width = Math.min(spec.width, Math.max(120, a.width * spec.width));
  const height = width / shapeRatio(a.shape, a.aspect);
  const cx = Math.min(spec.width, Math.max(0, a.x * spec.width));
  const cy = Math.min(spec.height, Math.max(0, a.y * spec.height));
  const left = cx - width / 2;
  const right = cx + width / 2;
  const top = Math.max(0, cy - height / 2);
  const centered = Math.abs(a.x - 0.5) < 0.09;
  if (centered) {
    const marginV = Math.round(Math.max(defaultMarginV, Math.min(spec.height * 0.62, spec.height - top + gap)));
    if (!custom) return { ...base, marginV };
    return {
      ...base,
      alignment: anchors[align].bottom,
      pos: { x: bandX(), y: safeY(spec.height - marginV + offsetY) },
    };
  }
  const pad = 40;
  const edge = a.x > 0.5 ? left : spec.width - right;
  const avail = Math.max(320, edge - pad * 2);
  const sideFontSize = spec.width === 1080 && spec.height === 1920 ? 42 : Math.round(defaultFontSize * 0.78);
  const sideMaxY = safeZoneSpec.id !== "none" ? spec.height - safeZoneSpec.subtitleMinMarginV : spec.height - safePadY;
  const clampedCy = Math.min(sideMaxY, Math.max(safePadY, cy));
  const side = {
    alignment: 5,
    marginL: 0,
    marginR: 0,
    marginV: 0,
    maxChars: Math.max(10, Math.min(defaultMaxChars, Math.floor(avail / 41))),
    fontSize: sideFontSize,
    pos: { x: Math.round(edge / 2) + 9, y: Math.round(clampedCy) },
  };
  if (!custom) return side;
  return {
    ...side,
    alignment: anchors[align].middle,
    fontSize: fontSize === defaultFontSize ? side.fontSize : fontSize,
    maxChars: Math.max(8, Math.floor(avail / Math.max(24, fontSize * 0.78))),
    pos: {
      x: Math.round(edge / 2) + 9 + offsetX,
      y: safeY(Math.min(sideMaxY, cy + offsetY)),
    },
  };
}

const subtitle = subtitlePlacement();
const subtitleFont = resolveSubtitleFont({
  preferred: layoutProps?.subtitle?.font || ui?.subtitleFont || "",
});
console.log(`[03] 字幕字体：${subtitleFont}`);

const props = {
  meta: {
    ...slidesPayload.meta,
    width: spec.width,
    height: spec.height,
    fps: spec.fps,
    aspectRatio: spec.aspectRatio,
    photoOrientation: spec.photoOrientation,
    safeZone: safeZoneSpec.id,
    safeZoneRect: safeZoneSpec.safeRect,
    subtitlePlacement: subtitle,
    subtitleFont,
    ...(tagArg ? { masterTag: tagArg } : {}),
    ...(asrEngine ? { asrEngine } : {}),
    seriesTitle: resolveSeriesTitle(slidesPayload.meta, scenesPlan),
    totalSeconds: timeline.total,
    provider: timeline.provider,
    credits: usedCredits,
    scriptHash,
  },
  layout: layoutProps,
  style: resolvePropsStyle(ui.styleId || "amber", {
    motion: ui.motion || "standard",
    mastheadMode: ["first", "pin-title", "pin-all"].includes(ui.mastheadMode) ? ui.mastheadMode : "first",
    aspectRatio: spec.aspectRatio,
    photoOrientation: spec.photoOrientation,
  }),
  slides: timed,
  scenes,
};
fs.writeFileSync(outArtifacts.props, JSON.stringify(props, null, 2), "utf8");

function assTime(sec) {
  const cs = Math.round(sec * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

function srtTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(r).padStart(3, "0")}`;
}

function wrap(text, max = 15) {
  if (text.length <= max) return text;
  const chunks = [];
  let current = "";
  for (const ch of text) {
    if (!current && chunks.length && /[，,、；;：:。！？!?]/.test(ch)) {
      chunks[chunks.length - 1] += ch;
      continue;
    }
    if (/[，,、；;：:。！？!?]/.test(ch) && current.length >= max - 4) {
      current += ch;
      chunks.push(current);
      current = "";
      if (chunks.length === 1) continue;
    } else {
      current += ch;
      if (current.length >= max) {
        chunks.push(current);
        current = "";
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.join("\\N");
}

const assLines = [
  "[Script Info]",
  "ScriptType: v4.00+",
  `PlayResX: ${spec.width}`,
  `PlayResY: ${spec.height}`,
  "WrapStyle: 0",
  "ScaledBorderAndShadow: yes",
  "",
  "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  `Style: Default,${subtitleFont},${subtitle.fontSize},&H00F5F1EA,&H00F5F1EA,&H00101216,&H80000000,-1,0,0,0,100,100,0,0,1,3,0,${subtitle.alignment},${subtitle.marginL},${subtitle.marginR},${subtitle.marginV},1`,
  "",
  "[Events]",
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
];

const srtBlocks = [];

const PUNCT = /[，,、；;：:。！？!?]/;

function captionClauses(text) {
  const clean = text.replace(/[。；;]+$/g, "").replace(/\s+/g, "");
  return (clean.match(/[^，,、；;：:。！？!?]*[，,、；;：:。！？!?]?/g) || [])
    .map((part) => part.trim())
    .filter(Boolean);
}

function splitCaption(text) {
  const soft = 14;
  const hard = 16;
  const chunks = [];
  let current = "";
  for (let clause of captionClauses(text)) {
    while (clause.length > hard) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      const parts = Math.ceil(clause.length / soft);
      const target = Math.ceil(clause.length / parts);
      let cut = target;
      for (let k = target; k <= Math.min(clause.length - 2, target + 4); k += 1) {
        if (PUNCT.test(clause[k - 1])) {
          cut = k;
          break;
        }
      }
      chunks.push(clause.slice(0, cut));
      clause = clause.slice(cut);
    }
    if (!current) current = clause;
    else if (current.length + clause.length <= soft) current += clause;
    else {
      chunks.push(current);
      current = clause;
    }
  }
  if (current) chunks.push(current);
  if (chunks.length > 1 && chunks[chunks.length - 1].length < 5) {
    const last = chunks.pop();
    const prev = chunks.pop();
    const merged = prev + last;
    if (merged.length <= hard) {
      const mid = Math.ceil(merged.length / 2);
      let cut = mid;
      for (let k = mid; k <= Math.min(merged.length - 2, mid + 3); k += 1) {
        if (PUNCT.test(merged[k - 1])) {
          cut = k;
          break;
        }
      }
      chunks.push(merged.slice(0, cut), merged.slice(cut));
    } else {
      chunks.push(prev, last);
    }
  }
  for (let i = 0; i < chunks.length; i += 1) {
    if (i > 0 && /^[”’」』）]/.test(chunks[i])) {
      chunks[i - 1] += chunks[i][0];
      chunks[i] = chunks[i].slice(1);
    }
    if (i < chunks.length - 1 && /[“‘「『（]$/.test(chunks[i])) {
      chunks[i + 1] = chunks[i].slice(-1) + chunks[i + 1];
      chunks[i] = chunks[i].slice(0, -1);
    }
  }
  return chunks.filter(Boolean);
}

function cueWeight(text) {
  return [...text].reduce((w, ch) => w + (PUNCT.test(ch) ? 2.2 : 1), 0);
}

function captionsFor(item) {
  const parts = splitCaption(item.speech);
  const total = Math.max(0.01, item.end - item.start);
  const min = Math.min(1.15, total / Math.max(1, parts.length));
  const weights = parts.map(cueWeight);
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const extra = Math.max(0, total - min * parts.length);
  let cursor = item.start;
  return parts.map((text, i) => {
    const span = min + extra * (weights[i] / weightSum);
    const end = i === parts.length - 1 ? item.end : Math.min(item.end, cursor + span);
    const cue = { start: cursor, end, text };
    cursor = end;
    return cue;
  });
}

const rawCaptionCues = timeline.items.flatMap((item) => captionsFor(item));
const captionCues = asrWords.length ? refineCaptionCuesWithWords(rawCaptionCues, asrWords) : rawCaptionCues;

for (let i = 1; i < captionCues.length; i += 1) {
  const leading = captionCues[i].text.match(/^([”’」』）]+)(.+)$/);
  if (leading) {
    captionCues[i - 1].text += leading[1];
    captionCues[i].text = leading[2];
  }
}

captionCues.forEach((cue, i) => {
  const text = wrap(cue.text, 16);
  const posTag = subtitle.pos ? `{\\an${subtitle.alignment}\\pos(${subtitle.pos.x},${subtitle.pos.y})}` : "";
  assLines.push(
    `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${posTag}${text}`,
  );
  srtBlocks.push(
    `${i + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`,
  );
});

fs.writeFileSync(outArtifacts.subtitlesAss, assLines.join("\n"), "utf8");
fs.writeFileSync(outArtifacts.subtitlesSrt, srtBlocks.join("\n"), "utf8");

console.log(`[03] 时间轴：${timeline.items.length} 句 / ${scenes.length} 幕，fps ${spec.fps}，总 ${prevFrame} 帧（${timeline.total}s）`);
if (timeline.provider) console.log(`[03] 语音来源：${timeline.provider}`);
for (const sc of scenes) {
  const photoInfo = sc.photo
    ? `图 ${sc.photoKey} -> ${sc.photo}`
    : sc.photoKey === "topic"
      ? "无指定配图（纹理版）"
      : `图 ${sc.photoKey || "无"}（缺失，降级纹理版）`;
  console.log(
    `[03] ${sc.id} ${sc.audioStart.toFixed(2)}–${sc.audioEnd.toFixed(2)}s ` +
      `(${sc.durationInFrames} 帧) [${sc.layout}] ${sc.lines.length} 句 / ${sc.cues.length} cue · ${photoInfo}`,
  );
}
if (missingPhotos.size) {
  console.log(`[03] 缺失配图 ${missingPhotos.size} 个：${[...missingPhotos].join(", ")}`);
  console.log("[03] 稍后重跑 03 会自动重试；也可用 scripts/fetch_photos.py --auto 手动补齐");
}
console.log(`[03] 字幕：${path.basename(outArtifacts.subtitlesAss)} / ${path.basename(outArtifacts.subtitlesSrt)}（${captionCues.length} 条）`);
console.log(`字幕：${path.basename(outArtifacts.subtitlesAss)} / ${path.basename(outArtifacts.subtitlesSrt)}`);
