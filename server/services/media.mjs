import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { assertPublicHost, parseSafeHttpsUrl, readLimitedBuffer } from "../../pipeline/net-guard.mjs";
import { HAS_CJK, buildSceneChineseQuery, isOffTopicAudienceQuery } from "../../pipeline/photo-query.mjs";
import { readVideoSpec, resolvePhotoOrientation } from "../../pipeline/config.mjs";
import {
  LAYOUT_TEMPLATE_FILE,
  MATERIAL_DIR,
  MATERIAL_FILE,
  PHOTO_DIR,
  PHOTO_OVERRIDE_FILE,
  PIPELINE_ROOT,
  PROPS_FILE,
  REMOTION_DIR,
  SCENE_LAYOUT_FILE,
  SCRIPT_FILE,
  SLIDES_FILE,
  clampNum,
  fileOk,
  loadSeries,
  probeImageAspect,
  readJson,
  sendJson,
  writeJson,
} from "../context.mjs";

export function readMaterialManifest() {
  const data = readJson(MATERIAL_FILE, null);
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .filter((item) => item && typeof item.key === "string" && typeof item.file === "string")
    .map((item) => ({
      id: String(item.id || item.key),
      key: item.key,
      file: path.basename(item.file),
      name: String(item.name || item.file),
      chapter: String(item.chapter || "未分章").trim() || "未分章",
      size: Number(item.size) || 0,
      mtime: Number(item.mtime) || 0,
      createdAt: Number(item.createdAt) || 0,
    }));
}

export function writeMaterialManifest(items) {
  writeJson(MATERIAL_FILE, {
    version: 1,
    updatedAt: Date.now(),
    items: items.map((item, index) => ({ ...item, order: index })),
  });
}

export function materialsHash() {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(MATERIAL_FILE)).digest("hex").slice(0, 16);
  } catch {
    return "";
  }
}

