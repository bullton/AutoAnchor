import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { alignTextSpanToWords } from "./asr.mjs";

export const PHOTO_EXTS = [".jpg", ".jpeg", ".png", ".webp"];
export const AVATAR_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mov"];

const round3 = (n) => Math.round(Number(n) * 1000) / 1000;
const normForMatch = (s) => String(s || "").replace(/[\s，,。！？!?；;：:、“”"‘’'（）()《》<>·—\-]/g, "");

export function resolvePhoto(
  key,
  { photoDir, photoOut, root = "", localPath = "", manifest = null, onCredit = null, onMissing = null } = {},
) {
  if (localPath && root) {
    const cleanRel = String(localPath).trim();
    if (cleanRel && !path.isAbsolute(cleanRel) && !cleanRel.includes("..")) {
      const rootAbs = path.resolve(root);
      const candidate = path.resolve(rootAbs, cleanRel);
      const rel = path.relative(rootAbs, candidate);
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel) && fs.existsSync(candidate)) {
        const ext = path.extname(candidate).toLowerCase();
        if (PHOTO_EXTS.includes(ext)) {
          fs.mkdirSync(photoOut, { recursive: true });
          const digest = crypto.createHash("sha1").update(cleanRel).digest("hex").slice(0, 8);
          const name = `local-${digest}${ext}`;
          fs.copyFileSync(candidate, path.join(photoOut, name));
          return `photos/${name}`;
        }
      }
    }
  }
  if (!key || key === "topic") return null;
  for (const ext of PHOTO_EXTS) {
    const src = path.join(photoDir, `${key}${ext}`);
    if (!fs.existsSync(src)) continue;
    fs.mkdirSync(photoOut, { recursive: true });
    const name = `${key}${ext}`;
    fs.copyFileSync(src, path.join(photoOut, name));
    const meta = manifest && typeof manifest === "object" ? manifest[key] : null;
    if (meta && (meta.author || meta.license || meta.source)) {
      onCredit?.({
        key,
        author: meta.author || "",
        license: meta.license || "",
        source: meta.source || "",
      });
    }
    return `photos/${name}`;
  }
  onMissing?.(key);
  return null;
}

