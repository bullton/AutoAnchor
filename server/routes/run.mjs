import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { privatePaths, runtimeState } from "../../pipeline/private.mjs";
import { getEpisode, updateEpisode } from "../../pipeline/episodes.mjs";
import { runVideoQa } from "../../pipeline/qa-checks.mjs";
import {
  RUNS_DIR,
  broadcast,
  fileOk,
  publicJob,
  readBody,
  readJson,
  sendJson,
  serveFile,
  state,
  writeJson,
} from "../context.mjs";
import { prepState } from "../services/plan-motion.mjs";
import { defaultQueue } from "../services/queue.mjs";
import { killTree, listRuns } from "../services/runner.mjs";
import { resolveRunDir } from "./static.mjs";

export async function handleRunRoutes(req, res, { pathname }) {
  if (pathname === "/api/instance/status" && req.method === "GET") {
    const snap = defaultQueue.snapshot();
    const queuedCount = snap.counts?.queued || 0;
    const prepRunning = state.storyboardPrep?.state === "running";
    const busy = Boolean(state.activeJob || defaultQueue.isRunning() || queuedCount > 0 || prepRunning);
    sendJson(res, 200, {
      ok: true,
      pid: process.pid,
      mode: runtimeState().mode,
      busy,
      runningJob: state.activeJob?.id || null,
      queuedCount,
      prepRunning,
    });
    return true;
  }

  if (pathname === "/api/instance/shutdown" && req.method === "POST") {
    const body = await readBody(req);
    if (state.instanceToken && String(body?.token || "") !== state.instanceToken) {
      sendJson(res, 403, { ok: false, error: "无权关闭该实例" });
      return true;
    }
    const snap = defaultQueue.snapshot();
    const queuedCount = snap.counts?.queued || 0;
    const prepRunning = state.storyboardPrep?.state === "running";
    const busy = Boolean(state.activeJob || defaultQueue.isRunning() || queuedCount > 0 || prepRunning);
    if (busy) {
      sendJson(res, 409, { ok: false, busy: true, error: "当前有任务在运行或排队，拒绝关闭" });
      return true;
    }
    sendJson(res, 200, { ok: true, pid: process.pid });
    if (typeof state.onGracefulShutdown === "function") {
      setImmediate(() => state.onGracefulShutdown());
    }
    return true;
  }

  if (pathname === "/api/run" && req.method === "GET") {
    sendJson(res, 200, {
      job: publicJob(state.currentJob),
      running: Boolean(state.activeJob),
      queue: defaultQueue.snapshot(),
    });
    return true;
  }

  if (pathname === "/api/agent/run" && req.method === "POST") {
    const body = await readBody(req);
    if (body.episodeId) {
      const detail = getEpisode(body.episodeId, { channelId: body.channelId || "" });
      if (!detail) {
        sendJson(res, 404, { error: `剧集不存在：${body.episodeId}` });
        return true;
      }
      const [item] = defaultQueue.enqueue({
        episodeId: detail.episode.id,
        channelId: detail.episode.channelId,
        title: detail.episode.title || detail.episode.id,
        stopAt: body.stopAt === "preview" ? "preview" : "",
        options: {
          resume: body.resume !== false,
          forceStoryboard: body.forceStoryboard === true,
          forceAll: body.forceAll === true,
          reuseVoice: body.reuseVoice !== false,
          reuseDigitalHuman: body.reuseDigitalHuman !== false,
          config: {
            ...(Array.isArray(body.targets) ? { targets: body.targets } : {}),
            ...(body.renderCovers !== undefined ? { renderCovers: body.renderCovers !== false } : {}),
            ...(body.bgm && typeof body.bgm === "object" ? { bgm: body.bgm } : {}),
            ...(body.safeZone ? { ui: { safeZone: body.safeZone } } : {}),
          },
          source: "agent",
        },
      });
      if (item.status === "error") {
        sendJson(res, 400, { error: item.error || "入队失败" });
        return true;
      }
      if (item.status === "queued") {
        try {
          broadcast("episode", updateEpisode(detail.episode.id, { status: "queued" }, { channelId: detail.episode.channelId }));
        } catch {}
      }
      const active = state.activeJob && state.activeJob.id === item.runId ? state.activeJob : null;
      sendJson(res, 202, {
        ok: true,
        id: item.runId || "",
        queueItemId: item.id,
        episodeId: detail.episode.id,
        position: item.position,
        queued: item.status === "queued",
        source: "agent",
        reusedStages: active?.reusedStages || [],
        outputDir: active?.dir || detail.paths.artifactsDir,
      });
      return true;
    }

    if (!defaultQueue.isRunning() && state.storyboardPrep?.state === "running") {
      sendJson(res, 409, { error: "分镜正在生成，请稍候再开始" });
      return true;
    }
    const [item] = defaultQueue.enqueue({
      title: String(body.seriesTitle || body.script || "Agent 任务").replace(/\s+/g, " ").trim().slice(0, 40),
      payload: { source: "agent", spec: body },
    });
    if (item.status === "error") {
      sendJson(res, 400, { error: item.error || "启动失败" });
      return true;
    }
    const active = state.activeJob && state.activeJob.id === item.runId ? state.activeJob : null;
    sendJson(res, 202, {
      ok: true,
      id: item.runId || "",
      queueItemId: item.id,
      position: item.position,
      queued: item.status === "queued",
      source: "agent",
      reusedStages: active?.reusedStages || [],
      outputDir: active?.dir || "",
    });
    return true;
  }

  if (pathname === "/api/run" && req.method === "POST") {
    const body = await readBody(req);
    if (body.episodeId) {
      const detail = getEpisode(body.episodeId, { channelId: body.channelId || "" });
      if (!detail) {
        sendJson(res, 404, { error: `剧集不存在：${body.episodeId}` });
        return true;
      }
      const [item] = defaultQueue.enqueue({
        episodeId: detail.episode.id,
        channelId: detail.episode.channelId,
        title: detail.episode.title || detail.episode.id,
        stopAt: body.stopAt === "preview" ? "preview" : "",
        options: {
          resume: body.resume !== false,
          forceStoryboard: body.forceStoryboard === true,
          forceAll: body.forceAll === true,
          reuseVoice: body.reuseVoice !== false,
          reuseDigitalHuman: body.reuseDigitalHuman !== false,
          config: body.config && typeof body.config === "object" ? body.config : {},
          source: "ui",
        },
      });
      if (item.status === "error") {
        sendJson(res, 400, { error: item.error || "启动失败" });
        return true;
      }
      if (item.status === "queued") {
        try {
          broadcast("episode", updateEpisode(detail.episode.id, { status: "queued" }, { channelId: detail.episode.channelId }));
        } catch {}
      }
      const active = state.activeJob && state.activeJob.id === item.runId ? state.activeJob : null;
      sendJson(res, 202, {
        id: item.runId || "",
        queueItemId: item.id,
        episodeId: detail.episode.id,
        position: item.position,
        queued: item.status === "queued",
        reusedStages: active?.reusedStages || [],
        reuseVoiceFrom: active?.reuseVoiceFrom || null,
        reuseDigitalHumanFrom: active?.reuseDigitalHumanFrom || null,
      });
      return true;
    }

    if (!defaultQueue.isRunning() && state.storyboardPrep?.state === "running") {
      sendJson(res, 409, { error: "分镜正在生成，请稍候再开始" });
      return true;
    }
    const [item] = defaultQueue.enqueue({
      title: String(body.seriesTitle || body.script || "控制台任务").replace(/\s+/g, " ").trim().slice(0, 40),
      payload: { ...body, source: "ui" },
    });
    if (item.status === "error") {
      sendJson(res, 400, { error: item.error || "启动失败" });
      return true;
    }
    const active = state.activeJob && state.activeJob.id === item.runId ? state.activeJob : null;
    sendJson(res, 202, {
      id: item.runId || "",
      queueItemId: item.id,
      position: item.position,
      queued: item.status === "queued",
      reusedStages: active?.reusedStages || [],
      reuseVoiceFrom: active?.reuseVoiceFrom || null,
      reuseDigitalHumanFrom: active?.reuseDigitalHumanFrom || null,
    });
    return true;
  }

  if (pathname === "/api/run/cancel" && req.method === "POST") {
    if (!state.activeJob) {
      sendJson(res, 409, { error: "当前没有运行中的任务" });
      return true;
    }
    state.activeJob.cancelRequested = true;
    killTree(state.activeJob);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === "/api/runs" && req.method === "GET") {
    sendJson(res, 200, { runs: listRuns() });
    return true;
  }

  const runMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9_-]+)$/);
  if (runMatch && req.method === "GET") {
    const dir = resolveRunDir(runMatch[1]);
    const job = dir ? readJson(path.join(dir, "job.json"), null) : null;
    if (!job) {
      sendJson(res, 404, { error: "任务不存在" });
      return true;
    }
    const config = readJson(path.join(dir, "config.json"), null);
    const script = fs.existsSync(path.join(dir, "script.txt")) ? fs.readFileSync(path.join(dir, "script.txt"), "utf8") : "";
    sendJson(res, 200, { job: publicJob(job), config, script });
    return true;
  }

  if (runMatch && req.method === "DELETE") {
    if (state.activeJob && state.activeJob.id === runMatch[1]) {
      sendJson(res, 409, { error: "任务运行中，无法删除" });
      return true;
    }
    const dir = resolveRunDir(runMatch[1]);
    if (!dir || !fs.existsSync(dir)) {
      sendJson(res, 404, { error: "任务不存在" });
      return true;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    if (state.currentJob?.id === runMatch[1]) state.currentJob = null;
    sendJson(res, 200, { ok: true });
    return true;
  }

  const logMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9_-]+)\/log$/);
  if (logMatch && req.method === "GET") {
    const dir = resolveRunDir(logMatch[1]);
    const file = dir ? path.join(dir, "run.log") : "";
    if (!file || !fileOk(file)) {
      sendJson(res, 404, { error: "日志不存在" });
      return true;
    }
    serveFile(req, res, file, true);
    return true;
  }

  const revealMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9_-]+)\/reveal$/);
  if (revealMatch && req.method === "POST") {
    const dir = resolveRunDir(revealMatch[1]);
    if (!dir || !fs.existsSync(dir)) {
      sendJson(res, 404, { error: "任务不存在" });
      return true;
    }
    execFile("explorer.exe", [dir], { windowsHide: true }, () => {});
    sendJson(res, 200, { ok: true });
    return true;
  }

  const qaMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9_-]+)\/qa$/);
  if (qaMatch && req.method === "GET") {
    const dir = resolveRunDir(qaMatch[1]);
    const file = dir ? path.join(dir, "qa-report.json") : "";
    const report = file ? readJson(file, null) : null;
    if (!report) {
      sendJson(res, 404, { error: "质检报告不存在" });
      return true;
    }
    sendJson(res, 200, report);
    return true;
  }

  if (qaMatch && req.method === "POST") {
    const dir = resolveRunDir(qaMatch[1]);
    const videoPath = dir ? path.join(dir, "final.mp4") : "";
    if (!videoPath || !fileOk(videoPath, 1024)) {
      sendJson(res, 404, { error: "成片不存在，无法质检" });
      return true;
    }
    const local = privatePaths();
    const props = readJson(path.join(dir, "props.json"), null);
    const expectedSpec = props?.meta?.width && props?.meta?.height
      ? { width: Number(props.meta.width), height: Number(props.meta.height) }
      : null;
    const report = runVideoQa({
      videoPath,
      reportPath: path.join(dir, "qa-report.json"),
      contactSheetPath: path.join(dir, "qa-contact-sheet.jpg"),
      ffmpegBin: local.ffmpeg || "ffmpeg",
      ffprobeBin: local.ffprobe || "ffprobe",
      expectedSpec,
    });
    const jobFile = path.join(dir, "job.json");
    const job = readJson(jobFile, null);
    if (job) {
      job.qa = {
        status: report.status,
        summary: report.summary,
        contactSheet: report.contactSheet,
        metrics: report.metrics,
        checks: report.checks,
      };
      writeJson(jobFile, job);
      if (state.currentJob?.id === qaMatch[1]) state.currentJob.qa = job.qa;
    }
    sendJson(res, 200, report);
    return true;
  }

  if (pathname === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    res.write("retry: 2000\n\n");
    state.clients.add(res);
    const snapshot = {
      job: publicJob(state.currentJob),
      logs: state.currentJob ? state.currentJob.logs.slice(-300) : [],
      running: Boolean(state.activeJob),
      prep: prepState(),
      queue: defaultQueue.snapshot(),
      runtime: runtimeState(),
    };
    res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
    const timer = setInterval(() => {
      try {
        res.write("event: ping\ndata: {}\n\n");
      } catch {}
    }, 15000);
    req.on("close", () => {
      clearInterval(timer);
      state.clients.delete(res);
    });
    return true;
  }

  return false;
}
