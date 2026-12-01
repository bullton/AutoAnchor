import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCli } from "../agent/cli.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createServerFetch(server) {
  return (urlStr, options = {}) =>
    new Promise((resolve, reject) => {
      const urlObj = new URL(urlStr);
      const req = new Readable({ read() {} });
      req.url = `${urlObj.pathname}${urlObj.search}`;
      req.method = options.method || "GET";
      req.headers = { host: urlObj.host || "127.0.0.1:4310", ...(options.headers || {}) };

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
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          ok: statusCode >= 200 && statusCode < 300,
          status: statusCode,
          async json() {
            return JSON.parse(text);
          },
          async text() {
            return text;
          },
        });
      });
      res.on("error", reject);

      server.emit("request", req, res);
      if (options.body) req.push(String(options.body));
      req.push(null);
    });
}

async function execCli(server, args, cwd = ROOT) {
  let out = "";
  const stdout = { write: (chunk) => { out += String(chunk); } };
  const code = await runCli(args, { fetchImpl: createServerFetch(server), stdout, cwd });
  return { status: code, stdout: out };
}

test("agent/cli.mjs prints help cleanly as standalone binary", () => {
  const res = spawnSync(process.execPath, ["agent/cli.mjs", "--help"], {
    cwd: ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /inspect-context/);
  assert.match(res.stdout, /apply-contracts/);
});

test("agent/cli.mjs completes dual-mode Agent SOP across 3 isolated episodes without AI key", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-cli-e2e-"));
  const privFile = path.join(tmp, "private.json");
  const channelsDir = path.join(tmp, "channels");
  const episodesDir = path.join(tmp, "episodes");
  const queueFile = path.join(tmp, "queue.json");
  const globalScriptBefore = fs.existsSync(path.join(ROOT, "input", "script.txt"))
    ? fs.readFileSync(path.join(ROOT, "input", "script.txt"), "utf8")
    : null;

  fs.writeFileSync(
    privFile,
    JSON.stringify({
      version: 1,
      setupCompleted: true,
      runtime: { mode: "agent", defaultChannel: "default" },
      ai: { enabled: false, apiKey: "" },
    }),
    "utf8",
  );

  const prevEnv = {
    OD_PRIVATE_CONFIG: process.env.OD_PRIVATE_CONFIG,
    OD_CHANNELS_DIR: process.env.OD_CHANNELS_DIR,
    OD_EPISODES_DIR: process.env.OD_EPISODES_DIR,
    OD_QUEUE_FILE: process.env.OD_QUEUE_FILE,
    OD_RUNTIME_MODE: process.env.OD_RUNTIME_MODE,
  };
  Object.assign(process.env, {
    OD_PRIVATE_CONFIG: privFile,
    OD_CHANNELS_DIR: channelsDir,
    OD_EPISODES_DIR: episodesDir,
    OD_QUEUE_FILE: queueFile,
    OD_RUNTIME_MODE: "agent",
  });

  try {
    const { createAppServer } = await import("../server.mjs");
    const server = createAppServer();
    const serverUrl = "http://127.0.0.1:4310";

    // 1. inspect-context
    const ctxRes = await execCli(server, ["inspect-context", "--channel", "default", "--server", serverUrl, "--no-start-server"]);
    assert.equal(ctxRes.status, 0, ctxRes.stdout);
    const ctx = JSON.parse(ctxRes.stdout.trim());
    assert.equal(ctx.ok, true);
    assert.equal(ctx.runtime.mode, "agent");
    assert.equal(ctx.channel.id, "default");

    // 2. Create 3 isolated episodes, apply contracts (plan + motion + publish), inspect-media, enqueue --stop-at preview --wait
    for (let i = 1; i <= 3; i += 1) {
      const scriptFile = path.join(tmp, `script-${i}.txt`);
      fs.writeFileSync(
        scriptFile,
        `第${i}期开场抛出核心悬念。\n第${i}期核心数据提升${i * 20}%。\n第${i}期关键方法论总结。\n第${i}期结尾欢迎评论区交流。`,
        "utf8",
      );
      const createRes = await execCli(server, [
        "create-episode",
        "--channel",
        "default",
        "--script-file",
        scriptFile,
        "--title",
        `测试第${i}期`,
        "--episode-id",
        `ep-cli-${i}`,
        "--server",
        serverUrl,
        "--no-start-server",
      ]);
      assert.equal(createRes.status, 0, createRes.stdout);
      const created = JSON.parse(createRes.stdout.trim());
      assert.equal(created.episodeId, `ep-cli-${i}`);
      assert.equal(created.sentences.length, 4);

      const planFile = path.join(tmp, `plan-${i}.json`);
      fs.writeFileSync(
        planFile,
        JSON.stringify({
          seriesTitle: `主标第${i}期`,
          seriesTagline: `副标第${i}期`,
          scenes: [
            { sentences: [1], role: "hook", variant: "hero-backdrop", title: `第${i}期开场`, media: { photoKey: "topic" } },
            { sentences: [2], role: "data", variant: "stat-hero", title: `提升${i * 20}%`, number: String(i * 20), unit: "%", media: { photoKey: "topic" } },
            { sentences: [3], role: "claim", variant: "statement", title: `第${i}期方法论`, media: { photoKey: "topic" } },
            { sentences: [4], role: "closing", variant: "closing-cta", title: `第${i}期结尾`, media: { photoKey: "topic" } },
          ],
        }),
        "utf8",
      );

      const motionFile = path.join(tmp, `motion-${i}.json`);
      fs.writeFileSync(
        motionFile,
        JSON.stringify({
          theme: `主题${i}`,
          summary: "外部注入跳过内置LLM",
          recipes: {
            [`r${i}`]: {
              name: `配方${i}`,
              enter: "zoom",
              exit: "fade",
              photo: "kenburns",
              title: "pop",
              body: "stagger",
              accent: "sweep",
              intensity: 1.15,
              pace: "fast",
            },
          },
          assignments: { sc01: `r${i}`, sc02: `r${i}`, sc03: `r${i}`, sc04: `r${i}` },
        }),
        "utf8",
      );

      const publishFile = path.join(tmp, `publish-${i}.json`);
      fs.writeFileSync(
        publishFile,
        JSON.stringify({
          platforms: {
            xiaohongshu: { title: `小红书${i}`, body: "正文", tags: ["测试"] },
            wechat_channels: { title: `视频号${i}`, shortDesc: "简述", tags: ["测试"] },
            douyin: { title: `抖音${i}`, hashtags: ["测试"], pinnedComment: "置顶" },
          },
        }),
        "utf8",
      );

      const applyRes = await execCli(server, [
        "apply-contracts",
        "--episode",
        `ep-cli-${i}`,
        "--plan",
        planFile,
        "--motion",
        motionFile,
        "--publish",
        publishFile,
        "--server",
        serverUrl,
        "--no-start-server",
      ]);
      assert.equal(applyRes.status, 0, applyRes.stdout);
      const applied = JSON.parse(applyRes.stdout.trim());
      assert.equal(applied.ok, true);
      assert.equal(applied.previewRefreshed, true);
      assert.equal(applied.scenesCount, 4);

      const mediaRes = await execCli(server, ["inspect-media", "--episode", `ep-cli-${i}`, "--server", serverUrl, "--no-start-server"]);
      assert.equal(mediaRes.status, 0, mediaRes.stdout);
      const media = JSON.parse(mediaRes.stdout.trim());
      assert.equal(media.scenes.length, 4);

      const enqRes = await execCli(server, [
        "enqueue",
        "--episode",
        `ep-cli-${i}`,
        "--stop-at",
        "preview",
        "--wait",
        "--poll",
        "100",
        "--server",
        serverUrl,
        "--no-start-server",
      ]);
      assert.equal(enqRes.status, 0, enqRes.stdout);
      const lines = enqRes.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      assert.equal(lines[0].event, "queued");
      assert.equal(lines[lines.length - 1].event, "done");

      // Verify isolated artifacts & injected external motion
      const epProps = JSON.parse(
        fs.readFileSync(path.join(episodesDir, "default", `ep-cli-${i}`, "artifacts", "props.json"), "utf8"),
      );
      assert.equal(epProps.scenes.length, 4);
      assert.equal(epProps.scenes[0].title, `第${i}期开场`);
      assert.equal(epProps.scenes[0].motion?.id, `r${i}`);

      const qaRes = await execCli(server, ["inspect-qa", "--episode", `ep-cli-${i}`, "--server", serverUrl, "--no-start-server"]);
      assert.equal(qaRes.status, 0, qaRes.stdout);
      const qa = JSON.parse(qaRes.stdout.trim());
      assert.equal(qa.status, "planned");
    }

    // 3. queue-status check
    const qRes = await execCli(server, ["queue-status", "--episode", "ep-cli-3", "--server", serverUrl, "--no-start-server"]);
    assert.equal(qRes.status, 0, qRes.stdout);
    const qData = JSON.parse(qRes.stdout.trim());
    assert.equal(qData.queue.counts.done, 3);
    assert.equal(qData.episode.id, "ep-cli-3");

    // Global input/script.txt must remain untouched
    const globalScriptAfter = fs.existsSync(path.join(ROOT, "input", "script.txt"))
      ? fs.readFileSync(path.join(ROOT, "input", "script.txt"), "utf8")
      : null;
    assert.equal(globalScriptAfter, globalScriptBefore);
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