export function chapterNamesFromScript() {
  const names = [];
  try {
    const text = fs.readFileSync(SCRIPT_FILE, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const clean = line.trim().replace(/^#+\s*/, "");
      if (!clean || clean.length > 24 || /[。！？!?；;]/.test(clean)) continue;
      const chapter = clean.match(/^(?:第[一二三四五六七八九十百]+[章节篇]\s*)?(.{2,12}(?:篇|章|节))$/);
      if (chapter) names.push(chapter[1].trim());
    }
  } catch {}
  return names;
}

export function knownMaterialChapters(includeManifest = true) {
  const names = [];
  const props = readJson(PROPS_FILE, null);
  for (const scene of props?.scenes || []) {
    const chapter = String(scene.chapter || "").trim();
    if (chapter && chapter !== "未分章") names.push(chapter);
    const bar = String(scene.barTitle || "").trim();
    if (bar && !["开场", "行动建议", "专题", "收尾", "结尾"].includes(bar)) names.push(bar);
  }
  if (includeManifest) for (const item of readMaterialManifest()) names.push(item.chapter);
  names.push(...chapterNamesFromScript());
  return [...new Set(names.filter((name) => name && name !== "未分章"))];
}

export function materialChapterAliases(name) {
  const clean = String(name || "").trim();
  const base = clean.replace(/[篇章节]$/u, "");
  return [...new Set([clean, base].filter((item) => item.length >= 2))].sort((a, b) => b.length - a.length);
}

export function detectMaterialChapter(name, known = knownMaterialChapters()) {
  const base = path.basename(String(name || ""), path.extname(String(name || "")));
  const clean = base.replace(/^[#\s]+/, "").trim();
  for (const chapter of [...known].sort((a, b) => b.length - a.length)) {
    if (chapter && materialChapterAliases(chapter).some((alias) => clean.includes(alias))) return chapter;
  }
  const suffix = clean.match(/[\u4e00-\u9fa5]{2,12}(?:篇|章|节)/u);
  return suffix ? suffix[0] : "未分章";
}

export function publicMaterial(item) {
  return {
    id: item.id,
    key: item.key,
    name: item.name,
    chapter: item.chapter,
    size: item.size,
    mtime: item.mtime,
    file: item.file,
    src: `/media/materials/${encodeURIComponent(item.file)}`,
  };
}

export function listMaterials() {
  const items = readMaterialManifest()
    .slice()
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const chapters = [];
  const seen = new Map();
  for (const item of items) {
    if (!seen.has(item.chapter)) {
      const entry = { name: item.chapter, count: 0, items: [] };
      seen.set(item.chapter, entry);
      chapters.push(entry);
    }
    const entry = seen.get(item.chapter);
    entry.count += 1;
    entry.items.push(publicMaterial(item));
  }
  return { items: items.map(publicMaterial), chapters, chapterOptions: knownMaterialChapters(), hash: materialsHash() };
}

export function removeMaterialFiles(item) {
  for (const dir of [MATERIAL_DIR, PHOTO_DIR]) {
    for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
      try {
        fs.rmSync(path.join(dir, `${item.key}${ext}`), { force: true });
      } catch {}
    }
    try {
      fs.rmSync(path.join(dir, item.file), { force: true });
    } catch {}
  }
}

export function resolvePhotoAsset(key) {
  const clean = String(key || "").trim();
  if (!clean || clean === "topic") return null;
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const src = path.join(PHOTO_DIR, `${clean}${ext}`);
    if (!fileOk(src, 2)) continue;
    const name = `${clean}${ext}`;
    try {
      fs.mkdirSync(path.join(REMOTION_DIR, "public", "photos"), { recursive: true });
      fs.copyFileSync(src, path.join(REMOTION_DIR, "public", "photos", name));
    } catch {}
    return { photo: `photos/${name}`, file: src };
  }
  return null;
}

export async function restoreSceneNetwork(scene) {
  const key = String(scene.networkPhotoKey || "").trim();
  if (!key) throw new Error("这一幕没有保存网络配图，请先更新一次分镜");
  let asset = resolvePhotoAsset(key);
  if (!asset && key !== "topic") {
    try {
      const photos = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "photos.mjs")).href);
      await photos.fetchMissingPhotos(
        PIPELINE_ROOT,
        [{ key, query: scene.networkPhotoQuery || key.replace(/-/g, " "), wikiTitle: scene.networkWikiTitle || "" }],
        () => {},
      );
      asset = resolvePhotoAsset(key);
    } catch {}
  }
  scene.photoKey = key;
  scene.photoQuery = scene.networkPhotoQuery || "";
  scene.wikiTitle = scene.networkWikiTitle || "";
  scene.chapter = "";
  scene.materialName = "";
  scene.photoSource = "network";
  scene.photo = asset?.photo || null;
  scene.photoAspect = asset ? probeImageAspect(asset.file) : null;
  return scene;
}

export function restoreSceneMaterial(scene, previous) {
  const key = String(previous?.photoKey || "").trim();
  if (!key) throw new Error("没有可恢复的素材图");
  const asset = resolvePhotoAsset(key);
  scene.photoKey = key;
  scene.photoQuery = previous.photoQuery || "";
  scene.wikiTitle = previous.wikiTitle || "";
  scene.chapter = previous.chapter || "";
  scene.materialName = previous.materialName || "";
  scene.photoSource = "material";
  scene.photo = asset?.photo || null;
  scene.photoAspect = asset ? probeImageAspect(asset.file) : null;
  return scene;
}

