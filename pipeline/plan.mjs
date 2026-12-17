/**
 * 内容驱动分镜：幕角色 × 构图变体
 *
 * 这套模块同时服务三处：
 *  - pipeline/01_storyboard.mjs  规则版与 AI 版分镜
 *  - server.mjs                  对外导出/导入方案
 *  - 控制台                      展示角色与变体
 *
 * 设计原则：role / variant 只做“创作意图”，layout 仍是渲染器的兼容字段。
 */

import { normalizeMultilineTitle } from "./props-shared.mjs";
import { resolveVideoSpec } from "./config.mjs";
import { AVATAR_PRESETS, AVATAR_ZLAYERS } from "./avatar-staging.mjs";

export { AVATAR_PRESETS, AVATAR_ZLAYERS };

export const PLAN_VERSION = "storyboard.plan.v1";
export const INPUT_VERSION = "director.input.v1";

export const TRANSITIONS = ["cut", "fade", "push", "blur", "wipe", "scale", "flash"];
export const FOCALS = ["title", "number", "quote", "keyword", "photo"];
export const PACES = ["fast", "steady", "calm"];

export const ROLES = {
  hook: {
    label: "钩子",
    intent: "开场第一眼抓人：抛结论、悬念或强画面",
    variants: ["hero-backdrop", "hero-split", "hero-mask"],
  },
  claim: {
    label: "主张",
    intent: "给出一个明确判断，不需要图也要站得住",
    variants: ["statement", "statement-side"],
  },
  data: {
    label: "数据证据",
    intent: "用数字、比例或排名把观点钉死",
    variants: ["stat-hero", "stat-row", "bars", "progress"],
  },
  compare: {
    label: "对比",
    intent: "两种选择、前后变化或正反差异",
    variants: ["compare-split", "compare-stack"],
  },
  list: {
    label: "清单",
    intent: "并列要点，逐条推进",
    variants: ["list-stack", "list-cards", "list-chips"],
  },
  quote: {
    label: "引语",
    intent: "引用、设问或让人停下来的短句",
    variants: ["quote-card", "quote-mask"],
  },
  process: {
    label: "流程",
    intent: "步骤、顺序、因果链",
    variants: ["steps", "timeline"],
  },
  place: {
    label: "地点",
    intent: "交代地点、场景或现场感",
    variants: ["location-card", "location-full"],
  },
  reveal: {
    label: "揭晓",
    intent: "反转、真相、最终结论",
    variants: ["reveal-stack", "reveal-split"],
  },
  closing: {
    label: "收尾",
    intent: "总结与行动建议",
    variants: ["closing-cta", "closing-minimal"],
  },
};

/** 变体 → 渲染器兼容 layout（旧字段，渲染层仍会读） */
export const VARIANT_LAYOUT = {
  "hero-backdrop": "hero",
  "hero-split": "hero",
  "hero-mask": "hero",
  statement: "band",
  "statement-side": "band",
  "stat-hero": "number",
  "stat-row": "number",
  bars: "bars",
  progress: "number",
  "compare-split": "compare",
  "compare-stack": "compare",
  "list-stack": "list",
  "list-cards": "list",
  "list-chips": "list",
  "quote-card": "abstract",
  "quote-mask": "abstract",
  steps: "list",
  timeline: "list",
  "location-card": "band",
  "location-full": "hero",
  "reveal-stack": "band",
  "reveal-split": "band",
  "closing-cta": "closing",
  "closing-minimal": "closing",
};

export const LAYOUT_ROLE = {
  hero: "hook",
  band: "claim",
  number: "data",
  bars: "data",
  compare: "compare",
  list: "list",
  abstract: "quote",
  closing: "closing",
};

const VARIANT_ROLE = Object.fromEntries(
  Object.entries(ROLES).flatMap(([role, def]) => def.variants.map((variant) => [variant, role])),
);

