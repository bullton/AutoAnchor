import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { evaluateQaReport, parseBlackDetect, parseFrameLumaStats } from "../pipeline/qa-checks.mjs";
import { paths } from "../pipeline/config.mjs";
import { createAppServer } from "../server.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function dispatch(server, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.url = urlPath;
    req.method = method;
    req.headers = { host: "127.0.0.1:4310" };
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
      resolve({ status: statusCode, text, json: () => JSON.parse(text) });
    });
    res.on("error", reject);
    server.emit("request", req, res);
    req.push(null);
  });
}

test("parseBlackDetect and evaluateQaReport classify pass, warn, and fail accurately", () => {
  const parsed = parseBlackDetect(
    "[blackdetect @ 0x1] black_start:0 black_end:0.45 black_duration:0.45\n" +
      "[blackdetect @ 0x1] black_start:9.5 black_end:10.0 black_duration:0.5",
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].duration, 0.45);

  const passReport = evaluateQaReport({
    videoPath: "final.mp4",
    probe: {
      duration: 10.0,
      sizeBytes: 102400,
      video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: 10.0 },
      audio: { codec: "aac", duration: 9.98 },
    },
    blackIntervals: [],
    loudness: { input_i: "-16.1", input_tp: "-1.5" },
    contactSheet: { ok: true, path: "qa-contact-sheet.jpg", size: 20480 },
    expectedSpec: { width: 1080, height: 1920 },
  });
  assert.equal(passReport.status, "pass");
  assert.equal(passReport.checks.every((c) => c.status === "pass"), true);

  const failReport = evaluateQaReport({
    videoPath: "final.mp4",
    probe: {
      duration: 10.0,
      sizeBytes: 102400,
      video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: 10.0 },
      audio: { codec: "aac", duration: 8.5 },
    },
    blackIntervals: parsed,
    loudness: { input_i: "-25.0", input_tp: "0.5" },
    contactSheet: { ok: true, path: "qa-contact-sheet.jpg", size: 10240 },
  });
  assert.equal(failReport.status, "fail");
  assert.equal(failReport.checks.find((c) => c.id === "av-sync")?.status, "fail");
  assert.equal(failReport.checks.find((c) => c.id === "black-frames")?.status, "fail");
  assert.equal(failReport.checks.find((c) => c.id === "loudness")?.status, "fail");
});

test("06_qa.mjs inspects a real synthetic MP4 and generates qa-report.json + qa-contact-sheet.jpg", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-qa-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const videoPath = path.join(tmpDir, "sample.mp4");
  const reportPath = path.join(tmpDir, "qa-report.json");
  const sheetPath = path.join(tmpDir, "qa-contact-sheet.jpg");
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
      "color=c=0x1E293B:s=540x960:d=2:r=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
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
  assert.equal(gen.status, 0, `ffmpeg sample generation failed: ${gen.stderr}`);

  const qaRes = spawnSync(
    process.execPath,
    [path.join(ROOT, "pipeline", "06_qa.mjs"), "--video", videoPath, "--out", reportPath, "--sheet", sheetPath],
    { cwd: ROOT, encoding: "utf8", windowsHide: true },
  );
  assert.equal(qaRes.status, 0, `06_qa.mjs failed: ${qaRes.stderr}`);
  assert.ok(fs.existsSync(reportPath));
  assert.ok(fs.existsSync(sheetPath));

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  assert.equal(report.metrics.width, 540);
  assert.equal(report.metrics.height, 960);
  assert.ok(report.metrics.avDiff <= 0.35);
  assert.equal(report.contactSheet, "qa-contact-sheet.jpg");
  assert.equal(report.coverFrame, "cover-frame0.jpg");
  assert.ok(fs.existsSync(path.join(tmpDir, "cover-frame0.jpg")));
  assert.equal(report.checks.find((c) => c.id === "first-frame")?.status, "pass");
});

test("server QA endpoint returns 404 for nonexistent run", async () => {
  const server = createAppServer();
  const res = await dispatch(server, "GET", "/api/runs/no-such-run-qa/qa");
  assert.equal(res.status, 404);
});