export function syncSlidesPhoto(scene) {
  const slides = readJson(SLIDES_FILE, null);
  const slideScene = (slides?.scenes || []).find((item) => String(item.id || "") === String(scene.id || ""));
  if (!slideScene) return;
  slideScene.photoKey = scene.photoKey;
  slideScene.photoQuery = scene.photoQuery;
  slideScene.wikiTitle = scene.wikiTitle;
  slideScene.chapter = scene.chapter;
  slideScene.materialName = scene.materialName;
  slideScene.photoSource = scene.photoSource;
  slideScene.networkPhotoKey = scene.networkPhotoKey;
  slideScene.networkPhotoQuery = scene.networkPhotoQuery;
  slideScene.networkWikiTitle = scene.networkWikiTitle;
  writeJson(SLIDES_FILE, slides);
}

export async function setScenePhotoSource(sceneId, source) {
  if (source !== "network" && source !== "material") throw new Error("暂不支持这个图片来源");
  const props = readJson(PROPS_FILE, null);
  const propScenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const propScene = propScenes.find((scene) => String(scene.id || "") === String(sceneId || ""));
  if (!propScene) throw new Error("找不到这一幕，请先更新分镜");
  const scriptHash = String(props?.meta?.scriptHash || "");
  if (!scriptHash) throw new Error("分镜版本信息缺失，请先更新分镜");
  const saved = readJson(PHOTO_OVERRIDE_FILE, null);
  const overrides = saved?.scriptHash === scriptHash && saved.scenes && typeof saved.scenes === "object" ? saved : { scriptHash, scenes: {} };
  overrides.scriptHash = scriptHash;
  overrides.materialsHash = materialsHash();
  const existing = overrides.scenes[propScene.id] || {};
  if (source === "network") {
    const previous = existing.previous?.materialName
      ? existing.previous
      : propScene.materialName
        ? {
            chapter: propScene.chapter || "",
            materialName: propScene.materialName || "",
            photoKey: propScene.photoKey || "",
            photoQuery: propScene.photoQuery || "",
            wikiTitle: propScene.wikiTitle || "",
          }
        : null;
    await restoreSceneNetwork(propScene);
    overrides.scenes[propScene.id] = {
      source: "network",
      previous,
      network: {
        photoKey: propScene.networkPhotoKey || "",
        photoQuery: propScene.networkPhotoQuery || "",
        wikiTitle: propScene.networkWikiTitle || "",
      },
    };
  } else {
    if (!existing.previous) throw new Error("没有可恢复的素材图");
    restoreSceneMaterial(propScene, existing.previous);
    overrides.scenes[propScene.id] = { source: "material", previous: existing.previous };
  }

  writeJson(PROPS_FILE, props);
  syncSlidesPhoto(propScene);
  writeJson(PHOTO_OVERRIDE_FILE, overrides);
  return propScene;
}

export async function sceneNetworkQuery(sceneId, fallback = "") {
  const props = readJson(PROPS_FILE, null);
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const idx = scenes.findIndex((item) => String(item.id || "") === String(sceneId || ""));
  const scene = idx >= 0 ? scenes[idx] : null;
  if (!scene) throw new Error("找不到这一幕，请先更新分镜");
  const explicit = String(fallback || "").trim();
  if (explicit) return explicit;
  const existing = String(scene.networkPhotoQuery || scene.photoQuery || "").trim();
  if (existing && HAS_CJK.test(existing) && !isOffTopicAudienceQuery(existing)) {
    return existing;
  }
  const latestSeries = loadSeries();
  const chineseFallback = buildSceneChineseQuery(scene, {
    seriesTitle: latestSeries.title || props?.meta?.seriesTitle || "",
    seriesTagline: latestSeries.tagline || props?.meta?.seriesTagline || "",
    index: idx,
    total: scenes.length,
  });
  const query = chineseFallback || existing || String(scene.networkPhotoKey || scene.photoKey || "").replace(/-/g, " ").trim();
  if (!query) throw new Error("请先填写搜索词");
  return query;
}

