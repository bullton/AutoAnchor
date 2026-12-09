import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { privatePaths } from "../../pipeline/private.mjs";
import { addBlacklistEntry, readPhotoBlacklist, removeBlacklistEntry } from "../../pipeline/photo-blacklist.mjs";
import {
  AVATAR_DIR,
  AVATAR_EXTS,
  MATERIAL_DIR,
  MATERIAL_EXTS,
  MAX_AVATAR_BYTES,
  MAX_MATERIAL_BYTES,
  MAX_VOICE_BYTES,
  PHOTO_DIR,
  VOICE_DIR,
  VOICE_EXTS,
  avatarSrc,
  fileOk,
  probeDuration,
  readBody,
  readRawBody,
  safeFile,
  sendJson,
  stamp,
  state,
} from "../context.mjs";
import { listAvatars, publicVoicePath } from "../services/config-env.mjs";
import {
  allowImageProxy,
  applyLayoutTemplate,
  deleteLayoutTemplate,
  detectMaterialChapter,
  knownMaterialChapters,
  listMaterials,
  proxyImage,
  publicMaterial,
  readLayoutTemplates,
  readMaterialManifest,
  reassignSceneNetwork,
  removeMaterialFiles,
  saveLayoutTemplate,
  searchSceneNetwork,
  setSceneLayout,
  setSceneNetworkPhoto,
  setScenePhotoSource,
  writeMaterialManifest,
} from "../services/media.mjs";
import { motionState } from "../services/plan-motion.mjs";

