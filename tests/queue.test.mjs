import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { createQueueManager } from "../server/services/queue.mjs";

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
    Object.defineProperty(res, "headersSent", { get: () => headersSent });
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

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error("Timed out waiting for condition");
}

test("createQueueManager runs FIFO serial loop with failure isolation, cancel, and retry", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-queue-"));
  const queueFile = path.join(tmp, "queue.json");
  const executed = [];
  let failSecond = true;

  try {
    const mgr = createQueueManager({
      queueFile,
      executor: async (item) => {
        executed.push(item.episodeId);
        await new Promise((r) => setTimeout(r, 15));
        if (item.episodeId === "ep-2" && failSecond) {
          throw new Error("模拟单集失败");
        }
        return { status: "done", runId: `run-${item.episodeId}` };
      },
    });

    const added = mgr.enqueue([
      { episodeId: "ep-1", channelId: "default", title: "第一集" },
      { episodeId: "ep-2", channelId: "default", title: "第二集" },
      { episodeId: "ep-3", channelId: "default", title: "第三集" },
      { episodeId: "ep-4", channelId: "default", title: "第四集" },
    ]);
    assert.equal(added.length, 4);
    assert.equal(added[0].status, "running");
    assert.equal(added[1].position, 1);

    // Cancel queued item #4 before it runs
    const canceled = mgr.cancel(added[3].id);
    assert.equal(canceled.status, "canceled");

    await waitFor(() => !mgr.isRunning() && mgr.snapshot().counts.queued === 0);
    assert.deepEqual(executed, ["ep-1", "ep-2", "ep-3"]);

    const snap = mgr.snapshot();
    assert.equal(snap.counts.done, 2);
    assert.equal(snap.counts.error, 1);
    assert.equal(snap.counts.canceled, 1);
    const item2 = mgr.getItem(added[1].id);
    assert.equal(item2.status, "error");
    assert.match(item2.error, /模拟单集失败/);

    // Retry failed item #2
    failSecond = false;
    mgr.retry(added[1].id);
    await waitFor(() => mgr.getItem(added[1].id)?.status === "done");
    assert.equal(mgr.snapshot().counts.done, 3);
    assert.ok(fs.existsSync(queueFile));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("createQueueManager recovers interrupted running items on startup", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-queue-rec-"));
  const queueFile = path.join(tmp, "queue.json");
  const recovered = [];
  try {
    fs.writeFileSync(
      queueFile,
      JSON.stringify({
        version: 1,
        items: [
          { id: "q-old-1", seq: 1, episodeId: "ep-a", channelId: "default", status: "running" },
          { id: "q-old-2", seq: 2, episodeId: "ep-b", channelId: "default", status: "queued" },
        ],
      }),
      "utf8",
    );
    const mgr = createQueueManager({
      queueFile,
      onRecovery: (item) => recovered.push(item),
    });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].id, "q-old-1");
    const snap = mgr.snapshot();
    assert.equal(snap.running, false);
    assert.equal(snap.items[0].status, "error");
    assert.match(snap.items[0].error, /重启中断/);
    assert.equal(snap.items[1].status, "queued");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("HTTP episode, channel, contract, review, and queue routes work in isolated env", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-ep-http-"));
  const prevEnv = {
    OD_PRIVATE_CONFIG: process.env.OD_PRIVATE_CONFIG,
    OD_CHANNELS_DIR: process.env.OD_CHANNELS_DIR,
    OD_EPISODES_DIR: process.env.OD_EPISODES_DIR,
    OD_QUEUE_FILE: process.env.OD_QUEUE_FILE,
    OD_RUNTIME_MODE: process.env.OD_RUNTIME_MODE,
  };
  process.env.OD_PRIVATE_CONFIG = path.join(tmp, "private.json");
  process.env.OD_CHANNELS_DIR = path.join(tmp, "channels");
  process.env.OD_EPISODES_DIR = path.join(tmp, "episodes");
  process.env.OD_QUEUE_FILE = path.join(tmp, "queue.json");
  process.env.OD_RUNTIME_MODE = "agent";

  try {
    const { createAppServer } = await import("../server.mjs");
    const server = createAppServer();

    const rtRes = await dispatch(server, "GET", "/api/runtime");
    assert.equal(rtRes.status, 200);
    assert.equal(rtRes.json().mode, "agent");

    const chPost = await dispatch(server, "POST", "/api/channels", {
      body: { id: "demo-ch", name: "测试频道", aspectRatio: "3:4", styleId: "tech" },
    });
    assert.equal(chPost.status, 200);
    assert.equal(chPost.json().channel.aspectRatio, "3:4");

    const epPost = await dispatch(server, "POST", "/api/episodes", {
      body: {
        channelId: "demo-ch",
        episodeId: "ep-http-1",
        script: "第一句开场白。\n第二句看数据50%。\n第三句展开说明。\n第四句总结收尾。",
        title: "HTTP 测试剧集",
      },
    });
    assert.equal(epPost.status, 201);
    const epData = epPost.json();
    assert.equal(epData.episodeId, "ep-http-1");
    assert.equal(epData.sentences.length, 4);

    // Apply plan + motion contracts (skip preview spawn for fast unit test, and also test invalid scriptHash)
    const badContract = await dispatch(server, "POST", "/api/episodes/ep-http-1/contracts", {
      body: {
        type: "motion",
        data: { scriptHash: "0000000000000000", recipes: { r1: { name: "x" } }, assignments: { sc01: "r1" } },
      },
    });
    assert.equal(badContract.status, 400);

    const goodContracts = await dispatch(server, "POST", "/api/episodes/ep-http-1/contracts", {
      body: {
        refreshPreview: false,
        plan: {
          seriesTitle: "测试主标题",
          seriesTagline: "测试副标题",
          scenes: [
            { sentences: [1], role: "hook", variant: "hero-backdrop", title: "开场钩子" },
            { sentences: [2], role: "data", variant: "stat-hero", title: "核心数据", number: "50", unit: "%" },
            { sentences: [3], role: "claim", variant: "statement", title: "关键观点" },
            { sentences: [4], role: "closing", variant: "closing-cta", title: "结尾收束" },
          ],
        },
        motion: {
          theme: "紧凑节奏",
          recipes: { r1: { name: "快推", enter: "wipe", exit: "fade", photo: "pan", title: "mask", body: "stagger", accent: "sweep", intensity: 1.1, pace: "fast" } },
          assignments: { sc01: "r1", sc02: "r1", sc03: "r1", sc04: "r1" },
        },
        publish: {
          platforms: {
            xiaohongshu: { title: "小红书", body: "正文", tags: ["AI"] },
            wechat_channels: { title: "视频号", shortDesc: "简述", tags: ["视频号"] },
            douyin: { title: "抖音", hashtags: ["抖音"], pinnedComment: "评论区见" },
          },
        },
      },
    });
    assert.equal(goodContracts.status, 200);
    assert.deepEqual(goodContracts.json().applied.sort(), ["motion", "plan", "publish"]);
    assert.equal(goodContracts.json().episode.status, "planned");

    const reviewRes = await dispatch(server, "POST", "/api/episodes/ep-http-1/review", {
      body: { decision: "reject", summary: "第二幕换图", sceneComments: [{ sceneId: "sc02", reason: "太暗" }] },
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.json().review.decision, "reject");

    const qaRes = await dispatch(server, "GET", "/api/episodes/ep-http-1/qa");
    assert.equal(qaRes.status, 200);
    assert.equal(qaRes.json().review.summary, "第二幕换图");

    const qRes = await dispatch(server, "GET", "/api/queue");
    assert.equal(qRes.status, 200);
    assert.ok(Array.isArray(qRes.json().items));
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
