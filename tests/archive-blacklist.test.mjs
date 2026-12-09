import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { createEpisode, updateEpisode } from "../pipeline/episodes.mjs";
import {
  cleanupEpisodeIntermediates,
  cleanupOldEpisodes,
  inspectStorageStats,
  isCleanableIntermediate,
} from "../pipeline/maintenance.mjs";
import {
  addBlacklistEntry,
  filterBlacklistedCandidates,
  isCandidateBlacklisted,
  readPhotoBlacklist,
  removeBlacklistEntry,
} from "../pipeline/photo-blacklist.mjs";
import { createAppServer } from "../server.mjs";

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

test("maintenance identifies cleanable intermediates and preserves final deliverables", (t) => {
  assert.equal(isCleanableIntermediate("slides.mp4"), true);
  assert.equal(isCleanableIntermediate("slides.9x16.mp4"), true);
  assert.equal(isCleanableIntermediate("s01.raw.wav"), true);
  assert.equal(isCleanableIntermediate("digital-human", { isDirectory: true }), true);
  assert.equal(isCleanableIntermediate("tts-cache", { isDirectory: true, includeTtsCache: false }), false);
  assert.equal(isCleanableIntermediate("tts-cache", { isDirectory: true, includeTtsCache: true }), true);
  assert.equal(isCleanableIntermediate("final.mp4"), false);
  assert.equal(isCleanableIntermediate("video_9x16.mp4"), false);
  assert.equal(isCleanableIntermediate("qa-report.json"), false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-maint-"));
  const prevEpDir = process.env.OD_EPISODES_DIR;
  process.env.OD_EPISODES_DIR = tmp;
  t.after(() => {
    if (prevEpDir === undefined) delete process.env.OD_EPISODES_DIR;
    else process.env.OD_EPISODES_DIR = prevEpDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const oldReady = createEpisode({
    channelId: "default",
    episodeId: "ep-old-ready",
    script: "第一句。\n第二句。\n第三句。",
    dir: tmp,
  });
  const freshDraft = createEpisode({
    channelId: "default",
    episodeId: "ep-fresh-draft",
    script: "第一句。\n第二句。\n第三句。",
    dir: tmp,
  });

  const heavyBuf = Buffer.alloc(1024 * 64, 1);
  for (const ep of [oldReady, freshDraft]) {
    fs.writeFileSync(path.join(ep.paths.artifactsDir, "slides.mp4"), heavyBuf);
    fs.writeFileSync(path.join(ep.paths.artifactsDir, "slides.3x4.mp4"), heavyBuf);
    fs.writeFileSync(path.join(ep.paths.artifactsDir, "final.mp4"), heavyBuf);
    fs.writeFileSync(path.join(ep.paths.artifactsDir, "video_9x16.mp4"), heavyBuf);
    fs.mkdirSync(path.join(ep.paths.artifactsDir, "digital-human"), { recursive: true });
    fs.writeFileSync(path.join(ep.paths.artifactsDir, "digital-human", "seg01.mp4"), heavyBuf);
    fs.writeFileSync(path.join(ep.paths.deliverablesDir, "video_9x16.mp4"), heavyBuf);
  }

  updateEpisode("ep-old-ready", { status: "ready" }, { channelId: "default", dir: tmp });
  const oldMeta = JSON.parse(fs.readFileSync(oldReady.paths.episodeJson, "utf8"));
  oldMeta.updatedAt = new Date(Date.now() - 15 * 86400 * 1000).toISOString();
  fs.writeFileSync(oldReady.paths.episodeJson, JSON.stringify(oldMeta, null, 2), "utf8");

  const stats = inspectStorageStats({ episodesDir: tmp, retentionDays: 7 });
  assert.equal(stats.episodeCount, 2);
  assert.equal(stats.eligibleEpisodes, 1);
  assert.equal(stats.reclaimableBytes, heavyBuf.length * 3);

  const dry = cleanupOldEpisodes({ episodesDir: tmp, retentionDays: 7, dryRun: true });
  assert.equal(dry.cleanedCount, 1);
  assert.ok(fs.existsSync(path.join(oldReady.paths.artifactsDir, "slides.mp4")));

  const actual = cleanupOldEpisodes({ episodesDir: tmp, retentionDays: 7, dryRun: false });
  assert.equal(actual.cleanedCount, 1);
  assert.equal(actual.freedBytes, heavyBuf.length * 3);
  assert.equal(fs.existsSync(path.join(oldReady.paths.artifactsDir, "slides.mp4")), false);
  assert.equal(fs.existsSync(path.join(oldReady.paths.artifactsDir, "digital-human")), false);
  assert.equal(fs.existsSync(path.join(oldReady.paths.artifactsDir, "final.mp4")), true);
  assert.equal(fs.existsSync(path.join(oldReady.paths.artifactsDir, "video_9x16.mp4")), true);
  assert.equal(fs.existsSync(path.join(oldReady.paths.deliverablesDir, "video_9x16.mp4")), true);
  assert.equal(fs.existsSync(path.join(freshDraft.paths.artifactsDir, "slides.mp4")), true);

  const directDry = cleanupEpisodeIntermediates(freshDraft.paths.root, { dryRun: true });
  assert.equal(directDry.removedFiles.length, 3);
});

test("photo blacklist filters URL, domain/subdomain, title, and hash matches + HTTP API & /ui static guard", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-bl-"));
  const prevBlFile = process.env.OD_PHOTO_BLACKLIST_FILE;
  const blFile = path.join(tmp, "blacklist.json");
  process.env.OD_PHOTO_BLACKLIST_FILE = blFile;
  t.after(() => {
    if (prevBlFile === undefined) delete process.env.OD_PHOTO_BLACKLIST_FILE;
    else process.env.OD_PHOTO_BLACKLIST_FILE = prevBlFile;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const r1 = addBlacklistEntry({ domain: "https://www.BadStock.com/watermark", reason: "全站水印" }, blFile);
  assert.equal(r1.added.length, 1);
  assert.equal(r1.added[0].value, "badstock.com");
  const dup = addBlacklistEntry({ domain: "badstock.com" }, blFile);
  assert.equal(dup.added.length, 0);

  addBlacklistEntry({ url: "https://cdn.example.net/img/bad1.jpg" }, blFile);
  addBlacklistEntry({ title: "File:Bad_Banner.jpg" }, blFile);
  addBlacklistEntry({ hash: "deadbeef01" }, blFile);

  const bl = readPhotoBlacklist(blFile);
  assert.equal(bl.entries.length, 4);

  const candidates = [
    { title: "Watermark site", downloadUrl: "https://img.badstock.com/123.jpg" },
    { title: "Exact URL", downloadUrl: "https://cdn.example.net/img/bad1.jpg" },
    { title: "Bad_Banner.png", downloadUrl: "https://ok.example.org/x.jpg" },
    { title: "Hashed", downloadUrl: "https://ok.example.org/y.jpg", sha1: "DEADBEEF01" },
    { title: "Clean Photo", downloadUrl: "https://commons.wikimedia.org/wiki/clean.jpg" },
  ];

  assert.equal(isCandidateBlacklisted(candidates[0], bl), true);
  const filtered = filterBlacklistedCandidates(candidates, bl);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].title, "Clean Photo");

  const rm = removeBlacklistEntry("badstock.com", blFile);
  assert.equal(rm.removedCount, 1);
  assert.equal(readPhotoBlacklist(blFile).entries.length, 3);

  const server = createAppServer();
  const getBl = await dispatch(server, "GET", "/api/photos/blacklist");
  assert.equal(getBl.status, 200);
  assert.equal(getBl.json().entries.length, 3);

  const postBl = await dispatch(server, "POST", "/api/photos/blacklist", { domain: "spam-images.org" });
  assert.equal(postBl.status, 200);
  assert.equal(postBl.json().blacklist.entries.length, 4);

  const delBl = await dispatch(server, "DELETE", "/api/photos/blacklist?value=spam-images.org");
  assert.equal(delBl.status, 200);
  assert.equal(delBl.json().removedCount, 1);

  const stor = await dispatch(server, "GET", "/api/maintenance/storage");
  assert.equal(stor.status, 200);
  assert.equal(stor.json().ok, true);

  const cleanRes = await dispatch(server, "POST", "/api/maintenance/cleanup", { dryRun: true });
  assert.equal(cleanRes.status, 200);
  assert.equal(cleanRes.json().dryRun, true);

  // Verify /ui/*.js static routing works and path traversal is blocked
  const uiRes = await dispatch(server, "GET", "/ui/state.js");
  assert.equal(uiRes.status, 200);
  assert.match(uiRes.text, /registerUiHooks/);

  const traversalRes = await dispatch(server, "GET", "/ui/../server.mjs");
  assert.equal(traversalRes.status, 404);
});