export async function handleMediaRoutes(req, res, { pathname, url }) {
  if (pathname === "/api/voices/upload" && req.method === "POST") {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_VOICE_BYTES) {
      sendJson(res, 413, { error: "文件超过 40MB" });
      return true;
    }
    let original = "voice-upload";
    try {
      original = decodeURIComponent(String(req.headers["x-file-name"] || "voice-upload"));
    } catch {
      original = "voice-upload";
    }
    const ext = path.extname(original).toLowerCase();
    if (!VOICE_EXTS.has(ext)) {
      sendJson(res, 400, { error: "仅支持 wav / mp3 / m4a / flac" });
      return true;
    }
    const buffer = await readRawBody(req, MAX_VOICE_BYTES);
    if (!buffer.length) {
      sendJson(res, 400, { error: "文件为空" });
      return true;
    }
    fs.mkdirSync(VOICE_DIR, { recursive: true });
    const name = `_upload-${Date.now()}${ext}`;
    const file = path.join(VOICE_DIR, name);
    fs.writeFileSync(file, buffer);
    try {
      const duration = probeDuration(file);
      if (duration < 0.4) throw new Error("音频太短，至少需要 0.4 秒");
      sendJson(res, 200, { name, original: path.basename(original), duration, size: buffer.length });
    } catch (err) {
      fs.rmSync(file, { force: true });
      throw err;
    }
    return true;
  }

  if (pathname === "/api/voices/clip" && req.method === "POST") {
    const body = await readBody(req);
    const input = safeFile(VOICE_DIR, body.name);
    if (!input) {
      sendJson(res, 404, { error: "音色文件不存在" });
      return true;
    }
    const total = probeDuration(input);
    const start = Math.min(Math.max(Number(body.start) || 0, 0), Math.max(0, total - 0.4));
    const requested = Number(body.duration) || 10;
    const length = Math.min(Math.max(requested, 0.4), 12, total - start);
    if (length < 0.4) {
      sendJson(res, 400, { error: "截取片段太短" });
      return true;
    }
    const outName = `voice-${stamp()}-${String(Math.floor(Math.random() * 900) + 100)}.wav`;
    const outFile = path.join(VOICE_DIR, outName);
    execFileSync(
      privatePaths().ffmpeg || "ffmpeg",
      ["-y", "-v", "error", "-i", input, "-ss", String(start), "-t", String(length), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outFile],
      { timeout: 60000, windowsHide: true },
    );
    if (!fileOk(outFile, 1024)) throw new Error("截取失败，请重试");
    if (path.basename(input).startsWith("_upload-")) fs.rmSync(input, { force: true });
    sendJson(res, 200, {
      name: outName,
      path: publicVoicePath(outFile),
      duration: probeDuration(outFile),
      size: fs.statSync(outFile).size,
      start,
      length,
    });
    return true;
  }

  const deleteVoiceMatch = pathname.match(/^\/api\/voices\/([^/]+)$/);
  if (deleteVoiceMatch && req.method === "DELETE") {
    const name = decodeURIComponent(deleteVoiceMatch[1]);
    if (!name.startsWith("_upload-")) {
      sendJson(res, 400, { error: "只能清理上传中的临时音色" });
      return true;
    }
    const file = safeFile(VOICE_DIR, name);
    if (file) fs.rmSync(file, { force: true });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === "/api/avatars" && req.method === "GET") {
    sendJson(res, 200, { avatars: listAvatars() });
    return true;
  }

  if (pathname === "/api/avatars/upload" && req.method === "POST") {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_AVATAR_BYTES) {
      sendJson(res, 413, { error: "文件超过 120MB" });
      return true;
    }
    let original = "avatar";
    try {
      original = decodeURIComponent(String(req.headers["x-file-name"] || "avatar"));
    } catch {
      original = "avatar";
    }
    const ext = path.extname(original).toLowerCase();
    if (!AVATAR_EXTS.has(ext)) {
      sendJson(res, 400, { error: "仅支持 png / jpg / webp / mp4 / webm / mov / mkv" });
      return true;
    }
    const buffer = await readRawBody(req, MAX_AVATAR_BYTES);
    if (!buffer.length) {
      sendJson(res, 400, { error: "文件为空" });
      return true;
    }
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    const name = `${stamp()}-${String(Math.floor(Math.random() * 900) + 100)}${ext}`;
    fs.writeFileSync(path.join(AVATAR_DIR, name), buffer);
    sendJson(res, 200, { name, src: avatarSrc(name), size: buffer.length, avatars: listAvatars() });
    return true;
  }

  if (pathname === "/api/materials" && req.method === "GET") {
    sendJson(res, 200, listMaterials());
    return true;
  }

  if (pathname === "/api/materials/upload" && req.method === "POST") {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_MATERIAL_BYTES) {
      sendJson(res, 413, { error: "单张图片不能超过 40MB" });
      return true;
    }
    let original = "material";
    try {
      original = path.basename(decodeURIComponent(String(req.headers["x-file-name"] || "material")));
    } catch {
      original = "material";
    }
    const ext = path.extname(original).toLowerCase();
    if (!MATERIAL_EXTS.has(ext)) {
      sendJson(res, 400, { error: "仅支持 png / jpg / jpeg / webp" });
      return true;
    }
    let chapterOverride = "";
    try {
      chapterOverride = decodeURIComponent(String(req.headers["x-chapter"] || "")).trim();
    } catch {
      chapterOverride = "";
    }
    const buffer = await readRawBody(req, MAX_MATERIAL_BYTES);
    if (!buffer.length) {
      sendJson(res, 400, { error: "文件为空" });
      return true;
    }
    fs.mkdirSync(MATERIAL_DIR, { recursive: true });
    fs.mkdirSync(PHOTO_DIR, { recursive: true });
    const key = `custom-${crypto.createHash("sha1").update(`${original}-${Date.now()}-${Math.random()}`).digest("hex").slice(0, 10)}`;
    const file = `${key}${ext}`;
    fs.writeFileSync(path.join(MATERIAL_DIR, file), buffer);
    fs.copyFileSync(path.join(MATERIAL_DIR, file), path.join(PHOTO_DIR, file));
    const items = readMaterialManifest();
    const item = {
      id: key,
      key,
      file,
      name: original,
      chapter: chapterOverride || detectMaterialChapter(original),
      size: buffer.length,
      mtime: Date.now(),
      createdAt: Date.now(),
    };
    items.push(item);
    writeMaterialManifest(items);
    sendJson(res, 200, { item: publicMaterial(item), ...listMaterials() });
    return true;
  }

  if (pathname === "/api/materials/update" && req.method === "POST") {
    const body = await readBody(req);
    const id = String(body.id || body.key || "");
    const items = readMaterialManifest();
    const item = items.find((entry) => entry.id === id || entry.key === id);
    if (!item) {
      sendJson(res, 404, { error: "素材不存在" });
      return true;
    }
    if (typeof body.name === "string") {
      const base = body.name.trim().replace(/\.[^./\\]+$/, "").slice(0, 110).trim();
      if (base) {
        const ext = path.extname(item.name) || path.extname(item.file) || "";
        item.name = `${base}${ext}`;
        const detected = detectMaterialChapter(base, knownMaterialChapters());
        if (detected !== "未分章") item.chapter = detected;
      }
    }
    if (typeof body.chapter === "string") {
      item.chapter = body.chapter.trim().slice(0, 40) || "未分章";
    }
    writeMaterialManifest(items);
    sendJson(res, 200, listMaterials());
    return true;
  }

  if (pathname === "/api/materials/delete" && req.method === "POST") {
    const body = await readBody(req);
    const id = String(body.id || body.key || "");
    const items = readMaterialManifest();
    const item = items.find((entry) => entry.id === id || entry.key === id);
    if (!item) {
      sendJson(res, 404, { error: "素材不存在" });
      return true;
    }
    removeMaterialFiles(item);
    writeMaterialManifest(items.filter((entry) => entry !== item));
    sendJson(res, 200, listMaterials());
    return true;
  }

  if (pathname === "/api/materials/redetect" && req.method === "POST") {
    const items = readMaterialManifest();
    for (const item of items) item.chapter = detectMaterialChapter(item.name, knownMaterialChapters(false));
    writeMaterialManifest(items);
    sendJson(res, 200, listMaterials());
    return true;
  }

  if (pathname === "/api/scene/photo" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，等结束后再调整配图");
      const scene = await setScenePhotoSource(body.sceneId, String(body.source || ""));
      sendJson(res, 200, { ok: true, sceneId: scene.id, photoSource: scene.photoSource, motion: motionState() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/network/search" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，等结束后再换网络图");
      const result = await searchSceneNetwork(body.sceneId, body.query, body.source, body.orientation, body.avoidText);
      result.candidates = (result.candidates || []).map((item) => {
        allowImageProxy(item.thumb);
        return {
          ...item,
          remoteThumb: item.thumb || "",
          thumb: item.thumb ? `/api/scene/network/thumb?u=${encodeURIComponent(item.thumb)}` : "",
        };
      });
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/network/apply" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，等结束后再换网络图");
      const scene = await setSceneNetworkPhoto(body.sceneId, body.candidate, body.query);
      sendJson(res, 200, { ok: true, sceneId: scene.id, photoKey: scene.photoKey, motion: motionState() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/network/reassign" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，等结束后再换网络图");
      const result = await reassignSceneNetwork(body.sceneId, body.query, body.orientation, body.avoidText);
      sendJson(res, 200, {
        ok: true,
        sceneId: result.scene.id,
        photoKey: result.scene.photoKey,
        candidate: result.candidate,
        query: result.query,
        remaining: result.remaining,
        motion: motionState(),
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/network/thumb" && (req.method === "GET" || req.method === "HEAD")) {
    await proxyImage(req, res, url.searchParams.get("u"));
    return true;
  }

  if (pathname === "/api/photos/blacklist" && req.method === "GET") {
    sendJson(res, 200, { ok: true, ...readPhotoBlacklist() });
    return true;
  }

  if (pathname === "/api/photos/blacklist" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const result = addBlacklistEntry(body || {});
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (
    (pathname === "/api/photos/blacklist" && req.method === "DELETE") ||
    (pathname === "/api/photos/blacklist/remove" && req.method === "POST")
  ) {
    const body = await readBody(req).catch(() => ({}));
    const target = String(url.searchParams.get("id") || url.searchParams.get("value") || body?.id || body?.value || "").trim();
    try {
      const result = removeBlacklistEntry(target);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/layout/templates" && req.method === "GET") {
    sendJson(res, 200, { templates: readLayoutTemplates() });
    return true;
  }

  if (pathname === "/api/layout/templates" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const result = saveLayoutTemplate(body);
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/layout/templates/delete" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, { ok: true, templates: deleteLayoutTemplate(body.id) });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/layout/templates/apply" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，先等这次跑完再套用模板");
      const result = applyLayoutTemplate(body.id, body.sceneId);
      sendJson(res, 200, {
        ok: true,
        sceneId: result.scene.id,
        layoutStyle: result.style,
        template: result.template,
        motion: motionState(),
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/layout" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，先等这次跑完再调整布局");
      const result = setSceneLayout(String(body.sceneId || ""), body.layoutStyle || {});
      sendJson(res, 200, {
        ok: true,
        sceneId: result.scene.id,
        layoutStyle: result.style,
        key: result.key,
        motion: motionState(),
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  return false;
}
