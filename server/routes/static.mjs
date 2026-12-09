import fs from "node:fs";
import path from "node:path";
import { getEpisode } from "../../pipeline/episodes.mjs";
import { episodePaths } from "../../pipeline/episodes.mjs";
import {
  AVATAR_DIR,
  HERE,
  MATERIAL_DIR,
  PHOTO_DIR,
  PREVIEW_DIR,
  RUNS_DIR,
  VOICE_DIR,
  fileOk,
  safeFile,
  sendJson,
  serveFile,
  state,
} from "../context.mjs";

const RUN_MEDIA_FILES = new Set([
  "final.mp4",
  "voice.wav",
  "slides.mp4",
  "subtitles.srt",
  "subtitles.ass",
  "timeline.json",
  "props.json",
  "slides.json",
  "qa-report.json",
  "qa-summary.json",
  "qa-contact-sheet.jpg",
  "qa-scene-sheet.jpg",
  "cover-frame0.jpg",
  "covers.json",
  "credits.json",
  "manifest.json",
  "publish.json",
  "xiaohongshu.txt",
  "wechat_channels.txt",
  "douyin.txt",
  "bgm-selection.json",
  "run.log",
]);

const RUN_MEDIA_RE =
  /^(?:video_[A-Za-z0-9_-]+\.mp4|slides\.[A-Za-z0-9_-]+\.mp4|props\.[A-Za-z0-9_-]+\.json|subtitles\.[A-Za-z0-9_-]+\.(?:srt|ass)|qa-report\.[A-Za-z0-9_-]+\.json|qa-contact-sheet\.[A-Za-z0-9_-]+\.jpg|qa-scene-sheet\.[A-Za-z0-9_-]+\.jpg|cover-frame0\.[A-Za-z0-9_-]+\.jpg|cover_[A-Za-z0-9_-]+\.png)$/;

export function isAllowedRunMediaFile(name) {
  const clean = path.basename(String(name || ""));
  if (!clean || clean !== String(name)) return false;
  return RUN_MEDIA_FILES.has(clean) || RUN_MEDIA_RE.test(clean);
}

export function resolveRunDir(runId) {
  const id = String(runId || "").trim();
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return "";
  const direct = path.join(RUNS_DIR, id);
  if (fs.existsSync(direct)) return direct;
  if (state.currentJob?.id === id && state.currentJob.dir && fs.existsSync(state.currentJob.dir)) {
    return state.currentJob.dir;
  }
  const candidate = id.replace(/-\d{8}-\d{6}$/, "");
  if (candidate) {
    const detail = getEpisode(candidate);
    if (detail?.paths?.artifactsDir && fs.existsSync(detail.paths.artifactsDir)) {
      return detail.paths.artifactsDir;
    }
  }
  return "";
}

const STATIC_MAP = {
  "/": "index.html",
  "/index.html": "index.html",
  "/styles.css": "styles.css",
  "/app.js": "app.js",
  "/title-break.js": "title-break.js",
  "/setup": "setup.html",
  "/setup.html": "setup.html",
  "/setup.js": "setup.js",
  "/setup.css": "setup.css",
  "/admin": "admin.html",
  "/admin.html": "admin.html",
  "/admin.js": "admin.js",
  "/admin.css": "admin.css",
  "/layout-review.html": "layout-review.html",
};

export async function handleStaticRoutes(req, res, { pathname, url }) {
  const mediaMatch = pathname.match(/^\/media\/run\/([A-Za-z0-9_-]+)\/([^/]+)$/);
  if (mediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    if (!isAllowedRunMediaFile(mediaMatch[2])) {
      sendJson(res, 404, { error: "文件不可用" });
      return true;
    }
    const dir = resolveRunDir(mediaMatch[1]);
    let file = dir ? safeFile(dir, mediaMatch[2]) : null;
    if (!file && dir) {
      file = safeFile(path.join(dir, "deliverables"), mediaMatch[2]);
    }
    if (!file) {
      const candidate = mediaMatch[1].replace(/-\d{8}-\d{6}$/, "");
      const detail = candidate ? getEpisode(candidate) : null;
      if (detail?.paths?.deliverablesDir) {
        file = safeFile(detail.paths.deliverablesDir, mediaMatch[2]);
      }
    }
    if (!file) {
      sendJson(res, 404, { error: "文件不存在" });
      return true;
    }
    const download = url.searchParams.get("download") === "1";
    serveFile(req, res, file, download);
    return true;
  }

  const epMediaMatch = pathname.match(/^\/media\/episode\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/([^/]+)$/);
  if (epMediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    if (!isAllowedRunMediaFile(epMediaMatch[3])) {
      sendJson(res, 404, { error: "文件不可用" });
      return true;
    }
    let paths;
    try {
      paths = episodePaths(epMediaMatch[1], epMediaMatch[2]);
    } catch {
      sendJson(res, 400, { error: "无效的剧集路径" });
      return true;
    }
    const file = safeFile(paths.artifactsDir, epMediaMatch[3]) || safeFile(paths.deliverablesDir, epMediaMatch[3]);
    if (!file) {
      sendJson(res, 404, { error: "文件不存在" });
      return true;
    }
    const download = url.searchParams.get("download") === "1";
    serveFile(req, res, file, download);
    return true;
  }

  const previewMediaMatch = pathname.match(/^\/media\/preview\/([^/]+)$/);
  if (previewMediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    const ext = path.extname(previewMediaMatch[1]).toLowerCase();
    if (![".wav", ".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
      sendJson(res, 404, { error: "预览文件不可用" });
      return true;
    }
    const file = safeFile(PREVIEW_DIR, previewMediaMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "预览文件不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  const voiceMatch = pathname.match(/^\/media\/voice\/([^/]+)$/);
  if (voiceMatch && req.method === "GET") {
    const file = safeFile(VOICE_DIR, voiceMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "音色不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  const avatarMediaMatch = pathname.match(/^\/(?:media|assets)\/avatar\/([^/]+)$/);
  if (avatarMediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    const file = safeFile(AVATAR_DIR, avatarMediaMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "头像不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  const photoMediaMatch = pathname.match(/^\/media\/photos\/([^/]+)$/);
  if (photoMediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    const file = safeFile(PHOTO_DIR, photoMediaMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "配图不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  const materialMediaMatch = pathname.match(/^\/media\/materials\/([^/]+)$/);
  if (materialMediaMatch && (req.method === "GET" || req.method === "HEAD")) {
    const file = safeFile(MATERIAL_DIR, materialMediaMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "素材不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  if (pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return true;
  }

  if (STATIC_MAP[pathname]) {
    const file = path.join(HERE, STATIC_MAP[pathname]);
    if (!fileOk(file)) {
      res.writeHead(404);
      res.end("Not found");
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  const uiModuleMatch = pathname.match(/^\/ui\/([A-Za-z0-9_-]+\.js)$/);
  if (uiModuleMatch && (req.method === "GET" || req.method === "HEAD")) {
    const file = safeFile(path.join(HERE, "ui"), uiModuleMatch[1]);
    if (!file) {
      res.writeHead(404);
      res.end("Not found");
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  return false;
}
