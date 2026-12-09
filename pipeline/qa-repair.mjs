import fs from "node:fs";
import path from "node:path";
import {
  CONTRACT_SPECS,
  readEpisodeContract,
  validateContract,
  writeEpisodeContract,
} from "./contracts.mjs";
import { getEpisode, resolveEpisodeReview, updateEpisode } from "./episodes.mjs";
import { normalizeRecipe } from "./motion.mjs";
import { addBlacklistEntry } from "./photo-blacklist.mjs";

const ALLOWED_STAGES = new Set(["media", "motion", "layout", "storyboard"]);

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

function deepMergeObjects(base, patch) {
  const out = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return out;
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object") {
      out[key] = deepMergeObjects(out[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function parseSceneIndex(sceneId) {
  const m = String(sceneId || "").match(/(\d+)$/);
  if (!m) return -1;
  return Math.max(0, Number(m[1]) - 1);
}

/**
 * Build a `qa.action.v1` contract payload from `qaReport.repairHints`.
 */
export function buildQaActionFromReport(qaReport, { runId = "" } = {}) {
  const hints = Array.isArray(qaReport?.repairHints) ? qaReport.repairHints : [];
  const actions = [];
  const diagnosisParts = [];

  for (const hint of hints) {
    if (!hint || typeof hint !== "object") continue;
    const stage = String(hint.stage || "").trim();
    if (!ALLOWED_STAGES.has(stage)) continue;
    const patch = hint.suggestedPatch && typeof hint.suggestedPatch === "object" ? { ...hint.suggestedPatch } : {};
    if (hint.reason) diagnosisParts.push(String(hint.reason).trim());
    actions.push({
      ...(hint.sceneId ? { sceneId: String(hint.sceneId).trim() } : {}),
      stage,
      patch,
    });
  }

  return {
    version: CONTRACT_SPECS.qaAction.version,
    runId: String(runId || qaReport?.runId || "").trim(),
    diagnosis: diagnosisParts.slice(0, 5).join("；") || String(qaReport?.summary || "QA 自动诊断建议"),
    actions,
  };
}

/**
 * Execute a `qa.action.v1` contract against an episode workspace, mutating downstream contracts
 * (`media.review.json`, `motion.json`, `plan.json`, `artifacts/layout-override.json`) so the next
 * queued run heals deterministically while preserving reusable TTS/avatar assets when safe.
 */
export function applyQaActionToEpisode(
  episodeId,
  rawAction,
  { channelId = "", dir = "", autoResolveReview = true, blacklistFile = "" } = {},
) {
  const detail = getEpisode(episodeId, { channelId, dir });
  if (!detail) {
    throw new Error(`剧集不存在：${episodeId}`);
  }

  const { episode, paths: epPaths, sentences } = detail;
  const runId = String(rawAction?.runId || episode.latestRunId || "").trim();
  const validated = validateContract("qaAction", rawAction, { runId });
  if (!validated.ok || !validated.data) {
    throw new Error(validated.errors?.[0] || "qa.action.v1 校验失败");
  }

  writeEpisodeContract(epPaths.root, "qaAction", validated.data, { runId });

  const actions = validated.data.actions || [];
  const touchedContracts = new Set(["qaAction"]);
  const timestamps = { qaAction: Date.now() };
  let layoutOverridePath = "";
  const applied = [];

  const props = readJsonSafe(path.join(epPaths.artifactsDir, "props.json"), null);
  const slides = readJsonSafe(path.join(epPaths.artifactsDir, "slides.json"), null);
  const sceneIds = Array.isArray(props?.scenes)
    ? props.scenes.map((s) => s.id)
    : Array.isArray(slides?.scenes)
      ? slides.scenes.map((s) => s.id)
      : [];

  let currentMediaReview = readEpisodeContract(epPaths.root, "mediaReview") || {
    scriptHash: episode.scriptHash,
    overrides: [],
  };
  let mediaDirty = false;

  let currentMotion = readEpisodeContract(epPaths.root, "motion") || {
    scriptHash: episode.scriptHash,
    theme: "QA 自愈动效",
    summary: validated.data.diagnosis || "",
    recipes: {
      base: normalizeRecipe({ id: "base", name: "默认稳定", enter: "rise", pace: "normal", source: "ai" }),
    },
    assignments: {},
  };
  let motionDirty = false;

  let currentPlan = readEpisodeContract(epPaths.root, "plan");
  let planDirty = false;

  const overrideFile = path.join(epPaths.artifactsDir, "layout-override.json");
  let currentLayoutOverride = readJsonSafe(overrideFile, {});
  if (!currentLayoutOverride || typeof currentLayoutOverride !== "object" || Array.isArray(currentLayoutOverride)) {
    currentLayoutOverride = {};
  }
  let layoutDirty = false;

  for (const act of actions) {
    const stage = act.stage;
    const patch = act.patch && typeof act.patch === "object" ? act.patch : {};
    const sceneId = String(act.sceneId || "").trim();

    if (stage === "media") {
      if (patch.blacklistUrl || patch.blacklistDomain || patch.blacklistTitle) {
        addBlacklistEntry(
          {
            url: patch.blacklistUrl || "",
            domain: patch.blacklistDomain || "",
            title: patch.blacklistTitle || "",
            reason: patch.reason || validated.data.diagnosis || "QA 自愈拉黑",
          },
          blacklistFile,
        );
      }
      if (sceneId) {
        const list = Array.isArray(currentMediaReview.overrides) ? [...currentMediaReview.overrides] : [];
        const nextEntry = {
          sceneId,
          action: ["keep", "replace", "reject"].includes(patch.action) ? patch.action : "replace",
          ...(patch.newQuery ? { newQuery: String(patch.newQuery) } : {}),
          ...(patch.photoKey ? { photoKey: String(patch.photoKey) } : {}),
          ...(patch.localPath ? { localPath: String(patch.localPath) } : {}),
          ...(patch.reason ? { reason: String(patch.reason) } : {}),
        };
        const idx = list.findIndex((o) => o.sceneId === sceneId);
        if (idx >= 0) list[idx] = nextEntry;
        else list.push(nextEntry);
        currentMediaReview = { ...currentMediaReview, scriptHash: episode.scriptHash, overrides: list };
        mediaDirty = true;
      }
      applied.push({ stage, sceneId, ok: true });
    } else if (stage === "motion") {
      const targetKey = sceneId || sceneIds[0] || "sc01";
      const safeKey = targetKey.replace(/[^A-Za-z0-9_-]/g, "") || "sc01";
      const recipeId = `qa-${safeKey}`;
      const existingRecipe = currentMotion.recipes?.[recipeId] || {};
      const recipe = normalizeRecipe({
        ...existingRecipe,
        id: recipeId,
        name: String(patch.name || `QA修复-${safeKey}`).slice(0, 20),
        enter: patch.enter === "none" ? "fade" : patch.enter || existingRecipe.enter || "fade",
        ...(patch.exit ? { exit: patch.exit } : {}),
        ...(patch.photo ? { photo: patch.photo } : {}),
        ...(patch.title ? { title: patch.title } : {}),
        ...(patch.body ? { body: patch.body } : {}),
        ...(patch.accent ? { accent: patch.accent } : {}),
        ...(patch.pace ? { pace: patch.pace } : {}),
        ...(patch.intensity !== undefined ? { intensity: patch.intensity } : {}),
        source: "ai",
      });
      currentMotion = {
        ...currentMotion,
        scriptHash: episode.scriptHash,
        recipes: { ...(currentMotion.recipes || {}), [recipeId]: recipe },
        assignments: { ...(currentMotion.assignments || {}), [targetKey]: recipeId },
      };
      motionDirty = true;
      applied.push({ stage, sceneId: targetKey, recipeId, ok: true });
    } else if (stage === "layout") {
      const layoutPatch = {
        ...(patch.avoid !== undefined ? { avoid: Boolean(patch.avoid) } : {}),
        ...(patch.mode ? { mode: patch.mode } : {}),
        ...(patch.safeZone ? { safeZone: String(patch.safeZone) } : {}),
        ...(patch.gap !== undefined ? { gap: Number(patch.gap) || 0 } : {}),
        ...(patch.subtitle && typeof patch.subtitle === "object" ? { subtitle: patch.subtitle } : {}),
        ...(patch.avatar && typeof patch.avatar === "object" ? { avatar: patch.avatar } : {}),
      };
      currentLayoutOverride = deepMergeObjects(currentLayoutOverride, layoutPatch);
      layoutDirty = true;

      if (patch.avatarPreset && sceneId && currentPlan && Array.isArray(currentPlan.scenes)) {
        const idx = parseSceneIndex(sceneId);
        if (idx >= 0 && currentPlan.scenes[idx]) {
          currentPlan.scenes[idx] = {
            ...currentPlan.scenes[idx],
            avatar: { ...(currentPlan.scenes[idx].avatar || {}), preset: patch.avatarPreset },
          };
          planDirty = true;
        }
      }
      applied.push({ stage, sceneId, ok: true });
    } else if (stage === "storyboard") {
      if (currentPlan && Array.isArray(currentPlan.scenes) && currentPlan.scenes.length) {
        const idx = Number.isInteger(patch.sceneIndex)
          ? patch.sceneIndex
          : sceneId
            ? parseSceneIndex(sceneId)
            : 0;
        const target = currentPlan.scenes[idx];
        if (target) {
          const updated = { ...target };
          if (patch.role) updated.role = patch.role;
          if (patch.variant) updated.variant = patch.variant;
          if (patch.title !== undefined) updated.title = patch.title;
          if (patch.barTitle !== undefined) updated.barTitle = patch.barTitle;
          if (patch.pace) updated.pace = patch.pace;
          if (patch.transition) updated.transition = patch.transition;
          if (patch.focal) updated.focal = patch.focal;
          if (patch.avatar && typeof patch.avatar === "object") {
            updated.avatar = { ...(updated.avatar || {}), ...patch.avatar };
          }
          if (patch.newQuery || patch.photoKey) {
            updated.media = {
              ...(updated.media || {}),
              ...(patch.newQuery ? { photoQuery: String(patch.newQuery) } : {}),
              ...(patch.photoKey ? { photoKey: String(patch.photoKey) } : {}),
            };
          }
          currentPlan.scenes[idx] = updated;
          planDirty = true;
        }
      }
      applied.push({ stage, sceneId, ok: true });
    }
  }

  if (mediaDirty) {
    writeEpisodeContract(epPaths.root, "mediaReview", currentMediaReview, { scriptHash: episode.scriptHash });
    touchedContracts.add("mediaReview");
    timestamps.mediaReview = Date.now();
  }
  if (motionDirty) {
    writeEpisodeContract(epPaths.root, "motion", currentMotion, {
      scriptHash: episode.scriptHash,
      sceneIds: sceneIds.length ? sceneIds : Object.keys(currentMotion.assignments || {}),
    });
    touchedContracts.add("motion");
    timestamps.motion = Date.now();
  }
  if (planDirty && currentPlan) {
    writeEpisodeContract(epPaths.root, "plan", currentPlan, {
      scriptHash: episode.scriptHash,
      sentenceCount: sentences.length,
    });
    touchedContracts.add("plan");
    timestamps.plan = Date.now();
  }
  if (layoutDirty) {
    currentLayoutOverride.updatedAt = new Date().toISOString();
    writeJsonAtomic(overrideFile, currentLayoutOverride);
    layoutOverridePath = overrideFile;
  }

  const updatedEpisode = updateEpisode(
    episode.id,
    { status: "planned", error: "", contractTimestamps: timestamps },
    { channelId: episode.channelId, dir },
  );

  let reviewResolved = false;
  if (autoResolveReview && detail.review?.decision === "reject" && !detail.review.resolved) {
    resolveEpisodeReview(episode.id, {
      channelId: episode.channelId,
      dir,
      note: "已执行 qa.action.v1 自愈修补，待重新渲染验证",
      runId,
    });
    reviewResolved = true;
  }

  return {
    ok: true,
    episodeId: episode.id,
    channelId: episode.channelId,
    appliedCount: applied.length,
    applied,
    touchedContracts: [...touchedContracts],
    ...(layoutOverridePath ? { layoutOverridePath } : {}),
    reviewResolved,
    episode: updatedEpisode,
    rerunHint: {
      forceStoryboard: touchedContracts.has("plan"),
      reuseVoice: true,
      reuseDigitalHuman: true,
      resume: true,
    },
  };
}
