import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT } from "./config.mjs";
import { CHANNEL_ID_RE, getChannel } from "./channels.mjs";
import { normalizeMultilineTitle } from "./props-shared.mjs";

export const EPISODE_STATUSES = [
  "draft",
  "planned",
  "queued",
  "running",
  "qa_review",
  "ready",
  "published",
  "error",
];

export const EPISODE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

const CONTRACT_FILES = {
  scriptReview: "script.review.json",
  plan: "plan.json",
  motion: "motion.json",
  mediaReview: "media.review.json",
  publish: "publish.json",
  qaAction: "qa.action.json",
};

export function episodesDir(dir = "") {
  if (dir) return path.resolve(dir);
  const envDir = String(process.env.OD_EPISODES_DIR || "").trim();
  return envDir ? path.resolve(envDir) : path.join(ROOT, "episodes");
}

export function normalizeScriptForHash(text) {
  return String(text || "").replace(/^\uFEFF/, "").replace(/\s+/g, "");
}

export function hashScriptText(text) {
  return crypto.createHash("sha1").update(normalizeScriptForHash(text)).digest("hex").slice(0, 16);
}

export function splitEpisodeSentences(raw) {
  const paragraphs = String(raw || "")
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const list = [];
  for (const para of paragraphs) {
    for (const s of para.split(/(?<=[。！？!?；;])/).map((part) => part.trim()).filter(Boolean)) {
      if (s.replace(/[\s。！？!?；;，,、]/g, "").length < 1) continue;
      list.push(s);
    }
  }
  return list;
}

export function numberedSentences(raw) {
  return splitEpisodeSentences(raw).map((text, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    index: index + 1,
    text,
  }));
}

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

export function generateEpisodeId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const rand = crypto.randomBytes(2).toString("hex");
  return `ep-${stamp}-${rand}`;
}

export function episodePaths(channelId, episodeId, { dir = "" } = {}) {
  const cleanChannel = String(channelId || "default").trim().toLowerCase();
  const cleanEpisode = String(episodeId || "").trim().toLowerCase();
  if (!CHANNEL_ID_RE.test(cleanChannel)) throw new Error(`无效的频道 ID：${channelId}`);
  if (!EPISODE_ID_RE.test(cleanEpisode)) throw new Error(`无效的剧集 ID：${episodeId}`);
  const root = path.join(episodesDir(dir), cleanChannel, cleanEpisode);
  return {
    root,
    episodeJson: path.join(root, "episode.json"),
    scriptFile: path.join(root, "script.txt"),
    seriesFile: path.join(root, "series.json"),
    contractsDir: path.join(root, "contracts"),
    reviewFile: path.join(root, "review.json"),
    artifactsDir: path.join(root, "artifacts"),
    deliverablesDir: path.join(root, "deliverables"),
  };
}

export function findEpisode(episodeId, { channelId = "", dir = "" } = {}) {
  const cleanEpisode = String(episodeId || "").trim().toLowerCase();
  if (!EPISODE_ID_RE.test(cleanEpisode)) return null;
  const baseDir = episodesDir(dir);
  if (!fs.existsSync(baseDir)) return null;

  if (channelId) {
    const cleanChannel = String(channelId).trim().toLowerCase();
    const paths = episodePaths(cleanChannel, cleanEpisode, { dir: baseDir });
    if (fs.existsSync(paths.episodeJson)) {
      return { channelId: cleanChannel, episodeId: cleanEpisode, paths };
    }
    return null;
  }

  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !CHANNEL_ID_RE.test(entry.name)) continue;
    const paths = episodePaths(entry.name, cleanEpisode, { dir: baseDir });
    if (fs.existsSync(paths.episodeJson)) {
      return { channelId: entry.name, episodeId: cleanEpisode, paths };
    }
  }
  return null;
}

