import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRIVATE_FILE, privateAi } from "./private.mjs";
import { applyPromptRules } from "./prompts.mjs";
import { ROLES, TRANSITIONS, normalizePlan } from "./plan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const LAYOUTS = ["hero", "band", "number", "bars", "compare", "list", "abstract", "closing"];

const DEFAULTS = {
  enabled: false,
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  keyEnv: "OPENAI_API_KEY",
  apiKey: "",
  temperature: 0.4,
  maxTokens: 2400,
  timeoutMs: 90000,
  extraPrompt: "",
};

export function aiConfigPath() {
  return process.env.OD_AI_CONFIG || (privateAi() ? PRIVATE_FILE : path.join(HERE, "ai.json"));
}

const ENV_NAME = /^[A-Z][A-Z0-9_]{2,}$/;

export function loadAiConfig() {
  let raw = {};
  try {
    const privateConfig = privateAi();
    raw = privateConfig || JSON.parse(fs.readFileSync(aiConfigPath(), "utf8").replace(/^\uFEFF/, ""));
  } catch {
    raw = {};
  }
  const base = String(raw.baseUrl || DEFAULTS.baseUrl).trim().replace(/\/+$/, "");
  let keyEnv = String(raw.keyEnv || DEFAULTS.keyEnv).trim() || DEFAULTS.keyEnv;
  let apiKey = String(raw.apiKey || "").trim();
  // 容错：把误填进"环境变量名"的密钥迁移到 apiKey
  if (!apiKey && keyEnv && !ENV_NAME.test(keyEnv)) {
    apiKey = keyEnv;
    keyEnv = DEFAULTS.keyEnv;
  }
  return {
    ...DEFAULTS,
    ...raw,
    enabled: raw.enabled === true,
    baseUrl: /^https?:\/\//i.test(base) ? base : DEFAULTS.baseUrl,
    model: String(raw.model || DEFAULTS.model).trim() || DEFAULTS.model,
    keyEnv,
    apiKey,
    temperature: Math.min(2, Math.max(0, Number(raw.temperature ?? DEFAULTS.temperature) || 0)),
    maxTokens: Math.min(8000, Math.max(400, Number(raw.maxTokens) || DEFAULTS.maxTokens)),
    timeoutMs: Math.min(300000, Math.max(5000, Number(raw.timeoutMs) || DEFAULTS.timeoutMs)),
    extraPrompt: String(raw.extraPrompt || "").slice(0, 800),
  };
}

export function resolveApiKey(cfg) {
  if (cfg.apiKey) return cfg.apiKey;
  if (ENV_NAME.test(cfg.keyEnv || "")) return process.env[cfg.keyEnv] || "";
  return "";
}

const ROLE_TABLE = Object.entries(ROLES)
  .map(([id, def]) => `- ${id}（${def.label}）：${def.intent}；变体 ${def.variants.join(" / ")}`)
  .join("\n");

export const PLAN_SYSTEM = `你是竖屏口播短视频的导演。先判断每一幕在片子里承担什么角色（role），再为该角色选一个构图变体（variant），最后写标题、要点和配图意图。
硬性要求：
1) 必须覆盖全部句子，按原文顺序，不重不漏；每幕 1-4 句。
2) 第一幕 role=hook，最后一幕 role=closing。
3) variant 必须属于当前 role，不能跨角色使用；相邻两幕 variant 不同；全片至少出现 3 种角色。
4) title 是这一幕的看点短句，12-20 个汉字，不要复述整句，不要书名号。
5) bullets 是该幕 2-3 个短要点，每条 6-22 个汉字，不要以"这/那/不管/如果"开头。
6) barTitle 是 2-5 个汉字的小标签（如 开场/政策沿革/跨境税务）。
7) focal 指定第一眼落点：title / number / quote / keyword / photo。
8) emphasis 是台词里需要被强调的词或数字，按出现顺序，最多 6 个；能估出时间就给 at（秒），估不出就省略。
9) transition 只能从 ${TRANSITIONS.join(" / ")} 里选；pace 只能是 fast / steady / calm。
10) media.photoKey 用小写英文连字符，同主题复用同一 key（如 hong-kong-skyline、probate-documents、hk-banknotes）。
11) media.photoQuery 是英文图库检索词，写具体主体+场景；如果这一幕有明确指名的人物/公司/产品/事件，必须直接用其真实姓名或名称（如 Jensen Huang speaking on stage、Nvidia headquarters），不要泛化成 Chinese businessman 之类；只有泛指人群时才以 Chinese 开头并优先中国人/华人。
12) media.wikiTitle 是最贴近该幕主题的英文维基百科条目名；有指名人物时用其本人条目（如 Jensen Huang、Sundar Pichai），有指名公司/产品时用其官方条目（如 Nvidia、GeForce），泛指主题时才用概念条目（如 Press conference、Handshake、Smartphone），拿不准就留空字符串。
只输出 JSON，不要解释。

角色表：
${ROLE_TABLE}`;

