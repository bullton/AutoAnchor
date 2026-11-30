import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { privatePaths } from "../../pipeline/private.mjs";
import { runVideoQa } from "../../pipeline/qa-checks.mjs";
import {
  RUNS_DIR,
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
import { killTree, listRuns, startAgentJob, startJob } from "../services/runner.mjs";

export async function handleRunRoutes(req, res, { pathname }) {
  if (pathname === "/api/run" && req.method === "GET") {
    sendJson(res, 200, { job: publicJob(state.currentJob), running: Boolean(state.activeJob) });
    return true;
  }

  if (pathname === "/api/agent/run" && req.method === "POST") {
    if (state.activeJob) {
      sendJson(res, 409, { error: "已有任务在运行" });
      return true;
    }
    if (state.storyboardPrep?.state === "running") {
      sendJson(res, 409, { error: "分镜正在生成，请稍候再开始" });
      return true;
    }
    const body = await readBody(req);
    try {
      const job = startAgentJob(body);
      sendJson(res, 202, {
        ok: true,
        id: job.id,
        source: "agent",
        reusedStages: job.reusedStages,
        outputDir: job.dir,
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/run" && req.method === "POST") {
    if (state.activeJob) {
      sendJson(res, 409, { error: "已有任务在运行" });
      return true;
    }
    if (state.storyboardPrep?.state === "running") {
      sendJson(res, 409, { error: "分镜正在生成，请稍候再开始" });
      return true;
    }
    const body = await readBody(req);
    try {
      const job = startJob(body);
      sendJson(res, 202, {
        id: job.id,
        reusedStages: job.reusedStages,
        reuseVoiceFrom: job.reuseVoiceFrom,
        reuseDigitalHumanFrom: job.reuseDigitalHumanFrom,
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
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

  const runMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9-]+)$/);
  if (runMatch && req.method === "GET") {
    const dir = path.join(RUNS_DIR, runMatch[1]);
    const job = readJson(path.join(dir, "job.json"), null);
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
    const dir = path.join(RUNS_DIR, runMatch[1]);
    if (!fs.existsSync(dir)) {
      sendJson(res, 404, { error: "任务不存在" });
      return true;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    if (state.currentJob?.id === runMatch[1]) state.currentJob = null;
    sendJson(res, 200, { ok: true });
    return true;
  }

  const logMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9-]+)\/log$/);
  if (logMatch && req.method === "GET") {
    const file = path.join(RUNS_DIR, logMatch[1], "run.log");
    if (!fileOk(file)) {
      sendJson(res, 404, { error: "日志不存在" });
      return true;
    }
    serveFile(req, res, file, true);
    return true;
  }

  const revealMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9-]+)\/reveal$/);
  if (revealMatch && req.method === "POST") {
    const dir = path.join(RUNS_DIR, revealMatch[1]);
    if (!fs.existsSync(dir)) {
      sendJson(res, 404, { error: "任务不存在" });
      return true;
    }
    execFile("explorer.exe", [dir], { windowsHide: true }, () => {});
    sendJson(res, 200, { ok: true });
    return true;
  }

  const qaMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9-]+)\/qa$/);
  if (qaMatch && req.method === "GET") {
    const file = path.join(RUNS_DIR, qaMatch[1], "qa-report.json");
    const report = readJson(file, null);
    if (!report) {
      sendJson(res, 404, { error: "质检报告不存在" });
      return true;
    }
    sendJson(res, 200, report);
    return true;
  }

  if (qaMatch && req.method === "POST") {
    const dir = path.join(RUNS_DIR, qaMatch[1]);
    const videoPath = path.join(dir, "final.mp4");
    if (!fileOk(videoPath, 1024)) {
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
