import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { paths } from "../pipeline/config.mjs";
import { createEpisode, saveEpisodeReview } from "../pipeline/episodes.mjs";
import { writeEpisodeContract } from "../pipeline/contracts.mjs";
import {
  auditSafeZoneCollisions,
  auditScenePacing,
  evaluateQaReport,
  generateSceneContactSheet,
} from "../pipeline/qa-checks.mjs";
import { applyQaActionToEpisode, buildQaActionFromReport } from "../pipeline/qa-repair.mjs";
import { createAppServer } from "../server.mjs";
import { runCli } from "../agent/cli.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function dispatch(server, method, urlPath, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.url = urlPath;
    req.method = method;
    req.headers = { host: "127.0.0.1:4310", "content-type": "application/json" };
    const chunks = [];
    let statusCode = 200;
    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      },
    });
    res.setHeader = () => {};
    res.writeHead = (code) => {
      statusCode = code;
      return res;
    };
    res.on("finish", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        resolve({ status: statusCode, text, json: () => JSON.parse(text) });
      } catch {
        resolve({ status: statusCode, text, json: () => null });
      }
    });
    res.on("error", reject);
    server.emit("request", req, res);
    if (bodyObj !== null) req.push(JSON.stringify(bodyObj));
    req.push(null);
  });
}

test("auditScenePacing classifies normal (<10s), warn (>10s), and fail (>18s) scenes", () => {
  const pass = auditScenePacing({
    meta: { fps: 30 },
    scenes: [
      { id: "sc01", durationInFrames: 180, title: "第一幕" },
      { id: "sc02", durationInFrames: 240, title: "第二幕" },
    ],
  });
  assert.equal(pass.check.status, "pass");
  assert.equal(pass.longScenes.length, 0);

  const warn = auditScenePacing({
    meta: { fps: 30 },
    scenes: [
      { id: "sc01", durationInFrames: 150, title: "正常" },
      { id: "sc02", durationInFrames: 360, title: "偏长" },
    ],
  });
  assert.equal(warn.check.status, "warn");
  assert.equal(warn.longScenes[0].sceneId, "sc02");
  assert.equal(warn.longScenes[0].durationSec, 12);

  const fail = auditScenePacing({
    meta: { fps: 30 },
    scenes: [{ id: "sc01", durationInFrames: 600, title: "超时" }],
  });
  assert.equal(fail.check.status, "fail");
});

test("auditSafeZoneCollisions catches subtitle margin violation and avatar-rightBar overlap", () => {
  const clean = auditSafeZoneCollisions({
    meta: {
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
      safeZone: "tri-platform",
      subtitlePlacement: { alignment: 2, marginV: 440, marginL: 80, marginR: 160, pos: null },
    },
    layout: { mode: "none" },
    scenes: [{ id: "sc01" }],
  });
  assert.equal(clean.check.status, "pass");
  assert.equal(clean.collisions.length, 0);

  const subCollision = auditSafeZoneCollisions({
    meta: {
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
      safeZone: "douyin",
      subtitlePlacement: { alignment: 2, marginV: 120, pos: null },
    },
    layout: { mode: "none" },
    scenes: [{ id: "sc01" }],
  });
  assert.equal(subCollision.check.status, "fail");
  assert.equal(subCollision.collisions[0].kind, "subtitle");

  const avatarCollision = auditSafeZoneCollisions({
    meta: {
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
      safeZone: "douyin",
      subtitlePlacement: { alignment: 2, marginV: 440, pos: null },
    },
    layout: {
      mode: "video",
      avatar: { src: "avatar/a.mp4", x: 0.94, y: 0.65, width: 0.25, shape: "circle", aspect: 1 },
    },
    scenes: [{ id: "sc01", avatar: { preset: "corner-pip", x: 0.95, y: 0.62, width: 0.22 } }],
  });
  assert.equal(avatarCollision.check.status, "warn");
  assert.ok(avatarCollision.collisions.some((c) => c.kind === "avatar"));
});

