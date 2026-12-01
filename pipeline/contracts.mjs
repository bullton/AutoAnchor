import fs from "node:fs";
import path from "node:path";
import { PLAN_VERSION, normalizePlanDetailed } from "./plan.mjs";
import { normalizeMotionConfig, normalizeRecipe } from "./motion.mjs";

export const CONTRACT_SPECS = {
  scriptReview: { version: "script.review.v1", filename: "script.review.json" },
  plan: { version: PLAN_VERSION, filename: "plan.json" },
  motion: { version: "motion.plan.v1", filename: "motion.json" },
  mediaReview: { version: "media.review.v1", filename: "media.review.json" },
  publish: { version: "publish.pack.v1", filename: "publish.json" },
  qaAction: { version: "qa.action.v1", filename: "qa.action.json" },
};

const ALIASES = {
  "script.review": "scriptReview",
  "script.review.v1": "scriptReview",
  script_review: "scriptReview",
  scriptReview: "scriptReview",
  plan: "plan",
  storyboard: "plan",
  "storyboard.plan.v1": "plan",
  motion: "motion",
  "motion.plan.v1": "motion",
  "media.review": "mediaReview",
  "media.review.v1": "mediaReview",
  media_review: "mediaReview",
  mediaReview: "mediaReview",
  publish: "publish",
  "publish.pack.v1": "publish",
  qaAction: "qaAction",
  "qa.action": "qaAction",
  "qa.action.v1": "qaAction",
  qa_action: "qaAction",
};

const cleanStr = (v, max = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function resolveContractType(type) {
  const key = ALIASES[String(type || "").trim()];
  if (!key) throw new Error(`未知契约类型：${type}`);
  return key;
}

export function normalizeScriptReview(raw, { scriptHash = "", sentenceCount = Infinity } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["script.review.v1 必须是 JSON 对象"], warnings: [] };
  }
  const warnings = [];
  const rawHash = cleanStr(raw.scriptHash || raw.meta?.scriptHash, 32);
  if (rawHash && scriptHash && rawHash !== scriptHash) {
    return {
      ok: false,
      data: null,
      errors: [`script.review.v1 scriptHash 不匹配（${rawHash} ≠ ${scriptHash}）`],
      warnings,
    };
  }
  const hookNum = Number(raw.hookScore);
  const hookScore = Number.isFinite(hookNum) ? Math.round(Math.min(10, Math.max(0, hookNum)) * 10) / 10 : 7;
  const risks = (Array.isArray(raw.risks) ? raw.risks : [])
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const lineIndex = Number(item.lineIndex);
      return {
        lineIndex: Number.isInteger(lineIndex) && lineIndex >= 1 && lineIndex <= sentenceCount ? lineIndex : 1,
        type: cleanStr(item.type || "style", 32) || "style",
        word: cleanStr(item.word, 80),
        suggestion: cleanStr(item.suggestion, 200),
      };
    })
    .filter((item) => item.word || item.suggestion);
  const polyphones = (Array.isArray(raw.polyphones) ? raw.polyphones : [])
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      word: cleanStr(item.word, 40),
      reading: cleanStr(item.reading, 40),
    }))
    .filter((item) => item.word && item.reading);
  const cleanedLines = (Array.isArray(raw.cleanedLines) ? raw.cleanedLines : [])
    .map((line) => String(line ?? "").trim())
    .filter(Boolean);

  return {
    ok: true,
    data: {
      version: CONTRACT_SPECS.scriptReview.version,
      scriptHash: scriptHash || rawHash,
      hookScore,
      risks,
      polyphones,
      cleanedLines,
      updatedAt: new Date().toISOString(),
    },
    errors: [],
    warnings,
  };
}

