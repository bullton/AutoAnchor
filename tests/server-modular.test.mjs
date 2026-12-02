import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createAppServer } from "../server.mjs";
import { state } from "../server/context.mjs";
import { resetStoryboardArtifacts } from "../server/services/plan-motion.mjs";
import { createEpisode } from "../pipeline/episodes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function dispatch(server, method, urlPath, { body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.url = urlPath;
    req.method = method;
    req.headers = { host: "127.0.0.1:4310", ...headers };

    const resHeaders = {};
    const chunks = [];
    let statusCode = 200;
    let headersSent = false;

    const res = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback();
      },
    });
    Object.defineProperty(res, "headersSent", {
      get: () => headersSent,
    });
    res.setHeader = (name, value) => {
      resHeaders[String(name).toLowerCase()] = value;
    };
    res.getHeader = (name) => resHeaders[String(name).toLowerCase()];
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headersSent = true;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[String(k).toLowerCase()] = v;
      }
      return res;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      headersSent = true;
      return origEnd(chunk, encoding, cb);
    };
    res.on("finish", () => {
      const buf = Buffer.concat(chunks);
      const text = buf.toString("utf8");
      resolve({
        status: statusCode,
        headers: resHeaders,
        body: buf,
        text,
        json() {
          return JSON.parse(text);
        },
      });
    });
    res.on("error", reject);

    server.emit("request", req, res);
    if (body !== null) {
      req.push(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.push(null);
  });
}

