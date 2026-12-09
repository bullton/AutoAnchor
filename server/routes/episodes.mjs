import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import {
  RUNTIME_MODES,
  maskedPrivate,
  mergeTtsConfig,
  privatePaths,
  readPrivate,
  runtimeState,
  writePrivate,
} from "../../pipeline/private.mjs";
import { createAutoDlClient, createAutoDlLeaseManager } from "../../pipeline/digital_human/providers/autodl-pro.mjs";
import {
  deleteChannel,
  getChannel,
  listChannels,
  saveChannel,
} from "../../pipeline/channels.mjs";
import {
  createEpisode,
  deleteEpisode,
  getEpisode,
  listEpisodes,
  resolveEpisodeReview,
  saveEpisodeReview,
  updateEpisode,
} from "../../pipeline/episodes.mjs";
import { writeEpisodeContract } from "../../pipeline/contracts.mjs";
import { applyQaActionToEpisode, buildQaActionFromReport } from "../../pipeline/qa-repair.mjs";
import { cleanupOldEpisodes, inspectStorageStats } from "../../pipeline/maintenance.mjs";
import { PHOTO_EXTS } from "../../pipeline/props-shared.mjs";
import {
  MATERIAL_DIR,
  PHOTO_DIR,
  PIPELINE_ROOT,
  PREVIEW_DIR,
  broadcast,
  readBody,
  readJson,
  sendJson,
  state,
  writeJson,
} from "../context.mjs";
import { ensureVoiceStudio } from "../services/config-env.mjs";
import { defaultQueue } from "../services/queue.mjs";
import { buildEpisodeConfigs } from "../services/runner.mjs";

const execFileAsync = promisify(execFile);

function probeImageDimensions(file) {
  try {
    const ffprobeBin = privatePaths().ffprobe || "ffprobe";
    const out = execFileSync(
      ffprobeBin,
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file],
      { encoding: "utf8", timeout: 10000, windowsHide: true },
    ).trim();
    const [w, h] = out.split(",").map(Number);
    if (w > 0 && h > 0) return { width: w, height: h };
  } catch {}
  return null;
}

async function runEpisodePreviewScripts(detail) {
  const { episode, paths: epPaths } = detail;
  const channel = getChannel(episode.channelId) || getChannel("default");
  const { ui: scopedUi } = buildEpisodeConfigs(channel);
  fs.mkdirSync(epPaths.artifactsDir, { recursive: true });
  writeJson(path.join(epPaths.artifactsDir, "ui.json"), scopedUi);
  if (scopedUi?.layout) {
    writeJson(path.join(epPaths.artifactsDir, "layout.json"), { version: 2, ...scopedUi.layout });
  }

  const env = {
    ...process.env,
    OD_EPISODE_DIR: epPaths.root,
    OD_OUTPUT_DIR: path.relative(PIPELINE_ROOT, epPaths.artifactsDir).replaceAll("\\", "/"),
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
  };
  const planFile = path.join(epPaths.contractsDir, "plan.json");
  const storyArgs = ["pipeline/01_storyboard.mjs", "--script", epPaths.scriptFile];
  if (fs.existsSync(planFile)) storyArgs.push("--plan", planFile);
  if (detail.series && !detail.series.autoTitle && detail.series.title) {
    storyArgs.push("--series-title", detail.series.title);
  }
  if (detail.series && !detail.series.autoTagline && detail.series.tagline) {
    storyArgs.push("--series-tagline", detail.series.tagline);
  }
  await execFileAsync(process.execPath, storyArgs, { cwd: PIPELINE_ROOT, env, windowsHide: true, timeout: 90000 });
  await execFileAsync(process.execPath, ["pipeline/01b_preview_props.mjs"], {
    cwd: PIPELINE_ROOT,
    env,
    windowsHide: true,
    timeout: 150000,
  });
  const props = readJson(path.join(epPaths.artifactsDir, "props.json"), null);
  return {
    propsPath: path.join(epPaths.artifactsDir, "props.json"),
    scenesCount: Array.isArray(props?.scenes) ? props.scenes.length : 0,
  };
}