function summarizeContracts(contractsDir) {
  const summary = {};
  for (const [key, filename] of Object.entries(CONTRACT_FILES)) {
    const file = path.join(contractsDir, filename);
    if (!fs.existsSync(file)) continue;
    try {
      const stat = fs.statSync(file);
      const data = readJsonSafe(file, null);
      summary[key] = {
        filename,
        version: data?.version || "",
        scriptHash: data?.scriptHash || data?.meta?.scriptHash || "",
        updatedAt: Math.round(stat.mtimeMs),
      };
    } catch {}
  }
  return summary;
}

function listArtifactFiles(artifactsDir) {
  if (!fs.existsSync(artifactsDir)) return [];
  return fs
    .readdirSync(artifactsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

function normalizeWorkspaceDir(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const resolved = path.resolve(text);
  const rootCmp = process.platform === "win32" ? ROOT.toLowerCase() : ROOT;
  const resolvedCmp = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  if (resolvedCmp === rootCmp || resolvedCmp.startsWith(`${rootCmp}${path.sep}`)) {
    throw new Error(`外部工作区目录不能位于程序根目录内：${resolved}`);
  }
  return resolved;
}

export function workspaceDeliverablesInfo(episode) {
  const ws = String(episode?.workspaceDir || "").trim();
  if (!ws) return { dir: "", files: [] };
  const dir = path.join(ws, "deliverables");
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((name) => !name.startsWith(".")).sort()
    : [];
  return { dir, files };
}

export function createEpisode({
  channelId = "default",
  episodeId = "",
  script = "",
  title = "",
  tagline = "",
  workspaceDir = "",
  dir = "",
  channelsDir = "",
} = {}) {
  const cleanChannel = String(channelId || "default").trim().toLowerCase();
  if (!CHANNEL_ID_RE.test(cleanChannel)) {
    throw new Error(`无效的频道 ID：${channelId}`);
  }
  const channel = getChannel(cleanChannel, { dir: channelsDir });
  if (!channel) {
    throw new Error(`频道不存在：${cleanChannel}`);
  }
  const cleanScript = String(script || "").replace(/\r\n?/g, "\n").trim();
  if (!cleanScript) {
    throw new Error("文案不能为空");
  }
  const sentences = numberedSentences(cleanScript);
  if (!sentences.length) {
    throw new Error("文案无法切分出有效句子");
  }
  const id = String(episodeId || generateEpisodeId()).trim().toLowerCase();
  if (!EPISODE_ID_RE.test(id)) {
    throw new Error("剧集 ID 仅允许小写字母、数字、连字符和下划线（2-64 位）");
  }
  const p = episodePaths(cleanChannel, id, { dir });
  if (fs.existsSync(p.episodeJson)) {
    throw new Error(`剧集已存在：${cleanChannel}/${id}`);
  }

  fs.mkdirSync(p.contractsDir, { recursive: true });
  fs.mkdirSync(p.artifactsDir, { recursive: true });
  fs.mkdirSync(p.deliverablesDir, { recursive: true });

  const scriptHash = hashScriptText(cleanScript);
  const cleanTitle = normalizeMultilineTitle(title || "", 40, 3);
  const cleanTagline = normalizeMultilineTitle(tagline || "", 80, 3);
  const cleanWorkspaceDir = normalizeWorkspaceDir(workspaceDir);
  const now = new Date().toISOString();

  fs.writeFileSync(p.scriptFile, `${cleanScript}\n`, "utf8");
  writeJsonAtomic(p.seriesFile, {
    title: cleanTitle,
    tagline: cleanTagline,
    scriptHash,
    autoTitle: !cleanTitle,
    autoTagline: !cleanTagline,
    auto: !cleanTitle && !cleanTagline,
  });

  const episode = {
    version: 1,
    id,
    channelId: cleanChannel,
    title: cleanTitle || sentences[0].text.slice(0, 28),
    tagline: cleanTagline,
    ...(cleanWorkspaceDir ? { workspaceDir: cleanWorkspaceDir } : {}),
    status: "draft",
    scriptHash,
    sentenceCount: sentences.length,
    createdAt: now,
    updatedAt: now,
    activeRunId: null,
    latestRunId: null,
    error: "",
    contractTimestamps: {},
  };
  writeJsonAtomic(p.episodeJson, episode);

  return { episode, paths: p, sentences };
}

export function listEpisodes({ channelId = "", status = "", dir = "" } = {}) {
  const baseDir = episodesDir(dir);
  if (!fs.existsSync(baseDir)) return [];
  const wantChannel = String(channelId || "").trim().toLowerCase();
  const wantStatus = String(status || "").trim();
  const list = [];

  for (const chEntry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!chEntry.isDirectory() || !CHANNEL_ID_RE.test(chEntry.name)) continue;
    if (wantChannel && chEntry.name !== wantChannel) continue;
    const chDir = path.join(baseDir, chEntry.name);
    for (const epEntry of fs.readdirSync(chDir, { withFileTypes: true })) {
      if (!epEntry.isDirectory() || !EPISODE_ID_RE.test(epEntry.name)) continue;
      const p = episodePaths(chEntry.name, epEntry.name, { dir: baseDir });
      const ep = readJsonSafe(p.episodeJson, null);
      if (!ep || typeof ep !== "object") continue;
      if (wantStatus && ep.status !== wantStatus) continue;
      const review = readJsonSafe(p.reviewFile, null);
      const artFiles = fs.existsSync(p.artifactsDir) ? fs.readdirSync(p.artifactsDir) : [];
      const hasFinalVideo = artFiles.some((name) => name === "final.mp4" || /^video_[A-Za-z0-9_-]+\.mp4$/.test(name));
      list.push({
        ...ep,
        channelId: ep.channelId || chEntry.name,
        contracts: summarizeContracts(p.contractsDir),
        hasFinalVideo,
        hasPreview: fs.existsSync(path.join(p.artifactsDir, "props.json")),
        hasQa: fs.existsSync(path.join(p.artifactsDir, "qa-report.json")),
        reviewPending: Boolean(review && review.decision === "reject" && !review.resolved),
        dir: p.root,
      });
    }
  }

  return list.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

export function getEpisode(episodeId, { channelId = "", dir = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) return null;
  const { paths: p } = found;
  const episode = readJsonSafe(p.episodeJson, null);
  if (!episode) return null;
  const script = fs.existsSync(p.scriptFile) ? fs.readFileSync(p.scriptFile, "utf8").trimEnd() : "";
  const series = readJsonSafe(p.seriesFile, {
    title: "",
    tagline: "",
    scriptHash: episode.scriptHash,
    autoTitle: true,
    autoTagline: true,
  });
  const review = readJsonSafe(p.reviewFile, null);
  const contracts = {};
  for (const [key, filename] of Object.entries(CONTRACT_FILES)) {
    const data = readJsonSafe(path.join(p.contractsDir, filename), null);
    if (data) contracts[key] = data;
  }
  const deliverables = fs.existsSync(p.deliverablesDir)
    ? fs.readdirSync(p.deliverablesDir).filter((name) => !name.startsWith(".")).sort()
    : [];
  const wsInfo = workspaceDeliverablesInfo(episode);
  return {
    episode,
    paths: p,
    script,
    sentences: numberedSentences(script),
    series,
    review,
    contracts,
    contractSummary: summarizeContracts(p.contractsDir),
    artifacts: listArtifactFiles(p.artifactsDir),
    deliverables,
    workspaceDir: episode.workspaceDir || "",
    workspaceDeliverablesDir: wsInfo.dir,
    workspaceDeliverables: wsInfo.files,
  };
}

export function updateEpisode(episodeId, patch = {}, { channelId = "", dir = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) throw new Error(`剧集不存在：${episodeId}`);
  const { paths: p } = found;
  const current = readJsonSafe(p.episodeJson, null);
  if (!current) throw new Error(`剧集元数据损坏：${episodeId}`);

  const next = { ...current };
  if (patch.status !== undefined) {
    if (!EPISODE_STATUSES.includes(patch.status)) {
      throw new Error(`无效的剧集状态：${patch.status}`);
    }
    next.status = patch.status;
  }
  if (patch.script !== undefined) {
    const cleanScript = String(patch.script || "").replace(/\r\n?/g, "\n").trim();
    if (!cleanScript) throw new Error("文案不能为空");
    const sentences = numberedSentences(cleanScript);
    if (!sentences.length) throw new Error("文案无法切分出有效句子");
    fs.writeFileSync(p.scriptFile, `${cleanScript}\n`, "utf8");
    next.scriptHash = hashScriptText(cleanScript);
    next.sentenceCount = sentences.length;
    if (patch.status === undefined && current.status !== "running") {
      next.status = "draft";
    }
  }
  if (patch.title !== undefined || patch.tagline !== undefined) {
    const prevSeries = readJsonSafe(p.seriesFile, {});
    const nextTitle = patch.title !== undefined
      ? normalizeMultilineTitle(patch.title || "", 40, 3)
      : (prevSeries.title || "");
    const nextTagline = patch.tagline !== undefined
      ? normalizeMultilineTitle(patch.tagline || "", 80, 3)
      : (prevSeries.tagline || "");
    if (patch.title !== undefined) next.title = nextTitle || next.title;
    if (patch.tagline !== undefined) next.tagline = nextTagline;
    writeJsonAtomic(p.seriesFile, {
      title: nextTitle,
      tagline: nextTagline,
      scriptHash: next.scriptHash,
      autoTitle: !nextTitle,
      autoTagline: !nextTagline,
      auto: !nextTitle && !nextTagline,
    });
  }
  if (patch.activeRunId !== undefined) next.activeRunId = patch.activeRunId || null;
  if (patch.latestRunId !== undefined) next.latestRunId = patch.latestRunId || null;
  if (patch.error !== undefined) next.error = String(patch.error || "");
  if (patch.workspaceDir !== undefined) {
    const cleanWs = normalizeWorkspaceDir(patch.workspaceDir);
    if (cleanWs) next.workspaceDir = cleanWs;
    else delete next.workspaceDir;
  }
  if (patch.contractTimestamps && typeof patch.contractTimestamps === "object") {
    next.contractTimestamps = { ...(current.contractTimestamps || {}), ...patch.contractTimestamps };
  }
  next.updatedAt = new Date().toISOString();
  writeJsonAtomic(p.episodeJson, next);
  return next;
}

export function deleteEpisode(episodeId, { channelId = "", dir = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) throw new Error(`剧集不存在：${episodeId}`);
  fs.rmSync(found.paths.root, { recursive: true, force: true });
  return { ok: true, id: found.episodeId, channelId: found.channelId };
}

export function saveEpisodeReview(episodeId, payload = {}, { channelId = "", dir = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) throw new Error(`剧集不存在：${episodeId}`);
  const { paths: p } = found;
  const decision = ["approve", "reject", "comment"].includes(payload.decision)
    ? payload.decision
    : "comment";
  const commentsIn = Array.isArray(payload.sceneComments) ? payload.sceneComments : [];
  const sceneComments = commentsIn
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      sceneId: String(item.sceneId || "").trim().slice(0, 32),
      reason: String(item.reason || item.comment || "").trim().slice(0, 400),
      severity: ["blocker", "warn", "note"].includes(item.severity) ? item.severity : "blocker",
    }))
    .filter((item) => item.reason);

  const review = {
    version: 1,
    episodeId: found.episodeId,
    channelId: found.channelId,
    decision,
    summary: String(payload.summary || "").trim().slice(0, 600),
    sceneComments,
    resolved: decision === "approve" ? true : Boolean(payload.resolved),
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(p.reviewFile, review);

  const nextStatus = payload.status && EPISODE_STATUSES.includes(payload.status)
    ? payload.status
    : decision === "approve"
      ? "ready"
      : decision === "reject"
        ? "planned"
        : undefined;
  const episode = updateEpisode(found.episodeId, nextStatus ? { status: nextStatus } : {}, {
    channelId: found.channelId,
    dir,
  });
  return { review, episode };
}