test("server.mjs is modularized into server/ services and routes", () => {
  const entryLines = fs.readFileSync(path.join(ROOT, "server.mjs"), "utf8").split(/\r?\n/).length;
  assert.ok(entryLines < 120, `server.mjs should be thin entrypoint, got ${entryLines} lines`);

  const expectedFiles = [
    "server/app.mjs",
    "server/context.mjs",
    "server/services/config-env.mjs",
    "server/services/media.mjs",
    "server/services/plan-motion.mjs",
    "server/services/runner.mjs",
    "server/routes/setup-admin.mjs",
    "server/routes/media.mjs",
    "server/routes/plan.mjs",
    "server/routes/run.mjs",
    "server/routes/static.mjs",
  ];
  for (const rel of expectedFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing modular server file: ${rel}`);
  }
});

test("modular server routes preserve API contracts, masking, SSRF guard, and static serving", async () => {
  const server = createAppServer();

  // 1. CORS preflight
  const optRes = await dispatch(server, "OPTIONS", "/api/config");
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers["access-control-allow-origin"], "*");

  // 2. Setup/Admin routes
  const bootstrapRes = await dispatch(server, "GET", "/api/bootstrap");
  assert.equal(bootstrapRes.status, 200);
  const bootstrapData = bootstrapRes.json();
  assert.ok(bootstrapData.pipelineRoot);
  assert.ok(bootstrapData.config);
  assert.ok(bootstrapData.runPlan);

  const cfgRes = await dispatch(server, "GET", "/api/config");
  assert.equal(cfgRes.status, 200);
  const cfgData = cfgRes.json();
  assert.equal(cfgData.ai.apiKey, "");

  const aiRes = await dispatch(server, "GET", "/api/ai");
  assert.equal(aiRes.status, 200);
  const aiData = aiRes.json();
  assert.equal(aiData.apiKey, "");

  const rulesRes = await dispatch(server, "GET", "/api/prompts/rules");
  assert.equal(rulesRes.status, 200);

  const tplRes = await dispatch(server, "GET", "/api/prompts/templates");
  assert.equal(tplRes.status, 200);
  const tplData = tplRes.json();
  assert.ok(tplData.director);
  assert.ok(tplData.styleExtract);

  // 3. Plan & Motion routes
  for (const pathname of ["/api/plan", "/api/plan/export", "/api/storyboard", "/api/motion"]) {
    const res = await dispatch(server, "GET", pathname);
    assert.equal(res.status, 200, `${pathname} failed`);
  }

  // 4. Media routes & SSRF guard
  for (const pathname of ["/api/materials", "/api/avatars", "/api/layout/templates"]) {
    const res = await dispatch(server, "GET", pathname);
    assert.equal(res.status, 200, `${pathname} failed`);
  }

  const ssrfRes = await dispatch(server, "GET", `/api/scene/network/thumb?u=${encodeURIComponent("http://127.0.0.1/evil.png")}`);
  assert.equal(ssrfRes.status, 400);

  // 5. Run routes
  const runRes = await dispatch(server, "GET", "/api/run");
  assert.equal(runRes.status, 200);
  const runData = runRes.json();
  assert.equal(typeof runData.running, "boolean");

  const runsRes = await dispatch(server, "GET", "/api/runs");
  assert.equal(runsRes.status, 200);
  const runsData = runsRes.json();
  assert.ok(Array.isArray(runsData.runs));

  const cancelRes = await dispatch(server, "POST", "/api/run/cancel");
  assert.equal(cancelRes.status, 409);

  // 6. Static & 404 fallback
  const favRes = await dispatch(server, "GET", "/favicon.ico");
  assert.equal(favRes.status, 204);

  const cssRes = await dispatch(server, "GET", "/styles.css");
  assert.equal(cssRes.status, 200);
  assert.match(cssRes.headers["content-type"] || "", /text\/css/);

  const missingRes = await dispatch(server, "GET", "/api/no-such-route-p2");
  assert.equal(missingRes.status, 404);
  const missingData = missingRes.json();
  assert.equal(missingData.error, "Not found");
});

function createIsolatedResetFixture(hash = "abc123def4567890") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-reset-"));
  const outputDir = path.join(root, "output");
  const runsDir = path.join(outputDir, "runs");
  const previewDir = path.join(outputDir, "previews");
  const photoDir = path.join(root, "assets", "photos");
  const remotionPhotoDir = path.join(root, "remotion", "public", "photos");
  const materialFile = path.join(root, "assets", "materials", "manifest.json");
  const slidesFile = path.join(outputDir, "slides.json");
  const propsFile = path.join(outputDir, "props.json");
  const planFile = path.join(outputDir, "plan.json");
  const photoOverrideFile = path.join(root, "pipeline", "photo-overrides.json");
  const sceneLayoutFile = path.join(root, "pipeline", "scene-layouts.json");
  const seriesFile = path.join(root, "input", "series.json");
  const resetMarkerFile = path.join(outputDir, ".reset-marker");

  for (const dir of [outputDir, runsDir, previewDir, photoDir, remotionPhotoDir, path.dirname(materialFile), path.dirname(photoOverrideFile), path.dirname(seriesFile)]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const writeJsonFile = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  writeJsonFile(planFile, {
    version: "storyboard.plan.v1",
    meta: { source: "external", scriptHash: hash },
    scenes: [{ sentences: [1], role: "hook", variant: "hero-backdrop", title: "Test", media: { photoKey: "ep-photo-1" } }],
  });
  writeJsonFile(slidesFile, {
    meta: { scriptHash: hash },
    slides: [{ id: "s01", speech: "Test" }],
    scenes: [{ id: "sc01", photoKey: "ep-photo-1", photoSource: "network" }],
  });
  writeJsonFile(propsFile, {
    meta: { scriptHash: hash },
    scenes: [{ id: "sc01", photoKey: "ep-photo-1", photoSource: "network" }],
  });
  fs.writeFileSync(path.join(outputDir, "voice.wav"), "wav", "utf8");
  fs.writeFileSync(path.join(outputDir, "final.mp4"), "mp4", "utf8");
  fs.writeFileSync(path.join(previewDir, "still-0.png"), "png", "utf8");
  writeJsonFile(photoOverrideFile, {
    scriptHash: hash,
    scenes: { sc01: { source: "network", network: { photoKey: "ep-photo-1" } } },
  });
  writeJsonFile(sceneLayoutFile, { version: 1, scriptHash: hash, layouts: {} });
  writeJsonFile(materialFile, { items: [{ id: "mat-custom-1", key: "mat-custom-1", chapter: "第一章" }] });
  fs.writeFileSync(path.join(photoDir, "ep-photo-1.jpg"), "ep1", "utf8");
  fs.writeFileSync(path.join(photoDir, "mat-custom-1.jpg"), "mat1", "utf8");
  fs.writeFileSync(path.join(photoDir, "other-ep.jpg"), "other", "utf8");
  writeJsonFile(path.join(photoDir, "manifest.json"), {
    "ep-photo-1": { source: "https://example.com/1.jpg" },
    "other-ep": { source: "https://example.com/2.jpg" },
  });
  fs.writeFileSync(path.join(remotionPhotoDir, "ep-photo-1.jpg"), "ep1-rem", "utf8");
  writeJsonFile(seriesFile, { title: "Auto", tagline: "Manual", scriptHash: hash, autoTitle: true, autoTagline: false });

  let savedMotion = null;
  let resetTimestamp = 0;
  const removedRunIds = [];
  const overrides = {
    outputDir,
    runsDir,
    previewDir,
    photoDir,
    remotionPhotoDir,
    materialFile,
    slidesFile,
    propsFile,
    planFile,
    photoOverrideFile,
    sceneLayoutFile,
    seriesFile,
    resetMarkerFile,
    currentHash: hash,
    writeMotion: (cfg) => {
      savedMotion = cfg;
    },
    onResetAt: (ts) => {
      resetTimestamp = ts;
    },
    onRunRemoved: (id) => {
      removedRunIds.push(id);
    },
    runPrep: async () => ({ state: "idle", started: false }),
  };

  return {
    root,
    outputDir,
    runsDir,
    previewDir,
    photoDir,
    remotionPhotoDir,
    slidesFile,
    propsFile,
    planFile,
    photoOverrideFile,
    sceneLayoutFile,
    seriesFile,
    resetMarkerFile,
    overrides,
    getSavedMotion: () => savedMotion,
    getResetTimestamp: () => resetTimestamp,
    removedRunIds,
  };
}

test("resetStoryboardArtifacts keeps external plan and clears episode cache safely", async () => {
  const fx = createIsolatedResetFixture();
  try {
    const res = await resetStoryboardArtifacts(
      { keepExternalPlan: true, clearPhotoCache: true, clearMatchingRuns: false, regenerate: false },
      fx.overrides,
    );
    assert.equal(res.ok, true);
    assert.equal(res.keptExternalPlan, true);
    assert.equal(res.removedPhotos, 1);

    assert.equal(fs.existsSync(fx.planFile), true);
    assert.equal(fs.existsSync(fx.slidesFile), false);
    assert.equal(fs.existsSync(fx.propsFile), false);
    assert.equal(fs.existsSync(path.join(fx.outputDir, "voice.wav")), false);
    assert.equal(fs.existsSync(path.join(fx.outputDir, "final.mp4")), false);
    assert.equal(fs.existsSync(path.join(fx.previewDir, "still-0.png")), false);
    assert.equal(fs.existsSync(fx.photoOverrideFile), false);
    assert.equal(fs.existsSync(fx.sceneLayoutFile), false);

    assert.equal(fs.existsSync(path.join(fx.photoDir, "ep-photo-1.jpg")), false);
    assert.equal(fs.existsSync(path.join(fx.remotionPhotoDir, "ep-photo-1.jpg")), false);
    assert.equal(fs.existsSync(path.join(fx.photoDir, "mat-custom-1.jpg")), true);
    assert.equal(fs.existsSync(path.join(fx.photoDir, "other-ep.jpg")), true);

    const manifest = JSON.parse(fs.readFileSync(path.join(fx.photoDir, "manifest.json"), "utf8"));
    assert.equal("ep-photo-1" in manifest, false);
    assert.equal("other-ep" in manifest, true);

    assert.deepEqual(fx.getSavedMotion()?.assignments, {});
    assert.ok(fx.getResetTimestamp() > 0);
    assert.equal(fs.existsSync(fx.resetMarkerFile), true);
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test("resetStoryboardArtifacts clears external plan, matching runs, and auto series while preserving photo cache when disabled", async () => {
  const hash = "abc123def4567890";
  const fx = createIsolatedResetFixture(hash);
  try {
    const matchRun = path.join(fx.runsDir, "20261130-100000");
    const otherRun = path.join(fx.runsDir, "20261130-090000");
    fs.mkdirSync(matchRun, { recursive: true });
    fs.mkdirSync(otherRun, { recursive: true });
    fs.writeFileSync(path.join(matchRun, "job.json"), JSON.stringify({ id: "20261130-100000", scriptHash: hash }), "utf8");
    fs.writeFileSync(path.join(otherRun, "job.json"), JSON.stringify({ id: "20261130-090000", scriptHash: "differenthash000" }), "utf8");

    const res = await resetStoryboardArtifacts(
      { keepExternalPlan: false, clearPhotoCache: false, clearMatchingRuns: true, regenerate: false },
      fx.overrides,
    );
    assert.equal(res.ok, true);
    assert.equal(res.keptExternalPlan, false);
    assert.equal(res.removedPhotos, 0);
    assert.deepEqual(res.removedRuns, ["20261130-100000"]);
    assert.deepEqual(fx.removedRunIds, ["20261130-100000"]);

    assert.equal(fs.existsSync(fx.planFile), false);
    assert.equal(fs.existsSync(path.join(fx.photoDir, "ep-photo-1.jpg")), true);
    assert.equal(fs.existsSync(matchRun), false);
    assert.equal(fs.existsSync(otherRun), true);

    const series = JSON.parse(fs.readFileSync(fx.seriesFile, "utf8"));
    assert.equal(series.title, "");
    assert.equal(series.tagline, "Manual");
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test("POST /api/storyboard/reset rejects with 409 while a job is running", async () => {
  const server = createAppServer();
  const prevJob = state.activeJob;
  state.activeJob = { running: true };
  try {
    const res = await dispatch(server, "POST", "/api/storyboard/reset", {
      body: { keepExternalPlan: true, clearPhotoCache: true, regenerate: false },
    });
    assert.equal(res.status, 409);
    const data = res.json();
    assert.match(data.error || "", /正在生成/);
  } finally {
    state.activeJob = prevJob;
  }
});

test("media routes serve episode final.mp4 Range 206 and cover-frame0.jpg via both /media/episode and /media/run", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-ep-media-"));
  const prevEpisodesDir = process.env.OD_EPISODES_DIR;
  try {
    process.env.OD_EPISODES_DIR = tmp;
    const created = createEpisode({
      channelId: "default",
      episodeId: "ep-media-check",
      script: "第一句测试。\n第二句测试。",
      dir: tmp,
    });
    const fakeMp4 = Buffer.from("0123456789abcdef");
    fs.writeFileSync(path.join(created.paths.artifactsDir, "final.mp4"), fakeMp4);
    fs.writeFileSync(path.join(created.paths.artifactsDir, "cover-frame0.jpg"), Buffer.from("jpeg-cover"));

    const server = createAppServer();
    const epRange = await dispatch(server, "GET", "/media/episode/default/ep-media-check/final.mp4", {
      headers: { range: "bytes=0-3" },
    });
    assert.equal(epRange.status, 206);
    assert.equal(epRange.headers["content-type"], "video/mp4");
    assert.equal(epRange.headers["content-range"], `bytes 0-3/${fakeMp4.length}`);
    assert.equal(epRange.body.toString("utf8"), "0123");

    const runRange = await dispatch(server, "GET", "/media/run/ep-media-check-20261202-215010/final.mp4", {
      headers: { range: "bytes=0-3" },
    });
    assert.equal(runRange.status, 206);
    assert.equal(runRange.headers["content-type"], "video/mp4");
    assert.equal(runRange.headers["content-range"], `bytes 0-3/${fakeMp4.length}`);
    assert.equal(runRange.body.toString("utf8"), "0123");

    const coverRes = await dispatch(server, "GET", "/media/run/ep-media-check-20261202-215010/cover-frame0.jpg");
    assert.equal(coverRes.status, 200);
    assert.equal(coverRes.headers["content-type"], "image/jpeg");
  } finally {
    if (prevEpisodesDir === undefined) delete process.env.OD_EPISODES_DIR;
    else process.env.OD_EPISODES_DIR = prevEpisodesDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
