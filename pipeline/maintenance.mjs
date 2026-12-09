import fs from "node:fs";
import path from "node:path";
import { CHANNEL_ID_RE } from "./channels.mjs";
import { EPISODE_ID_RE, episodesDir as resolveEpisodesDir, findEpisode } from "./episodes.mjs";

export const DEFAULT_RETENTION_DAYS = 7;
export const DEFAULT_CLEANUP_STATUSES = ["ready", "published"];

const CLEANABLE_DIR_NAMES = new Set(["digital-human", "avatar-segments"]);

function dirStats(dirPath) {
  let bytes = 0;
  let files = 0;
  if (!fs.existsSync(dirPath)) return { bytes, files };
  const stack = [dirPath];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(full).size;
          files += 1;
        } catch {}
      }
    }
  }
  return { bytes, files };
}

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

export function isCleanableIntermediate(name, { isDirectory = false, includeTtsCache = false } = {}) {
  const clean = String(name || "").trim();
  if (!clean) return false;
  if (isDirectory) {
    if (CLEANABLE_DIR_NAMES.has(clean)) return true;
    if (includeTtsCache && clean === "tts-cache") return true;
    return false;
  }
  if (/^slides(?:\.[A-Za-z0-9_-]+)?\.mp4$/.test(clean)) return true;
  if (/\.raw\.wav$/i.test(clean)) return true;
  if (/\.tmp\.[A-Za-z0-9._-]+$/.test(clean)) return true;
  return false;
}

export function cleanupEpisodeIntermediates(
  episodeRoot,
  { dryRun = false, includeTtsCache = false } = {},
) {
  const artDir = path.join(episodeRoot, "artifacts");
  if (!fs.existsSync(artDir)) {
    return { freedBytes: 0, removedFiles: [] };
  }
  let freedBytes = 0;
  const removedFiles = [];

  for (const entry of fs.readdirSync(artDir, { withFileTypes: true })) {
    const isDir = entry.isDirectory();
    if (!isCleanableIntermediate(entry.name, { isDirectory: isDir, includeTtsCache })) continue;
    const full = path.join(artDir, entry.name);
    let size = 0;
    if (isDir) {
      size = dirStats(full).bytes;
    } else {
      try {
        size = fs.statSync(full).size;
      } catch {}
    }
    if (!dryRun) {
      fs.rmSync(full, { recursive: isDir, force: true });
    }
    freedBytes += size;
    removedFiles.push(entry.name);
  }

  return { freedBytes, removedFiles };
}

function listEpisodeRecords(baseDir) {
  if (!fs.existsSync(baseDir)) return [];
  const records = [];
  for (const chEntry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!chEntry.isDirectory() || !CHANNEL_ID_RE.test(chEntry.name)) continue;
    const chDir = path.join(baseDir, chEntry.name);
    for (const epEntry of fs.readdirSync(chDir, { withFileTypes: true })) {
      if (!epEntry.isDirectory() || !EPISODE_ID_RE.test(epEntry.name)) continue;
      const root = path.join(chDir, epEntry.name);
      const epJson = readJsonSafe(path.join(root, "episode.json"), null);
      if (!epJson || typeof epJson !== "object") continue;
      records.push({
        channelId: epJson.channelId || chEntry.name,
        episodeId: epJson.id || epEntry.name,
        status: String(epJson.status || "draft"),
        updatedAt: epJson.updatedAt || epJson.createdAt || "",
        root,
      });
    }
  }
  return records;
}

export function inspectStorageStats({
  episodesDir = "",
  retentionDays = DEFAULT_RETENTION_DAYS,
  statuses = DEFAULT_CLEANUP_STATUSES,
  includeTtsCache = false,
  now = Date.now(),
} = {}) {
  const baseDir = resolveEpisodesDir(episodesDir);
  const records = listEpisodeRecords(baseDir);
  const retDays = Math.max(0, Number(retentionDays ?? DEFAULT_RETENTION_DAYS) || 0);
  const cutoffMs = retDays * 86400 * 1000;
  const statusSet = new Set(statuses);

  let totalBytes = 0;
  let totalReclaimableBytes = 0;
  let eligibleEpisodes = 0;
  const episodes = [];

  for (const rec of records) {
    const total = dirStats(rec.root);
    const preview = cleanupEpisodeIntermediates(rec.root, { dryRun: true, includeTtsCache });
    const updatedMs = Date.parse(rec.updatedAt || "") || fs.statSync(path.join(rec.root, "episode.json")).mtimeMs;
    const ageDays = Math.max(0, Math.round(((now - updatedMs) / (86400 * 1000)) * 10) / 10);
    const eligible = statusSet.has(rec.status) && now - updatedMs >= cutoffMs && preview.freedBytes > 0;
    totalBytes += total.bytes;
    if (eligible) {
      totalReclaimableBytes += preview.freedBytes;
      eligibleEpisodes += 1;
    }
    episodes.push({
      channelId: rec.channelId,
      episodeId: rec.episodeId,
      status: rec.status,
      updatedAt: rec.updatedAt,
      ageDays,
      totalBytes: total.bytes,
      reclaimableBytes: preview.freedBytes,
      reclaimableFiles: preview.removedFiles,
      eligible,
    });
  }

  return {
    ok: true,
    episodesDir: baseDir,
    retentionDays: retDays,
    episodeCount: records.length,
    totalBytes,
    eligibleEpisodes,
    reclaimableBytes: totalReclaimableBytes,
    episodes: episodes.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes),
  };
}

export function cleanupOldEpisodes({
  episodesDir = "",
  episodeId = "",
  channelId = "",
  retentionDays = DEFAULT_RETENTION_DAYS,
  statuses = DEFAULT_CLEANUP_STATUSES,
  dryRun = false,
  includeTtsCache = false,
  now = Date.now(),
} = {}) {
  const baseDir = resolveEpisodesDir(episodesDir);
  const retDays = Math.max(0, Number(retentionDays ?? DEFAULT_RETENTION_DAYS) || 0);
  const cutoffMs = retDays * 86400 * 1000;
  const statusSet = new Set(statuses);

  if (episodeId) {
    const found = findEpisode(episodeId, { channelId, dir: baseDir });
    if (!found) throw new Error(`剧集不存在：${episodeId}`);
    const res = cleanupEpisodeIntermediates(found.paths.root, { dryRun, includeTtsCache });
    return {
      ok: true,
      dryRun: Boolean(dryRun),
      retentionDays: retDays,
      cleanedCount: res.removedFiles.length ? 1 : 0,
      freedBytes: res.freedBytes,
      cleaned: res.removedFiles.length
        ? [{ channelId: found.channelId, episodeId: found.episodeId, ...res }]
        : [],
    };
  }

  const records = listEpisodeRecords(baseDir);
  let freedBytes = 0;
  const cleaned = [];
  for (const rec of records) {
    if (!statusSet.has(rec.status)) continue;
    const updatedMs = Date.parse(rec.updatedAt || "") || fs.statSync(path.join(rec.root, "episode.json")).mtimeMs;
    if (now - updatedMs < cutoffMs) continue;
    const res = cleanupEpisodeIntermediates(rec.root, { dryRun, includeTtsCache });
    if (!res.removedFiles.length) continue;
    freedBytes += res.freedBytes;
    cleaned.push({
      channelId: rec.channelId,
      episodeId: rec.episodeId,
      status: rec.status,
      ...res,
    });
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    retentionDays: retDays,
    cleanedCount: cleaned.length,
    freedBytes,
    cleaned,
  };
}