export function resolveEpisodeReview(episodeId, { channelId = "", dir = "", note = "", runId = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) throw new Error(`剧集不存在：${episodeId}`);
  const { paths: p } = found;
  const current = readJsonSafe(p.reviewFile, null);
  if (!current || typeof current !== "object") {
    return { ok: true, resolved: false, review: null, episode: readJsonSafe(p.episodeJson, null) };
  }
  const cleanNote = String(note || "").trim().slice(0, 400);
  const nextReview = {
    ...current,
    resolved: true,
    resolvedAt: new Date().toISOString(),
    ...(cleanNote ? { resolutionNote: cleanNote } : {}),
    ...(runId ? { resolvedByRunId: String(runId).slice(0, 80) } : {}),
  };
  writeJsonAtomic(p.reviewFile, nextReview);
  const episode = updateEpisode(found.episodeId, {}, { channelId: found.channelId, dir });
  return { ok: true, resolved: true, review: nextReview, episode };
}

export function syncEpisodeDeliverables(episodeId, { channelId = "", dir = "" } = {}) {
  const found = findEpisode(episodeId, { channelId, dir });
  if (!found) throw new Error(`剧集不存在：${episodeId}`);
  const { paths: p } = found;
  fs.mkdirSync(p.deliverablesDir, { recursive: true });
  const copied = [];
  const seen = new Set();
  const addCopied = (name, srcPath) => {
    if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) return;
    fs.copyFileSync(srcPath, path.join(p.deliverablesDir, name));
    if (!seen.has(name)) {
      seen.add(name);
      copied.push(name);
    }
  };

  const legacyFiles = ["final.mp4", "subtitles.srt", "qa-report.json", "qa-contact-sheet.jpg", "cover-frame0.jpg"];
  for (const name of legacyFiles) {
    addCopied(name, path.join(p.artifactsDir, name));
  }
  const publishSrc = path.join(p.contractsDir, "publish.json");
  if (fs.existsSync(publishSrc) && !fs.existsSync(path.join(p.deliverablesDir, "publish.json"))) {
    addCopied("publish.json", publishSrc);
  }

  const deliverableRe =
    /^(?:final\.mp4|video_[A-Za-z0-9_-]+\.mp4|cover_[A-Za-z0-9_-]+\.png|cover-frame0(?:\.[A-Za-z0-9_-]+)?\.jpg|subtitles(?:\.[A-Za-z0-9_-]+)?\.srt|qa-report(?:\.[A-Za-z0-9_-]+)?\.json|qa-summary\.json|qa-contact-sheet(?:\.[A-Za-z0-9_-]+)?\.jpg|qa-scene-sheet(?:\.[A-Za-z0-9_-]+)?\.jpg|covers\.json|credits\.json|manifest\.json|publish\.json|xiaohongshu\.txt|wechat_channels\.txt|douyin\.txt)$/;
  if (fs.existsSync(p.artifactsDir)) {
    for (const name of fs.readdirSync(p.artifactsDir).sort()) {
      if (!deliverableRe.test(name) || seen.has(name)) continue;
      addCopied(name, path.join(p.artifactsDir, name));
    }
  }
  for (const name of fs.readdirSync(p.deliverablesDir).sort()) {
    if (deliverableRe.test(name) && !seen.has(name)) {
      seen.add(name);
      copied.push(name);
    }
  }

  const episode = readJsonSafe(p.episodeJson, null);
  if (episode?.workspaceDir && copied.length) {
    try {
      const wsDelivDir = path.join(normalizeWorkspaceDir(episode.workspaceDir), "deliverables");
      fs.mkdirSync(wsDelivDir, { recursive: true });
      for (const name of copied) {
        const src = path.join(p.deliverablesDir, name);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(wsDelivDir, name));
        }
      }
    } catch (err) {
      console.warn(`[episodes] 同步外部工作区交付产物失败：${err?.message || err}`);
    }
  }
  return copied;
}