export function normalizeStoryboardContract(raw, { scriptHash = "", sentenceCount, model = "agent" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["storyboard.plan.v1 必须是 JSON 对象"], warnings: [] };
  }
  const body = raw.plan && typeof raw.plan === "object" && !Array.isArray(raw.plan) ? raw.plan : raw;
  const rawHash = cleanStr(body.scriptHash || body.meta?.scriptHash, 32);
  if (rawHash && scriptHash && rawHash !== scriptHash) {
    return {
      ok: false,
      data: null,
      errors: [`storyboard.plan.v1 scriptHash 不匹配（${rawHash} ≠ ${scriptHash}）`],
      warnings: [],
    };
  }
  if (!Number.isFinite(sentenceCount) || sentenceCount < 1) {
    return { ok: false, data: null, errors: ["校验分镜契约缺少有效的句子总数 sentenceCount"], warnings: [] };
  }
  const detailed = normalizePlanDetailed(body, sentenceCount);
  if (!detailed.ok || !detailed.scenes) {
    return { ok: false, data: null, errors: detailed.errors || ["分镜校验失败"], warnings: detailed.warnings || [] };
  }
  const resolvedHash = scriptHash || rawHash;
  const data = {
    version: PLAN_VERSION,
    ...(detailed.seriesTitle ? { seriesTitle: detailed.seriesTitle } : {}),
    ...(detailed.seriesTagline ? { seriesTagline: detailed.seriesTagline } : {}),
    ...(detailed.bgmMood ? { bgmMood: detailed.bgmMood } : {}),
    meta: {
      source: "external",
      model: cleanStr(raw.model || body.meta?.model || model, 60) || "agent",
      scriptHash: resolvedHash,
      ...(detailed.seriesTitle ? { seriesTitle: detailed.seriesTitle } : {}),
      ...(detailed.seriesTagline ? { seriesTagline: detailed.seriesTagline } : {}),
      ...(detailed.bgmMood ? { bgmMood: detailed.bgmMood } : {}),
      createdAt: cleanStr(body.meta?.createdAt, 40) || new Date().toISOString(),
    },
    scenes: detailed.scenes.map((scene) => ({
      sentences: scene.sentences,
      role: scene.role,
      variant: scene.variant,
      title: scene.title,
      barTitle: scene.barTitle,
      bullets: scene.bullets,
      number: scene.number || "",
      unit: scene.unit || "",
      focal: scene.focal || "title",
      transition: scene.transition || "fade",
      pace: scene.pace || "steady",
      emphasis: scene.emphasis || [],
      media: {
        photoKey: scene.photoKey || "",
        photoQuery: scene.photoQuery || "",
        wikiTitle: scene.wikiTitle || "",
      },
      ...(scene.avatar ? { avatar: scene.avatar } : {}),
    })),
  };
  return { ok: true, data, errors: [], warnings: detailed.warnings || [] };
}

export function normalizeMotionContract(raw, { scriptHash = "", sceneIds = [] } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["motion.plan.v1 必须是 JSON 对象"], warnings: [] };
  }
  const errors = [];
  const warnings = [];
  const rawHash = cleanStr(raw.scriptHash || raw.source?.scriptHash, 32);
  if (rawHash && scriptHash && rawHash !== scriptHash) {
    return {
      ok: false,
      data: null,
      errors: [`motion.plan.v1 scriptHash 不匹配（${rawHash} ≠ ${scriptHash}）`],
      warnings,
    };
  }

  const recipes = {};
  if (Array.isArray(raw.recipes)) {
    raw.recipes.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const recipe = normalizeRecipe({ ...item, id: item.id || `m-${index + 1}`, source: item.source || "ai" });
      recipes[recipe.id] = recipe;
    });
  } else if (raw.recipes && typeof raw.recipes === "object") {
    for (const [key, item] of Object.entries(raw.recipes)) {
      if (!item || typeof item !== "object") continue;
      const recipe = normalizeRecipe({ ...item, id: item.id || key, source: item.source || "ai" });
      recipes[recipe.id] = recipe;
    }
  }

  if (Array.isArray(raw.scenes)) {
    raw.scenes.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const recipe = normalizeRecipe({ ...item, id: item.id || `sc-m-${index + 1}`, source: item.source || "ai" });
      recipes[recipe.id] = recipe;
    });
  }

  const assignments = {};
  const rawAssign = raw.assignments && typeof raw.assignments === "object" ? raw.assignments : {};
  for (const [sceneKey, recipeId] of Object.entries(rawAssign)) {
    const targetId = String(recipeId || "").trim();
    if (!targetId || targetId === "none") {
      assignments[String(sceneKey)] = targetId;
      continue;
    }
    if (!recipes[targetId]) {
      warnings.push(`assignments["${sceneKey}"] 引用了不存在的配方 "${targetId}"，已忽略`);
      continue;
    }
    assignments[String(sceneKey)] = targetId;
  }

  if (!Object.keys(assignments).length && Array.isArray(raw.scenes)) {
    raw.scenes.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const id = String(item.id || `sc-m-${index + 1}`).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
      const sceneKey = sceneIds[index] || String(item.sceneId || index);
      if (recipes[id]) assignments[String(sceneKey)] = id;
    });
  }

  if (!Object.keys(recipes).length) {
    errors.push("motion.plan.v1 缺少有效的 recipes");
    return { ok: false, data: null, errors, warnings };
  }

  const data = {
    version: CONTRACT_SPECS.motion.version,
    scriptHash: scriptHash || rawHash,
    theme: cleanStr(raw.theme, 32) || "Agent 动效编排",
    summary: cleanStr(raw.summary, 200),
    assignments,
    recipes,
    updatedAt: new Date().toISOString(),
  };
  return { ok: true, data, errors: [], warnings };
}

