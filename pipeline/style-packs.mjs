import fs from "node:fs";
import path from "node:path";
import { paths } from "./config.mjs";

export const BUILTIN_STYLE_IDS = new Set([
  "amber",
  "tech",
  "paper",
  "mono",
  "swiss",
  "poster",
  "terminal",
  "glass",
]);

export const DISPLAY_FONT_STACKS = {
  sans: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Source Han Sans SC", sans-serif',
  serif: '"Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
  mono: '"Cascadia Mono", Consolas, "Courier New", "Microsoft YaHei", monospace',
  grotesk: '"Helvetica Neue", Arial, "Microsoft YaHei", "PingFang SC", sans-serif',
  heavy: '"Arial Black", Impact, "Microsoft YaHei", "Noto Sans SC", sans-serif',
  rounded: '"Segoe UI Variable", "Microsoft YaHei UI", "PingFang SC", sans-serif',
};

const VALID_MARKERS = new Set(["bar", "square", "diamond", "bracket", "dot"]);
const VALID_RULES = new Set(["bar", "hairline", "dotted", "none"]);
const VALID_PATTERNS = new Set(["lines", "grid", "scan", "glow", "none"]);
const VALID_CTAS = new Set(["pill", "block", "underline"]);
const VALID_KICKERS = new Set(["plain", "bar", "square", "bracket", "pill"]);

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function defaultPacksDir(dir) {
  if (dir) return path.resolve(dir);
  const envDir = String(process.env.OD_STYLE_PACKS_DIR || "").trim();
  return envDir ? path.resolve(envDir) : path.join(paths.root, "styles", "packs");
}

