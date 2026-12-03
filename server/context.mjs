import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { privatePaths } from "../pipeline/private.mjs";
import {
  ASPECT_RATIOS,
  PHOTO_ORIENTATIONS,
  aspectTag,
  masterArtifactPaths,
  normalizeLayout,
} from "../pipeline/config.mjs";
import { SAFE_ZONE_IDS } from "../pipeline/safe-zones.mjs";
import { normalizeMultilineTitle } from "../pipeline/props-shared.mjs";

export const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PIPELINE_ROOT = process.env.OD_PIPELINE_ROOT ? path.resolve(process.env.OD_PIPELINE_ROOT) : HERE;

export const motionLib = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "motion.mjs")).href);
export const aiLib = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "ai.mjs")).href);
export const promptLib = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "prompts.mjs")).href);
export const planLib = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "plan.mjs")).href);

export const HOST = process.env.OD_UI_HOST || "127.0.0.1";
export const PORT = Number(process.env.OD_UI_PORT || 4310);

export const RUNS_DIR = path.join(PIPELINE_ROOT, "output", "runs");
export const OUTPUT_DIR = path.join(PIPELINE_ROOT, "output");
export const RESET_MARKER_FILE = path.join(OUTPUT_DIR, ".reset-marker");
export const TTS_CONFIG = path.join(PIPELINE_ROOT, "pipeline", "tts", "config.json");
export const UI_CONFIG = path.join(PIPELINE_ROOT, "pipeline", "ui.json");
export const AI_CONFIG = process.env.OD_AI_CONFIG || path.join(PIPELINE_ROOT, "pipeline", "ai.json");
export const LAYOUT_CONFIG = path.join(PIPELINE_ROOT, "pipeline", "layout.json");
export const SCRIPT_FILE = path.join(PIPELINE_ROOT, "input", "script.txt");
export const SERIES_FILE = path.join(PIPELINE_ROOT, "input", "series.json");
export const VOICE_DIR = privatePaths().voiceRef || path.join(PIPELINE_ROOT, "assets", "voice-ref");
export const AVATAR_DIR = path.join(PIPELINE_ROOT, "assets", "avatar");
export const MATERIAL_DIR = path.join(PIPELINE_ROOT, "assets", "materials");
export const MATERIAL_FILE = path.join(MATERIAL_DIR, "manifest.json");
export const PHOTO_DIR = path.join(PIPELINE_ROOT, "assets", "photos");
export const PRESET_FILE = path.join(PIPELINE_ROOT, "pipeline", "layout-presets.json");
export const PROPS_FILE = path.join(PIPELINE_ROOT, "output", "props.json");
export const SLIDES_FILE = path.join(PIPELINE_ROOT, "output", "slides.json");
export const PLAN_FILE = path.join(PIPELINE_ROOT, "output", "plan.json");
export const PHOTO_OVERRIDE_FILE = path.join(PIPELINE_ROOT, "pipeline", "photo-overrides.json");
export const SCENE_LAYOUT_FILE = path.join(PIPELINE_ROOT, "pipeline", "scene-layouts.json");
export const LAYOUT_TEMPLATE_FILE = path.join(PIPELINE_ROOT, "pipeline", "layout-templates.json");
export const PREVIEW_DIR = path.join(PIPELINE_ROOT, "output", "previews");
export const REMOTION_DIR = path.join(PIPELINE_ROOT, "remotion");
export const REMOTION_CLI = path.join(
  REMOTION_DIR,
  "node_modules",
  "@remotion",
  "cli",
  "remotion-cli.js",
);
export const PYTHON = privatePaths().python;