test("06_qa.mjs generates qa-scene-sheet.jpg and structured repairHints[] from props", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-qa-scene-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const videoPath = path.join(tmpDir, "sample.mp4");
  const propsPath = path.join(tmpDir, "props.json");
  const reportPath = path.join(tmpDir, "qa-report.json");
  const sheetPath = path.join(tmpDir, "qa-contact-sheet.jpg");
  const sceneSheetPath = path.join(tmpDir, "qa-scene-sheet.jpg");
  const ffmpegBin = paths.ffmpeg || "ffmpeg";

  const gen = spawnSync(
    ffmpegBin,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=0x1E293B:s=540x960:d=3:r=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=3",
      "-af",
      "loudnorm=I=-16:TP=-1.5:LRA=11",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      videoPath,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(gen.status, 0, `ffmpeg failed: ${gen.stderr}`);

  const props = {
    meta: {
      width: 540,
      height: 960,
      fps: 30,
      aspectRatio: "9:16",
      safeZone: "douyin",
      subtitlePlacement: { alignment: 2, marginV: 80, pos: null },
    },
    layout: { mode: "none" },
    scenes: [
      { id: "sc01", layout: "hero", photo: "", photoQuery: "机场", durationInFrames: 45 },
      { id: "sc02", layout: "claim", photo: "photos/b.jpg", photoQuery: "城市高架", durationInFrames: 45 },
    ],
  };
  fs.writeFileSync(propsPath, JSON.stringify(props, null, 2), "utf8");

  const directSheet = generateSceneContactSheet(ffmpegBin, videoPath, sceneSheetPath, { props, duration: 3 });
  assert.equal(directSheet.ok, true);
  assert.equal(directSheet.count, 2);

  const qaRes = spawnSync(
    process.execPath,
    [
      path.join(ROOT, "pipeline", "06_qa.mjs"),
      "--video",
      videoPath,
      "--props",
      propsPath,
      "--out",
      reportPath,
      "--sheet",
      sheetPath,
      "--scene-sheet",
      sceneSheetPath,
    ],
    { cwd: ROOT, encoding: "utf8", windowsHide: true },
  );
  assert.equal(qaRes.status, 0, `06_qa.mjs failed: ${qaRes.stderr}`);

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  assert.equal(report.sceneContactSheet, "qa-scene-sheet.jpg");
  assert.ok(fs.existsSync(sceneSheetPath));
  assert.ok(Array.isArray(report.repairHints) && report.repairHints.length >= 2);
  assert.ok(report.repairHints.some((h) => h.stage === "media" && h.sceneId === "sc01"));
  assert.ok(report.repairHints.some((h) => h.stage === "layout" && h.checkId === "safe-zone"));
});

