import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRIVATE_FILE, privateAi, resolveRuntimeMode } from "./private.mjs";
import { readVideoSpec } from "./config.mjs";
import { applyPromptRules } from "./prompts.mjs";
import {
  INPUT_VERSION,
  PLAN_VERSION,
  ROLES,
  TRANSITIONS,
  buildDirectorInput,
  normalizePlan,
  normalizePlanDetailed,
  schemaSample,
} from "./plan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const LAYOUTS = ["hero", "band", "number", "bars", "compare", "list", "abstract", "closing"];

const DEFAULTS = {
  enabled: false,
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  keyEnv: "OPENAI_API_KEY",
  apiKey: "",
  temperature: 0.4,
  maxTokens: 6144,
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
    const privateConfig = process.env.OD_AI_CONFIG ? null : privateAi();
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
  const rawMax = Number(raw.maxTokens);
  // 推理模型（如 deepseek-v4.1-flash）会把思考 tokens 计入 max_tokens；将历史默认值 2400 自动升级到 6144 防截断
  const resolvedMax = !Number.isFinite(rawMax) || rawMax <= 0 || rawMax === 2400 ? DEFAULTS.maxTokens : rawMax;
  return {
    ...DEFAULTS,
    ...raw,
    enabled: raw.enabled === true,
    baseUrl: /^https?:\/\//i.test(base) ? base : DEFAULTS.baseUrl,
    model: String(raw.model || DEFAULTS.model).trim() || DEFAULTS.model,
    keyEnv,
    apiKey,
    temperature: Math.min(2, Math.max(0, Number(raw.temperature ?? DEFAULTS.temperature) || 0)),
    maxTokens: Math.min(16000, Math.max(400, resolvedMax)),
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

export const PLAN_SYSTEM = `你是口播短视频的导演。先提炼整条视频的主标题与副标题，再判断每一幕在片子里承担什么角色（role），选一个构图变体（variant），最后写各幕标题、要点和配图意图。
硬性要求：
1) 顶层必须给出 version="${PLAN_VERSION}"、seriesTitle（主标题）和 seriesTagline（副标题）：
   - seriesTitle：提炼全片最抓眼球的冲突、结果或反差，8-18 个汉字，要有短视频封面爆发力；不要直接复述第一句话，不要“专题/分享/故事”等空泛词，不要书名号和句末句号；超过 10 个字时，必须主动用 "\\n" 断成 2 行让版面更平衡，且换行必须落在完整词语或短语边界，严禁截断词语、成语、专有名词、数字+单位或英文缩写。
   - seriesTagline：补充核心悬念、关键看点或收益，与主标题互补不重复，10-22 个汉字，不要书名号和句末句号；超过 14 个字时可在语义停顿处用 "\\n" 断成 2 行，同样严禁截断词语。
2) 必须覆盖全部句子，按原文顺序，不重不漏；每幕 1-4 句。
3) 第一幕 role=hook，最后一幕 role=closing。
4) variant 必须属于当前 role，不能跨角色使用；相邻两幕 variant 不同；全片至少出现 3 种角色。
5) 每幕 title 是这一幕的看点短句，8-18 个汉字，高信息密度，不要复述整句，不要书名号；超过 10 个字时可主动用 "\\n" 在完整词边界断成 2 行，绝不拆词。
6) bullets 是该幕 2-3 个短要点，每条 6-22 个汉字，不加数字序号，不要以"这/那/不管/如果"开头。
7) barTitle 是 2-5 个汉字的小标签（如 开场/政策沿革/跨境税务）。
8) focal 指定第一眼落点：title / number / quote / keyword / photo。
9) emphasis 是台词里需要被强调的词或数字，按出现顺序，最多 6 个；能估出时间就给 at（秒），估不出就省略。
10) transition 只能从 ${TRANSITIONS.join(" / ")} 里选；节奏快用 push / wipe，情绪重可用 blur / scale；pace 只能是 fast / steady / calm。
11) media.photoKey 用小写英文连字符，同主题复用同一 key（如 us-stock-market-rally、zhuhai-airshow-sky、hk-banknotes）。
12) media.photoQuery 必须优先写中文检索词（2-4 个精准中文关键词，空格分隔；如"美股 标普500 华尔街"、"中国航展 歼-35A 真机"），遵守分幕贴题铁律：
   - 第一幕（hook）：关键词必须紧扣整条视频的 seriesTitle（大标题）与核心主体，禁止使用"家人们/大家好/开场/震惊"等泛词；
   - 中间各幕：以该幕正文（台词和要点）里最具体的实体、机型、人物、地点或事件词为主，并结合全片主主题词消歧（不要被"观众/网友/思考/问题"等非主体词带偏）；
   - 最后一幕（closing）：必须回扣整条视频的核心主题或代表性主体场景，严禁根据"评论区告诉我/点关注/你怎么看/欢迎留言"等引导语去搜"观众、网友、人群、手机、评论区、点赞"等跑偏词；
   - 有明确指名人物/公司/产品/事件时直接用真实名称（如 黄仁勋 国会作证、英伟达 总部），只有泛指人群时才优先中国人/华人。
13) media.wikiTitle 是最贴近该幕主题的维基百科条目名（中文或英文条目皆可，如"S&P 500"、"Jensen Huang"、"Shenyang J-35"）；指名人物用其本人条目，拿不准就留空字符串。
14) 结合输入 project.aspect 画幅合理控制排版密度（竖屏优先纵向推进与 compare-stack，横屏可利用 hero-split/compare-split/list-cards），number/unit 只在适合数据幕时填，否则给空字符串。
只输出合法 JSON，不要解释，不要 Markdown 代码块。

角色表（role -> variants）：
${ROLE_TABLE}`;

export function buildPlanUserPrompt(sentences, extra = "", context = {}) {
  const spec = context.aspectRatio ? { aspectRatio: context.aspectRatio } : readVideoSpec();
  const input = buildDirectorInput(sentences, {
    brief: context.brief || "",
    script: context.script || (Array.isArray(sentences) ? sentences.join("\n") : ""),
    aspectRatio: spec.aspectRatio,
    stylePack: context.stylePack,
  });
  const sample = JSON.stringify(schemaSample(), null, 2);
  return `请按以下结构化导演输入（${INPUT_VERSION}）生成完整分镜 JSON（${PLAN_VERSION}）。

## 输出结构参考（${PLAN_VERSION}）
${sample}

## 输入（${INPUT_VERSION}）
${JSON.stringify(input, null, 2)}${extra ? `\n\n## 本次补充要求\n${extra}` : ""}`;
}

export function extractJsonObject(rawText) {
  const cleaned = String(rawText || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const direct = (fenced ? fenced[1] : cleaned).trim();
  try {
    return JSON.parse(direct);
  } catch {}
  const start = direct.indexOf("{");
  if (start >= 0) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < direct.length; i += 1) {
      const ch = direct[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\" && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const slice = direct.slice(start, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

export function validatePlan(data, sentenceCount) {
  return normalizePlan(data, sentenceCount);
}

async function requestPlan(cfg, key, sentences, opts, attempt, prevFeedback = null) {
  let retryNote = "";
  if (attempt > 1) {
    if (prevFeedback?.truncated) {
      retryNote = "上一次输出因超过长度上限被截断，请保持要点精炼并一次性输出完整合法的 JSON。";
    } else if (prevFeedback?.errors?.length) {
      retryNote = `上一次输出结构有误（${prevFeedback.errors.slice(0, 3).join("；")}），请严格按字段与句子顺序输出完整合法 JSON。`;
    } else {
      retryNote = "上一次输出格式不合格，请严格按字段与句子顺序输出完整合法 JSON。";
    }
  }
  const scaledBaseMaxTokens = sentences.length > 24
    ? Math.min(16000, Math.max(cfg.maxTokens, Math.min(12000, Math.ceil(sentences.length * 220))))
    : cfg.maxTokens;
  const attemptMaxTokens = prevFeedback?.truncated
    ? Math.min(16000, Math.max(scaledBaseMaxTokens * 2, 8192))
    : scaledBaseMaxTokens;
  const attemptTemp =
    attempt === 1 ? cfg.temperature : Math.max(0.2, Math.round(((cfg.temperature || 0.4) - 0.1) * 100) / 100);
  const body = {
    model: cfg.model,
    temperature: attemptTemp,
    max_tokens: attemptMaxTokens,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: applyPromptRules(PLAN_SYSTEM, "storyboard") },
      {
        role: "user",
        content: buildPlanUserPrompt(
          sentences,
          [cfg.extraPrompt, opts.extra, retryNote].filter(Boolean).join("；"),
          { script: opts.script, brief: opts.brief, aspectRatio: opts.aspectRatio, stylePack: opts.stylePack },
        ),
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
  const choice = payload?.choices?.[0];
  const finishReason = String(choice?.finish_reason || "");
  const reasoningTokens = Number(usage?.completion_tokens_details?.reasoning_tokens || 0) || 0;

  const content = choice?.message?.content;
  if (!content) {
    if (finishReason === "length") {
      return {
        ok: false,
        truncated: true,
        reason: `truncated(max_tokens=${attemptMaxTokens}${reasoningTokens ? `, reasoning=${reasoningTokens}` : ""})`,
        elapsedMs,
        usage,
      };
    }
    return { ok: false, reason: "empty-response", elapsedMs, usage };
  }
  const data = extractJsonObject(content);
  if (!data || typeof data !== "object") {
    const truncated = finishReason === "length";
    const reason = truncated
      ? `truncated(max_tokens=${attemptMaxTokens}${reasoningTokens ? `, reasoning=${reasoningTokens}` : ""})`
      : "invalid-json";
    return {
      ok: false,
      truncated,
      reason,
      elapsedMs,
      usage,
      preview: String(content).slice(0, 200),
    };
  }
  const detailed = normalizePlanDetailed(data, sentences.length);
  if (!detailed.ok || !detailed.scenes) {
    return {
      ok: false,
      errors: detailed.errors || [],
      reason: `invalid-structure: ${(detailed.errors || []).slice(0, 2).join("；") || "unknown"}`,
      elapsedMs,
      usage,
    };
  }
  return {
    ok: true,
    scenes: detailed.scenes,
    seriesTitle: detailed.seriesTitle || "",
    seriesTagline: detailed.seriesTagline || "",
    model: cfg.model,
    elapsedMs,
    usage,
  };
}

export async function planScenes(sentences, opts = {}) {
  if (resolveRuntimeMode() === "agent" && opts.allowBuiltinAi !== true) {
    return { ok: false, reason: "disabled", agentMode: true };
  }
  const cfg = loadAiConfig();
  if (!cfg.enabled) return { ok: false, reason: "disabled" };
  const key = resolveApiKey(cfg);
  if (!key) return { ok: false, reason: `missing-key(${cfg.keyEnv})` };

  const baseAttempts = Math.max(1, Math.min(3, Number(opts.attempts) || 2));
  let maxAttempts = baseAttempts;
  let last = null;
  let totalMs = 0;
  let attemptsDone = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attemptsDone = attempt;
    const result = await requestPlan(cfg, key, sentences, opts, attempt, last);
    totalMs += result.elapsedMs || 0;
    if (result.ok) return { ...result, elapsedMs: totalMs, attempts: attempt };
    last = result;
    if (result.truncated && maxAttempts < 3) maxAttempts = 3;
    if (/^missing-key/.test(result.reason || "")) break;
  }
  return { ...(last || { ok: false, reason: "unknown" }), elapsedMs: totalMs, attempts: attemptsDone };
}