export const MAX_VOICE_BYTES = 40 * 1024 * 1024;
export const VOICE_EXTS = new Set([".wav", ".mp3", ".m4a", ".flac"]);
export const MAX_AVATAR_BYTES = 120 * 1024 * 1024;
export const AVATAR_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
export const AVATAR_VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".mkv", ".m4v", ".avi"]);
export const AVATAR_EXTS = new Set([...AVATAR_IMAGE_EXTS, ...AVATAR_VIDEO_EXTS]);
export const MAX_MATERIAL_BYTES = 40 * 1024 * 1024;
export const MATERIAL_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export const DH_VARIANTS = new Set(["closeup", "fullbody", "auto"]);
export const DH_PROVIDERS = new Set(["auto", "autodl-pro", "kaggle-latentsync"]);
export const DH_SEGMENT_MODES = new Set(["full", "active-scenes"]);
export const DH_VIDEO_EXTS = AVATAR_VIDEO_EXTS;

export const STYLE_IDS = new Set(["amber", "tech", "paper", "mono", "swiss", "poster", "terminal", "glass"]);
export const MASTHEAD_MODES = new Set(["first", "pin-title", "pin-all"]);
export const MOTION_IDS = new Set(["light", "standard", "strong"]);
export const ASPECT_RATIO_IDS = new Set(ASPECT_RATIOS);
export const PHOTO_ORIENTATION_IDS = new Set(PHOTO_ORIENTATIONS);
export const SAFE_ZONE_SET = new Set(SAFE_ZONE_IDS);
export const PROVIDER_IDS = new Set(["kaggle", "cosyvoice", "voicestudio", "local3", "indextts", "edge"]);
export { aspectTag, masterArtifactPaths };

export const STAGE_DEFS = {
  storyboard: { id: 1, name: "生成分镜" },
  voice: { id: 2, name: "合成配音" },
  digitalHuman: { id: 3, name: "生成数字人" },
  timeline: { id: 4, name: "时间轴与字幕" },
  render: { id: 5, name: "渲染画面" },
  compose: { id: 6, name: "合成成片" },
  qa: { id: 7, name: "自动质检" },
  cover: { id: 8, name: "渲染封面" },
  pack: { id: 9, name: "三平台打包" },
};