test("buildQaActionFromReport and applyQaActionToEpisode patch all 4 stages and auto-resolve review", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-repair-loop-"));
  const prevEpDir = process.env.OD_EPISODES_DIR;
  const prevBlFile = process.env.OD_PHOTO_BLACKLIST_FILE;
  process.env.OD_EPISODES_DIR = tmp;
  process.env.OD_PHOTO_BLACKLIST_FILE = path.join(tmp, "blacklist.json");
  t.after(() => {
    if (prevEpDir === undefined) delete process.env.OD_EPISODES_DIR;
    else process.env.OD_EPISODES_DIR = prevEpDir;
    if (prevBlFile === undefined) delete process.env.OD_PHOTO_BLACKLIST_FILE;
    else process.env.OD_PHOTO_BLACKLIST_FILE = prevBlFile;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const ep = createEpisode({
    channelId: "default",
    episodeId: "qa-heal-ep",
    script: "第一句测试文案。\n第二句数据说明。\n第三句核心对比。\n第四句行动号召。",
    dir: tmp,
  });
  const hash = ep.episode.scriptHash;

  writeEpisodeContract(
    ep.paths.root,
    "plan",
    {
      seriesTitle: "修复测试",
      scenes: [
        { sentences: [1], role: "hook", variant: "hero-backdrop", title: "第一幕" },
        { sentences: [2], role: "data", variant: "stat-hero", title: "第二幕", number: "99", unit: "%" },
        { sentences: [3], role: "compare", variant: "compare-split", title: "第三幕" },
        { sentences: [4], role: "closing", variant: "closing-cta", title: "第四幕" },
      ],
    },
    { scriptHash: hash, sentenceCount: 4 },
  );

  saveEpisodeReview(
    ep.episode.id,
    { decision: "reject", summary: "待修复", sceneComments: [{ sceneId: "sc01", reason: "黑屏与缺图" }] },
    { channelId: "default", dir: tmp },
  );

  const qaReport = evaluateQaReport({
    videoPath: path.join(ep.paths.artifactsDir, "final.mp4"),
    probe: {
      duration: 24,
      sizeBytes: 204800,
      video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: 24 },
      audio: { codec: "aac", duration: 24 },
    },
    blackIntervals: [],
    loudness: { input_i: "-16.0", input_tp: "-1.5" },
    contactSheet: { ok: true, path: "qa-contact-sheet.jpg", size: 1000 },
    firstFrame: { ok: true, path: "cover-frame0.jpg", size: 1000, yavg: 12, ymax: 25 },
    props: {
      meta: {
        width: 1080,
        height: 1920,
        fps: 30,
        aspectRatio: "9:16",
        safeZone: "tri-platform",
        subtitlePlacement: { alignment: 2, marginV: 120, pos: null },
      },
      layout: { mode: "none" },
      scenes: [
        { id: "sc01", layout: "hero", photo: "", photoQuery: "机场", durationInFrames: 120 },
        { id: "sc02", layout: "number", photo: "photos/d.jpg", photoQuery: "数据机房实拍", durationInFrames: 420 },
      ],
    },
  });

  const action = buildQaActionFromReport(qaReport, { runId: "run-001" });
  action.actions.push({
    sceneId: "sc01",
    stage: "media",
    patch: { action: "replace", newQuery: "深圳机场跑道", blacklistDomain: "watermark-bad.example.com" },
  });
  fs.writeFileSync(path.join(ep.paths.artifactsDir, "qa-report.json"), JSON.stringify(qaReport, null, 2), "utf8");

  const healed = applyQaActionToEpisode(ep.episode.id, action, { channelId: "default", dir: tmp });
  assert.equal(healed.ok, true);
  assert.equal(healed.episode.status, "planned");
  assert.equal(healed.reviewResolved, true);
  assert.ok(healed.touchedContracts.includes("mediaReview"));
  assert.ok(healed.touchedContracts.includes("motion"));
  assert.ok(healed.touchedContracts.includes("plan"));
  assert.ok(fs.existsSync(path.join(ep.paths.artifactsDir, "layout-override.json")));

  const override = JSON.parse(fs.readFileSync(path.join(ep.paths.artifactsDir, "layout-override.json"), "utf8"));
  assert.equal(override.avoid, true);
  assert.equal(override.subtitle.placement, "auto");

  const bl = JSON.parse(fs.readFileSync(process.env.OD_PHOTO_BLACKLIST_FILE, "utf8"));
  assert.ok(bl.entries.some((e) => e.type === "domain" && e.value === "watermark-bad.example.com"));

  // Verify HTTP endpoint + CLI `apply-qa-action --from-report`
  const server = createAppServer();
  const qaGet = await dispatch(server, "GET", `/api/episodes/${ep.episode.id}/qa`);
  assert.equal(qaGet.status, 200);
  const qaJson = qaGet.json();
  assert.ok(qaJson.repairHints.length >= 2);

  const postHeal = await dispatch(server, "POST", `/api/episodes/${ep.episode.id}/qa/apply-action`, {
    fromReport: true,
    enqueue: false,
  });
  assert.equal(postHeal.status, 200);
  assert.equal(postHeal.json().ok, true);

  let outText = "";
  const code = await runCli(["apply-qa-action", "--episode", ep.episode.id, "--from-report"], {
    stdout: { write: (s) => { outText += s; } },
    fetchImpl: async (url, opts) => {
      const u = new URL(url);
      const body = opts?.body ? JSON.parse(opts.body) : null;
      const r = await dispatch(server, opts?.method || "GET", u.pathname + u.search, body);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(r.text) };
    },
  });
  assert.equal(code, 0);
  const parsedCli = JSON.parse(outText.trim().split(/\r?\n/).pop());
  assert.equal(parsedCli.ok, true);
});