function resolveScenePhotoPath(scene) {
  if (!scene || typeof scene !== "object") return "";
  if (scene.localPhotoPath) {
    const abs = path.isAbsolute(scene.localPhotoPath)
      ? scene.localPhotoPath
      : path.resolve(PIPELINE_ROOT, scene.localPhotoPath);
    if (fs.existsSync(abs)) return abs;
  }
  const key = String(scene.photoKey || "").trim();
  if (!key || key === "topic") return "";
  for (const dir of [PHOTO_DIR, MATERIAL_DIR]) {
    for (const ext of PHOTO_EXTS) {
      const candidate = path.join(dir, `${key}${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "";
}

export async function handleEpisodeRoutes(req, res, { pathname, url }) {
  // ---------- Runtime Mode ----------
  if (pathname === "/api/runtime" && req.method === "GET") {
    sendJson(res, 200, runtimeState());
    return true;
  }

  if (pathname === "/api/runtime" && req.method === "POST") {
    const body = await readBody(req);
    const mode = String(body.mode || "").trim().toLowerCase();
    const patch = {};
    if (mode) {
      if (!RUNTIME_MODES.includes(mode)) {
        sendJson(res, 400, { error: `无效的运行模式：${mode}` });
        return true;
      }
      patch.mode = mode;
    }
    if (body.defaultChannel !== undefined) {
      const ch = String(body.defaultChannel || "").trim().toLowerCase();
      if (ch && !getChannel(ch)) {
        sendJson(res, 400, { error: `默认频道不存在：${ch}` });
        return true;
      }
      patch.defaultChannel = ch || "default";
    }
    const prev = readPrivate();
    writePrivate({ runtime: { ...(prev.runtime || {}), ...patch } });
    const next = runtimeState();
    broadcast("runtime", next);
    sendJson(res, 200, next);
    return true;
  }

  // ---------- Channels ----------
  if (pathname === "/api/channels" && req.method === "GET") {
    sendJson(res, 200, { channels: listChannels() });
    return true;
  }

  if (pathname === "/api/channels" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const channel = saveChannel(body);
      sendJson(res, 200, { ok: true, channel, channels: listChannels() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  const chMatch = pathname.match(/^\/api\/channels\/([A-Za-z0-9_-]+)$/);
  if (chMatch && req.method === "GET") {
    const channel = getChannel(chMatch[1]);
    if (!channel) {
      sendJson(res, 404, { error: `频道不存在：${chMatch[1]}` });
      return true;
    }
    sendJson(res, 200, { channel });
    return true;
  }

  if (chMatch && req.method === "PUT") {
    const body = await readBody(req);
    try {
      const channel = saveChannel({ ...(body || {}), id: chMatch[1] });
      sendJson(res, 200, { ok: true, channel, channels: listChannels() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (chMatch && req.method === "DELETE") {
    try {
      const result = deleteChannel(chMatch[1]);
      sendJson(res, 200, { ...result, channels: listChannels() });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  // ---------- Episodes ----------
  if (pathname === "/api/episodes" && req.method === "GET") {
    const channelId = url.searchParams.get("channel") || "";
    const status = url.searchParams.get("status") || "";
    sendJson(res, 200, { episodes: listEpisodes({ channelId, status }) });
    return true;
  }

  if (pathname === "/api/episodes" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const created = createEpisode({
        channelId: body.channelId || runtimeState().defaultChannel || "default",
        episodeId: body.episodeId || body.id || "",
        script: body.script || "",
        title: body.title || body.seriesTitle || "",
        tagline: body.tagline || body.seriesTagline || "",
        workspaceDir: body.workspaceDir || "",
      });
      broadcast("episode", created.episode);
      sendJson(res, 201, {
        ok: true,
        episodeId: created.episode.id,
        channelId: created.episode.channelId,
        scriptHash: created.episode.scriptHash,
        sentences: created.sentences,
        dir: created.paths.root,
        ...(created.episode.workspaceDir ? { workspaceDir: created.episode.workspaceDir } : {}),
        episode: created.episode,
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  const epContractsMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/contracts$/);
  if (epContractsMatch && req.method === "POST") {
    const episodeId = epContractsMatch[1];
    const channelId = url.searchParams.get("channel") || "";
    const detail = getEpisode(episodeId, { channelId });
    if (!detail) {
      sendJson(res, 404, { error: `剧集不存在：${episodeId}` });
      return true;
    }
    const body = await readBody(req);
    const contractsMap = body.type
      ? { [body.type]: body.data }
      : body.contracts && typeof body.contracts === "object"
        ? body.contracts
        : body;

    const candidateKeys = ["scriptReview", "plan", "motion", "mediaReview", "publish", "qaAction",
      "script.review.v1", "storyboard.plan.v1", "motion.plan.v1", "media.review.v1", "publish.pack.v1", "qa.action.v1"];
    const entries = Object.entries(contractsMap).filter(
      ([k, v]) => candidateKeys.includes(k) && v && typeof v === "object",
    );
    if (!entries.length) {
      sendJson(res, 400, { error: "未提供有效的契约内容" });
      return true;
    }

    try {
      const applied = [];
      const warnings = [];
      const timestamps = {};
      const props = readJson(path.join(detail.paths.artifactsDir, "props.json"), null);
      const sceneIds = Array.isArray(props?.scenes) ? props.scenes.map((s) => s.id) : [];

      for (const [type, data] of entries) {
        const resContract = writeEpisodeContract(detail.paths.root, type, data, {
          scriptHash: detail.episode.scriptHash,
          sentenceCount: detail.sentences.length,
          sceneIds,
          runId: detail.episode.latestRunId || "",
        });
        applied.push(resContract.key);
        warnings.push(...(resContract.warnings || []));
        timestamps[resContract.key] = Date.now();
      }

      const patch = { contractTimestamps: timestamps };
      if (applied.includes("plan") && detail.episode.status === "draft") {
        patch.status = "planned";
      }
      if (applied.includes("plan") && body.plan?.seriesTitle && !detail.series?.title) {
        patch.title = body.plan.seriesTitle;
      }
      if (applied.includes("plan") && body.plan?.seriesTagline && !detail.series?.tagline) {
        patch.tagline = body.plan.seriesTagline;
      }
      let updatedEp = updateEpisode(detail.episode.id, patch, { channelId: detail.episode.channelId });

      let preview = null;
      const shouldPreview =
        body.refreshPreview !== false &&
        applied.some((k) => k === "plan" || k === "motion" || k === "mediaReview");
      if (shouldPreview) {
        try {
          preview = await runEpisodePreviewScripts(getEpisode(detail.episode.id, { channelId: detail.episode.channelId }));
          if (updatedEp.status === "draft") {
            updatedEp = updateEpisode(detail.episode.id, { status: "planned" }, { channelId: detail.episode.channelId });
          }
        } catch (err) {
          warnings.push(`预览生成提示：${err?.message || err}`);
        }
      }

      broadcast("episode", updatedEp);
      sendJson(res, 200, {
        ok: true,
        episodeId: updatedEp.id,
        applied,
        warnings,
        episode: updatedEp,
        previewRefreshed: Boolean(preview),
        propsPath: preview?.propsPath || "",
        scenesCount: preview?.scenesCount || 0,
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  const epReviewMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/review$/);
  if (epReviewMatch && req.method === "POST") {
    const channelId = url.searchParams.get("channel") || "";
    const body = await readBody(req);
    try {
      const result = saveEpisodeReview(epReviewMatch[1], body, { channelId });
      broadcast("episode", result.episode);
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  const epResolveMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/review\/resolve$/);
  if (epResolveMatch && req.method === "POST") {
    const channelId = url.searchParams.get("channel") || "";
    const body = await readBody(req);
    try {
      const result = resolveEpisodeReview(epResolveMatch[1], {
        channelId,
        note: body?.note || "",
        runId: body?.runId || "",
      });
      if (result.episode) broadcast("episode", result.episode);
      sendJson(res, 200, result);
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  const epMediaMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/media$/);
  if (epMediaMatch && req.method === "GET") {
    const channelId = url.searchParams.get("channel") || "";
    const detail = getEpisode(epMediaMatch[1], { channelId });
    if (!detail) {
      sendJson(res, 404, { error: `剧集不存在：${epMediaMatch[1]}` });
      return true;
    }
    const props = readJson(path.join(detail.paths.artifactsDir, "props.json"), null);
    const slides = readJson(path.join(detail.paths.artifactsDir, "slides.json"), null);
    const sourceScenes = Array.isArray(props?.scenes)
      ? props.scenes
      : Array.isArray(slides?.scenes)
        ? slides.scenes
        : [];
    const manifest = readJson(path.join(PHOTO_DIR, "manifest.json"), {});
    const scenes = sourceScenes.map((sc) => {
      const photoPath = resolveScenePhotoPath(sc);
      const dims = photoPath ? probeImageDimensions(photoPath) : null;
      const credit = manifest?.[sc.photoKey] || null;
      return {
        sceneId: sc.id,
        role: sc.role || "",
        variant: sc.variant || "",
        title: sc.title || "",
        photoKey: sc.photoKey || "",
        photoQuery: sc.photoQuery || "",
        photoSource: sc.photoSource || "network",
        photoPath,
        dimensions: dims,
        sourceInfo: credit
          ? { provider: credit.provider || "", url: credit.source || credit.url || "", author: credit.author || "" }
          : null,
      };
    });
    sendJson(res, 200, {
      ok: true,
      episodeId: detail.episode.id,
      channelId: detail.episode.channelId,
      scenes,
    });
    return true;
  }

  const epQaMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/qa$/);
  if (epQaMatch && req.method === "GET") {
    const channelId = url.searchParams.get("channel") || "";
    const detail = getEpisode(epQaMatch[1], { channelId });
    if (!detail) {
      sendJson(res, 404, { error: `剧集不存在：${epQaMatch[1]}` });
      return true;
    }
    const artDir = detail.paths.artifactsDir;
    const delivDir = detail.paths.deliverablesDir;
    const epBaseUrl = `/media/episode/${encodeURIComponent(detail.episode.channelId)}/${encodeURIComponent(detail.episode.id)}`;
    const qaReport = readJson(path.join(artDir, "qa-report.json"), null);
    const sheetPath = path.join(artDir, "qa-contact-sheet.jpg");
    const hasSheet = fs.existsSync(sheetPath);
    const sceneSheetPath = path.join(artDir, "qa-scene-sheet.jpg");
    const hasSceneSheet = fs.existsSync(sceneSheetPath);
    const finalPath = path.join(artDir, "final.mp4");

    const artEntries = fs.existsSync(artDir) ? fs.readdirSync(artDir).sort() : [];
    const masters = [];
    for (const name of artEntries.filter((n) => /^video_[A-Za-z0-9_-]+\.mp4$/.test(n))) {
      const tag = name.slice("video_".length, -".mp4".length);
      const taggedQa = readJson(path.join(artDir, `qa-report.${tag}.json`), null);
      const taggedProps = readJson(path.join(artDir, `props.${tag}.json`), null);
      const taggedSceneSheet = path.join(artDir, `qa-scene-sheet.${tag}.jpg`);
      masters.push({
        tag,
        aspectRatio: taggedProps?.meta?.aspectRatio || tag.replace("x", ":"),
        filename: name,
        path: path.join(artDir, name),
        url: `${epBaseUrl}/${name}`,
        ...(fs.existsSync(taggedSceneSheet) ? { sceneContactSheetUrl: `${epBaseUrl}/qa-scene-sheet.${tag}.jpg` } : {}),
        qaReport: taggedQa,
      });
    }
    const hintSeen = new Set();
    const repairHints = [];
    for (const srcReport of [qaReport, ...masters.map((m) => m.qaReport)].filter(Boolean)) {
      for (const h of Array.isArray(srcReport.repairHints) ? srcReport.repairHints : []) {
        const key = `${h.stage}|${h.checkId}|${h.sceneId || ""}|${h.reason}`;
        if (hintSeen.has(key)) continue;
        hintSeen.add(key);
        repairHints.push(h);
      }
    }
    const covers = [];
    for (const name of artEntries.filter((n) => /^cover_[A-Za-z0-9_-]+\.png$/.test(n))) {
      covers.push({
        id: name.slice("cover_".length, -".png".length),
        filename: name,
        path: path.join(artDir, name),
        url: `${epBaseUrl}/${name}`,
      });
    }
    const qaSummary = readJson(path.join(delivDir, "qa-summary.json"), null);
    const publishPackManifest = readJson(path.join(delivDir, "manifest.json"), null);

    sendJson(res, 200, {
      ok: true,
      episodeId: detail.episode.id,
      channelId: detail.episode.channelId,
      status: detail.episode.status,
      qaReport,
      qaSummary,
      masters,
      covers,
      publishPackManifest,
      repairHints,
      contactSheetPath: hasSheet ? sheetPath : "",
      contactSheetUrl: hasSheet ? `${epBaseUrl}/qa-contact-sheet.jpg` : "",
      sceneContactSheetPath: hasSceneSheet ? sceneSheetPath : "",
      sceneContactSheetUrl: hasSceneSheet ? `${epBaseUrl}/qa-scene-sheet.jpg` : "",
      finalVideoPath: fs.existsSync(finalPath) ? finalPath : "",
      finalVideoUrl: fs.existsSync(finalPath) ? `${epBaseUrl}/final.mp4` : "",
      deliverables: detail.deliverables.map((name) => path.join(detail.paths.deliverablesDir, name)),
      workspaceDir: detail.workspaceDir || "",
      workspaceDeliverablesDir: detail.workspaceDeliverablesDir || "",
      workspaceDeliverables: (detail.workspaceDeliverables || []).map((name) =>
        path.join(detail.workspaceDeliverablesDir, name),
      ),
      review: detail.review,
    });
    return true;
  }

  const epQaActionMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)\/qa\/apply-action$/);
  if (epQaActionMatch && req.method === "POST") {
    const channelId = url.searchParams.get("channel") || "";
    const detail = getEpisode(epQaActionMatch[1], { channelId });
    if (!detail) {
      sendJson(res, 404, { error: `剧集不存在：${epQaActionMatch[1]}` });
      return true;
    }
    const body = await readBody(req);
    try {
      let rawAction = body?.qaAction || body?.action;
      if (!rawAction || body?.fromReport === true) {
        const qaReport = readJson(path.join(detail.paths.artifactsDir, "qa-report.json"), null);
        if (!qaReport) throw new Error("该剧集暂无 qa-report.json，无法从报告生成修复动作");
        rawAction = buildQaActionFromReport(qaReport, { runId: detail.episode.latestRunId || "" });
      }
      const result = applyQaActionToEpisode(detail.episode.id, rawAction, {
        channelId: detail.episode.channelId,
        autoResolveReview: body?.autoResolveReview !== false,
      });
      broadcast("episode", result.episode);

      let queued = null;
      if (body?.enqueue === true) {
        const created = defaultQueue.enqueue([
          {
            episodeId: detail.episode.id,
            channelId: detail.episode.channelId,
            title: detail.episode.title || detail.episode.id,
            stopAt: "",
            options: {
              resume: true,
              forceStoryboard: Boolean(result.rerunHint?.forceStoryboard),
              forceAll: false,
              reuseVoice: true,
              reuseDigitalHuman: true,
              source: body?.source || "qa-repair",
            },
          },
        ]);
        const updated = updateEpisode(detail.episode.id, { status: "queued" }, { channelId: detail.episode.channelId });
        broadcast("episode", updated);
        queued = {
          queueItemId: created[0].id,
          position: created[0].position,
          queue: defaultQueue.snapshot(),
        };
      }
      sendJson(res, 200, { ...result, ...(queued ? { queued } : {}) });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  // ---------- Maintenance & Storage Cleanup ----------
  if (pathname === "/api/maintenance/storage" && req.method === "GET") {
    const priv = readPrivate();
    const retentionParam = url.searchParams.get("retentionDays");
    const retentionDays = retentionParam !== null && retentionParam !== ""
      ? Number(retentionParam)
      : Number(priv.maintenance?.retentionDays ?? 7);
    const includeTtsCache = url.searchParams.get("includeTtsCache") === "1";
    sendJson(res, 200, inspectStorageStats({ retentionDays, includeTtsCache }));
    return true;
  }

  if (pathname === "/api/maintenance/cleanup" && req.method === "POST") {
    const body = await readBody(req);
    const priv = readPrivate();
    const retentionDays = body?.retentionDays !== undefined
      ? Number(body.retentionDays)
      : Number(priv.maintenance?.retentionDays ?? 7);
    try {
      const result = cleanupOldEpisodes({
        episodeId: String(body?.episodeId || "").trim(),
        channelId: String(body?.channelId || "").trim(),
        retentionDays,
        dryRun: body?.dryRun === true,
        includeTtsCache: body?.includeTtsCache === true,
      });
      sendJson(res, 200, result);
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  const epMatch = pathname.match(/^\/api\/episodes\/([A-Za-z0-9_-]+)$/);
  if (epMatch && req.method === "GET") {
    const channelId = url.searchParams.get("channel") || "";
    const detail = getEpisode(epMatch[1], { channelId });
    if (!detail) {
      sendJson(res, 404, { error: `剧集不存在：${epMatch[1]}` });
      return true;
    }
    sendJson(res, 200, detail);
    return true;
  }

  if (epMatch && req.method === "PATCH") {
    const channelId = url.searchParams.get("channel") || "";
    const body = await readBody(req);
    try {
      const updated = updateEpisode(epMatch[1], body, { channelId });
      broadcast("episode", updated);
      sendJson(res, 200, { ok: true, episode: updated });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  if (epMatch && req.method === "DELETE") {
    const channelId = url.searchParams.get("channel") || "";
    if (state.activeJob?.episodeId === epMatch[1].toLowerCase()) {
      sendJson(res, 409, { error: "剧集任务运行中，无法删除" });
      return true;
    }
    try {
      const result = deleteEpisode(epMatch[1], { channelId });
      sendJson(res, 200, result);
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  // ---------- Queue ----------
  if (pathname === "/api/queue" && req.method === "GET") {
    sendJson(res, 200, defaultQueue.snapshot());
    return true;
  }

  if (pathname === "/api/queue/enqueue" && req.method === "POST") {
    const body = await readBody(req);
    const rawItems = Array.isArray(body) ? body : Array.isArray(body.items) ? body.items : [body];
    if (!rawItems.length) {
      sendJson(res, 400, { error: "入队列表不能为空" });
      return true;
    }
    try {
      const entries = rawItems.map((entry) => {
        const epId = String(entry?.episodeId || "").trim();
        if (!epId) throw new Error("队列入队项缺少 episodeId");
        const detail = getEpisode(epId, { channelId: entry.channelId || "" });
        if (!detail) throw new Error(`剧集不存在：${epId}`);
        return {
          episodeId: detail.episode.id,
          channelId: detail.episode.channelId,
          title: detail.episode.title || detail.episode.id,
          stopAt: entry.stopAt === "preview" ? "preview" : "",
          options: {
            resume: entry.resume !== false,
            forceStoryboard: entry.forceStoryboard === true,
            forceAll: entry.forceAll === true,
            reuseVoice: entry.reuseVoice !== false,
            reuseDigitalHuman: entry.reuseDigitalHuman !== false,
            config: {
              ...(entry.config && typeof entry.config === "object" ? entry.config : {}),
              ...(Array.isArray(entry.targets) ? { targets: entry.targets } : {}),
              ...(entry.renderCovers !== undefined ? { renderCovers: entry.renderCovers !== false } : {}),
              ...(entry.bgm && typeof entry.bgm === "object" ? { bgm: entry.bgm } : {}),
              ...(entry.safeZone ? { ui: { ...(entry.config?.ui || {}), safeZone: entry.safeZone } } : {}),
            },
            source: entry.source || "queue",
          },
        };
      });

      const created = defaultQueue.enqueue(entries);
      for (const item of created) {
        if (item.status === "queued" && item.episodeId) {
          try {
            const ep = updateEpisode(item.episodeId, { status: "queued" }, { channelId: item.channelId });
            broadcast("episode", ep);
          } catch {}
        }
      }
      sendJson(res, 202, {
        ok: true,
        items: created,
        queueItemId: created[0].id,
        position: created[0].position,
        queue: defaultQueue.snapshot(),
      });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  const qCancelMatch = pathname.match(/^\/api\/queue\/([A-Za-z0-9_-]+)\/cancel$/);
  if (qCancelMatch && req.method === "POST") {
    try {
      const item = defaultQueue.cancel(qCancelMatch[1]);
      if (item.episodeId && item.status === "canceled") {
        try {
          const ep = updateEpisode(item.episodeId, { status: "planned" }, { channelId: item.channelId });
          broadcast("episode", ep);
        } catch {}
      }
      sendJson(res, 200, { ok: true, item, queue: defaultQueue.snapshot() });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 409;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  const qRetryMatch = pathname.match(/^\/api\/queue\/([A-Za-z0-9_-]+)\/retry$/);
  if (qRetryMatch && req.method === "POST") {
    try {
      const item = defaultQueue.retry(qRetryMatch[1]);
      if (item.episodeId && item.status === "queued") {
        try {
          const ep = updateEpisode(item.episodeId, { status: "queued", error: "" }, { channelId: item.channelId });
          broadcast("episode", ep);
        } catch {}
      }
      sendJson(res, 202, { ok: true, item, queue: defaultQueue.snapshot() });
    } catch (err) {
      const code = /不存在/.test(err?.message || "") ? 404 : 409;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/tts/preview-sentence" && req.method === "POST") {
    const body = await readBody(req);
    const text = String(body?.text || "").trim();
    if (!text) {
      sendJson(res, 400, { error: "请提供需要试听的句子文本" });
      return true;
    }
    const channelId = String(body.channelId || runtimeState().defaultChannel || "default").trim();
    const episodeId = String(body.episodeId || "").trim();
    const detail = episodeId ? getEpisode(episodeId, { channelId }) : null;
    const channel = getChannel(detail?.episode?.channelId || channelId) || getChannel("default");
    const { tts } = buildEpisodeConfigs(channel, {
      ...(body.provider ? { provider: body.provider } : {}),
    });
    const provider = String(body.provider || tts.provider || "voicestudio");
    if (provider === "voicestudio") {
      const vs = await ensureVoiceStudio().catch(() => ({ ok: false, error: "VoiceStudio 不可用" }));
      if (!vs.ok) {
        sendJson(res, 503, { error: vs.error || "VoiceStudio 服务未启动" });
        return true;
      }
    }

    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const stampHash = crypto.createHash("sha1").update(`${provider}:${channel?.id}:${text}:${Date.now()}`).digest("hex").slice(0, 12);
    const outName = `sentence-preview-${stampHash}.wav`;
    const outWav = path.join(PREVIEW_DIR, outName);
    const tmpCfg = path.join(PREVIEW_DIR, `.tts-preview-${stampHash}.json`);
    const merged = mergeTtsConfig(tts);
    const pronDict = {
      ...(channel?.pronunciationDict || {}),
      ...(body.pronunciationDict && typeof body.pronunciationDict === "object" ? body.pronunciationDict : {}),
    };
    if (Object.keys(pronDict).length) merged.pronunciationDict = pronDict;
    writeJson(tmpCfg, merged);

    const pyBin = privatePaths().python || "python";
    const pyArgs = [
      "pipeline/02_tts.py",
      "--config",
      tmpCfg,
      "--provider",
      provider,
      "--preview-text",
      text,
      "--out-wav",
      outWav,
      "--sentence-cache",
      ...(body.force ? ["--force-line"] : []),
    ];
    try {
      const { stdout } = await execFileAsync(pyBin, pyArgs, {
        cwd: PIPELINE_ROOT,
        env: {
          ...process.env,
          ...(detail ? { OD_EPISODE_DIR: detail.paths.root } : {}),
          PYTHONUTF8: "1",
          PYTHONIOENCODING: "utf-8",
        },
        windowsHide: true,
        timeout: 120000,
      });
      const lines = String(stdout || "").trim().split(/\r?\n/).filter(Boolean);
      let parsed = {};
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        try {
          parsed = JSON.parse(lines[i]);
          if (parsed && parsed.ok) break;
        } catch {}
      }
      sendJson(res, 200, {
        ok: true,
        provider,
        cached: Boolean(parsed.cached),
        duration: Number(parsed.duration) || 0,
        ttsText: parsed.ttsText || text,
        audioUrl: `/media/preview/${outName}`,
      });
    } catch (err) {
      sendJson(res, 500, { error: err?.stderr?.trim() || err?.message || "单句试听失败" });
    } finally {
      fs.rmSync(tmpCfg, { force: true });
    }
    return true;
  }

  if (pathname === "/api/digital-human/autodl/status" && req.method === "GET") {
    const masked = maskedPrivate();
    const leaseFile = path.join(PIPELINE_ROOT, "output", ".autodl-lease.json");
    const lease = fs.existsSync(leaseFile) ? readJson(leaseFile, null) : null;
    sendJson(res, 200, {
      ok: true,
      autodl: masked.autodl,
      lease,
    });
    return true;
  }

  if (pathname === "/api/digital-human/autodl/stop" && req.method === "POST") {
    const priv = readPrivate();
    const autodl = priv.autodl || {};
    const tokenEnv = String(autodl.tokenEnv || "AUTODL_DEV_TOKEN").trim();
    const devToken = String(autodl.devToken || process.env[tokenEnv] || "").trim();
    const leaseFile = path.join(PIPELINE_ROOT, "output", ".autodl-lease.json");
    const mgr = createAutoDlLeaseManager({
      leaseFile,
      client: devToken ? createAutoDlClient({ apiBase: autodl.apiBase, devToken }) : null,
    });
    try {
      const result = await mgr.stopNow();
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
    return true;
  }

  return false;
}
