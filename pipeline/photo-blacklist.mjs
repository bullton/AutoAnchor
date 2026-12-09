import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT } from "./config.mjs";

export function blacklistFilePath(explicitFile = "") {
  if (explicitFile) return path.resolve(explicitFile);
  const envFile = String(process.env.OD_PHOTO_BLACKLIST_FILE || "").trim();
  if (envFile) return path.resolve(envFile);
  return path.join(ROOT, "assets", "photos", "blacklist.json");
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

export function normalizeDomain(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  try {
    const u = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL(`https://${raw}`);
    return String(u.hostname || "").toLowerCase().replace(/^www\./, "");
  } catch {
    return raw.toLowerCase().replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "").trim();
  }
}

export function normalizeBlacklistTitle(title) {
  return String(title || "")
    .replace(/^File:/i, "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_\s]+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeUrlForMatch(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  try {
    const u = new URL(text);
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname}${u.search}`.replace(/\/+$/, "");
  } catch {
    return text.toLowerCase().replace(/\/+$/, "");
  }
}

export function readPhotoBlacklist(explicitFile = "") {
  const file = blacklistFilePath(explicitFile);
  if (!fs.existsSync(file)) {
    return { version: 1, entries: [], updatedAt: "" };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const entries = Array.isArray(raw?.entries) ? raw.entries.filter((e) => e && typeof e === "object" && e.value) : [];
    return {
      version: 1,
      entries,
      updatedAt: String(raw?.updatedAt || ""),
    };
  } catch {
    return { version: 1, entries: [], updatedAt: "" };
  }
}

export function writePhotoBlacklist(data, explicitFile = "") {
  const file = blacklistFilePath(explicitFile);
  const next = {
    version: 1,
    entries: Array.isArray(data?.entries) ? data.entries : [],
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(file, next);
  return { file, ...next };
}

export function addBlacklistEntry(
  { url = "", domain = "", title = "", hash = "", reason = "" } = {},
  explicitFile = "",
) {
  const current = readPhotoBlacklist(explicitFile);
  const itemsToAdd = [];

  const cleanReason = String(reason || "").trim().slice(0, 200);
  if (url) {
    const cleanUrl = String(url).trim();
    if (cleanUrl) itemsToAdd.push({ type: "url", value: cleanUrl, norm: normalizeUrlForMatch(cleanUrl) });
  }
  if (domain) {
    const cleanDom = normalizeDomain(domain);
    if (cleanDom) itemsToAdd.push({ type: "domain", value: cleanDom, norm: cleanDom });
  }
  if (title) {
    const cleanTitle = String(title).trim();
    const norm = normalizeBlacklistTitle(cleanTitle);
    if (norm) itemsToAdd.push({ type: "title", value: cleanTitle, norm });
  }
  if (hash) {
    const cleanHash = String(hash).trim().toLowerCase();
    if (cleanHash) itemsToAdd.push({ type: "hash", value: cleanHash, norm: cleanHash });
  }

  if (!itemsToAdd.length) {
    throw new Error("请至少提供 url、domain、title 或 hash 中的一项");
  }

  const entries = [...current.entries];
  const added = [];
  for (const item of itemsToAdd) {
    const exists = entries.some((e) => {
      if (e.type !== item.type) return false;
      if (item.type === "url") return normalizeUrlForMatch(e.value) === item.norm;
      if (item.type === "domain") return normalizeDomain(e.value) === item.norm;
      if (item.type === "title") return normalizeBlacklistTitle(e.value) === item.norm;
      return String(e.value || "").toLowerCase() === item.norm;
    });
    if (exists) continue;
    const entry = {
      id: `bl-${crypto.randomBytes(4).toString("hex")}`,
      type: item.type,
      value: item.value,
      reason: cleanReason || "手动拉黑低质/水印图源",
      createdAt: new Date().toISOString(),
    };
    entries.push(entry);
    added.push(entry);
  }

  const saved = writePhotoBlacklist({ entries }, explicitFile);
  return { ok: true, added, blacklist: saved };
}

export function removeBlacklistEntry(idOrValue, explicitFile = "") {
  const needle = String(idOrValue || "").trim();
  if (!needle) throw new Error("请指定要移除的拉黑规则 ID 或值");
  const current = readPhotoBlacklist(explicitFile);
  const normNeedle = needle.toLowerCase();
  const next = current.entries.filter(
    (e) => e.id !== needle && String(e.value || "").toLowerCase() !== normNeedle,
  );
  const removedCount = current.entries.length - next.length;
  const saved = writePhotoBlacklist({ entries: next }, explicitFile);
  return { ok: true, removedCount, blacklist: saved };
}

export function isCandidateBlacklisted(candidate, blacklistInput = null) {
  if (!candidate || typeof candidate !== "object") return false;
  const blacklist = blacklistInput && Array.isArray(blacklistInput.entries)
    ? blacklistInput
    : readPhotoBlacklist();
  if (!blacklist.entries.length) return false;

  const candidateUrls = [
    candidate.downloadUrl,
    candidate.remoteThumb,
    candidate.thumb,
    candidate.source,
    candidate.url,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  const urlSet = new Set(candidateUrls.map(normalizeUrlForMatch).filter(Boolean));
  const domainSet = new Set(candidateUrls.map(normalizeDomain).filter(Boolean));
  if (candidate.author && String(candidate.author).includes(".")) {
    const authorDom = normalizeDomain(candidate.author);
    if (authorDom) domainSet.add(authorDom);
  }
  const titleNorm = normalizeBlacklistTitle(candidate.fileTitle || candidate.title || "");
  const candHash = String(candidate.hash || candidate.sha1 || candidate.sha256 || "").trim().toLowerCase();

  for (const entry of blacklist.entries) {
    if (!entry || !entry.value) continue;
    if (entry.type === "url") {
      if (urlSet.has(normalizeUrlForMatch(entry.value))) return true;
    } else if (entry.type === "domain") {
      const blocked = normalizeDomain(entry.value);
      if (!blocked) continue;
      for (const dom of domainSet) {
        if (dom === blocked || dom.endsWith(`.${blocked}`)) return true;
      }
    } else if (entry.type === "title") {
      const blockedTitle = normalizeBlacklistTitle(entry.value);
      if (blockedTitle && titleNorm && titleNorm === blockedTitle) return true;
    } else if (entry.type === "hash") {
      if (candHash && candHash === String(entry.value).trim().toLowerCase()) return true;
    }
  }
  return false;
}

export function filterBlacklistedCandidates(candidates = [], blacklistInput = null) {
  const list = Array.isArray(candidates) ? candidates : [];
  const blacklist = blacklistInput && Array.isArray(blacklistInput.entries)
    ? blacklistInput
    : readPhotoBlacklist();
  if (!blacklist.entries.length) return list;
  return list.filter((item) => !isCandidateBlacklisted(item, blacklist));
}