export const isRole = (role) => Object.prototype.hasOwnProperty.call(ROLES, String(role || ""));
export const isVariant = (variant) => Object.prototype.hasOwnProperty.call(VARIANT_LAYOUT, String(variant || ""));
export const roleOfVariant = (variant) => VARIANT_ROLE[String(variant || "")] || "";
export const roleOfLayout = (layout) => LAYOUT_ROLE[String(layout || "")] || "claim";
export const variantLayout = (variant) => VARIANT_LAYOUT[String(variant || "")] || "band";
export const defaultVariant = (role) => ROLES[role]?.variants[0] || "statement";
export const variantsOfRole = (role) => ROLES[role]?.variants || ROLES.claim.variants;

export const roleLabel = (role) => ROLES[String(role || "")]?.label || "";
export const variantLabel = (variant) => {
  const role = roleOfVariant(variant);
  const index = variantsOfRole(role).indexOf(String(variant || ""));
  return index >= 0 ? `${roleLabel(role)}·${index + 1}` : String(variant || "");
};

export function pickVariant(role, requested, fallbackIndex = 0) {
  const list = variantsOfRole(role);
  if (list.includes(String(requested || ""))) return String(requested);
  return list[Math.min(list.length - 1, Math.max(0, fallbackIndex))];
}

const clean = (value, max, fallback = "") =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max) || fallback;

const cut = (value, max) => clean(value, max);

function cleanMultilineTitle(value, maxChars = 32, maxLines = 3) {
  const normalized = String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[《》]/g, "")
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]+/g, " ")
        .trim()
        .replace(/[。；;，,、\s]+$/u, "")
        .trim(),
    )
    .filter(Boolean)
    .join("\n");
  return normalizeMultilineTitle(normalized, maxChars, maxLines);
}

const cleanId = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 70);

export function normalizeEmphasis(raw) {
  const source = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of source) {
    const text =
      typeof item === "string"
        ? item
        : clean(item?.text ?? item?.word ?? item?.label, 24);
    const at = typeof item === "object" && item ? Number(item.at ?? item.cue ?? item.start) : NaN;
    const value = clean(text, 24);
    if (!value) continue;
    if (out.some((entry) => entry.text === value)) continue;
    out.push({ text: value, ...(Number.isFinite(at) && at >= 0 ? { at } : {}) });
    if (out.length >= 6) break;
  }
  return out;
}

export function emphasisTexts(raw) {
  return normalizeEmphasis(raw).map((item) => item.text);
}

function normalizeSentences(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const ids = [];
  for (const item of list) {
    const n = Number(typeof item === "object" && item ? item.index ?? item.id ?? item.n : item);
    if (!Number.isInteger(n) || n < 1) continue;
    if (!ids.includes(n)) ids.push(n);
  }
  return ids;
}