export async function searchSceneNetwork(sceneId, query, source = "auto", orientation = "", avoidText = undefined) {
  const clean = await sceneNetworkQuery(sceneId, query);
  const spec = readVideoSpec();
  const effectiveOrientation = orientation
    ? resolvePhotoOrientation(orientation, spec.aspectRatio)
    : spec.effectiveOrientation;
  const effectiveAvoidText = avoidText === undefined ? spec.avoidTextPhotos : Boolean(avoidText);
  const photos = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "photos.mjs")).href);
  const candidates = await photos.searchPhotoCandidates(clean, 12, {
    provider: source,
    orientation: effectiveOrientation,
    avoidText: effectiveAvoidText,
  });
  return { query: clean, orientation: effectiveOrientation, avoidText: effectiveAvoidText, candidates };
}

export function networkPhotoTitle(value) {
  return String(value || "")
    .replace(/^File:/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_\s]+/g, " ")
    .trim()
    .toLowerCase();
}

export async function reassignSceneNetwork(sceneId, query = "", orientation = "", avoidText = undefined) {
  const props = readJson(PROPS_FILE, null);
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const scene = scenes.find((item) => String(item.id || "") === String(sceneId || ""));
  if (!scene) throw new Error("找不到这一幕，请先更新分镜");
  const clean = String(
    query || scene.networkPhotoQuery || scene.photoQuery || String(scene.networkPhotoKey || scene.photoKey || "").replace(/-/g, " "),
  ).trim();
  if (!clean) throw new Error("这一幕没有可用的搜索词，请用「换网络素材」手动搜索");
  const spec = readVideoSpec();
  const effectiveOrientation = orientation
    ? resolvePhotoOrientation(orientation, spec.aspectRatio)
    : spec.effectiveOrientation;
  const effectiveAvoidText = avoidText === undefined ? spec.avoidTextPhotos : Boolean(avoidText);
  const photos = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "photos.mjs")).href);
  const candidates = await photos.searchPhotoCandidates(clean, 16, {
    orientation: effectiveOrientation,
    avoidText: effectiveAvoidText,
  });
  if (!candidates.length) throw new Error("没有找到新的候选图，试试换关键词");
  const currentTitle = networkPhotoTitle(scene.wikiTitle || scene.networkWikiTitle || scene.photoKey);
  const usedTitles = new Set(scenes.map((item) => networkPhotoTitle(item.wikiTitle)).filter(Boolean));
  const isDifferent = (item) => networkPhotoTitle(item.fileTitle || item.title) !== currentTitle;
  const unused = candidates.filter((item) => {
    const title = networkPhotoTitle(item.fileTitle || item.title);
    return title && title !== currentTitle && !usedTitles.has(title);
  });
  const pool = unused.length ? unused : candidates.filter(isDifferent);
  if (!pool.length) throw new Error("这一幕没有更多可替换的新图片了，换个搜索词试试");
  const candidate = pool[0];
  const updated = await setSceneNetworkPhoto(sceneId, candidate, clean);
  return {
    scene: updated,
    query: clean,
    candidate: { title: candidate.fileTitle || candidate.title, thumb: candidate.thumb },
    remaining: Math.max(0, pool.length - 1),
  };
}