export function photoAspectOf(
  photo,
  { photoOut, ffprobeBin = "ffprobe", cache = new Map() } = {},
) {
  if (!photo) return null;
  if (cache.has(photo)) return cache.get(photo);
  let aspect = null;
  try {
    const file = path.join(photoOut, path.basename(photo));
    const out = execFileSync(
      ffprobeBin || "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    const [w, h] = out.split(",").map(Number);
    if (w > 0 && h > 0) aspect = round3(w / h);
  } catch {
    aspect = null;
  }
  cache.set(photo, aspect);
  return aspect;
}

export function resolveAvatar(src, { root, avatarDir, outputDir } = {}) {
  if (!src) return null;
  if (path.isAbsolute(src) && fs.existsSync(src)) return src;
  const direct = path.join(root, src);
  if (fs.existsSync(direct)) return direct;
  const base = path.basename(src);
  for (const dir of [avatarDir, outputDir]) {
    if (!dir) continue;
    const candidate = path.join(dir, base);
    if (fs.existsSync(candidate)) return candidate;
  }
  for (const ext of AVATAR_EXTS) {
    const candidate = path.join(avatarDir, `${base}${ext}`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function normalizeMultilineTitle(raw, maxChars = 40, maxLines = 3) {
  const lines = String(raw ?? "")
    .replace(/\\r\\n|\\n/g, "\n")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, Math.max(1, maxLines));
  if (!lines.length) return "";
  let remaining = Math.max(1, maxChars);
  const out = [];
  for (const line of lines) {
    if (remaining <= 0) break;
    const chars = Array.from(line);
    const take = chars.slice(0, remaining).join("");
    if (take) out.push(take);
    remaining -= Array.from(take).length;
  }
  return out.join("\n");
}

export function resolveSeriesTitle(meta, scenes) {
  const title = normalizeMultilineTitle(meta?.seriesTitle || "", 40, 3);
  if (!title) return "";
  if (title.includes("\n")) return title;
  const first = String((Array.isArray(scenes) ? scenes[0] : null)?.title || "").trim();
  if (first && !first.includes("\n") && first.startsWith(title) && Array.from(first).length > Array.from(title).length) {
    return Array.from(first).slice(0, 18).join("");
  }
  return title;
}

/**
 * 将导演方案或提炼出的 emphasis 关键词对齐到本幕语音时间轴（相对本幕起始秒数）。
 * 优先级：显式合法 at -> ASR 词级时间轴对齐 -> 按台词 cue 子串位置插值 -> 在本幕区间内均匀分布。
 */
export function alignEmphasisCues(scene = {}, cues = [], durationSec = 0, options = {}) {
  const rawList =
    Array.isArray(scene?.emphasisCues) && scene.emphasisCues.length
      ? scene.emphasisCues
      : Array.isArray(scene?.emphasis)
        ? scene.emphasis.map((text) => (typeof text === "string" ? { text } : text))
        : [];

  const entries = [];
  const seen = new Set();
  for (const item of rawList) {
    const text = String(typeof item === "string" ? item : item?.text ?? item?.word ?? item?.label ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 24);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const rawAt = typeof item === "object" && item ? Number(item.at ?? item.cue ?? item.start) : NaN;
    entries.push({ text, at: rawAt });
    if (entries.length >= 6) break;
  }
  if (!entries.length) return [];

  const normCues = (Array.isArray(cues) ? cues : [])
    .map((c) => ({
      text: String(c?.text || ""),
      at: Number(c?.at) || 0,
      end: Number(c?.end) || Number(c?.at) || 0,
    }))
    .filter((c) => c.text.trim().length > 0);

  const inferredEnd = normCues.length ? Math.max(...normCues.map((c) => c.end)) : 0;
  const safeDur = Math.max(0.5, Number(durationSec) || inferredEnd || 3);
  const maxStart = Math.max(0, safeDur - 0.15);

  const sceneStart = Number.isFinite(Number(options?.sceneStart)) ? Number(options.sceneStart) : 0;
  const rawWords = Array.isArray(options?.words) ? options.words : [];
  const relativeWords = rawWords.length
    ? rawWords
        .map((w) => ({
          word: String(w?.word || ""),
          start: Number(w?.start) - sceneStart,
          end: Number(w?.end) - sceneStart,
        }))
        .filter((w) => w.word && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= -0.2 && w.start <= safeDur + 0.2)
    : [];

  const cueOffsets = normCues.map(() => 0);
  const out = [];

  for (let idx = 0; idx < entries.length; idx += 1) {
    const item = entries[idx];
    if (Number.isFinite(item.at) && item.at >= 0 && item.at < safeDur) {
      const at = Math.min(Math.max(0, item.at), maxStart);
      const end = Math.min(safeDur, at + 1.1);
      out.push({ text: item.text, at: round3(at), end: round3(end), source: "plan" });
      continue;
    }

    if (relativeWords.length) {
      const asrHit = alignTextSpanToWords(item.text, relativeWords, {
        windowStart: 0,
        windowEnd: safeDur,
      });
      if (asrHit) {
        const at = Math.min(Math.max(0, asrHit.start), maxStart);
        const end = Math.min(safeDur, Math.max(at + 0.45, asrHit.end + 0.15));
        out.push({ text: item.text, at: round3(at), end: round3(end), source: "asr" });
        continue;
      }
    }

    let matched = null;
    for (let ci = 0; ci < normCues.length; ci += 1) {
      const c = normCues[ci];
      const offset = cueOffsets[ci];
      const exactPos = c.text.indexOf(item.text, offset);
      if (exactPos >= 0) {
        cueOffsets[ci] = exactPos + item.text.length;
        const span = Math.max(0.25, c.end - c.at);
        const ratio = c.text.length > 0 ? Math.min(0.92, exactPos / c.text.length) : 0;
        const at = Math.min(Math.max(0, c.at + span * ratio), maxStart);
        const wordDur = Math.max(0.45, Math.min(1.4, (item.text.length / Math.max(1, c.text.length)) * span + 0.35));
        matched = { text: item.text, at: round3(at), end: round3(Math.min(safeDur, at + wordDur)), source: "aligned" };
        break;
      }

      const normCue = normForMatch(c.text);
      const normWord = normForMatch(item.text);
      if (normWord && normCue) {
        const normPos = normCue.indexOf(normWord);
        if (normPos >= 0) {
          const span = Math.max(0.25, c.end - c.at);
          const ratio = Math.min(0.92, normPos / Math.max(1, normCue.length));
          const at = Math.min(Math.max(0, c.at + span * ratio), maxStart);
          const wordDur = Math.max(0.45, Math.min(1.4, (normWord.length / Math.max(1, normCue.length)) * span + 0.35));
          matched = { text: item.text, at: round3(at), end: round3(Math.min(safeDur, at + wordDur)), source: "aligned" };
          break;
        }
      }
    }

    if (matched) {
      out.push(matched);
      continue;
    }

    const ratio = entries.length === 1 ? 0.25 : 0.15 + (0.63 * idx) / (entries.length - 1);
    const at = Math.min(safeDur * ratio, maxStart);
    out.push({
      text: item.text,
      at: round3(at),
      end: round3(Math.min(safeDur, at + 1.0)),
      source: "spread",
    });
  }

  return out
    .map((item, order) => ({ ...item, _order: order }))
    .sort((a, b) => (a.at !== b.at ? a.at - b.at : a._order - b._order))
    .map(({ _order, ...item }) => item);
}