export function normalizeScene(item, sentenceCount = Infinity, warnings = null, sceneLabel = "") {
  if (!item || typeof item !== "object") return null;
  const sentences = normalizeSentences(item.sentences);
  if (!sentences.length) return null;
  if (sentences.some((n) => n > sentenceCount)) return null;

  const prefix = sceneLabel ? `${sceneLabel}：` : "";
  const hasRole = isRole(item.role);
  const rawRole = hasRole ? String(item.role) : roleOfLayout(item.layout);
  if (!hasRole && item.role && Array.isArray(warnings)) {
    warnings.push(`${prefix}未知角色 "${item.role}" 已回退为 "${rawRole}"`);
  }
  const hasVariant = isVariant(item.variant);
  let variant = hasVariant ? String(item.variant) : "";
  if (variant && roleOfVariant(variant) !== rawRole) {
    if (Array.isArray(warnings)) {
      warnings.push(`${prefix}变体 "${variant}" 不属于 "${rawRole}"，已回退默认变体`);
    }
    variant = "";
  } else if (!hasVariant && item.variant && Array.isArray(warnings)) {
    warnings.push(`${prefix}未知变体 "${item.variant}" 已回退默认变体`);
  }
  if (!variant) variant = defaultVariant(rawRole);
  const role = roleOfVariant(variant) || rawRole;

  const media = item.media && typeof item.media === "object" ? item.media : {};
  const photoKey = clean(item.photoKey ?? media.photoKey ?? media.key, 48);
  const photoQuery = clean(item.photoQuery ?? media.photoQuery ?? media.query, 120);
  const wikiTitle = clean(item.wikiTitle ?? media.wikiTitle ?? media.wiki, 60);
  const title = cleanMultilineTitle(item.title, 32, 3);
  if (!title) return null;

  const bullets = (Array.isArray(item.bullets) ? item.bullets : [])
    .map((b) => cut(b, 24))
    .filter((b) => b.length >= 2)
    .slice(0, 3);

  const numberSource = clean(item.number, 12) || clean(item.value, 12);
  const unit = clean(item.unit, 6);
  const focalValid = FOCALS.includes(String(item.focal || ""));
  if (!focalValid && item.focal && Array.isArray(warnings)) {
    warnings.push(`${prefix}无效 focal "${item.focal}" 已回退`);
  }
  const focal = focalValid ? String(item.focal) : role === "data" ? "number" : "title";

  const transitionValid = TRANSITIONS.includes(String(item.transition || ""));
  if (!transitionValid && item.transition && Array.isArray(warnings)) {
    warnings.push(`${prefix}无效 transition "${item.transition}" 已回退`);
  }
  const transition = transitionValid ? String(item.transition) : "fade";

  const paceValid = PACES.includes(String(item.pace || ""));
  if (!paceValid && item.pace && Array.isArray(warnings)) {
    warnings.push(`${prefix}无效 pace "${item.pace}" 已回退`);
  }
  const pace = paceValid ? String(item.pace) : "steady";
  const emphasis = normalizeEmphasis(item.emphasis);

  let avatar = null;
  if (item.avatar && typeof item.avatar === "object" && !Array.isArray(item.avatar)) {
    const av = item.avatar;
    const rawPreset = clean(av.preset, 24);
    const preset = AVATAR_PRESETS.includes(rawPreset) ? rawPreset : "";
    if (!preset && rawPreset && Array.isArray(warnings)) {
      warnings.push(`${prefix}无效 avatar.preset "${rawPreset}" 已忽略`);
    }
    const shape = clean(av.shape, 16);
    const rawZLayer = clean(av.zLayer, 16);
    const zLayer = AVATAR_ZLAYERS.includes(rawZLayer) ? rawZLayer : "";
    const num = (v, min, max) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n)) * 1000) / 1000 : undefined;
    };
    const x = num(av.x, 0, 1);
    const y = num(av.y, 0, 1);
    const width = num(av.width, 0.1, 1);
    avatar = {
      ...(preset ? { preset } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(y !== undefined ? { y } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(shape ? { shape } : {}),
      ...(zLayer ? { zLayer } : {}),
    };
    if (!Object.keys(avatar).length) avatar = null;
  }

  return {
    sentences,
    role,
    variant,
    layout: variantLayout(variant),
    title,
    barTitle: cut(item.barTitle ?? item.kicker, 10) || "专题",
    bullets,
    number: numberSource,
    unit,
    focal,
    transition,
    pace,
    emphasis,
    photoKey: /^[a-z0-9][a-z0-9-]{1,47}$/.test(photoKey) ? photoKey : "",
    photoQuery,
    wikiTitle,
    mood: cut(item.mood, 16) || (role === "hook" || role === "closing" ? "dramatic" : "steady"),
    ...(avatar ? { avatar } : {}),
  };
}

export function sceneCountBounds(sentenceCount) {
  const count = Number(sentenceCount);
  if (!Number.isFinite(count) || count <= 28) {
    return { min: 4, max: 9, target: [5, 8] };
  }
  const min = Math.max(4, Math.ceil(count / 8));
  const max = Math.min(60, Math.max(9, Math.ceil(count / 2)));
  const tMin = Math.max(min, Math.ceil(count / 4));
  const tMax = Math.min(max, Math.max(tMin + 2, Math.ceil(count / 2.5)));
  return { min, max, target: [tMin, tMax] };
}

