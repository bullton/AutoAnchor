import fs from "node:fs";
import path from "node:path";
import { ASPECT_RATIOS, PHOTO_ORIENTATIONS, ROOT } from "./config.mjs";
import { BGM_MOODS } from "./bgm.mjs";
import { BUILTIN_STYLE_IDS } from "./style-packs.mjs";

export const CHANNEL_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

const PROVIDERS = new Set(["voicestudio", "local3", "cosyvoice", "indextts", "kaggle", "edge"]);
const MASTHEAD_MODES = new Set(["first", "pin-title", "pin-all"]);
const MOTIONS = new Set(["light", "standard", "strong"]);
const DH_VARIANTS = new Set(["closeup", "fullbody", "auto"]);
const DH_PROVIDERS = new Set(["auto", "autodl-pro", "kaggle-latentsync"]);
const DH_SEGMENT_MODES = new Set(["full", "active-scenes"]);
const SAFE_ZONES = new Set(["tri-platform", "douyin", "wechat_channels", "xiaohongshu", "none"]);

const SECRET_KEY_RE = /(api.?key|token|secret|password|credential)/i;
const WIN_ABS_RE = /^[A-Za-z]:[\\/]/;
const UNC_ABS_RE = /^\\\\/;
const POSIX_ABS_RE = /^\/(?:Users|home|root|etc|var|opt|tmp|mnt|Volumes)\//;

export const DEFAULT_CHANNEL = {
  version: 1,
  id: "default",
  name: "默认口播频道",
  styleId: "amber",
  stylePack: "",
  aspectRatio: "9:16",
  targets: ["9:16"],
  photoOrientation: "match",
  avoidTextPhotos: true,
  mastheadMode: "first",
  motion: "standard",
  voiceProfile: {
    provider: "voicestudio",
    voice: "",
    gapSeconds: 0.26,
    leadIn: 0.25,
    tighten: true,
  },
  digitalHuman: {
    enabled: false,
    provider: "auto",
    reference: "",
    variant: "closeup",
    segmentMode: "full",
  },
  safeZone: "tri-platform",
  bgm: {
    enabled: true,
    mood: "auto",
    volumeDb: -16,
    duckDb: 16,
  },
  pronunciationDict: {},
  promptRules: {
    global: "",
    storyboard: "",
    motion: "",
  },
};

export function channelsDir(dir = "") {
  if (dir) return path.resolve(dir);
  const envDir = String(process.env.OD_CHANNELS_DIR || "").trim();
  return envDir ? path.resolve(envDir) : path.join(ROOT, "channels");
}

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isAbsoluteFilePath(value) {
  const text = String(value || "").trim();
  if (!text) return false;
  if (WIN_ABS_RE.test(text) || UNC_ABS_RE.test(text) || POSIX_ABS_RE.test(text)) return true;
  return path.isAbsolute(text);
}

/**
 * Reject secrets and machine-specific absolute paths so Channel Kits stay safe to commit to Git.
 */
