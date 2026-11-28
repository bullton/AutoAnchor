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

/**
 * 单幕归一化：角色/变体越界时只回退该幕，不否定整份方案。
 */
export function normalizeScene(item, sentenceCount = Infinity) {
  if (!item || typeof item !== "object") return null;
  const sentences = normalizeSentences(item.sentences);
  if (!sentences.length) return null;
  if (sentences.some((n) => n > sentenceCount)) return null;

  const rawRole = isRole(item.role) ? String(item.role) : roleOfLayout(item.layout);
  let variant = isVariant(item.variant) ? String(item.variant) : "";
  if (variant && roleOfVariant(variant) !== rawRole) variant = "";
  if (!variant) variant = defaultVariant(rawRole);
  const role = roleOfVariant(variant) || rawRole;

  const media = item.media && typeof item.media === "object" ? item.media : {};
  const photoKey = clean(item.photoKey ?? media.photoKey ?? media.key, 48);
  const photoQuery = clean(item.photoQuery ?? media.photoQuery ?? media.query, 120);
  const wikiTitle = clean(item.wikiTitle ?? media.wikiTitle ?? media.wiki, 60);
  const title = cut(item.title, 26);
  if (!title) return null;

  const bullets = (Array.isArray(item.bullets) ? item.bullets : [])
    .map((b) => cut(b, 24))
    .filter((b) => b.length >= 2)
    .slice(0, 3);

  const numberSource = clean(item.number, 12) || clean(item.value, 12);
  const unit = clean(item.unit, 6);
  const focal = FOCALS.includes(String(item.focal || "")) ? String(item.focal) : role === "data" ? "number" : "title";
  const transition = TRANSITIONS.includes(String(item.transition || "")) ? String(item.transition) : "fade";
  const pace = PACES.includes(String(item.pace || "")) ? String(item.pace) : "steady";
  const emphasis = normalizeEmphasis(item.emphasis);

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
  };
}

export function normalizePlan(raw, sentenceCount, options = {}) {
  const scenes = Array.isArray(raw?.scenes) ? raw.scenes : Array.isArray(raw) ? raw : null;
  if (!scenes) return null;
  const min = Number(options.min) || 4;
  const max = Number(options.max) || 9;
  if (scenes.length < min || scenes.length > max) return null;

  const normalized = [];
  let expect = 1;
  for (const item of scenes) {
    const scene = normalizeScene(item, sentenceCount);
    if (!scene) return null;
    for (const n of scene.sentences) {
      if (n !== expect) return null;
      expect += 1;
    }
    if (!scene.photoKey) scene.photoKey = "";
    normalized.push(scene);
  }
  if (expect !== sentenceCount + 1) return null;

  const first = normalized[0];
  if (first.role !== "hook") {
    first.role = "hook";
    first.variant = defaultVariant("hook");
    first.layout = variantLayout(first.variant);
  }
  const last = normalized[normalized.length - 1];
  if (last.role !== "closing") {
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
    cur.variant = next;
    cur.layout = variantLayout(next);
  }

  return normalized;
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
    scenes: [
      {
        sentences: [1],
        role: "hook",
        variant: "hero-backdrop",
        title: "一句话钩子",
        barTitle: "开场",
        bullets: ["要点一", "要点二"],
        number: "",
        unit: "",
        focal: "title",
        transition: "fade",
        pace: "steady",
        emphasis: [{ text: "关键词", at: 0 }],
        media: { photoKey: "hong-kong-skyline", photoQuery: "Hong Kong skyline", wikiTitle: "Hong Kong" },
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
  return {
    version: INPUT_VERSION,
    project: {
      brief: clean(options.brief, 300),
      aspect: "9:16",
      width: 1080,
      height: 1920,
      fps: 30,
      targetScenes: [5, 8],
      language: "zh-CN",
    },
    stylePack: options.stylePack && typeof options.stylePack === "object"
      ? {
          id: clean(options.stylePack.id, 40) || "amber",
          motion: clean(options.stylePack.motion, 20) || "standard",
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

export function directorPrompt(input) {
  const roleLines = Object.entries(ROLES)
    .map(([id, def]) => `- ${id}（${def.label}）：${def.intent}\n  变体：${def.variants.join(" / ")}`)
    .join("\n");
  const sample = JSON.stringify(schemaSample(), null, 2);
  return `你是竖屏口播短视频的导演。你要先判断每一幕“在片子里承担什么角色”，再选一个与之匹配的构图变体。

## 幕角色
${roleLines}

## 选择规则
1. 必须按原文顺序覆盖全部句子，不重不漏；每幕 1-4 句。
2. 第一幕 role 必须是 hook，最后一幕必须是 closing。
3. 先定 role，再从该 role 的变体里选 variant；不要把 variant 跨角色使用。
4. 相邻两幕的 variant 不要相同；同一部片子里至少出现 3 种不同角色。
5. title 是这一幕的看点短句，12-20 个汉字，不要复述整句，不要书名号。
6. bullets 2-3 条，每条 6-22 个汉字，不要以“这/那/不管/如果”开头。
7. focal 指定这一眼先看什么：title / number / quote / keyword / photo。
8. emphasis 是台词里需要被强调的词或数字，按出现顺序，最多 6 个；能估出时间就给 at（秒），估不出就省略。
9. transition 只能从 ${TRANSITIONS.join(" / ")} 里选；节奏快用 push / wipe，情绪重可用 blur / scale。
10. pace 只能是 fast / steady / calm。
11. media.photoKey 用小写英文连字符，同主题复用同一 key；media.photoQuery 是英文检索词；有明确指名人物/公司/产品/事件时直接用真实名称。
12. 只输出 JSON，不要解释，不要 Markdown 代码块。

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