export function normalizePlanDetailed(raw, sentenceCount, options = {}) {
  const errors = [];
  const warnings = [];
  const seriesTitle = cleanMultilineTitle(raw?.seriesTitle ?? raw?.meta?.seriesTitle, 40, 3);
  const seriesTagline = cleanMultilineTitle(raw?.seriesTagline ?? raw?.meta?.seriesTagline, 80, 3);
  const bgmMood = clean(raw?.bgmMood ?? raw?.meta?.bgmMood, 40);
  const scenes = Array.isArray(raw?.scenes) ? raw.scenes : Array.isArray(raw) ? raw : null;
  if (!scenes) {
    errors.push("方案缺少 scenes 数组");
    return { ok: false, scenes: null, seriesTitle, seriesTagline, bgmMood, errors, warnings };
  }
  const bounds = sceneCountBounds(sentenceCount);
  const min = Number(options.min) || bounds.min;
  const max = Number(options.max) || bounds.max;
  if (scenes.length < min || scenes.length > max) {
    errors.push(`幕数需在 ${min}-${max} 之间（当前 ${scenes.length} 幕）`);
    return { ok: false, scenes: null, seriesTitle, seriesTagline, errors, warnings };
  }

  const normalized = [];
  let expect = 1;
  for (let idx = 0; idx < scenes.length; idx += 1) {
    const item = scenes[idx];
    const label = `第 ${idx + 1} 幕`;
    const scene = normalizeScene(item, sentenceCount, warnings, label);
    if (!scene) {
      if (!item || typeof item !== "object") errors.push(`${label}不是对象`);
      else if (!normalizeSentences(item.sentences).length) errors.push(`${label}缺少有效 sentences`);
      else if (normalizeSentences(item.sentences).some((n) => n > sentenceCount)) {
        errors.push(`${label} sentences 超出总句数 ${sentenceCount}`);
      } else if (!cleanMultilineTitle(item.title, 32, 3)) errors.push(`${label}缺少 title`);
      else errors.push(`${label}结构不合法`);
      return { ok: false, scenes: null, seriesTitle, seriesTagline, errors, warnings };
    }
    for (const n of scene.sentences) {
      if (n !== expect) {
        errors.push(`${label} sentences 期望从第 ${expect} 句开始，但收到第 ${n} 句`);
        return { ok: false, scenes: null, seriesTitle, seriesTagline, errors, warnings };
      }
      expect += 1;
    }
    if (!scene.photoKey) scene.photoKey = "";
    normalized.push(scene);
  }
  if (expect !== sentenceCount + 1) {
    errors.push(`sentences 仅覆盖到第 ${expect - 1} 句，缺少剩余句子（共 ${sentenceCount} 句）`);
    return { ok: false, scenes: null, seriesTitle, seriesTagline, errors, warnings };
  }

  const first = normalized[0];
  if (first.role !== "hook") {
    warnings.push(`第 1 幕 role="${first.role}" 已自动修正为 "hook"`);
    first.role = "hook";
    first.variant = defaultVariant("hook");
    first.layout = variantLayout(first.variant);
  }
  const last = normalized[normalized.length - 1];
  if (last.role !== "closing") {
    warnings.push(`最后 1 幕 role="${last.role}" 已自动修正为 "closing"`);
    last.role = "closing";
    last.variant = defaultVariant("closing");
    last.layout = variantLayout(last.variant);
  }

  // 相邻两幕避免同一变体，保持构图节奏
  for (let i = 1; i < normalized.length; i += 1) {
    const prev = normalized[i - 1];
    const cur = normalized[i];
    if (cur.variant !== prev.variant) continue;
    const list = variantsOfRole(cur.role);
    const index = list.indexOf(cur.variant);
    const next = list[(index + 1) % list.length] || cur.variant;
    if (next !== cur.variant) {
      warnings.push(`第 ${i + 1} 幕变体 "${cur.variant}" 与上一幕重复，已轮换为 "${next}"`);
    }
    cur.variant = next;
    cur.layout = variantLayout(next);
  }

  const uniqueRoles = new Set(normalized.map((s) => s.role));
  if (uniqueRoles.size < 3) {
    warnings.push(`全片仅使用 ${uniqueRoles.size} 种角色，建议至少 3 种以保持节奏层次`);
  }

  return { ok: true, scenes: normalized, seriesTitle, seriesTagline, ...(bgmMood ? { bgmMood } : {}), errors, warnings };
}