export function motionContractToConfig(contract, sceneIds = []) {
  const norm = normalizeMotionConfig({
    version: 1,
    recipes: contract?.recipes || {},
    assignments: contract?.assignments || {},
    auto: {
      theme: contract?.theme || "Agent 动效编排",
      summary: contract?.summary || "",
      model: "external-contract",
      fallback: false,
      at: Date.now(),
    },
    source: {
      scriptHash: contract?.scriptHash || "",
      sceneIds: Array.isArray(sceneIds) ? sceneIds : [],
      at: Date.now(),
    },
  });
  return norm;
}

export function normalizeMediaReview(raw, { scriptHash = "" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["media.review.v1 必须是 JSON 对象"], warnings: [] };
  }
  const rawHash = cleanStr(raw.scriptHash, 32);
  if (rawHash && scriptHash && rawHash !== scriptHash) {
    return {
      ok: false,
      data: null,
      errors: [`media.review.v1 scriptHash 不匹配（${rawHash} ≠ ${scriptHash}）`],
      warnings: [],
    };
  }
  const ACTIONS = new Set(["keep", "replace", "reject"]);
  const warnings = [];
  const overrides = [];
  for (const item of Array.isArray(raw.overrides) ? raw.overrides : []) {
    if (!item || typeof item !== "object") continue;
    const sceneId = cleanStr(item.sceneId, 32);
    if (!sceneId) continue;
    const action = ACTIONS.has(String(item.action || "")) ? String(item.action) : "keep";
    let localPath = cleanStr(item.localPath, 300).replaceAll("\\", "/");
    if (localPath && (path.isAbsolute(localPath) || localPath.includes(".."))) {
      warnings.push(`${sceneId} 的 localPath 非法，已忽略`);
      localPath = "";
    }
    overrides.push({
      sceneId,
      action,
      ...(item.newQuery ? { newQuery: cleanStr(item.newQuery, 120) } : {}),
      ...(item.photoKey ? { photoKey: cleanStr(item.photoKey, 48) } : {}),
      ...(localPath ? { localPath } : {}),
      ...(item.reason ? { reason: cleanStr(item.reason, 200) } : {}),
    });
  }
  return {
    ok: true,
    data: {
      version: CONTRACT_SPECS.mediaReview.version,
      scriptHash: scriptHash || rawHash,
      overrides,
      updatedAt: new Date().toISOString(),
    },
    errors: [],
    warnings,
  };
}

