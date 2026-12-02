import fs from "node:fs";
import {
  PLAN_FILE,
  PREVIEW_DIR,
  PROPS_FILE,
  loadSeries,
  motionLib,
  planLib,
  readBody,
  readJson,
  safeFile,
  sendJson,
  serveFile,
  state,
  syncAutoSeriesFromGeneratedMeta,
} from "../context.mjs";
import { currentConfigs } from "../services/config-env.mjs";
import { listMaterials } from "../services/media.mjs";
import {
  applyMotion,
  autoMotionAction,
  episodeMotionState,
  episodeStoryboardPayload,
  importPlan,
  lockMotion,
  motionState,
  planInputBundle,
  prepState,
  regenerateSceneAction,
  renderMotionPreviews,
  renderSceneStill,
  requireFreshStoryboard,
  resetMotion,
  resetStoryboardArtifacts,
  runStoryboardPrep,
  sceneList,
  storedPlan,
  storyboardStatus,
  updateSceneDirector,
} from "../services/plan-motion.mjs";
import { computeRunPlan } from "../services/runner.mjs";

export async function handlePlanRoutes(req, res, { pathname, url }) {
  if (pathname === "/api/storyboard" && req.method === "GET") {
    const { tts, ui } = currentConfigs();
    const episodeId = url.searchParams.get("episode") || "";
    const channelId = url.searchParams.get("channel") || "";
    if (episodeId) {
      const epPayload = episodeStoryboardPayload(episodeId, channelId);
      if (!epPayload) {
        sendJson(res, 404, { error: `剧集不存在：${episodeId}` });
        return true;
      }
      sendJson(res, 200, { ...epPayload, runPlan: computeRunPlan(tts, ui) });
      return true;
    }
    const status = storyboardStatus();
    const props = readJson(PROPS_FILE, null);
    const series = status.stale ? loadSeries(status.currentHash) : syncAutoSeriesFromGeneratedMeta(status.currentHash);
    sendJson(res, 200, {
      ...status,
      prep: prepState(),
      series,
      meta: {
        seriesTitle: props?.meta?.seriesTitle || "",
        seriesTagline: props?.meta?.seriesTagline || "",
      },
      scenes: sceneList(),
      materials: listMaterials(),
      runPlan: computeRunPlan(tts, ui),
    });
    return true;
  }

  if (pathname === "/api/storyboard/generate" && req.method === "POST") {
    const body = await readBody(req);
    const result = await runStoryboardPrep({
      force: body.force !== false,
      autoMotion: body.autoMotion !== false,
      reason: String(body.reason || ""),
    });
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === "/api/storyboard/reset" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const result = await resetStoryboardArtifacts({
        keepExternalPlan: body.keepExternalPlan === true,
        clearPhotoCache: body.clearPhotoCache !== false,
        clearMatchingRuns: body.clearMatchingRuns === true,
        regenerate: body.regenerate !== false,
      });
      sendJson(res, 200, result);
    } catch (err) {
      const code = /正在生成|运行中/.test(err?.message || "") ? 409 : 400;
      sendJson(res, code, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/plan" && req.method === "GET") {
    sendJson(res, 200, { ...storedPlan(), roles: planLib.catalog(), version: planLib.PLAN_VERSION });
    return true;
  }

  if (pathname === "/api/plan/export" && req.method === "GET") {
    const bundle = planInputBundle();
    if (String(url.searchParams.get("format") || "") === "markdown") {
      res.writeHead(200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(bundle.prompt);
      return true;
    }
    sendJson(res, 200, bundle);
    return true;
  }

  if (pathname === "/api/plan/import" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, await importPlan(body, body.apply !== false));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/plan" && req.method === "DELETE") {
    try {
      fs.rmSync(PLAN_FILE, { force: true });
      sendJson(res, 200, { ok: true, removed: "output/plan.json" });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/director" && req.method === "POST") {
    const body = await readBody(req);
    try {
      if (state.activeJob) throw new Error("成片生成中，先等这次跑完再调整导演参数");
      const result = updateSceneDirector(body);
      sendJson(res, 200, {
        ok: true,
        scene: result.scene,
        scenes: result.scenes,
        motion: motionState(),
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/motion" && req.method === "GET") {
    const episodeId = url.searchParams.get("episode") || "";
    const channelId = url.searchParams.get("channel") || "";
    if (episodeId) {
      const epMotion = episodeMotionState(episodeId, channelId);
      if (!epMotion) {
        sendJson(res, 404, { error: `剧集不存在：${episodeId}` });
        return true;
      }
      sendJson(res, 200, epMotion);
      return true;
    }
    sendJson(res, 200, motionState());
    return true;
  }

  if (pathname === "/api/motion/generate" && req.method === "POST") {
    const body = await readBody(req);
    const prompt = String(body.prompt || "").trim();
    if (prompt.length < 2) {
      sendJson(res, 400, { error: "先写一句动效需求" });
      return true;
    }
    const scenes = sceneList();
    const index = Math.max(0, Math.min(scenes.length - 1, Math.round(Number(body.sceneIndex) || 0)));
    const scene = scenes[index] || null;
    const result = await motionLib.generateMotionRecipes({
      prompt: prompt.slice(0, 400),
      sceneTitle: scene ? scene.title : "",
      layout: scene ? scene.layout : "",
      count: 3,
    });
    if (!result.ok) {
      sendJson(res, 400, { error: result.reason || "生成失败" });
      return true;
    }
    const config = motionLib.readMotion();
    const fresh = new Set(result.recipes.map((recipe) => recipe.id));
    const used = new Set(Object.values(config.assignments).filter(Boolean));
    for (const rid of Object.keys(config.recipes)) {
      if (!fresh.has(rid) && !used.has(rid)) delete config.recipes[rid];
    }
    for (const recipe of result.recipes) config.recipes[recipe.id] = recipe;
    motionLib.writeMotion(config);
    sendJson(res, 200, {
      recipes: result.recipes,
      fallback: Boolean(result.fallback),
      model: result.model || null,
      reason: result.reason || null,
      motion: motionState(),
    });
    return true;
  }

  if (pathname === "/api/motion/apply" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, applyMotion(body));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/motion/reset" && req.method === "POST") {
    const body = await readBody(req);
    sendJson(res, 200, resetMotion(body));
    return true;
  }

  if (pathname === "/api/motion/auto" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const result = await autoMotionAction(body);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/motion/lock" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, lockMotion(body));
    } catch (err) {
      sendJson(res, 409, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/motion/scene" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const result = await regenerateSceneAction(body);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/scene/still" && req.method === "POST") {
    const body = await readBody(req);
    if (state.activeJob) {
      sendJson(res, 409, { error: "流水线运行中，稍后再试" });
      return true;
    }
    try {
      requireFreshStoryboard();
    } catch (err) {
      sendJson(res, 409, { error: err?.message || String(err) });
      return true;
    }
    try {
      const result = await renderSceneStill(body.sceneIndex);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/motion/preview" && req.method === "POST") {
    const body = await readBody(req);
    if (state.activeJob) {
      sendJson(res, 409, { error: "流水线运行中，稍后再试" });
      return true;
    }
    try {
      requireFreshStoryboard();
    } catch (err) {
      sendJson(res, 409, { error: err?.message || String(err) });
      return true;
    }
    try {
      const result = await renderMotionPreviews(body.sceneIndex);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
    return true;
  }

  const motionPreviewMatch = pathname.match(/^\/api\/motion\/preview\/([^/]+\.png)$/);
  if (motionPreviewMatch && (req.method === "GET" || req.method === "HEAD")) {
    const file = safeFile(PREVIEW_DIR, motionPreviewMatch[1]);
    if (!file) {
      sendJson(res, 404, { error: "预览不存在" });
      return true;
    }
    serveFile(req, res, file);
    return true;
  }

  return false;
}