export function normalizePlan(raw, sentenceCount, options = {}) {
  const res = normalizePlanDetailed(raw, sentenceCount, options);
  return res.ok ? res.scenes : null;
}

export function planToScenes(items, sentences, slides = []) {
  return items.map((item, index) => {
    const lines = item.sentences.map((n) => sentences[n - 1]).filter(Boolean);
    const lineIds = item.sentences.map((n) => slides[n - 1]?.id).filter(Boolean);
    return {
      id: `sc${String(index + 1).padStart(2, "0")}`,
      index,
      total: items.length,
      kicker: `${String(index + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}`,
      role: item.role,
      variant: item.variant,
      layout: item.layout,
      focal: item.focal,
      transition: item.transition,
      pace: item.pace,
      title: item.title,
      barTitle: item.barTitle,
      tag: item.barTitle,
      bullets: item.bullets,
      number: item.number,
      unit: item.unit,
      emphasis: item.emphasis.map((entry) => entry.text),
      emphasisCues: item.emphasis,
      lines,
      lineIds,
      speech: lines.join(" "),
      photoKey: item.photoKey || "topic",
      photoQuery: item.photoQuery || "",
      wikiTitle: item.wikiTitle || "",
      mood: item.mood,
      ...(item.avatar ? { avatar: item.avatar } : {}),
    };
  });
}

export function catalog() {
  return Object.entries(ROLES).map(([id, def]) => ({
    id,
    label: def.label,
    intent: def.intent,
    defaultVariant: def.variants[0],
    variants: def.variants.map((variant) => ({ id: variant, layout: variantLayout(variant) })),
  }));
}

export function schemaSample() {
  return {
    version: PLAN_VERSION,
    seriesTitle: "时隔21年\n中国U17男足重返世界赛场",
    seriesTagline: "从绝境翻盘到八球横扫，这批少年靠什么突围",
    scenes: [
      {
        sentences: [1],
        role: "hook",
        variant: "hero-backdrop",
        title: "21年等待\n今晚终于重返世界杯",
        barTitle: "开场",
        bullets: ["要点一", "要点二"],
        number: "",
        unit: "",
        focal: "title",
        transition: "fade",
        pace: "steady",
        emphasis: [{ text: "关键词", at: 0 }],
        media: { photoKey: "hong-kong-skyline", photoQuery: "香港 维多利亚港 天际线", wikiTitle: "Hong Kong" },
      },
      {
        sentences: [2, 3],
        role: "data",
        variant: "stat-row",
        title: "三个数字说明问题",
        barTitle: "数据",
        bullets: ["对比一", "对比二"],
        number: "40",
        unit: "%",
        focal: "number",
        transition: "push",
        pace: "fast",
        emphasis: [{ text: "40%", at: 0.4 }],
        media: { photoKey: "topic", photoQuery: "", wikiTitle: "" },
      },
    ],
  };
}