export function validateChannelSafety(raw) {
  const errors = [];
  const walk = (node, trail) => {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
      if (isAbsoluteFilePath(node)) {
        errors.push(`频道模板字段 ${trail} 禁止包含本机绝对路径`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${trail}[${idx}]`));
      return;
    }
    if (typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (SECRET_KEY_RE.test(key) && String(value || "").trim()) {
          errors.push(`频道模板字段 ${trail ? `${trail}.` : ""}${key} 禁止包含密钥或凭据`);
        }
        walk(value, trail ? `${trail}.${key}` : key);
      }
    }
  };
  walk(raw, "");
  return { ok: errors.length === 0, errors };
}

function cleanRelativeRef(value) {
  const text = String(value || "").trim().replaceAll("\\", "/");
  if (!text) return "";
  if (isAbsoluteFilePath(text) || text.includes("..")) return "";
  return text.slice(0, 300);
}

export function normalizeChannel(raw = {}, { fallbackId = "" } = {}) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const idRaw = String(src.id || fallbackId || "").trim().toLowerCase();
  const id = CHANNEL_ID_RE.test(idRaw) ? idRaw : "";
  const aspectRatio = ASPECT_RATIOS.includes(String(src.aspectRatio || ""))
    ? String(src.aspectRatio)
    : DEFAULT_CHANNEL.aspectRatio;
  const targetsIn = Array.isArray(src.targets)
    ? src.targets.map((item) => String(item || "")).filter((item) => ASPECT_RATIOS.includes(item))
    : [];
  const targets = [...new Set(targetsIn.length ? targetsIn : [aspectRatio])];

  const styleIdRaw = String(src.styleId || "").trim();
  const styleId = BUILTIN_STYLE_IDS.has(styleIdRaw) ? styleIdRaw : DEFAULT_CHANNEL.styleId;
  const stylePack = String(src.stylePack || "").trim().slice(0, 64);

  const vp = src.voiceProfile && typeof src.voiceProfile === "object" ? src.voiceProfile : {};
  const dh = src.digitalHuman && typeof src.digitalHuman === "object" ? src.digitalHuman : {};
  const bgmIn = src.bgm && typeof src.bgm === "object" ? src.bgm : {};
  const pr = src.promptRules && typeof src.promptRules === "object" ? src.promptRules : {};

  const dictIn = src.pronunciationDict && typeof src.pronunciationDict === "object" ? src.pronunciationDict : {};
  const pronunciationDict = {};
  for (const [k, v] of Object.entries(dictIn)) {
    const key = String(k || "").trim().slice(0, 60);
    const val = String(v || "").trim().slice(0, 60);
    if (key && val) pronunciationDict[key] = val;
  }

  return {
    version: 1,
    id: id || "default",
    name: String(src.name || id || DEFAULT_CHANNEL.name).trim().slice(0, 60) || "未命名频道",
    styleId,
    stylePack,
    aspectRatio,
    targets,
    photoOrientation: PHOTO_ORIENTATIONS.includes(String(src.photoOrientation || ""))
      ? String(src.photoOrientation)
      : "match",
    avoidTextPhotos: src.avoidTextPhotos !== false,
    mastheadMode: MASTHEAD_MODES.has(String(src.mastheadMode || "")) ? String(src.mastheadMode) : "first",
    motion: MOTIONS.has(String(src.motion || "")) ? String(src.motion) : "standard",
    voiceProfile: {
      provider: PROVIDERS.has(String(vp.provider || "")) ? String(vp.provider) : "voicestudio",
      voice: cleanRelativeRef(vp.voice),
      gapSeconds: Math.round(clamp(vp.gapSeconds, 0.12, 0.6, 0.26) * 100) / 100,
      leadIn: Math.round(clamp(vp.leadIn, 0, 0.5, 0.25) * 100) / 100,
      tighten: vp.tighten !== false,
    },
    digitalHuman: {
      enabled: dh.enabled === true,
      provider: DH_PROVIDERS.has(String(dh.provider || "")) ? String(dh.provider) : "auto",
      reference: cleanRelativeRef(dh.reference),
      variant: DH_VARIANTS.has(String(dh.variant || "")) ? String(dh.variant) : "closeup",
      segmentMode: DH_SEGMENT_MODES.has(String(dh.segmentMode || "")) ? String(dh.segmentMode) : "full",
    },
    safeZone: SAFE_ZONES.has(String(src.safeZone || "")) ? String(src.safeZone) : "tri-platform",
    bgm: {
      enabled: bgmIn.enabled !== false,
      mood: BGM_MOODS.includes(String(bgmIn.mood || "").toLowerCase()) ? String(bgmIn.mood).toLowerCase() : "auto",
      volumeDb: Math.round(clamp(bgmIn.volumeDb, -32, -6, -16) * 10) / 10,
      duckDb: Math.round(clamp(bgmIn.duckDb, 10, 22, 16) * 10) / 10,
    },
    pronunciationDict,
    promptRules: {
      global: String(pr.global || "").slice(0, 2400),
      storyboard: String(pr.storyboard || "").slice(0, 2400),
      motion: String(pr.motion || "").slice(0, 2400),
    },
  };
}

export function listChannels({ dir = "" } = {}) {
  const baseDir = channelsDir(dir);
  const out = [];
  const seen = new Set();
  if (fs.existsSync(baseDir)) {
    for (const name of fs.readdirSync(baseDir).sort()) {
      if (!name.endsWith(".json")) continue;
      const fallbackId = name.slice(0, -5);
      if (!CHANNEL_ID_RE.test(fallbackId)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(baseDir, name), "utf8").replace(/^\uFEFF/, ""));
        const channel = normalizeChannel(raw, { fallbackId });
        if (!seen.has(channel.id)) {
          seen.add(channel.id);
          out.push(channel);
        }
      } catch {}
    }
  }
  if (!seen.has("default")) {
    out.unshift(normalizeChannel(DEFAULT_CHANNEL));
  } else {
    out.sort((a, b) => (a.id === "default" ? -1 : b.id === "default" ? 1 : a.id.localeCompare(b.id)));
  }
  return out;
}

export function getChannel(id, { dir = "" } = {}) {
  const cleanId = String(id || "").trim().toLowerCase();
  if (!cleanId) return normalizeChannel(DEFAULT_CHANNEL);
  const baseDir = channelsDir(dir);
  const file = path.join(baseDir, `${cleanId}.json`);
  if (CHANNEL_ID_RE.test(cleanId) && fs.existsSync(file)) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      return normalizeChannel(raw, { fallbackId: cleanId });
    } catch {}
  }
  if (cleanId === "default") return normalizeChannel(DEFAULT_CHANNEL);
  return null;
}

export function saveChannel(raw = {}, { dir = "" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("频道模板必须是 JSON 对象");
  }
  const safety = validateChannelSafety(raw);
  if (!safety.ok) {
    throw new Error(safety.errors[0]);
  }
  const idRaw = String(raw.id || "").trim().toLowerCase();
  if (!CHANNEL_ID_RE.test(idRaw)) {
    throw new Error("频道 ID 仅允许小写字母、数字、连字符和下划线（1-48 位）");
  }
  const normalized = normalizeChannel(raw, { fallbackId: idRaw });
  const baseDir = channelsDir(dir);
  fs.mkdirSync(baseDir, { recursive: true });
  const file = path.join(baseDir, `${normalized.id}.json`);
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
  return normalized;
}

export function deleteChannel(id, { dir = "" } = {}) {
  const cleanId = String(id || "").trim().toLowerCase();
  if (cleanId === "default") {
    throw new Error("默认频道模板不能删除");
  }
  if (!CHANNEL_ID_RE.test(cleanId)) {
    throw new Error("无效的频道 ID");
  }
  const file = path.join(channelsDir(dir), `${cleanId}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`频道不存在：${cleanId}`);
  }
  fs.rmSync(file, { force: true });
  return { ok: true, id: cleanId };
}
