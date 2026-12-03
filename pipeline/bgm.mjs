import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";

export const BGM_EXTS = new Set([".mp3", ".wav", ".m4a", ".flac", ".ogg"]);
export const BGM_MOODS = ["auto", "calm", "tech", "upbeat", "dramatic", "warm", "neutral"];

const MOOD_KEYWORDS = {
  calm: ["calm", "piano", "soft", "ambient", "quiet", "peace", "minimal"],
  tech: ["tech", "cyber", "synth", "future", "electronic", "digital", "ai"],
  upbeat: ["upbeat", "happy", "pop", "energy", "fast", "bright", "inspire"],
  dramatic: ["dramatic", "epic", "tense", "cinema", "trailer", "deep", "impact"],
  warm: ["warm", "acoustic", "lofi", "chill", "guitar", "coffee", "light"],
};

export function defaultBgmDir() {
  const envDir = String(process.env.OD_BGM_DIR || "").trim();
  return envDir ? path.resolve(envDir) : path.join(ROOT, "assets", "bgm");
}

export function defaultBgmHistoryFile() {
  const envFile = String(process.env.OD_BGM_HISTORY_FILE || "").trim();
  return envFile ? path.resolve(envFile) : path.join(ROOT, "output", "bgm-history.json");
}

function inferMood(relPath, fallbackMood = "neutral") {
  const lower = String(relPath || "").toLowerCase();
  const segments = lower.split(/[\\/]/);
  for (const seg of segments.slice(0, -1)) {
    if (BGM_MOODS.includes(seg) && seg !== "auto") return seg;
  }
  for (const [mood, words] of Object.entries(MOOD_KEYWORDS)) {
    if (words.some((w) => lower.includes(w))) return mood;
  }
  return BGM_MOODS.includes(fallbackMood) && fallbackMood !== "auto" ? fallbackMood : "neutral";
}

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

export function scanBgmLibrary(bgmDir = defaultBgmDir()) {
  const baseDir = path.resolve(bgmDir || defaultBgmDir());
  if (!fs.existsSync(baseDir)) return [];

  const catalog = readJsonSafe(path.join(baseDir, "catalog.json"), {});
  const catalogByFile = new Map();
  for (const item of Array.isArray(catalog?.tracks) ? catalog.tracks : []) {
    if (!item || typeof item !== "object" || !item.file) continue;
    const key = String(item.file).replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
    catalogByFile.set(key, item);
  }

  const tracks = [];
  const visit = (dir, depth = 0) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 1) visit(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!BGM_EXTS.has(ext)) continue;
      try {
        if (fs.statSync(full).size < 256) continue;
      } catch {
        continue;
      }
      const rel = path.relative(baseDir, full).replaceAll("\\", "/");
      const meta = catalogByFile.get(rel.toLowerCase()) || catalogByFile.get(entry.name.toLowerCase()) || {};
      const moodRaw = String(meta.mood || "").trim().toLowerCase();
      const mood = BGM_MOODS.includes(moodRaw) && moodRaw !== "auto" ? moodRaw : inferMood(rel);
      tracks.push({
        id: rel,
        file: rel,
        path: full,
        mood,
        title: String(meta.title || path.basename(entry.name, ext)),
        author: String(meta.author || ""),
        license: String(meta.license || ""),
      });
    }
  };
  visit(baseDir, 0);
  return tracks;
}

export function selectBgmTrack({
  bgmDir = defaultBgmDir(),
  historyFile = defaultBgmHistoryFile(),
  channelId = "default",
  mood = "auto",
  enabled = true,
  explicitPath = "",
} = {}) {
  if (enabled === false || mood === "none") {
    return { enabled: false, reason: "disabled", mood: "none", track: null };
  }

  const cleanExplicit = String(explicitPath || "").trim();
  if (cleanExplicit && cleanExplicit !== "auto" && cleanExplicit !== "none") {
    const abs = path.isAbsolute(cleanExplicit) ? cleanExplicit : path.resolve(bgmDir, cleanExplicit);
    if (!fs.existsSync(abs)) {
      return { enabled: false, reason: "explicit-missing", mood: String(mood || "auto"), track: null };
    }
    const ext = path.extname(abs).toLowerCase();
    return {
      enabled: true,
      reason: "explicit",
      mood: inferMood(abs),
      track: {
        id: path.basename(abs),
        file: path.basename(abs),
        path: abs,
        mood: inferMood(abs),
        title: path.basename(abs, ext),
        author: "",
        license: "",
      },
    };
  }

  const tracks = scanBgmLibrary(bgmDir);
  if (!tracks.length) {
    return { enabled: false, reason: "no-bgm-library", mood: String(mood || "auto"), track: null };
  }

  const wantMood = String(mood || "auto").trim().toLowerCase();
  const moodMatched = wantMood && wantMood !== "auto"
    ? tracks.filter((t) => t.mood === wantMood)
    : [];
  const pool = moodMatched.length ? moodMatched : tracks;

  const history = readJsonSafe(historyFile, {});
  const recent = Array.isArray(history?.[channelId]) ? history[channelId] : [];
  const excludeCount = Math.min(Math.max(0, pool.length - 1), 3);
  const recentSet = new Set(recent.slice(0, excludeCount));
  const fresh = pool.filter((t) => !recentSet.has(t.id));
  const chosen = fresh[0] || pool[0];

  return {
    enabled: true,
    reason: moodMatched.length ? "mood-matched" : wantMood && wantMood !== "auto" ? "mood-fallback" : "auto",
    mood: chosen.mood,
    track: chosen,
  };
}

export function recordBgmUsage(historyFile = defaultBgmHistoryFile(), channelId = "default", trackId = "", maxHistory = 20) {
  const id = String(trackId || "").trim();
  if (!id) return;
  const ch = String(channelId || "default").trim() || "default";
  const current = readJsonSafe(historyFile, {});
  const map = current && typeof current === "object" && !Array.isArray(current) ? { ...current } : {};
  const list = Array.isArray(map[ch]) ? map[ch].filter((x) => x !== id) : [];
  list.unshift(id);
  map[ch] = list.slice(0, Math.max(1, maxHistory));
  fs.mkdirSync(path.dirname(historyFile), { recursive: true });
  const tmp = `${historyFile}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(map, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, historyFile);
}
