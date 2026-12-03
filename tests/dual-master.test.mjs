import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Readable, Writable } from "node:stream";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { aspectTag, masterArtifactPaths } from "../pipeline/config.mjs";
import { buildPublishPack } from "../pipeline/05b_publish_pack.mjs";
import { createEpisode, syncEpisodeDeliverables } from "../pipeline/episodes.mjs";
import { isAllowedRunMediaFile } from "../server/routes/static.mjs";
import { createAppServer } from "../server/app.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function dispatch(server, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.url = urlPath;
    req.method = method;
    req.headers = { host: "127.0.0.1:4310" };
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
    res.setHeader = (name, value) => { resHeaders[String(name).toLowerCase()] = value; };
    res.getHeader = (name) => resHeaders[String(name).toLowerCase()];
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headersSent = true;
      for (const [k, v] of Object.entries(hdrs)) resHeaders[String(k).toLowerCase()] = v;
      return res;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      headersSent = true;
      return origEnd(chunk, encoding, cb);
    };
    res.on("finish", () => resolve({ status: statusCode, headers: resHeaders, body: Buffer.concat(chunks) }));
    res.on("error", reject);
    server.emit("request", req, res);
    req.push(null);
  });
}

test("aspectTag and masterArtifactPaths generate untagged and tagged artifact paths cleanly", () => {
  assert.equal(aspectTag("9:16"), "9x16");
  assert.equal(aspectTag("3:4"), "3x4");

  const base = masterArtifactPaths("/tmp/out", "");
  assert.equal(path.basename(base.props), "props.json");
  assert.equal(path.basename(base.finalVideo), "final.mp4");

  const tagged = masterArtifactPaths("/tmp/out", "3x4");
  assert.equal(path.basename(tagged.props), "props.3x4.json");
  assert.equal(path.basename(tagged.subtitlesAss), "subtitles.3x4.ass");
  assert.equal(path.basename(tagged.finalVideo), "video_3x4.mp4");
  assert.equal(path.basename(tagged.qaReport), "qa-report.3x4.json");
});