export async function setSceneNetworkPhoto(sceneId, candidate, query) {
  const fileTitle = String(candidate?.fileTitle || candidate?.title || "").trim();
  if (!fileTitle) throw new Error("缺少候选图片信息，请重新搜索");
  const props = readJson(PROPS_FILE, null);
  const propScenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const propScene = propScenes.find((scene) => String(scene.id || "") === String(sceneId || ""));
  if (!propScene) throw new Error("找不到这一幕，请先更新分镜");
  const scriptHash = String(props?.meta?.scriptHash || "");
  if (!scriptHash) throw new Error("分镜版本信息缺失，请先更新分镜");
  const photos = await import(pathToFileURL(path.join(PIPELINE_ROOT, "pipeline", "photos.mjs")).href);
  const key = `net-${String(propScene.id || "scene").replace(/[^a-z0-9]/gi, "").slice(0, 12)}-${crypto.randomBytes(3).toString("hex")}`;
  const saved = await photos.savePhotoCandidate(PIPELINE_ROOT, key, { ...candidate, fileTitle });
  if (!saved?.bytes) throw new Error("图片下载失败，换个候选试试");
  const asset = resolvePhotoAsset(key);
  if (!asset) throw new Error("图片保存失败，换个候选试试");
  const savedOverrides = readJson(PHOTO_OVERRIDE_FILE, null);
  const overrides =
    savedOverrides?.scriptHash === scriptHash && savedOverrides.scenes && typeof savedOverrides.scenes === "object"
      ? savedOverrides
      : { scriptHash, scenes: {} };
  overrides.scriptHash = scriptHash;
  overrides.materialsHash = materialsHash();
  const existing = overrides.scenes[propScene.id] || {};
  const previous =
    existing.previous?.materialName
      ? existing.previous
      : propScene.materialName || propScene.photoSource === "material"
        ? {
            chapter: propScene.chapter || "",
            materialName: propScene.materialName || "",
            photoKey: propScene.photoKey || "",
            photoQuery: propScene.photoQuery || "",
            wikiTitle: propScene.wikiTitle || "",
          }
        : null;
  const domain = /^File:/i.test(fileTitle) ? fileTitle.replace(/^File:/i, "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") : fileTitle;
  const networkQuery = String(query || propScene.networkPhotoQuery || "").trim();
  propScene.networkPhotoKey = key;
  propScene.networkPhotoQuery = networkQuery;
  propScene.networkWikiTitle = domain;
  propScene.photoKey = key;
  propScene.photoQuery = networkQuery;
  propScene.wikiTitle = domain;
  propScene.chapter = "";
  propScene.materialName = "";
  propScene.photoSource = "network";
  propScene.photo = asset.photo;
  propScene.photoAspect = probeImageAspect(asset.file);
  overrides.scenes[propScene.id] = {
    source: "network",
    previous,
    network: { photoKey: key, photoQuery: networkQuery, wikiTitle: domain },
  };
  writeJson(PROPS_FILE, props);
  syncSlidesPhoto(propScene);
  writeJson(PHOTO_OVERRIDE_FILE, overrides);
  return propScene;
}

export const SCENE_PRESETS = new Set(["full", "top", "left"]);
export const SCENE_ALIGNS = new Set(["left", "center", "right"]);

export function sceneLayoutDefaults(preset = "full") {
  return {
    photoScale: 1,
    photoX: 50,
    photoY: 42,
    contentX: 0,
    contentY: preset === "full" ? 75 : 0,
    contentAlign: "left",
  };
}

export function normalizeSceneLayout(raw = {}) {
  const preset = SCENE_PRESETS.has(raw.preset) ? raw.preset : "full";
  const base = sceneLayoutDefaults(preset);
  return {
    preset,
    photoScale: Math.round(clampNum(raw.photoScale, 1, 1.8, base.photoScale) * 100) / 100,
    photoX: Math.round(clampNum(raw.photoX, 0, 100, base.photoX)),
    photoY: Math.round(clampNum(raw.photoY, 0, 100, base.photoY)),
    contentX: Math.round(clampNum(raw.contentX, 0, 100, base.contentX)),
    contentY: Math.round(clampNum(raw.contentY, 0, 100, base.contentY)),
    contentAlign: SCENE_ALIGNS.has(raw.contentAlign) ? raw.contentAlign : base.contentAlign,
  };
}

export function sceneLayoutKey(scene = {}) {
  const chapter = String(scene.chapter || "").trim();
  if (chapter && chapter !== "未分章") return `chapter:${chapter}`;
  return `scene:${scene.id || ""}`;
}