function hexToRgba(hex, alpha, fallback) {
  const clean = String(hex || "").trim();
  const m = clean.match(/^#([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const num = parseInt(m[1], 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Resolve a font keyword (`sans`/`serif`/`mono`/`grotesk`/`heavy`/`rounded`) or custom CSS stack.
 */
export function resolveFontStack(value, fallback = DISPLAY_FONT_STACKS.sans) {
  const raw = String(value || "").trim();
  if (!raw) return fallback;
  const key = raw.toLowerCase();
  if (DISPLAY_FONT_STACKS[key]) return DISPLAY_FONT_STACKS[key];
  return raw;
}

/**
 * Parse a style-pack JSON object or raw LLM text (stripping `<think>` and Markdown code fences).
 */
export function extractStylePackJson(input) {
  if (input && typeof input === "object" && !Array.isArray(input)) return input;
  let text = String(input || "").trim();
  if (!text) return null;
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Validate and normalize a style pack against the `style-extract.v1.md` schema.
 */
export function normalizeStylePack(raw, { fallbackId = "", allowBuiltinId = false } = {}) {
  const errors = [];
  const data = extractStylePackJson(raw);
  if (!data) {
    return { ok: false, pack: null, errors: ["风格包 JSON 解析失败"] };
  }

  let id = String(data.id || fallbackId || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!id || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(id)) {
    errors.push("id 必须是 2–40 位小写字母、数字或连字符");
  } else if (!allowBuiltinId && BUILTIN_STYLE_IDS.has(id)) {
    errors.push(`id "${id}" 与内置风格重名，请换一个名称`);
  }

  const name = String(data.name || id || "").trim().slice(0, 32);
  if (!name) errors.push("缺少风格包中文名称 name");

  const palIn = data.palette && typeof data.palette === "object" ? data.palette : null;
  if (!palIn) errors.push("缺少 palette 配色对象");

  const bg = String(palIn?.bg || "#0E1116").trim();
  const ink = String(palIn?.ink || "#F5F1EA").trim();
  const accent = String(palIn?.accent || "#E8A33D").trim();
  const bgSoft = String(palIn?.bgSoft || "#161B23").trim();
  const inkDim = String(palIn?.inkDim || hexToRgba(ink, 0.64, "rgba(245, 241, 234, 0.64)")).trim();
  const inkFaint = String(palIn?.inkFaint || hexToRgba(ink, 0.36, "rgba(245, 241, 234, 0.36)")).trim();
  const accentSoft = String(palIn?.accentSoft || hexToRgba(accent, 0.16, "rgba(232, 163, 61, 0.16)")).trim();
  const line = String(palIn?.line || hexToRgba(ink, 0.16, "rgba(245, 241, 234, 0.16)")).trim();

  const lookIn = data.look && typeof data.look === "object" ? data.look : {};
  const rawDisplayFont = String(lookIn.displayFont || "sans").trim();
  const displayFontKey = DISPLAY_FONT_STACKS[rawDisplayFont.toLowerCase()] ? rawDisplayFont.toLowerCase() : "sans";
  const displayFont = resolveFontStack(rawDisplayFont, DISPLAY_FONT_STACKS.sans);
  const bodyFont = resolveFontStack(palIn?.font || displayFont, DISPLAY_FONT_STACKS.sans);

  const palette = {
    bg,
    bgSoft,
    ink,
    inkDim,
    inkFaint,
    accent,
    accentSoft,
    line,
    font: bodyFont,
  };

  const look = {
    displayFont,
    displayFontKey,
    titleWeight: Math.round(clamp(lookIn.titleWeight, 400, 900, 800)),
    titleTracking: Math.round(clamp(lookIn.titleTracking, -4, 12, 1) * 10) / 10,
    titleTransform: lookIn.titleTransform === "uppercase" ? "uppercase" : "none",
    titleAlign: lookIn.titleAlign === "center" ? "center" : "left",
    kickerTracking: Math.round(clamp(lookIn.kickerTracking, 0, 16, 6)),
    kickerTransform: lookIn.kickerTransform === "none" ? "none" : "uppercase",
    kickerShape: VALID_KICKERS.has(lookIn.kickerShape) ? lookIn.kickerShape : "plain",
    marker: VALID_MARKERS.has(lookIn.marker) ? lookIn.marker : "bar",
    rule: VALID_RULES.has(lookIn.rule) ? lookIn.rule : "bar",
    radius: Math.round(clamp(lookIn.radius, 0, 48, 2)),
    pattern: VALID_PATTERNS.has(lookIn.pattern) ? lookIn.pattern : "lines",
    cta: VALID_CTAS.has(lookIn.cta) ? lookIn.cta : "pill",
  };

  const motionIn = data.motion && typeof data.motion === "object" ? data.motion : {};
  const motion = {
    enter: String(motionIn.enter || "rise").trim(),
    exit: String(motionIn.exit || "fade").trim(),
    title: String(motionIn.title || "mask").trim(),
    body: String(motionIn.body || "stagger").trim(),
    accent: String(motionIn.accent || "sweep").trim(),
    pace: ["fast", "steady", "calm"].includes(motionIn.pace) ? motionIn.pace : "steady",
    intensity: clamp(motionIn.intensity, 0.4, 2, 1),
  };

  const signature = Array.isArray(data.signature)
    ? data.signature.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 5)
    : [];
  const notes = String(data.notes || "").trim().slice(0, 200);

  if (errors.length) return { ok: false, pack: null, errors };
  return {
    ok: true,
    pack: {
      id,
      name,
      palette,
      look,
      motion,
      signature,
      notes,
    },
    errors: [],
  };
}

/**
 * List all valid style packs in `styles/packs/*.json`.
 */
export function listStylePacks(dir) {
  const resolved = defaultPacksDir(dir);
  if (!fs.existsSync(resolved)) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(resolved).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const packs = [];
  for (const name of entries) {
    try {
      const raw = fs.readFileSync(path.join(resolved, name), "utf8").replace(/^\uFEFF/, "");
      const norm = normalizeStylePack(raw, { fallbackId: name.replace(/\.json$/i, "") });
      if (norm.ok && norm.pack) {
        packs.push({ ...norm.pack, file: name });
      }
    } catch {
      // skip invalid pack file
    }
  }
  return packs;
}

export function getStylePack(id, dir) {
  const clean = String(id || "").trim();
  if (!clean || BUILTIN_STYLE_IDS.has(clean)) return null;
  return listStylePacks(dir).find((item) => item.id === clean) || null;
}

export function saveStylePack(raw, dir) {
  const norm = normalizeStylePack(raw);
  if (!norm.ok || !norm.pack) {
    throw new Error(norm.errors[0] || "风格包格式无效");
  }
  const resolved = defaultPacksDir(dir);
  fs.mkdirSync(resolved, { recursive: true });
  const file = path.join(resolved, `${norm.pack.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(norm.pack, null, 2)}\n`, "utf8");
  return norm.pack;
}

export function deleteStylePack(id, dir) {
  const clean = String(id || "").trim();
  if (!clean || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(clean) || BUILTIN_STYLE_IDS.has(clean)) {
    throw new Error("无效的风格包 ID");
  }
  const resolved = defaultPacksDir(dir);
  const file = path.join(resolved, `${clean}.json`);
  if (!fs.existsSync(file)) throw new Error("风格包不存在");
  fs.rmSync(file, { force: true });
  return true;
}

/**
 * Resolve `props.style` for Remotion (`pipeline/01b_preview_props.mjs`, `03_timeline.mjs`, `renderSceneStill`).
 */
export function resolvePropsStyle(
  styleId,
  {
    motion = "standard",
    mastheadMode = "first",
    aspectRatio = "9:16",
    photoOrientation = "match",
    dir,
  } = {},
) {
  const cleanId = String(styleId || "amber").trim();
  const custom = getStylePack(cleanId, dir);
  const resolvedMode = ["first", "pin-title", "pin-all"].includes(mastheadMode) ? mastheadMode : "first";
  if (custom) {
    return {
      id: custom.id,
      motion,
      mastheadMode: resolvedMode,
      aspectRatio,
      photoOrientation,
      pack: {
        id: custom.id,
        name: custom.name,
        palette: custom.palette,
        look: custom.look,
      },
    };
  }
  return {
    id: BUILTIN_STYLE_IDS.has(cleanId) ? cleanId : "amber",
    motion,
    mastheadMode: resolvedMode,
    aspectRatio,
    photoOrientation,
  };
}