test("03_timeline.mjs produces isolated 9x16 and 3x4 props & ASS from a single slides + timeline", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-dual-timeline-"));
  try {
    const scriptText = "这是第一句测试内容。\n这是第二句测试内容。\n";
    const scriptHash = crypto.createHash("sha1").update(scriptText.replace(/\s+/g, "")).digest("hex").slice(0, 16);
    fs.writeFileSync(path.join(tmp, "script.txt"), scriptText, "utf8");
    const slides = {
      meta: { scriptHash, seriesTitle: "双母版测试" },
      slides: [
        { id: "s01", index: 0, title: "第一句", speech: "这是第一句测试内容。" },
        { id: "s02", index: 1, title: "第二句", speech: "这是第二句测试内容。" },
      ],
      scenes: [
        {
          id: "sc01",
          index: 0,
          layout: "list",
          role: "hook",
          variant: "bullet-stack",
          title: "测试分镜",
          lineIds: ["s01", "s02"],
          lines: ["这是第一句测试内容。", "这是第二句测试内容。"],
          photoKey: "topic",
        },
      ],
    };
    const timeline = {
      provider: "edge",
      total: 4.0,
      items: [
        { id: "s01", index: 0, start: 0, end: 2.0, duration: 2.0, speech: "这是第一句测试内容。" },
        { id: "s02", index: 1, start: 2.0, end: 4.0, duration: 2.0, speech: "这是第二句测试内容。" },
      ],
    };
    fs.writeFileSync(path.join(tmp, "slides.json"), JSON.stringify(slides, null, 2), "utf8");
    fs.writeFileSync(path.join(tmp, "timeline.json"), JSON.stringify(timeline, null, 2), "utf8");
    fs.writeFileSync(path.join(tmp, "ui.json"), JSON.stringify({ styleId: "amber" }), "utf8");
    fs.writeFileSync(path.join(tmp, "layout.json"), JSON.stringify({ mode: "none" }), "utf8");

    const r916 = spawnSync(
      process.execPath,
      ["pipeline/03_timeline.mjs", "--aspect", "9:16", "--tag", "9x16", "--safe-zone", "tri-platform"],
      { cwd: ROOT, env: { ...process.env, OD_OUTPUT_DIR: tmp }, encoding: "utf8" },
    );
    assert.equal(r916.status, 0, r916.stderr);

    const r34 = spawnSync(
      process.execPath,
      ["pipeline/03_timeline.mjs", "--aspect", "3:4", "--tag", "3x4", "--safe-zone", "xiaohongshu"],
      { cwd: ROOT, env: { ...process.env, OD_OUTPUT_DIR: tmp }, encoding: "utf8" },
    );
    assert.equal(r34.status, 0, r34.stderr);

    const props916 = JSON.parse(fs.readFileSync(path.join(tmp, "props.9x16.json"), "utf8"));
    const props34 = JSON.parse(fs.readFileSync(path.join(tmp, "props.3x4.json"), "utf8"));
    assert.equal(props916.meta.width, 1080);
    assert.equal(props916.meta.height, 1920);
    assert.equal(props916.meta.masterTag, "9x16");
    assert.equal(props34.meta.width, 1080);
    assert.equal(props34.meta.height, 1440);
    assert.equal(props34.meta.masterTag, "3x4");

    const ass916 = fs.readFileSync(path.join(tmp, "subtitles.9x16.ass"), "utf8");
    const ass34 = fs.readFileSync(path.join(tmp, "subtitles.3x4.ass"), "utf8");
    assert.match(ass916, /PlayResY:\s*1920/);
    assert.match(ass34, /PlayResY:\s*1440/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildPublishPack and syncEpisodeDeliverables assemble dual masters, covers, copy files, and mirror to workspace", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-pack-"));
  const epRoot = path.join(tmp, "episodes");
  const wsDir = path.join(tmp, "external-ws");
  try {
    const created = createEpisode({
      channelId: "default",
      episodeId: "ep-dual-pack",
      script: "第一句。\n第二句。\n第三句。\n第四句。\n",
      title: "双母版测试标题",
      workspaceDir: wsDir,
      dir: epRoot,
    });
    const artDir = created.paths.artifactsDir;
    const contractsDir = created.paths.contractsDir;

    fs.writeFileSync(path.join(artDir, "video_9x16.mp4"), "fake-mp4-916");
    fs.writeFileSync(path.join(artDir, "video_3x4.mp4"), "fake-mp4-34");
    fs.writeFileSync(path.join(artDir, "final.mp4"), "fake-mp4-916");
    fs.writeFileSync(path.join(artDir, "cover_xhs_3x4.png"), "fake-png");
    fs.writeFileSync(path.join(artDir, "cover_wx_3x4.png"), "fake-png");
    fs.writeFileSync(path.join(artDir, "cover_dy_9x16.png"), "fake-png");
    fs.writeFileSync(path.join(artDir, "subtitles.srt"), "1\n00:00:00,000 --> 00:00:01,000\n你好\n");
    fs.writeFileSync(
      path.join(artDir, "props.9x16.json"),
      JSON.stringify({ meta: { aspectRatio: "9:16", seriesTitle: "双母版测试", credits: [{ key: "k1", author: "Alice", license: "CC-BY", source: "https://example.com" }] } }),
    );
    fs.writeFileSync(
      path.join(artDir, "qa-report.9x16.json"),
      JSON.stringify({ status: "pass", summary: "9x16 pass", metrics: { duration: 10 }, checks: [] }),
    );
    fs.writeFileSync(
      path.join(artDir, "qa-report.3x4.json"),
      JSON.stringify({ status: "pass", summary: "3x4 pass", metrics: { duration: 10 }, checks: [] }),
    );
    fs.writeFileSync(
      path.join(contractsDir, "publish.json"),
      JSON.stringify({
        version: "publish.pack.v1",
        platforms: {
          xiaohongshu: { title: "小红书测试", body: "干货正文", tags: ["AI", "效率"] },
          wechat_channels: { title: "视频号测试", shortDesc: "核心观点", tags: ["科技"] },
          douyin: { title: "抖音测试", hashtags: ["口播"], pinnedComment: "欢迎评论" },
        },
      }),
    );

    const manifest = buildPublishPack({
      artifactsDir: artDir,
      episodeDir: created.paths.root,
      targets: ["9:16", "3:4"],
    });

    assert.ok(manifest.videos.includes("video_9x16.mp4"));
    assert.ok(manifest.videos.includes("video_3x4.mp4"));
    assert.deepEqual(manifest.covers, ["cover_dy_9x16.png", "cover_wx_3x4.png", "cover_xhs_3x4.png"]);
    assert.deepEqual(manifest.copyFiles, ["xiaohongshu.txt", "wechat_channels.txt", "douyin.txt"]);
    assert.equal(manifest.overallQaStatus, "pass");

    const xhsTxt = fs.readFileSync(path.join(created.paths.deliverablesDir, "xiaohongshu.txt"), "utf8");
    assert.match(xhsTxt, /#AI #效率/);

    const synced = syncEpisodeDeliverables("ep-dual-pack", { channelId: "default", dir: epRoot });
    assert.ok(synced.includes("video_3x4.mp4"));
    assert.ok(synced.includes("manifest.json"));
    assert.ok(fs.existsSync(path.join(wsDir, "deliverables", "video_3x4.mp4")));
    assert.ok(fs.existsSync(path.join(wsDir, "deliverables", "xiaohongshu.txt")));
    assert.ok(fs.existsSync(path.join(wsDir, "deliverables", "cover_xhs_3x4.png")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("static route allowlist permits dual-master videos and covers while blocking traversal", async () => {
  assert.equal(isAllowedRunMediaFile("video_3x4.mp4"), true);
  assert.equal(isAllowedRunMediaFile("cover_xhs_3x4.png"), true);
  assert.equal(isAllowedRunMediaFile("xiaohongshu.txt"), true);
  assert.equal(isAllowedRunMediaFile("../secret.txt"), false);
  assert.equal(isAllowedRunMediaFile("job.json"), false);

  const server = createAppServer();
  const badRes = await dispatch(server, "GET", "/media/episode/default/nonexistent/../../secret.txt");
  assert.ok(badRes.status === 404 || badRes.status === 400);
  const badFile = await dispatch(server, "GET", "/media/episode/default/ep-none/job.json");
  assert.equal(badFile.status, 404);
});