export function normalizePublishPack(raw, { scriptHash = "" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["publish.pack.v1 必须是 JSON 对象"], warnings: [] };
  }
  const rawHash = cleanStr(raw.scriptHash, 32);
  if (rawHash && scriptHash && rawHash !== scriptHash) {
    return {
      ok: false,
      data: null,
      errors: [`publish.pack.v1 scriptHash 不匹配（${rawHash} ≠ ${scriptHash}）`],
      warnings: [],
    };
  }
  const p = raw.platforms && typeof raw.platforms === "object" ? raw.platforms : raw;
  const tags = (list) => (Array.isArray(list) ? list.map((t) => cleanStr(t, 40)).filter(Boolean).slice(0, 12) : []);
  const xhs = p.xiaohongshu && typeof p.xiaohongshu === "object" ? p.xiaohongshu : {};
  const wx = p.wechat_channels && typeof p.wechat_channels === "object" ? p.wechat_channels : {};
  const dy = p.douyin && typeof p.douyin === "object" ? p.douyin : {};

  return {
    ok: true,
    data: {
      version: CONTRACT_SPECS.publish.version,
      scriptHash: scriptHash || rawHash,
      platforms: {
        xiaohongshu: {
          title: cleanStr(xhs.title, 60),
          body: String(xhs.body || "").trim().slice(0, 1500),
          tags: tags(xhs.tags),
        },
        wechat_channels: {
          title: cleanStr(wx.title, 60),
          shortDesc: String(wx.shortDesc || "").trim().slice(0, 400),
          tags: tags(wx.tags),
        },
        douyin: {
          title: cleanStr(dy.title, 80),
          hashtags: tags(dy.hashtags || dy.tags),
          pinnedComment: cleanStr(dy.pinnedComment, 300),
        },
      },
      updatedAt: new Date().toISOString(),
    },
    errors: [],
    warnings: [],
  };
}

export function normalizeQaAction(raw, { runId = "" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ["qa.action.v1 必须是 JSON 对象"], warnings: [] };
  }
  const STAGES = new Set(["media", "motion", "layout", "storyboard"]);
  const warnings = [];
  const actions = [];
  for (const item of Array.isArray(raw.actions) ? raw.actions : []) {
    if (!item || typeof item !== "object") continue;
    const stage = String(item.stage || "").trim();
    if (!STAGES.has(stage)) {
      warnings.push(`未知修复 stage "${stage}"，已忽略`);
      continue;
    }
    actions.push({
      ...(item.sceneId ? { sceneId: cleanStr(item.sceneId, 32) } : {}),
      stage,
      patch: item.patch && typeof item.patch === "object" ? item.patch : {},
    });
  }
  return {
    ok: true,
    data: {
      version: CONTRACT_SPECS.qaAction.version,
      runId: cleanStr(raw.runId || runId, 64),
      diagnosis: cleanStr(raw.diagnosis, 500),
      actions,
      updatedAt: new Date().toISOString(),
    },
    errors: [],
    warnings,
  };
}

export function validateContract(type, raw, context = {}) {
  const key = resolveContractType(type);
  if (key === "scriptReview") return normalizeScriptReview(raw, context);
  if (key === "plan") return normalizeStoryboardContract(raw, context);
  if (key === "motion") return normalizeMotionContract(raw, context);
  if (key === "mediaReview") return normalizeMediaReview(raw, context);
  if (key === "publish") return normalizePublishPack(raw, context);
  return normalizeQaAction(raw, context);
}

export function readEpisodeContract(episodeDir, type) {
  const key = resolveContractType(type);
  const file = path.join(episodeDir, "contracts", CONTRACT_SPECS[key].filename);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

export function readAllEpisodeContracts(episodeDir) {
  const out = {};
  for (const key of Object.keys(CONTRACT_SPECS)) {
    const data = readEpisodeContract(episodeDir, key);
    if (data) out[key] = data;
  }
  return out;
}

export function writeEpisodeContract(episodeDir, type, raw, context = {}) {
  const key = resolveContractType(type);
  const result = validateContract(key, raw, context);
  if (!result.ok || !result.data) {
    throw new Error(result.errors?.[0] || `契约校验失败：${key}`);
  }
  const file = path.join(episodeDir, "contracts", CONTRACT_SPECS[key].filename);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(result.data, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
  return { key, file, data: result.data, warnings: result.warnings || [] };
}