export function buildDirectorInput(sentences, options = {}) {
  const list = (Array.isArray(sentences) ? sentences : [])
    .map((item, index) =>
      typeof item === "string"
        ? { id: `s${String(index + 1).padStart(2, "0")}`, index: index + 1, text: item }
        : { id: String(item?.id || `s${String(index + 1).padStart(2, "0")}`), index: index + 1, text: String(item?.text || item?.speech || "") },
    )
    .filter((item) => item.text.trim());
  const spec = resolveVideoSpec(options.aspectRatio || options.stylePack?.aspectRatio || "9:16");
  return {
    version: INPUT_VERSION,
    project: {
      brief: clean(options.brief, 300),
      aspect: spec.aspectRatio,
      width: spec.width,
      height: spec.height,
      fps: spec.fps,
      targetScenes: sceneCountBounds(list.length).target,
      language: "zh-CN",
    },
    stylePack: options.stylePack && typeof options.stylePack === "object"
      ? {
          id: clean(options.stylePack.id, 40) || "amber",
          motion: clean(options.stylePack.motion, 20) || "standard",
          ...(options.stylePack.aspectRatio ? { aspectRatio: clean(options.stylePack.aspectRatio, 16) } : {}),
          ...(options.stylePack.photoOrientation
            ? { photoOrientation: clean(options.stylePack.photoOrientation, 24) }
            : {}),
        }
      : { id: "amber", motion: "standard" },
    script: {
      raw: clean(options.script, 20000),
      sentences: list,
    },
    constraints: {
      coverage: "必须按原文顺序覆盖全部 sentences，不重不漏",
      firstRole: "hook",
      lastRole: "closing",
      bulletsMax: 3,
      titleMaxChars: 26,
      emphasisMax: 6,
      adjacentVariantMustDiffer: true,
      ...(options.constraints && typeof options.constraints === "object" ? options.constraints : {}),
    },
  };
}

export function directorPrompt(input, options = {}) {
  const roleLines = Object.entries(ROLES)
    .map(([id, def]) => `- ${id}（${def.label}）：${def.intent}\n  变体：${def.variants.join(" / ")}`)
    .join("\n");
  const sample = JSON.stringify(schemaSample(), null, 2);
  const rules = options?.rules && typeof options.rules === "object" ? options.rules : {};
  const sharedRule = String(rules.global || "").trim();
  const storyboardRule = String(rules.storyboard || "").trim();
  const ruleParts = [];
  if (sharedRule) ruleParts.push(`【公共规则】\n${sharedRule}`);
  if (storyboardRule) ruleParts.push(`【分镜规则】\n${storyboardRule}`);
  const customRulesSection = ruleParts.length
    ? `\n\n## 用户自定义规则（务必严格遵守，避免跑偏）\n${ruleParts.join("\n\n")}`
    : "";
  const extraNote = String(options?.extra || "").trim();
  const extraSection = extraNote ? `\n\n## 本次补充要求\n${extraNote}` : "";
  const aspect = clean(input?.project?.aspect, 16) || "9:16";
  const layoutRule =
    aspect === "16:9" || aspect === "4:3"
      ? `13. 横屏 ${aspect} 画面视野较宽，注意留白与节奏，适合 hero-split / compare-split / reveal-split / list-cards，每条 bullets 控制在 6-18 个汉字。`
      : aspect === "1:1"
        ? "13. 1:1 方形画面紧凑，每条 bullets 控制在 6-14 个汉字，避免文字过密遮挡主体画面。"
        : `13. 竖屏 ${aspect} 排版优先纵向层次，严格避免把多条文字横排挤压；timeline 与 steps 为竖向推进，bullets 尽量控制在 6-16 个汉字，对比多内容时优先 compare-stack。`;
  return `你是口播短视频的导演。你要先为全片提炼强抓眼球的主标题（seriesTitle）和副标题（seriesTagline），再判断每一幕“在片子里承担什么角色”，并选一个与之匹配的构图变体。

## 幕角色
${roleLines}

## 选择规则
1. 必须按原文顺序覆盖全部句子，不重不漏；每幕 1-4 句。
2. 第一幕 role 必须是 hook，最后一幕必须是 closing。
3. 先定 role，再从该 role 的变体里选 variant；不要把 variant 跨角色使用。
4. 相邻两幕的 variant 不要相同；同一部片子里至少出现 3 种不同角色。
5. seriesTitle（主标题）与 seriesTagline（副标题）：
   - seriesTitle：8-18 个汉字，抓全片核心冲突、结果或反差，有短视频封面爆发力；不要直接复述第一句，不要空泛标签，不要书名号/句末句号；超过 10 个字时必须主动用 "\\n" 断成 2 行，且断点必须落在完整词语边界，严禁截断词语、成语、专有名词、数字+单位或英文缩写。
   - seriesTagline：10-22 个汉字，补充核心悬念、收益或关键数字，与主标题互补不重复，不要书名号/句末句号；超过 14 个字时可在语义停顿处用 "\\n" 断成 2 行（同样严禁截断词语）。
6. title（每幕标题）是这一幕的看点短句，8-18 个汉字，高信息密度，不要复述整句，不要书名号；超过 10 个字时可主动用 "\\n" 在完整词边界断成 2 行，绝不拆词。
7. bullets 2-3 条，每条 6-22 个汉字，不加数字序号，不要以“这/那/不管/如果”开头。
8. focal 指定这一眼先看什么：title / number / quote / keyword / photo。
9. emphasis 是台词里需要被强调的词或数字，按出现顺序，最多 6 个；能估出时间就给 at（秒），估不出就省略。
10. transition 只能从 ${TRANSITIONS.join(" / ")} 里选；节奏快用 push / wipe，情绪重可用 blur / scale。
11. pace 只能是 fast / steady / calm。
12. media.photoKey 用小写英文连字符，同主题复用同一 key；media.photoQuery 必须优先写中文检索词（2-4 个精准中文关键词，空格分隔；如"中国航展 歼-35A 真机"），遵守分幕贴题规则：
    - 第一幕（hook）：必须紧扣整条视频的 seriesTitle（大标题）与核心主体，不要用"家人们/开场"等泛词；
    - 中间各幕：以该幕正文（台词和要点）里最具体的实体、机型、人物、地点或事件关键词为主，不要被"观众/网友/问题"等非主体词带偏；
    - 最后一幕（closing）：必须回扣整条视频核心主题或代表场景，严禁根据"评论区告诉我/点关注/观众互动"等引导语搜"观众、网友、人群、手机、评论区"等跑偏词；
    - 指名人物/公司/产品直接用真实名称，media.wikiTitle 可填最贴切的中文或英文维基百科条目名。
${layoutRule}
14. 只输出 JSON，不要解释，不要 Markdown 代码块。${customRulesSection}${extraSection}

## 输出结构（${PLAN_VERSION}）
${sample}

## 输入（${INPUT_VERSION}）
${JSON.stringify(input, null, 2)}`;
}