export function readSceneLayouts(scriptHash) {
  const saved = readJson(SCENE_LAYOUT_FILE, null);
  if (!saved || saved.scriptHash !== scriptHash || !saved.layouts || typeof saved.layouts !== "object") {
    return { version: 1, scriptHash, layouts: {} };
  }
  return { version: 1, scriptHash, layouts: saved.layouts };
}

export function applySceneLayoutsToProps(props) {
  if (!props || !Array.isArray(props.scenes)) return props;
  const data = readSceneLayouts(props.meta?.scriptHash || "");
  for (const scene of props.scenes) {
    const layout = data.layouts[sceneLayoutKey(scene)];
    scene.layoutStyle = layout ? normalizeSceneLayout(layout) : null;
  }
  return props;
}

export function setSceneLayout(sceneId, rawStyle) {
  const props = readJson(PROPS_FILE, null);
  if (!props || !Array.isArray(props.scenes)) throw new Error("还没有分镜，先生成一次分镜");
  const scene = props.scenes.find((item) => item.id === sceneId);
  if (!scene) throw new Error("没有找到这一幕");
  const style = normalizeSceneLayout(rawStyle || {});
  const scriptHash = props.meta?.scriptHash || "";
  const data = readSceneLayouts(scriptHash);
  data.layouts[sceneLayoutKey(scene)] = style;
  writeJson(SCENE_LAYOUT_FILE, data);
  applySceneLayoutsToProps(props);
  writeJson(PROPS_FILE, props);
  return { scene, style, key: sceneLayoutKey(scene) };
}