export function buildPlanUserPrompt(sentences, extra = "") {
  const list = sentences.map((s, i) => `${i + 1}. ${s}`).join("\n");
  return `文案共 ${sentences.length} 句：
${list}

角色（role）与变体（variant）：
${ROLE_TABLE}

输出 JSON：
{"scenes":[{"sentences":[序号...],"role":"claim","variant":"statement","barTitle":"跨境税务","title":"...","bullets":["..."],"number":"40","unit":"%","focal":"number","transition":"fade","pace":"steady","emphasis":[{"text":"40%","at":0.8}],"media":{"photoKey":"hk-banknotes","photoQuery":"Hong Kong dollar banknotes","wikiTitle":"Hong Kong dollar"}}]}
number/unit 只在适合数据幕时填，否则给空字符串。${extra ? `\n补充要求：${extra}` : ""}`;
}

export function validatePlan(data, sentenceCount) {
  return normalizePlan(data, sentenceCount);
}

async function requestPlan(cfg, key, sentences, opts, attempt) {
  const retryNote = attempt > 1 ? "上一次输出结构不合格，请严格按字段与句子顺序输出合法 JSON。" : "";
  const body = {
    model: cfg.model,
    temperature: Math.min(1.2, (cfg.temperature || 0.4) + (attempt - 1) * 0.2),
    max_tokens: cfg.maxTokens,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: applyPromptRules(PLAN_SYSTEM, "storyboard") },
      {
        role: "user",
        content: buildPlanUserPrompt(sentences, [cfg.extraPrompt, opts.extra, retryNote].filter(Boolean).join("；")),
      },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  const startedAt = Date.now();
  let payload;
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, reason: `http-${res.status}: ${text.slice(0, 300)}`, elapsedMs: Date.now() - startedAt };
    }
    payload = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      reason: err?.name === "AbortError" ? "timeout" : String(err?.message || err),
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
  const elapsedMs = Date.now() - startedAt;
  const usage = payload?.usage || null;

  const content = payload?.choices?.[0]?.message?.content;
  if (!content) return { ok: false, reason: "empty-response", elapsedMs, usage };
  let data;
  try {
    data = JSON.parse(String(content).replace(/^```json\s*/i, "").replace(/```$/, "").trim());
  } catch {
    return { ok: false, reason: "invalid-json", elapsedMs, usage, preview: String(content).slice(0, 200) };
  }
  const scenes = validatePlan(data, sentences.length);
  if (!scenes) return { ok: false, reason: "invalid-structure", elapsedMs, usage };
  return { ok: true, scenes, model: cfg.model, elapsedMs, usage };
}

export async function planScenes(sentences, opts = {}) {
  const cfg = loadAiConfig();
  if (!cfg.enabled) return { ok: false, reason: "disabled" };
  const key = resolveApiKey(cfg);
  if (!key) return { ok: false, reason: `missing-key(${cfg.keyEnv})` };

  const attempts = Math.max(1, Math.min(3, Number(opts.attempts) || 2));
  let last = null;
  let totalMs = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = await requestPlan(cfg, key, sentences, opts, attempt);
    totalMs += result.elapsedMs || 0;
    if (result.ok) return { ...result, elapsedMs: totalMs, attempts: attempt };
    last = result;
    if (/^missing-key/.test(result.reason || "")) break;
  }
  return { ...(last || { ok: false, reason: "unknown" }), elapsedMs: totalMs, attempts };
}