test("evaluateQaReport photo-audit flags suspicious queries and duplicate photos and includes visualReview hint", () => {
  const baseArgs = {
    videoPath: "final.mp4",
    probe: {
      duration: 12.0,
      sizeBytes: 204800,
      video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: 12.0 },
      audio: { codec: "aac", duration: 11.98 },
    },
    blackIntervals: [],
    loudness: { input_i: "-16.0", input_tp: "-1.5" },
    contactSheet: { ok: true, path: "qa-contact-sheet.jpg", size: 20480 },
    expectedSpec: { width: 1080, height: 1920 },
  };

  const warned = evaluateQaReport({
    ...baseArgs,
    props: {
      scenes: [
        { id: "sc01", layout: "hero", photo: "photos/a.jpg", photoKey: "a", photoQuery: "二十 平安 回家" },
        { id: "sc02", layout: "band", photo: "photos/a.jpg", photoKey: "a", photoQuery: "空间站 返回舱" },
        { id: "sc03", layout: "closing", photo: "", photoKey: "topic", photoQuery: "航天员 欢迎仪式" },
      ],
    },
  });
  assert.equal(warned.status, "warn");
  const auditWarn = warned.checks.find((c) => c.id === "photo-audit");
  assert.equal(auditWarn?.status, "warn");
  assert.match(auditWarn?.detail || "", /疑似跑偏|缺少配图|重复使用/);
  assert.equal(warned.visualReview?.needsVisualReview, true);
  assert.ok(warned.visualReview?.warnings.length >= 2);

  const clean = evaluateQaReport({
    ...baseArgs,
    props: {
      scenes: [
        { id: "sc01", layout: "hero", photo: "photos/a.jpg", photoKey: "a", photoQuery: "神舟飞船 返回舱 着陆" },
        { id: "sc02", layout: "band", photo: "photos/b.jpg", photoKey: "b", photoQuery: "东风着陆场 搜救队员" },
        { id: "sc03", layout: "closing", photo: "photos/c.jpg", photoKey: "c", photoQuery: "航天员 欢迎仪式 中国" },
      ],
    },
  });
  assert.equal(clean.status, "pass");
  assert.equal(clean.checks.find((c) => c.id === "photo-audit")?.status, "pass");
  assert.equal(clean.visualReview?.needsVisualReview, true);
  assert.equal(clean.visualReview?.photoScenes.length, 3);
});

test("parseFrameLumaStats and evaluateQaReport first-frame check detect black vs usable cover frame", () => {
  assert.deepEqual(
    parseFrameLumaStats("frame:0 pts:0\nlavfi.signalstats.YAVG=42.75\nlavfi.signalstats.YMAX=218"),
    { yavg: 42.75, ymax: 218 },
  );
  const base = {
    videoPath: "final.mp4",
    probe: {
      duration: 8.0,
      sizeBytes: 102400,
      video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: 8.0 },
      audio: { codec: "aac", duration: 8.0 },
    },
    blackIntervals: [],
    loudness: { input_i: "-16.0", input_tp: "-1.5" },
    contactSheet: { ok: true, path: "qa-contact-sheet.jpg", size: 20480 },
  };
  const blackFirst = evaluateQaReport({
    ...base,
    firstFrame: { ok: true, path: "cover-frame0.jpg", size: 8192, yavg: 16.0, ymax: 16 },
  });
  assert.equal(blackFirst.status, "fail");
  assert.equal(blackFirst.checks.find((c) => c.id === "first-frame")?.status, "fail");

  const goodFirst = evaluateQaReport({
    ...base,
    firstFrame: { ok: true, path: "cover-frame0.jpg", size: 24576, yavg: 58.2, ymax: 235 },
  });
  assert.equal(goodFirst.status, "pass");
  assert.equal(goodFirst.coverFrame, "cover-frame0.jpg");
  assert.equal(goodFirst.checks.find((c) => c.id === "first-frame")?.status, "pass");
});