export function styleExtractPrompt(stylePack = null) {
  return `你是视觉风格分析器。看参考视频/截图，输出可复用的竖屏风格包 JSON。

## 观察维度
- palette：bg / bgSoft / ink / inkDim / inkFaint / accent / accentSoft / line
- typography：displayFont 类别（黑体/宋体/等宽/无衬线）、titleWeight、titleTracking、大小写
- composition：标题位置（顶部/居中/贴底）、图片占比、正文对齐、留白
- motion：进场（rise/slide/zoom/blur/wipe）、出场、标题效果（mask/pop/typewriter）、节奏
- signature：1-3 个最容易被认出的动作或装饰

## 输出
{
  "id": "short-name",
  "name": "中文名",
  "palette": { "bg": "#...", "ink": "#...", "accent": "#...", "line": "rgba(...)" },
  "look": { "displayFont": "sans|serif|mono|heavy|rounded", "titleWeight": 800, "titleAlign": "left|center", "marker": "bar|square|diamond|bracket|dot", "pattern": "none|lines|grid|scan|glow" },
  "motion": { "enter": "rise", "exit": "fade", "title": "mask", "body": "stagger", "accent": "sweep", "pace": "steady" },
  "signature": ["动作名", "动作名"],
  "notes": "一句可执行的复刻建议"
}
只输出 JSON。${stylePack ? `\n\n当前风格包（用于补全/对照）：\n${JSON.stringify(stylePack, null, 2)}` : ""}`;
}