export function readLayoutTemplates() {
  const saved = readJson(LAYOUT_TEMPLATE_FILE, null);
  const list = Array.isArray(saved?.templates) ? saved.templates : [];
  return list
    .filter((item) => item && typeof item.id === "string")
    .map((item) => ({
      id: item.id,
      name: String(item.name || "未命名模板").slice(0, 40),
      style: normalizeSceneLayout(item.style || {}),
      createdAt: Number(item.createdAt) || 0,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function writeLayoutTemplates(templates) {
  writeJson(LAYOUT_TEMPLATE_FILE, {
    version: 1,
    templates: templates.slice(0, 60).map((item) => ({
      id: item.id,
      name: item.name,
      style: item.style,
      createdAt: item.createdAt,
    })),
  });
}

export function saveLayoutTemplate(body = {}) {
  const name = String(body.name || "").trim().slice(0, 40);
  if (!name) throw new Error("先给模板起个名字");
  const templates = readLayoutTemplates();
  const style = normalizeSceneLayout(body.style || body.layoutStyle || {});
  const item = {
    id: `tpl-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
    name,
    style,
    createdAt: Date.now(),
  };
  templates.unshift(item);
  writeLayoutTemplates(templates);
  return { template: item, templates: readLayoutTemplates() };
}

export function deleteLayoutTemplate(id) {
  const clean = String(id || "");
  const templates = readLayoutTemplates().filter((item) => item.id !== clean);
  writeLayoutTemplates(templates);
  return templates;
}

export function applyLayoutTemplate(id, sceneId) {
  const template = readLayoutTemplates().find((item) => item.id === String(id || ""));
  if (!template) throw new Error("模板不存在");
  const result = setSceneLayout(String(sceneId || ""), template.style);
  return { template, ...result };
}

export const IMAGE_PROXY_HOSTS = new Set([
  "api.openverse.org",
  "commons.wikimedia.org",
  "upload.wikimedia.org",
  "thumb.wikimedia.org",
]);
export const IMAGE_PROXY_UA = "OralVideoPipeline/1.0 (local project)";
export const IMAGE_PROXY_BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
export const IMAGE_PROXY_EXTRA = new Map();
export const IMAGE_PROXY_EXTRA_TTL = 60 * 60 * 1000;

/** 只放行本次搜索结果里出现过的图片主机，避免把代理变成任意 URL 抓取器 */
export function allowImageProxy(raw) {
  const target = parseSafeHttpsUrl(raw);
  if (!target) return null;
  IMAGE_PROXY_EXTRA.set(target.hostname.toLowerCase(), Date.now() + IMAGE_PROXY_EXTRA_TTL);
  return target;
}

export function imageProxyTarget(raw) {
  const target = parseSafeHttpsUrl(raw);
  if (!target) return null;
  const host = target.hostname.toLowerCase();
  const allowedUntil = IMAGE_PROXY_EXTRA.get(host) || 0;
  if (!IMAGE_PROXY_HOSTS.has(host) && allowedUntil < Date.now()) return null;
  return target;
}

const IMAGE_PROXY_MAX_BYTES = 15 * 1024 * 1024;
const IMAGE_PROXY_MAX_REDIRECTS = 5;

export async function proxyImage(req, res, raw) {
  const target = imageProxyTarget(raw);
  if (!target) {
    sendJson(res, 400, { error: "不支持的图片地址" });
    return;
  }
  let current = target;
  try {
    await assertPublicHost(current);
  } catch (err) {
    sendJson(res, 400, { error: err?.message || "不支持的图片地址" });
    return;
  }

  let upstream = null;
  for (let hop = 0; hop <= IMAGE_PROXY_MAX_REDIRECTS; hop += 1) {
    const baiduHost = /baidu\.com|bdimg\.com|bcebos\.com/i.test(current.hostname);
    const headers = {
      "User-Agent": baiduHost ? IMAGE_PROXY_BROWSER_UA : IMAGE_PROXY_UA,
      Accept: "*/*",
    };
    if (baiduHost) headers.Referer = "https://image.baidu.com/";
    try {
      upstream = await fetch(current, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      sendJson(res, 502, { error: `图片源连接失败：${err?.message || err}` });
      return;
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      try {
        await upstream.body?.cancel?.();
      } catch {}
      const location = upstream.headers.get("location");
      if (!location) {
        sendJson(res, 502, { error: "图片源重定向缺少目标地址" });
        return;
      }
      if (hop >= IMAGE_PROXY_MAX_REDIRECTS) {
        sendJson(res, 502, { error: "图片源重定向次数过多" });
        return;
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, current);
      } catch {
        sendJson(res, 502, { error: "图片源重定向地址无效" });
        return;
      }
      const safeNext = parseSafeHttpsUrl(nextUrl.href);
      if (!safeNext) {
        sendJson(res, 502, { error: "图片源重定向到不受支持的地址" });
        return;
      }
      try {
        await assertPublicHost(safeNext);
      } catch (err) {
        sendJson(res, 502, { error: err?.message || "图片源重定向到受限网络" });
        return;
      }
      current = safeNext;
      continue;
    }
    break;
  }

  if (!upstream || !upstream.ok) {
    sendJson(res, 502, { error: `图片源返回 ${upstream ? upstream.status : 502}` });
    return;
  }
  const type = String(upstream.headers.get("content-type") || "");
  if (!/^image\//i.test(type)) {
    try {
      await upstream.body?.cancel?.();
    } catch {}
    sendJson(res, 502, { error: `图片源返回了非图片内容：${type || "未知"}` });
    return;
  }
  if (req.method === "HEAD") {
    try {
      await upstream.body?.cancel?.();
    } catch {}
    const headers = {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400",
    };
    const len = upstream.headers.get("content-length");
    if (len) headers["Content-Length"] = len;
    res.writeHead(200, headers);
    res.end();
    return;
  }
  let buffer;
  try {
    buffer = await readLimitedBuffer(upstream, IMAGE_PROXY_MAX_BYTES);
  } catch (err) {
    const status = /超过上限/.test(String(err?.message || "")) ? 413 : 502;
    sendJson(res, status, { error: err?.message || "读取图片失败" });
    return;
  }
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": buffer.length,
    "Cache-Control": "public, max-age=86400",
  });
  res.end(buffer);
}