export const ANSI = /\x1b\[[0-9;]*m/g;
export const SENTENCE_SPLIT = /(?<=[。！？!?；;])/;

export const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".srt": "text/plain; charset=utf-8",
  ".ass": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export const state = {
  clients: new Set(),
  activeJob: null,
  currentJob: null,
  storyboardPrep: null,
  resetAt: 0,
  vsStatus: { ok: false, text: "未启动", checkedAt: 0 },
  gpuCache: undefined,
  instanceToken: "",
  onGracefulShutdown: null,
};

export const clampNum = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function normalizeLayoutConfig(raw = {}) {
  const norm = normalizeLayout(raw);
  norm.avatar.src = String(norm.avatar.src || "").slice(0, 400);
  return norm;
}

export function normalizeDigitalHuman(raw = {}, layout = {}) {
  const value = raw && typeof raw === "object" ? raw : {};
  const isVideoRef = (src) => AVATAR_VIDEO_EXTS.has(path.extname(String(src || "").trim()).toLowerCase());
  const rawRef = String(value.reference || "").trim();
  const fallbackRef = layout?.mode === "video" && isVideoRef(layout?.avatar?.src) ? String(layout.avatar.src).trim() : "";
  return {
    enabled: value.enabled === true,
    provider: DH_PROVIDERS.has(value.provider) ? value.provider : "auto",
    reference: (isVideoRef(rawRef) ? rawRef : fallbackRef).slice(0, 400),
    variant: DH_VARIANTS.has(value.variant) ? value.variant : "closeup",
    segmentMode: DH_SEGMENT_MODES.has(value.segmentMode) ? value.segmentMode : "full",
    maxSide: Math.round(clampNum(value.maxSide, 480, 2160, 1440)),
    timeoutMin: Math.round(clampNum(value.timeoutMin, 10, 360, 120)),
    cropPct: /^\d{1,3}:\d{1,3}:\d{1,3}:\d{1,3}$/.test(String(value.cropPct || "")) ? String(value.cropPct) : "",
  };
}

export const avatarSrc = (name) => `assets/avatar/${name}`;

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function deepMerge(base, patch) {
  const out = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch || {})) {
    const current = out[key];
    if (
      value && typeof value === "object" && !Array.isArray(value)
      && current && typeof current === "object" && !Array.isArray(current)
    ) {
      out[key] = deepMerge(current, value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

export function fileOk(file, min = 1) {
  try {
    return fs.statSync(file).size >= min;
  } catch {
    return false;
  }
}

// CLI 入口常常只是几百字节的启动垫片（python console_script / shell wrapper），
// 用字节数判断可用性会误报，这里按「存在 + 可执行」判断。
export function binOk(file) {
  try {
    if (fs.statSync(file).size <= 0) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function isInsideDir(target, base) {
  const rel = path.relative(path.resolve(base), path.resolve(target));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function safeFile(base, name) {
  const clean = path.basename(String(name || ""));
  if (!clean || clean !== String(name)) return null;
  const file = path.join(base, clean);
  return fileOk(file) ? file : null;
}

export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export const normalizeScriptText = (text) => String(text || "").replace(/^\uFEFF/, "").replace(/\s+/g, "");
export const hashScript = (text) => crypto.createHash("sha1").update(normalizeScriptText(text)).digest("hex").slice(0, 16);

export function defaultScript() {
  return [
    "今天用一组真实数据，复盘终端运维自动化到底能省下多少成本。",
    "一家600台电脑的办公网络，IT团队平均每天要处理300次重复请求。",
    "其中软件安装和补丁更新，占掉了60%以上的日常工作量。",
    "引入统一部署和自动化之后，全网软件分发成功率从82%升到99.5%。",
    "补丁和版本更新导致的蓝屏故障率，下降了70%。",
    "按工时折算，团队每周节省40个小时，相当于多出半个人力。",
    "自动化的核心不是裁人，而是把工程师从重复劳动里解放出来，去做更有价值的架构优化。",
    "这组数据说明，终端运维自动化的投入，通常能在半年内回本。",
  ].join("\n");
}

export function loadScript() {
  try {
    return fs.readFileSync(SCRIPT_FILE, "utf8").trimEnd();
  } catch {
    return defaultScript();
  }
}

export function currentScriptHash() {
  return hashScript(loadScript());
}

export function splitScriptSentences(raw) {
  const paragraphs = String(raw || "")
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const list = [];
  for (const para of paragraphs) {
    for (const s of para.split(/(?<=[。！？!?；;])/).map((part) => part.trim()).filter(Boolean)) {
      if (s.replace(/[\s。！？!?；;，,、]/g, "").length < 1) continue;
      list.push(s);
    }
  }
  return list;
}

export function scriptSentences() {
  return String(loadScript() || "")
    .replace(/\r/g, "")
    .split(SENTENCE_SPLIT)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadSeries(expectedHash = currentScriptHash()) {
  const saved = readJson(SERIES_FILE, null);
  if (!saved || typeof saved !== "object") {
    return { title: "", tagline: "", scriptHash: expectedHash, autoTitle: true, autoTagline: true, auto: true };
  }
  const savedHash = String(saved.scriptHash || "").trim();
  if (savedHash && expectedHash && savedHash !== expectedHash) {
    return { title: "", tagline: "", scriptHash: expectedHash, autoTitle: true, autoTagline: true, auto: true };
  }
  if (!savedHash && expectedHash) {
    const propsHash = String(readJson(PROPS_FILE, null)?.meta?.scriptHash || "").trim();
    const slidesHash = String(readJson(SLIDES_FILE, null)?.meta?.scriptHash || "").trim();
    if ((propsHash && propsHash !== expectedHash) || (slidesHash && slidesHash !== expectedHash)) {
      return { title: "", tagline: "", scriptHash: expectedHash, autoTitle: true, autoTagline: true, auto: true };
    }
  }
  const title = normalizeMultilineTitle(saved.title || "", 40, 3);
  const tagline = normalizeMultilineTitle(saved.tagline || "", 80, 3);
  const fallbackAuto = saved.auto === true;
  const autoTitle = saved.autoTitle !== undefined ? Boolean(saved.autoTitle) : (title ? fallbackAuto : true);
  const autoTagline = saved.autoTagline !== undefined ? Boolean(saved.autoTagline) : (tagline ? fallbackAuto : true);
  return {
    title,
    tagline,
    scriptHash: savedHash || expectedHash,
    autoTitle,
    autoTagline,
    auto: autoTitle && autoTagline,
  };
}

export function saveSeries(title, tagline, opts = {}) {
  const cleanTitle = normalizeMultilineTitle(title || "", 40, 3);
  const cleanTagline = normalizeMultilineTitle(tagline || "", 80, 3);
  const targetHash = String(opts.scriptHash || currentScriptHash() || "").trim();
  const hasAuto = typeof opts.auto === "boolean";
  const autoTitle = typeof opts.autoTitle === "boolean"
    ? opts.autoTitle
    : (cleanTitle ? (hasAuto ? opts.auto : false) : true);
  const autoTagline = typeof opts.autoTagline === "boolean"
    ? opts.autoTagline
    : (cleanTagline ? (hasAuto ? opts.auto : false) : true);
  const value = {
    title: cleanTitle,
    tagline: cleanTagline,
    scriptHash: targetHash,
    autoTitle,
    autoTagline,
    auto: autoTitle && autoTagline,
  };
  writeJson(SERIES_FILE, value);
  return value;
}

export function syncAutoSeriesFromGeneratedMeta(expectedHash = currentScriptHash()) {
  const cur = loadSeries(expectedHash);
  const props = readJson(PROPS_FILE, null);
  const slides = readJson(SLIDES_FILE, null);
  const propsMeta = props?.meta?.scriptHash === expectedHash ? props.meta : null;
  const slidesMeta = slides?.meta?.scriptHash === expectedHash ? slides.meta : null;
  const meta = propsMeta || slidesMeta;
  if (!meta) return cur;

  const genTitle = normalizeMultilineTitle(meta.seriesTitle || "", 40, 3);
  const genTagline = normalizeMultilineTitle(meta.seriesTagline || "", 80, 3);
  const fillTitle = (!cur.title || cur.autoTitle) && Boolean(genTitle);
  const fillTagline = (!cur.tagline || cur.autoTagline) && Boolean(genTagline);
  if (!fillTitle && !fillTagline) return cur;

  const nextTitle = fillTitle ? genTitle : cur.title;
  const nextTagline = fillTagline ? genTagline : cur.tagline;
  const nextAutoTitle = fillTitle ? true : (!nextTitle ? true : Boolean(cur.autoTitle));
  const nextAutoTagline = fillTagline ? true : (!nextTagline ? true : Boolean(cur.autoTagline));
  return saveSeries(nextTitle, nextTagline, {
    scriptHash: expectedHash,
    autoTitle: nextAutoTitle,
    autoTagline: nextAutoTagline,
  });
}

export function propsSlidesConsistent(dir) {
  const props = readJson(path.join(dir, "props.json"), null);
  const slides = readJson(path.join(dir, "slides.json"), null);
  if (!props || !slides) return false;
  const propsHash = String(props?.meta?.scriptHash || "");
  const slidesHash = String(slides?.meta?.scriptHash || "");
  if (!propsHash || !slidesHash || propsHash !== slidesHash) return false;
  const sceneCorpus = normalizeScriptText(
    (Array.isArray(props.scenes) ? props.scenes : [])
      .map((scene) => {
        const cues = Array.isArray(scene?.cues) ? scene.cues : [];
        return cues.length ? cues.map((cue) => cue?.text || "").join("") : String(scene?.speech || "");
      })
      .join(""),
  );
  const slideCorpus = normalizeScriptText(
    (Array.isArray(slides.slides) ? slides.slides : []).map((slide) => slide?.speech || "").join(""),
  );
  if (!sceneCorpus || !slideCorpus || sceneCorpus !== slideCorpus) return false;
  return true;
}

export function syncRunArtifact(job, name) {
  const src = path.join(job.dir, name);
  if (!fileOk(src, 2)) return false;
  if (name === "props.json" && !propsSlidesConsistent(job.dir)) return false;
  const dst = name === "props.json" ? PROPS_FILE : name === "slides.json" ? SLIDES_FILE : path.join(PIPELINE_ROOT, "output", name);
  try {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return true;
  } catch {
    return false;
  }
}

export function syncRunToGlobal(job, names = ["slides.json", "props.json"]) {
  let synced = false;
  for (const name of names) synced = syncRunArtifact(job, name) || synced;
  return synced;
}

export function hydrateGlobalFromLatestRun() {
  let best = null;
  try {
    for (const id of fs.readdirSync(RUNS_DIR)) {
      const file = path.join(RUNS_DIR, id, "props.json");
      if (!fileOk(file, 2)) continue;
      if (!propsSlidesConsistent(path.join(RUNS_DIR, id))) continue;
      const mtime = fs.statSync(file).mtimeMs;
      if (!best || mtime > best.mtime) best = { dir: path.join(RUNS_DIR, id), mtime };
    }
  } catch {
    return false;
  }
  if (!best) return false;
  let current = 0;
  try {
    current = fs.statSync(PROPS_FILE).mtimeMs;
  } catch {}
  let resetAt = Number(state.resetAt) || 0;
  try {
    resetAt = Math.max(resetAt, fs.statSync(RESET_MARKER_FILE).mtimeMs);
  } catch {}
  if (best.mtime <= Math.max(current, resetAt)) return false;
  return syncRunToGlobal({ dir: best.dir }, ["props.json", "slides.json"]);
}

export function probeDuration(file) {
  const out = execFileSync(
    privatePaths().ffprobe || "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file],
    { encoding: "utf8", timeout: 15000, windowsHide: true },
  );
  const duration = Number.parseFloat(out.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("无法读取音频时长，请换一个文件");
  return duration;
}

export function probeImageAspect(file) {
  try {
    const out = execFileSync(
      privatePaths().ffprobe || "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file],
      { encoding: "utf8", timeout: 15000, windowsHide: true },
    ).trim();
    const [w, h] = out.split(",").map(Number);
    return w > 0 && h > 0 ? Math.round((w / h) * 1000) / 1000 : null;
  } catch {
    return null;
  }
}

export function pruneUploads() {
  try {
    for (const name of fs.readdirSync(VOICE_DIR)) {
      if (!name.startsWith("_upload-")) continue;
      const file = path.join(VOICE_DIR, name);
      try {
        if (Date.now() - fs.statSync(file).mtimeMs > 24 * 60 * 60 * 1000) fs.rmSync(file, { force: true });
      } catch {}
    }
  } catch {}
}

export function publicJob(job) {
  if (!job) return null;
  const { logs, ...rest } = job;
  return rest;
}

export function broadcast(event, data) {
  const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of state.clients) {
    try {
      res.write(text);
    } catch {
      state.clients.delete(res);
    }
  }
}

export function broadcastState() {
  if (state.currentJob) broadcast("state", publicJob(state.currentJob));
}

export function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 4 * 1024 * 1024) {
        reject(new Error("请求体过大"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("JSON 解析失败"));
      }
    });
    req.on("error", reject);
  });
}

export function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error(`文件超过 ${Math.round(limit / 1024 / 1024)}MB`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function sendJson(res, code, value) {
  const body = JSON.stringify(value);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

export function serveFile(req, res, file, download = false) {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const range = req.headers.range;
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  };
  if (download) headers["Content-Disposition"] = `attachment; filename="${path.basename(file)}"`;
  if (req.method === "HEAD") {
    headers["Content-Length"] = stat.size;
    res.writeHead(200, headers);
    res.end();
    return;
  }
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const rawEnd = match[2] ? Number(match[2]) : stat.size - 1;
      const end = Math.min(stat.size - 1, rawEnd);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= stat.size || start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        res.end();
        return;
      }
      headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
      headers["Content-Length"] = end - start + 1;
      res.writeHead(206, headers);
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}
