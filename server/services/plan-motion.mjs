import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { readVideoSpec, resolveVideoSpec } from "../../pipeline/config.mjs";
import { getEpisode } from "../../pipeline/episodes.mjs";
import { PHOTO_EXTS, alignEmphasisCues, normalizeMultilineTitle } from "../../pipeline/props-shared.mjs";
import { resolvePropsStyle } from "../../pipeline/style-packs.mjs";
import {
  ASPECT_RATIO_IDS,
  AVATAR_DIR,
  LAYOUT_CONFIG,
  MASTHEAD_MODES,
  MATERIAL_FILE,
  MOTION_IDS,
  OUTPUT_DIR,
  PHOTO_DIR,
  PHOTO_ORIENTATION_IDS,
  PHOTO_OVERRIDE_FILE,
  PIPELINE_ROOT,
  PLAN_FILE,
  PREVIEW_DIR,
  PROPS_FILE,
  REMOTION_CLI,
  REMOTION_DIR,
  RESET_MARKER_FILE,
  RUNS_DIR,
  SCENE_LAYOUT_FILE,
  SCRIPT_FILE,
  SERIES_FILE,
  SLIDES_FILE,
  STYLE_IDS,
  UI_CONFIG,
  aiLib,
  broadcast,
  currentScriptHash,
  fileOk,
  hydrateGlobalFromLatestRun,
  isInsideDir,
  loadScript,
  loadSeries,
  motionLib,
  normalizeLayoutConfig,
  normalizeScriptText,
  planLib,
  promptLib,
  readJson,
  scriptSentences,
  state,
  syncAutoSeriesFromGeneratedMeta,
  writeJson,
} from "../context.mjs";
import {
  listMaterials,
  materialsHash,
  normalizeSceneLayout,
  readLayoutTemplates,
  readSceneLayouts,
  sceneLayoutKey,
} from "./media.mjs";

export function storyboardStatus() {
  const props = readJson(PROPS_FILE, null);
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const slidesPayload = readJson(SLIDES_FILE, null);
  const slides = Array.isArray(slidesPayload?.slides) ? slidesPayload.slides : [];
  const slidesHash = String(slidesPayload?.meta?.scriptHash || "");
  const scriptText = normalizeScriptText(loadScript());
  const hash = currentScriptHash();
  if (!scenes.length) {
    return {
      stale: true,
      empty: true,
      reason: "no-storyboard",
      currentHash: hash,
      propsHash: null,
      sceneIds: [],
      sceneIdsChanged: false,
      planStale: false,
      materialsStale: false,
      propsMaterialsHash: null,
      materialsHash: materialsHash(),
    };
  }
  const metaHash = String(props?.meta?.scriptHash || "");
  const propsMaterialsHash = String(props?.meta?.materialsHash || "");
  const materialsNow = materialsHash();
  const hasMaterialState = Boolean(materialsNow || propsMaterialsHash);
  const materialsStale = hasMaterialState && propsMaterialsHash !== materialsNow;
  const sceneIds = scenes.map((scene) => String(scene.id || ""));
  const sceneCorpus = normalizeScriptText(
    scenes
      .map((scene) => {
        const cues = Array.isArray(scene?.cues) ? scene.cues : [];
        return cues.length ? cues.map((cue) => cue?.text || "").join("") : String(scene?.speech || "");
      })
      .join(""),
  );
  const slideCorpus = normalizeScriptText(slides.map((slide) => slide?.speech || "").join(""));
  const slidesMismatch =
    Boolean(slides.length) &&
    ((Boolean(slidesHash) && Boolean(metaHash) && slidesHash !== metaHash) ||
      (Boolean(sceneCorpus) && Boolean(slideCorpus) && sceneCorpus !== slideCorpus));
  let stale = false;
  if (metaHash) {
    stale = metaHash !== hash;
  } else {
    const corpus = normalizeScriptText(
      scenes
        .map((scene) =>
          [scene.title, scene.barTitle, scene.speech, ...(scene.lines || []), ...(scene.bullets || [])].join(""),
        )
        .join(""),
    );
    const len = scriptText.length;
    const windows = [0.08, 0.5, 0.9]
      .map((ratio) => {
        const start = Math.max(0, Math.floor(len * ratio) - 10);
        return scriptText.slice(start, start + 20);
      })
      .filter((sample) => sample.length >= 8);
    const hits = windows.filter((sample) => corpus.includes(sample)).length;
    stale = windows.length ? hits < 2 : true;
  }
  if (materialsStale) stale = true;
  if (slidesMismatch) stale = true;
  const config = motionLib.readMotion();
  const source = config.source || null;
  const sceneIdsChanged = Boolean(source?.sceneIds?.length) && source.sceneIds.join("|") !== sceneIds.join("|");
  const hasAssignments = Object.keys(config.assignments || {}).length > 0;
  const planStale = source
    ? Boolean(sceneIdsChanged || (metaHash ? source.scriptHash !== metaHash : stale))
    : Boolean(metaHash && hasAssignments);
  return {
    stale,
    empty: false,
    planner: String(slidesPayload?.meta?.planner || props?.meta?.planner || "heuristic"),
    aiFallbackReason: String(slidesPayload?.meta?.aiFallbackReason || props?.meta?.aiFallbackReason || ""),
    reason: slidesMismatch
      ? "storyboard-mismatch"
      : materialsStale && metaHash === hash
        ? "materials-changed"
        : stale
          ? "script-changed"
          : "ok",
    currentHash: hash,
    propsHash: metaHash || null,
    slidesHash: slidesHash || null,
    sceneIds,
    sceneIdsChanged,
    planStale,
    materialsStale,
    propsMaterialsHash: propsMaterialsHash || null,
    materialsHash: materialsNow,
  };
}

export function requireFreshStoryboard({ allowPlanStale = false } = {}) {
  const status = storyboardStatus();
  if (status.stale) {
    throw new Error(status.empty ? "还没有分镜，先运行一次生成流程" : "文案已更新，请先重新生成分镜");
  }
  if (status.planStale && !allowPlanStale) {
    throw new Error("分镜已更新，请先重新自动编排");
  }
  return status;
}

export function prepState() {
  if (!state.storyboardPrep) {
    const status = storyboardStatus();
    return {
      state: "idle",
      stage: "",
      startedAt: null,
      finishedAt: null,
      error: "",
      motionError: "",
      logs: [],
      pending: false,
      storyboard: status,
    };
  }
  return {
    ...state.storyboardPrep,
    logs: state.storyboardPrep.logs.slice(-80),
    storyboard: storyboardStatus(),
  };
}

export function setPrep(patch) {
  if (!state.storyboardPrep) return;
  Object.assign(state.storyboardPrep, patch);
  broadcast("prep", prepState());
}

export function addPrepLog(line) {
  if (!state.storyboardPrep) return;
  const clean = String(line || "").trim();
  if (!clean) return;
  state.storyboardPrep.logs.push({ t: Date.now(), line: clean });
  if (state.storyboardPrep.logs.length > 400) {
    state.storyboardPrep.logs.splice(0, state.storyboardPrep.logs.length - 400);
  }
  broadcast("prep", prepState());
}

export function runPrepCommand(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: PIPELINE_ROOT,
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      windowsHide: true,
    });
    let errorTail = "";
    const pipe = (stream, isError = false) => {
      let buffer = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n|\r/);
        buffer = lines.pop() || "";
        for (const line of lines) {
          addPrepLog(line);
          if (isError && line.trim()) errorTail = line.trim();
        }
      });
      stream.on("end", () => {
        if (buffer) {
          addPrepLog(buffer);
          if (isError && buffer.trim()) errorTail = buffer.trim();
        }
      });
    };
    pipe(child.stdout);
    pipe(child.stderr, true);
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(errorTail || `子进程退出码 ${code}`));
    });
  });
}

export async function runStoryboardPrepWork(autoMotion) {
  try {
    addPrepLog("开始读取文案并生成分镜…");
    const series = loadSeries();
    const prepArgs = ["pipeline/01_storyboard.mjs", "--script", SCRIPT_FILE];
    if (!series.autoTitle && series.title) prepArgs.push("--series-title", series.title);
    if (!series.autoTagline && series.tagline) prepArgs.push("--series-tagline", series.tagline);
    await runPrepCommand(prepArgs);
    setPrep({ stage: "预生成画面" });
    addPrepLog("分镜已生成，正在准备画面与素材映射…");
    await runPrepCommand(["pipeline/01b_preview_props.mjs"]);
    const status = storyboardStatus();
    if (status.stale) throw new Error("分镜生成后文案仍不一致，请重试");
    syncAutoSeriesFromGeneratedMeta(status.currentHash || currentScriptHash());
    if (autoMotion) {
      setPrep({ stage: "编排动效" });
      addPrepLog("分镜已就绪，开始自动编排动效…");
      try {
        const motion = await autoMotionAction({ prompt: "" });
        addPrepLog(`动效编排完成：${motion.theme || "已分配"}${motion.fallback ? "（本地兜底）" : ""}`);
      } catch (err) {
        const message = err?.message || "自动编排失败";
        addPrepLog(`动效编排失败：${message}；分镜仍可使用，可手动重排。`);
        setPrep({ motionError: message });
      }
    }
    setPrep({ state: "done", stage: "完成", finishedAt: Date.now(), error: "" });
  } finally {
    const pending = Boolean(state.storyboardPrep?.pending);
    if (pending) {
      state.storyboardPrep.pending = false;
      setTimeout(() => {
        runStoryboardPrep({ force: false, autoMotion }).catch((err) => {
          setPrep({ state: "error", stage: "失败", error: err?.message || String(err) });
        });
      }, 400);
    }
  }
}

export async function runStoryboardPrep({ force = false, autoMotion = true, reason = "" } = {}) {
  if (state.activeJob?.running) throw new Error("视频正在生成，暂时不能更新分镜");
  if (state.storyboardPrep?.state === "running") {
    state.storyboardPrep.pending = true;
    setPrep({ pending: true });
    return { ...prepState(), started: false, pending: true };
  }
  const status = storyboardStatus();
  if (!force && !status.stale) {
    return { ...prepState(), skipped: true, started: false };
  }
  state.storyboardPrep = {
    state: "running",
    stage: "生成分镜",
    startedAt: Date.now(),
    finishedAt: null,
    error: "",
    motionError: "",
    autoMotion: Boolean(autoMotion),
    reason: String(reason || ""),
    scriptHash: currentScriptHash(),
    logs: [],
    pending: false,
  };
  broadcast("prep", prepState());
  runStoryboardPrepWork(autoMotion).catch((err) => {
    setPrep({
      state: "error",
      stage: "失败",
      finishedAt: Date.now(),
      error: err?.message || String(err),
    });
  });
  return { ...prepState(), started: true };
}

function collectEpisodePhotoKeys({
  planData,
  slidesData,
  propsData,
  overrideData,
  materialKeys,
  currentHash,
}) {
  const keys = new Set();
  const addKey = (raw) => {
    const key = String(raw || "").trim();
    if (!key || key === "topic" || materialKeys.has(key)) return;
    if (!/^[A-Za-z0-9._-]+$/.test(key)) return;
    keys.add(key);
  };

  if (Array.isArray(planData?.scenes)) {
    for (const scene of planData.scenes) {
      addKey(scene?.media?.photoKey);
      addKey(scene?.photoKey);
    }
  }
  for (const payload of [slidesData, propsData]) {
    if (!Array.isArray(payload?.scenes)) continue;
    for (const scene of payload.scenes) {
      if (scene?.photoSource === "material" || scene?.materialName) continue;
      addKey(scene?.photoKey);
      addKey(scene?.networkPhotoKey);
    }
  }
  if (overrideData?.scriptHash === currentHash && overrideData?.scenes && typeof overrideData.scenes === "object") {
    for (const override of Object.values(overrideData.scenes)) {
      if (override?.source === "network") {
        addKey(override?.network?.photoKey);
      }
    }
  }
  return [...keys];
}

export async function resetStoryboardArtifacts(options = {}, overrides = null) {
  const keepExternalPlan = Boolean(options.keepExternalPlan);
  const clearPhotoCache = options.clearPhotoCache !== false;
  const clearMatchingRuns = options.clearMatchingRuns === true;
  const regenerate = options.regenerate !== false;

  if (!overrides) {
    if (state.activeJob?.running) throw new Error("视频正在生成，暂时不能清空产物");
    if (state.storyboardPrep?.state === "running") throw new Error("分镜正在生成，请稍候再试");
  }

  const pathsCfg = {
    outputDir: overrides?.outputDir || OUTPUT_DIR,
    runsDir: overrides?.runsDir || RUNS_DIR,
    previewDir: overrides?.previewDir || PREVIEW_DIR,
    photoDir: overrides?.photoDir || PHOTO_DIR,
    remotionPhotoDir: overrides?.remotionPhotoDir || path.join(REMOTION_DIR, "public", "photos"),
    materialFile: overrides?.materialFile || MATERIAL_FILE,
    slidesFile: overrides?.slidesFile || SLIDES_FILE,
    propsFile: overrides?.propsFile || PROPS_FILE,
    planFile: overrides?.planFile || PLAN_FILE,
    photoOverrideFile: overrides?.photoOverrideFile || PHOTO_OVERRIDE_FILE,
    sceneLayoutFile: overrides?.sceneLayoutFile || SCENE_LAYOUT_FILE,
    seriesFile: overrides?.seriesFile || SERIES_FILE,
    resetMarkerFile: overrides?.resetMarkerFile || RESET_MARKER_FILE,
    currentHash: typeof overrides?.currentHash === "string" ? overrides.currentHash : currentScriptHash(),
    writeMotion: overrides?.writeMotion || ((cfg) => motionLib.writeMotion(cfg)),
    onResetAt:
      overrides?.onResetAt ||
      ((now) => {
        state.resetAt = now;
        state.storyboardPrep = null;
      }),
    onRunRemoved:
      overrides?.onRunRemoved ||
      ((id) => {
        if (state.currentJob?.id === id) state.currentJob = null;
      }),
    runPrep: overrides?.runPrep || ((opts) => runStoryboardPrep(opts)),
  };

  const materialManifest = readJson(pathsCfg.materialFile, null);
  const materialKeys = new Set(
    (Array.isArray(materialManifest?.items) ? materialManifest.items : [])
      .map((item) => String(item?.key || "").trim())
      .filter(Boolean),
  );
  const planData = readJson(pathsCfg.planFile, null);
  const slidesData = readJson(pathsCfg.slidesFile, null);
  const propsData = readJson(pathsCfg.propsFile, null);
  const overrideData = readJson(pathsCfg.photoOverrideFile, null);

  const photoKeys = collectEpisodePhotoKeys({
    planData,
    slidesData,
    propsData,
    overrideData,
    materialKeys,
    currentHash: pathsCfg.currentHash,
  });

  const hasExternalPlan = Boolean(
    planData?.meta?.source === "external" && Array.isArray(planData?.scenes) && planData.scenes.length,
  );
  const keptExternalPlan = Boolean(keepExternalPlan && hasExternalPlan);

  const removedFiles = [];
  const removeIfExists = (target, baseDir, label) => {
    if (!isInsideDir(target, baseDir) || !fs.existsSync(target)) return false;
    fs.rmSync(target, { force: true });
    if (label) removedFiles.push(label);
    return true;
  };

  const outputArtifacts = [
    "slides.json",
    "props.json",
    "plan.ai.json",
    ".motion-preview-props.json",
    ".scene-still-props.json",
    "voice.wav",
    "timeline.json",
    "avatar.mp4",
    "digital-human.json",
    "slides.mp4",
    "subtitles.ass",
    "subtitles.srt",
    "final.mp4",
    "qa-report.json",
    "qa-contact-sheet.jpg",
  ];
  for (const name of outputArtifacts) {
    removeIfExists(path.join(pathsCfg.outputDir, name), pathsCfg.outputDir, `output/${name}`);
  }
  removeIfExists(pathsCfg.slidesFile, pathsCfg.outputDir, null);
  removeIfExists(pathsCfg.propsFile, pathsCfg.outputDir, null);
  if (!keptExternalPlan) {
    const planBase = path.basename(pathsCfg.planFile);
    if (isInsideDir(pathsCfg.planFile, pathsCfg.outputDir) && fs.existsSync(pathsCfg.planFile)) {
      fs.rmSync(pathsCfg.planFile, { force: true });
      removedFiles.push(`output/${planBase}`);
    }
  }

  try {
    if (fs.existsSync(pathsCfg.previewDir)) {
      for (const entry of fs.readdirSync(pathsCfg.previewDir)) {
        const target = path.join(pathsCfg.previewDir, entry);
        if (isInsideDir(target, pathsCfg.previewDir)) {
          fs.rmSync(target, { recursive: true, force: true });
        }
      }
    }
  } catch {}

  if (fs.existsSync(pathsCfg.photoOverrideFile)) {
    fs.rmSync(pathsCfg.photoOverrideFile, { force: true });
    removedFiles.push("pipeline/photo-overrides.json");
  }
  if (fs.existsSync(pathsCfg.sceneLayoutFile)) {
    fs.rmSync(pathsCfg.sceneLayoutFile, { force: true });
    removedFiles.push("pipeline/scene-layouts.json");
  }

  pathsCfg.writeMotion({
    version: 1,
    recipes: {},
    assignments: {},
    locks: {},
    auto: null,
    source: null,
  });

  if (!keptExternalPlan) {
    const savedSeries = readJson(pathsCfg.seriesFile, null);
    if (savedSeries && typeof savedSeries === "object") {
      const title = String(savedSeries.title || "");
      const tagline = String(savedSeries.tagline || "");
      const fallbackAuto = savedSeries.auto === true;
      const autoTitle =
        savedSeries.autoTitle !== undefined ? Boolean(savedSeries.autoTitle) : title ? fallbackAuto : true;
      const autoTagline =
        savedSeries.autoTagline !== undefined ? Boolean(savedSeries.autoTagline) : tagline ? fallbackAuto : true;
      if (autoTitle || autoTagline) {
        writeJson(pathsCfg.seriesFile, {
          title: autoTitle ? "" : title,
          tagline: autoTagline ? "" : tagline,
          scriptHash: String(savedSeries.scriptHash || pathsCfg.currentHash || "").trim(),
          autoTitle,
          autoTagline,
          auto: autoTitle && autoTagline,
        });
      }
    }
  }

  let removedPhotos = 0;
  if (clearPhotoCache && photoKeys.length) {
    for (const key of photoKeys) {
      for (const ext of PHOTO_EXTS) {
        const cacheTarget = path.join(pathsCfg.photoDir, `${key}${ext}`);
        if (isInsideDir(cacheTarget, pathsCfg.photoDir) && fs.existsSync(cacheTarget)) {
          fs.rmSync(cacheTarget, { force: true });
          removedPhotos += 1;
        }
        const remotionTarget = path.join(pathsCfg.remotionPhotoDir, `${key}${ext}`);
        if (isInsideDir(remotionTarget, pathsCfg.remotionPhotoDir) && fs.existsSync(remotionTarget)) {
          fs.rmSync(remotionTarget, { force: true });
        }
      }
    }
    const photoManifestFile = path.join(pathsCfg.photoDir, "manifest.json");
    const photoManifest = readJson(photoManifestFile, null);
    if (photoManifest && typeof photoManifest === "object" && !Array.isArray(photoManifest)) {
      let changed = false;
      for (const key of photoKeys) {
        if (Object.prototype.hasOwnProperty.call(photoManifest, key)) {
          delete photoManifest[key];
          changed = true;
        }
      }
      if (changed) writeJson(photoManifestFile, photoManifest);
    }
  }

  const removedRuns = [];
  if (clearMatchingRuns && pathsCfg.currentHash && fs.existsSync(pathsCfg.runsDir)) {
    try {
      for (const id of fs.readdirSync(pathsCfg.runsDir)) {
        const runDir = path.join(pathsCfg.runsDir, id);
        if (!isInsideDir(runDir, pathsCfg.runsDir)) continue;
        let stat;
        try {
          stat = fs.statSync(runDir);
        } catch {
          continue;
        }
        if (!stat.isDirectory()) continue;
        const jobHash = String(readJson(path.join(runDir, "job.json"), null)?.scriptHash || "");
        const propsHash = String(readJson(path.join(runDir, "props.json"), null)?.meta?.scriptHash || "");
        const slidesHash = String(readJson(path.join(runDir, "slides.json"), null)?.meta?.scriptHash || "");
        if ([jobHash, propsHash, slidesHash].includes(pathsCfg.currentHash)) {
          fs.rmSync(runDir, { recursive: true, force: true });
          removedRuns.push(id);
          pathsCfg.onRunRemoved(id);
        }
      }
    } catch {}
  }

  const now = Date.now();
  writeJson(pathsCfg.resetMarkerFile, {
    at: now,
    scriptHash: pathsCfg.currentHash,
    keptExternalPlan,
  });
  pathsCfg.onResetAt(now);

  let prep = null;
  if (regenerate) {
    prep = await pathsCfg.runPrep({
      force: true,
      autoMotion: true,
      reason: keptExternalPlan ? "保留外部方案重置" : "清空重置",
    });
  } else if (!overrides) {
    broadcast("prep", prepState());
  }

  return {
    ok: true,
    keptExternalPlan,
    clearedPhotoCache: Boolean(clearPhotoCache),
    clearedMatchingRuns: Boolean(clearMatchingRuns),
    removedFiles,
    removedPhotos,
    removedRuns,
    regenerated: Boolean(regenerate),
    prep,
    storyboard: overrides ? null : storyboardStatus(),
    plan: overrides ? null : storedPlan(),
    motion: overrides ? null : motionState(),
  };
}

export function currentSentences() {
  const slides = readJson(SLIDES_FILE, null);
  const list = Array.isArray(slides?.slides)
    ? slides.slides.map((slide) => String(slide?.speech || slide?.title || "")).filter((text) => text.trim())
    : [];
  if (list.length) return list;
  const props = readJson(PROPS_FILE, null);
  return (Array.isArray(props?.scenes) ? props.scenes : []).flatMap((scene) =>
    Array.isArray(scene?.lines) ? scene.lines : [],
  ).filter((text) => String(text || "").trim());
}

export function planInputBundle() {
  const sentences = currentSentences();
  const slides = readJson(SLIDES_FILE, null);
  const ui = readJson(UI_CONFIG, {});
  const rules = promptLib.readPromptRules();
  let script = "";
  try {
    script = fs.readFileSync(SCRIPT_FILE, "utf8");
  } catch {
    script = sentences.join("\n");
  }
  const spec = readVideoSpec();
  const input = planLib.buildDirectorInput(sentences, {
    brief: slides?.meta?.seriesTagline || slides?.meta?.seriesTitle || "",
    script,
    stylePack: {
      id: ui.styleId || "amber",
      motion: ui.motion || "standard",
      aspectRatio: spec.aspectRatio,
      photoOrientation: spec.photoOrientation,
    },
  });
  return {
    version: planLib.INPUT_VERSION,
    sentences,
    input,
    rules,
    prompt: planLib.directorPrompt(input, { rules }),
    schema: planLib.schemaSample(),
    roles: planLib.catalog(),
    transitions: planLib.TRANSITIONS,
    focals: planLib.FOCALS,
  };
}

export function storedPlan() {
  const raw = readJson(PLAN_FILE, null);
  if (!raw || !Array.isArray(raw.scenes)) return { exists: false, plan: null };
  return {
    exists: true,
    external: raw?.meta?.source === "external",
    plan: raw,
    count: raw.scenes.length,
    meta: raw.meta || {},
    stale: Boolean(currentScriptHash() && raw?.meta?.scriptHash && raw.meta.scriptHash !== currentScriptHash()),
  };
}

export function summarizePlan(scenes) {
  return scenes.map((scene, index) => ({
    index,
    role: scene.role,
    variant: scene.variant,
    layout: scene.layout,
    title: scene.title,
    sentences: scene.sentences,
    transition: scene.transition,
  }));
}

export async function importPlan(raw, apply = true) {
  const sentences = currentSentences();
  if (!sentences.length) throw new Error("还没有分镜或文案，先保存文案并生成一次分镜");
  const plan = raw?.plan && typeof raw.plan === "object" ? raw.plan : raw;
  const detailed = planLib.normalizePlanDetailed(plan, sentences.length);
  if (!detailed.ok || !detailed.scenes) {
    const bounds = planLib.sceneCountBounds(sentences.length);
    const reason = detailed.errors?.[0] || `需要 ${bounds.min}-${bounds.max} 幕，sentences 从 1 开始连续覆盖全部 ${sentences.length} 句，且每幕有 title。`;
    throw new Error(`方案结构不合格：${reason}`);
  }
  const normalized = detailed.scenes;
  const scriptHash = currentScriptHash();
  const stored = {
    version: planLib.PLAN_VERSION,
    ...(detailed.seriesTitle ? { seriesTitle: detailed.seriesTitle } : {}),
    ...(detailed.seriesTagline ? { seriesTagline: detailed.seriesTagline } : {}),
    meta: {
      source: "external",
      model: String(raw?.model || plan?.model || "external").slice(0, 60),
      scriptHash,
      ...(detailed.seriesTitle ? { seriesTitle: detailed.seriesTitle } : {}),
      ...(detailed.seriesTagline ? { seriesTagline: detailed.seriesTagline } : {}),
      createdAt: new Date().toISOString(),
    },
    scenes: normalized,
  };
  writeJson(PLAN_FILE, stored);
  let prep = null;
  if (apply) {
    prep = await runStoryboardPrep({ force: true, autoMotion: false, reason: "外部导演方案" });
  }
  return {
    ok: true,
    count: normalized.length,
    scenes: summarizePlan(normalized),
    warnings: detailed.warnings || [],
    stored: "output/plan.json",
    applied: Boolean(apply),
    prep,
  };
}

function buildSceneList(props, config, { overrides = {}, sceneLayouts = { layouts: {} } } = {}) {
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  return scenes.map((scene, index) => {
    const recipe = motionLib.resolveMotionForScene(config, index, scene?.id);
    const override = overrides[scene.id] || null;
    const savedLayout = sceneLayouts.layouts[sceneLayoutKey(scene)];
    return {
      index,
      id: scene.id,
      title: scene.title || "",
      barTitle: scene.barTitle || "",
      bullets: Array.isArray(scene.bullets) ? scene.bullets : [],
      layout: scene.layout || "band",
      role: scene.role || "",
      variant: scene.variant || "",
      focal: scene.focal || "title",
      transition: scene.transition || "fade",
      pace: scene.pace || "steady",
      number: scene.number || "",
      unit: scene.unit || "",
      lines: Array.isArray(scene.lines) ? scene.lines : [],
      speech: scene.speech || "",
      emphasis: Array.isArray(scene.emphasis) ? scene.emphasis : [],
      emphasisCues: Array.isArray(scene.emphasisCues) ? scene.emphasisCues : [],
      kicker: scene.kicker || `${String(index + 1).padStart(2, "0")}`,
      chapter: scene.chapter || "",
      materialName: scene.materialName || "",
      photoKey: scene.photoKey || "",
      photo: scene.photo || null,
      photoSource: scene.photoSource || (scene.materialName ? "material" : "network"),
      networkPhotoKey: scene.networkPhotoKey || "",
      networkPhotoQuery: scene.networkPhotoQuery || "",
      networkWikiTitle: scene.networkWikiTitle || "",
      canRestoreNetwork: Boolean(scene.networkPhotoKey) && Boolean(scene.materialName || scene.photoSource === "material"),
      canRestoreMaterial: override?.source === "network" && Boolean(override.previous?.materialName),
      durationInFrames: Number(scene.durationInFrames) || 0,
      layoutStyle: scene.layoutStyle || (savedLayout ? normalizeSceneLayout(savedLayout) : null),
      motion: recipe ? { id: recipe.id, name: recipe.name } : null,
      locked: Boolean(config.locks?.[String(index)]),
    };
  });
}

export function sceneList() {
  const props = readJson(PROPS_FILE, null);
  const config = motionLib.readMotion();
  const savedOverrides = readJson(PHOTO_OVERRIDE_FILE, null);
  const overrides =
    savedOverrides?.scriptHash && savedOverrides.scriptHash === props?.meta?.scriptHash && savedOverrides.scenes && typeof savedOverrides.scenes === "object"
      ? savedOverrides.scenes
      : {};
  const sceneLayouts = readSceneLayouts(props?.meta?.scriptHash || "");
  return buildSceneList(props, config, { overrides, sceneLayouts });
}

function episodeStoryboardStatus(detail, props, slidesPayload) {
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const hash = String(detail?.episode?.scriptHash || "");
  const metaHash = String(props?.meta?.scriptHash || "");
  const slidesHash = String(slidesPayload?.meta?.scriptHash || "");
  const sceneIds = scenes.map((scene) => String(scene.id || ""));
  const empty = scenes.length === 0;
  const stale = empty || (Boolean(metaHash) && Boolean(hash) && metaHash !== hash);
  return {
    stale,
    empty,
    planner: String(slidesPayload?.meta?.planner || props?.meta?.planner || "heuristic"),
    aiFallbackReason: String(slidesPayload?.meta?.aiFallbackReason || props?.meta?.aiFallbackReason || ""),
    reason: empty ? "no-storyboard" : stale ? "script-changed" : "ok",
    currentHash: hash,
    propsHash: metaHash || null,
    slidesHash: slidesHash || null,
    sceneIds,
    sceneIdsChanged: false,
    planStale: false,
    materialsStale: false,
    propsMaterialsHash: props?.meta?.materialsHash || null,
    materialsHash: materialsHash(),
  };
}

export function episodeMotionState(episodeId, channelId = "") {
  const detail = getEpisode(episodeId, { channelId });
  if (!detail) return null;
  const props = readJson(path.join(detail.paths.artifactsDir, "props.json"), null);
  const slidesPayload = readJson(path.join(detail.paths.artifactsDir, "slides.json"), null);
  const config = motionLib.readMotion({ episodeDir: detail.paths.root, scriptHash: detail.episode.scriptHash });
  const status = episodeStoryboardStatus(detail, props, slidesPayload);
  const epLayout = readJson(path.join(detail.paths.artifactsDir, "layout.json"), null) || readJson(LAYOUT_CONFIG, {});
  return {
    episodeId: detail.episode.id,
    channelId: detail.episode.channelId,
    config,
    scenes: buildSceneList(props, config),
    presets: motionLib.PRESET_RECIPES,
    storyboard: status,
    planStale: false,
    meta: {
      seriesTitle: props?.meta?.seriesTitle || detail.series?.title || "",
      seriesTagline: props?.meta?.seriesTagline || detail.series?.tagline || "",
    },
    layout: normalizeLayoutConfig(epLayout),
    templates: readLayoutTemplates(),
  };
}

export function episodeStoryboardPayload(episodeId, channelId = "") {
  const detail = getEpisode(episodeId, { channelId });
  if (!detail) return null;
  const props = readJson(path.join(detail.paths.artifactsDir, "props.json"), null);
  const slidesPayload = readJson(path.join(detail.paths.artifactsDir, "slides.json"), null);
  const config = motionLib.readMotion({ episodeDir: detail.paths.root, scriptHash: detail.episode.scriptHash });
  const status = episodeStoryboardStatus(detail, props, slidesPayload);
  const series = {
    title: detail.series?.title || props?.meta?.seriesTitle || "",
    tagline: detail.series?.tagline || props?.meta?.seriesTagline || "",
    scriptHash: detail.episode.scriptHash,
    autoTitle: detail.series?.autoTitle !== false,
    autoTagline: detail.series?.autoTagline !== false,
  };
  return {
    ...status,
    episodeId: detail.episode.id,
    channelId: detail.episode.channelId,
    prep: { state: "idle", stage: "", error: "", motionError: "", logs: [], pending: false },
    series,
    meta: {
      seriesTitle: props?.meta?.seriesTitle || series.title || "",
      seriesTagline: props?.meta?.seriesTagline || series.tagline || "",
    },
    scenes: buildSceneList(props, config),
    materials: listMaterials(),
  };
}

export function updateSceneDirector(body = {}) {
  const sceneId = String(body.sceneId || "").trim();
  if (!sceneId) throw new Error("缺少 sceneId");
  const props = readJson(PROPS_FILE, null);
  const slidesPayload = readJson(SLIDES_FILE, null);
  const propsScenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const idx = propsScenes.findIndex((item) => item?.id === sceneId);
  if (idx < 0) throw new Error(`找不到分镜幕：${sceneId}`);

  const current = propsScenes[idx];
  let role = planLib.isRole(body.role) ? String(body.role) : current.role || planLib.roleOfLayout(current.layout);
  let variant = planLib.isVariant(body.variant) ? String(body.variant) : current.variant || planLib.defaultVariant(role);
  if (body.role !== undefined && body.variant === undefined && planLib.roleOfVariant(variant) !== role) {
    variant = planLib.defaultVariant(role);
  } else if (body.variant !== undefined && planLib.isVariant(body.variant)) {
    role = planLib.roleOfVariant(variant) || role;
  } else if (planLib.roleOfVariant(variant) !== role) {
    variant = planLib.defaultVariant(role);
  }
  const layout = planLib.variantLayout(variant);
  const transition = planLib.TRANSITIONS.includes(String(body.transition || ""))
    ? String(body.transition)
    : current.transition || "fade";
  const focal = planLib.FOCALS.includes(String(body.focal || ""))
    ? String(body.focal)
    : current.focal || (role === "data" ? "number" : "title");
  const pace = planLib.PACES.includes(String(body.pace || ""))
    ? String(body.pace)
    : current.pace || "steady";

  let nextTitle = current.title;
  let nextBarTitle = current.barTitle;
  if (typeof body.title === "string") {
    const cleaned = normalizeMultilineTitle(body.title, 48, 3);
    if (cleaned) {
      nextTitle = cleaned;
      const oldFirst = Array.from(String(current.title || "").split("\n")[0] || "").slice(0, 12).join("");
      if (!nextBarTitle || nextBarTitle === current.title || nextBarTitle === oldFirst) {
        nextBarTitle = Array.from(cleaned.split("\n")[0] || "").slice(0, 12).join("");
      }
    }
  }

  let nextEmphasis = Array.isArray(current.emphasis) ? current.emphasis : [];
  let nextEmphasisCues = Array.isArray(current.emphasisCues) ? current.emphasisCues : [];
  if (body.emphasis !== undefined) {
    const rawList = Array.isArray(body.emphasis)
      ? body.emphasis
      : String(body.emphasis || "").split(/[，,;；\n]+/).map((s) => s.trim()).filter(Boolean);
    const normalizedEmph = planLib.normalizeEmphasis(rawList);
    const cues = Array.isArray(current.cues) ? current.cues : [];
    const durSec = Number(current.audioEnd) > Number(current.audioStart)
      ? Number(current.audioEnd) - Number(current.audioStart)
      : (Number(current.durationInFrames) || 90) / 30;
    nextEmphasisCues = alignEmphasisCues({ ...current, emphasis: normalizedEmph.map((e) => e.text), emphasisCues: normalizedEmph }, cues, durSec);
    nextEmphasis = nextEmphasisCues.map((e) => e.text);
  }

  const patch = {
    title: nextTitle,
    barTitle: nextBarTitle,
    role,
    variant,
    layout,
    transition,
    focal,
    pace,
    emphasis: nextEmphasis,
    emphasisCues: nextEmphasisCues,
  };

  propsScenes[idx] = { ...current, ...patch };
  writeJson(PROPS_FILE, { ...props, scenes: propsScenes });

  if (slidesPayload && Array.isArray(slidesPayload.slides) && Array.isArray(slidesPayload.scenes)) {
    const slideIdx = slidesPayload.scenes.findIndex((item) => item?.id === sceneId);
    if (slideIdx >= 0) {
      slidesPayload.scenes[slideIdx] = { ...slidesPayload.scenes[slideIdx], ...patch };
      writeJson(SLIDES_FILE, slidesPayload);
    }
  }

  const plan = readJson(PLAN_FILE, null);
  if (plan && Array.isArray(plan.scenes) && plan.scenes[idx]) {
    plan.scenes[idx] = {
      ...plan.scenes[idx],
      title: nextTitle,
      barTitle: nextBarTitle,
      role,
      variant,
      layout,
      transition,
      focal,
      pace,
      emphasis: nextEmphasisCues.length ? nextEmphasisCues : nextEmphasis.map((text) => ({ text })),
    };
    plan.meta = {
      ...(plan.meta || {}),
      source: "external",
      scriptHash: props?.meta?.scriptHash || currentScriptHash(),
      updatedAt: new Date().toISOString(),
    };
    writeJson(PLAN_FILE, plan);
  }

  const scenes = sceneList();
  return { ok: true, scene: scenes[idx] || propsScenes[idx], scenes };
}

export function motionState() {
  hydrateGlobalFromLatestRun();
  const status = storyboardStatus();
  const props = readJson(PROPS_FILE, null);
  return {
    config: motionLib.readMotion(),
    scenes: sceneList(),
    presets: motionLib.PRESET_RECIPES,
    storyboard: status,
    planStale: status.planStale,
    meta: {
      seriesTitle: props?.meta?.seriesTitle || "",
      seriesTagline: props?.meta?.seriesTagline || "",
    },
    layout: normalizeLayoutConfig(readJson(LAYOUT_CONFIG, {})),
    templates: readLayoutTemplates(),
  };
}

export function applyMotion(body = {}) {
  const status = requireFreshStoryboard();
  const config = motionLib.readMotion();
  const id = String(body.id || "").slice(0, 60);
  if (id && id !== "none" && !config.recipes[id]) {
    const preset = motionLib.PRESET_RECIPES.find((item) => item.id === id);
    if (!preset) throw new Error("动效配方不存在");
    config.recipes[id] = motionLib.normalizeRecipe(preset);
  }
  if (body.scope === "all") {
    const locked = config.locks || {};
    const kept = {};
    for (const [key, value] of Object.entries(config.assignments || {})) {
      if (key !== "default" && locked[key] && value) kept[key] = value;
    }
    config.assignments = { ...kept, default: id };
  } else {
    const index = Math.max(0, Math.round(Number(body.sceneIndex) || 0));
    if (config.locks?.[String(index)] && id && id !== "none" && id !== config.assignments[String(index)]) {
      throw new Error("本幕已锁定，先解锁再重排");
    }
    if (id && id !== "none") config.assignments[String(index)] = id;
    else delete config.assignments[String(index)];
  }
  if (Object.keys(config.assignments || {}).length) {
    config.source = { scriptHash: status.currentHash, sceneIds: status.sceneIds, at: Date.now() };
  }
  motionLib.writeMotion(config);
  return motionState();
}

export function resetMotion(body = {}) {
  const config = motionLib.readMotion();
  if (body.scope === "all") {
    const locked = config.locks || {};
    const kept = {};
    for (const [key, value] of Object.entries(config.assignments || {})) {
      if (key !== "default" && locked[key] && value) kept[key] = value;
    }
    config.assignments = kept;
  } else {
    delete config.assignments[String(Math.max(0, Math.round(Number(body.sceneIndex) || 0)))];
  }
  motionLib.writeMotion(config);
  return motionState();
}

export function sceneDigest(scenes, extras = []) {
  const byId = new Map(
    (Array.isArray(extras) ? extras : []).map((item) => [String(item?.id || ""), item]),
  );
  return scenes.map((scene, index) => {
    const extra = byId.get(String(scene.id || "")) || (Array.isArray(extras) ? extras[index] : null) || {};
    return {
      index,
      title: scene.title || scene.barTitle || "",
      barTitle: scene.barTitle || "",
      layout: scene.layout || "band",
      mood: scene.mood || "",
      number: scene.number || "",
      unit: scene.unit || "",
      materialName: scene.materialName || extra.materialName || "",
      photoSource: scene.photoSource || extra.photoSource || "",
      bullets: Array.isArray(scene.bullets) ? scene.bullets.filter((item) => typeof item === "string").slice(0, 4) : [],
      speech: String(
        Array.isArray(scene.speech) ? scene.speech.join(" ") : scene.speech || (scene.lines || []).join(" ") || "",
      ).slice(0, 200),
    };
  });
}

export async function autoMotionAction(body = {}) {
  const status = requireFreshStoryboard({ allowPlanStale: true });
  const props = readJson(PROPS_FILE, null);
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  if (!scenes.length) throw new Error("还没有分镜，先运行一次生成流程");
  const config = motionLib.readMotion();
  if (status.sceneIdsChanged || status.planStale) config.locks = {};
  const hint = String(body.prompt || "").slice(0, 200);
  const result = await motionLib.autoMotion({ scenes: sceneDigest(scenes, sceneList()), hint });
  if (!result.ok) throw new Error(result.reason || "自动编排失败");

  const locks = config.locks || {};
  const assignments = {};
  const keep = new Set();
  for (const [key, value] of Object.entries(config.assignments)) {
    if (key !== "default" && locks[key] && value) {
      assignments[key] = value;
      keep.add(value);
    }
  }
  result.recipes.forEach((recipe, index) => {
    if (locks[String(index)]) return;
    config.recipes[recipe.id] = recipe;
    assignments[String(index)] = recipe.id;
    keep.add(recipe.id);
  });
  config.assignments = assignments;
  config.source = { scriptHash: status.currentHash, sceneIds: status.sceneIds, at: Date.now() };
  config.auto = {
    theme: result.theme,
    summary: result.summary,
    hint,
    model: result.model || null,
    fallback: Boolean(result.fallback),
    at: Date.now(),
  };
  for (const id of Object.keys(config.recipes)) {
    if (!keep.has(id)) delete config.recipes[id];
  }
  motionLib.writeMotion(config);
  return {
    ...motionState(),
    theme: result.theme,
    summary: result.summary,
    fallback: Boolean(result.fallback),
    model: result.model || null,
    reason: result.reason || null,
  };
}

export function lockMotion(body = {}) {
  requireFreshStoryboard();
  const config = motionLib.readMotion();
  const index = String(Math.max(0, Math.round(Number(body.sceneIndex) || 0)));
  if (body.locked) config.locks[index] = true;
  else delete config.locks[index];
  motionLib.writeMotion(config);
  return motionState();
}

export async function regenerateSceneAction(body = {}) {
  const status = requireFreshStoryboard();
  const props = readJson(PROPS_FILE, null);
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  if (!scenes.length) throw new Error("还没有分镜，先运行一次生成流程");
  const index = Math.min(scenes.length - 1, Math.max(0, Math.round(Number(body.sceneIndex) || 0)));
  const config = motionLib.readMotion();
  if (config.locks?.[String(index)]) throw new Error("本幕已锁定，先解锁再重排");
  if (!config.source) config.source = { scriptHash: status.currentHash, sceneIds: status.sceneIds, at: Date.now() };
  const recipeAt = (at) => (at >= 0 && at < scenes.length ? motionLib.resolveMotionForScene(config, at) : null);
  const result = await motionLib.generateSceneMotion({
    scene: sceneDigest(scenes, sceneList())[index],
    sceneIndex: index,
    total: scenes.length,
    theme: config.auto?.theme || "",
    current: recipeAt(index),
    prev: recipeAt(index - 1),
    next: recipeAt(index + 1),
    hint: String(body.prompt || "").slice(0, 200),
    count: 2,
  });
  if (!result.ok) throw new Error(result.reason || "单幕重排失败");

  const fresh = new Set(result.recipes.map((recipe) => recipe.id));
  const used = new Set(Object.values(config.assignments).filter(Boolean));
  for (const id of Object.keys(config.recipes)) {
    if (!fresh.has(id) && !used.has(id)) delete config.recipes[id];
  }
  for (const recipe of result.recipes) config.recipes[recipe.id] = recipe;
  motionLib.writeMotion(config);
  return {
    ...motionState(),
    recipes: result.recipes,
    sceneIndex: index,
    fallback: Boolean(result.fallback),
    model: result.model || null,
    reason: result.reason || null,
  };
}

export function runStill(frame, outFile, propsFile) {
  return new Promise((resolve, reject) => {
    const args = [
      "still",
      "src/index.ts",
      "OralVideo",
      outFile,
      `--frame=${frame}`,
      `--props=${propsFile}`,
    ];
    const child = spawn(process.execPath, [REMOTION_CLI, ...args], {
      cwd: REMOTION_DIR,
      windowsHide: true,
    });
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("预览渲染超时"));
    }, 180000);
    child.stderr?.on("data", (chunk) => {
      err += String(chunk);
      if (err.length > 4000) err = err.slice(-4000);
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(outFile)) resolve(outFile);
      else reject(new Error(err.trim().split("\n").slice(-3).join(" ") || `still 退出码 ${code}`));
    });
  });
}

export async function renderMotionPreviews(sceneIndex) {
  const props = readJson(PROPS_FILE, null);
  if (!props || !Array.isArray(props.scenes) || !props.scenes.length) {
    throw new Error("还没有分镜，先运行一次生成流程");
  }
  const config = motionLib.readMotion();
  const index = Math.min(props.scenes.length - 1, Math.max(0, Math.round(Number(sceneIndex) || 0)));
  const merged = {
    ...props,
    scenes: props.scenes.map((scene, i) => ({
      ...scene,
      motion: motionLib.resolveMotionForScene(config, i),
    })),
  };
  const tmpProps = path.join(PIPELINE_ROOT, "output", ".motion-preview-props.json");
  fs.writeFileSync(tmpProps, JSON.stringify(merged), "utf8");

  let start = 0;
  for (let i = 0; i < index; i += 1) start += Number(props.scenes[i].durationInFrames) || 0;
  const duration = Math.max(1, Number(props.scenes[index].durationInFrames) || 1);
  const frames = [0.16, 0.5, 0.84].map((p) => start + Math.round(duration * p));

  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const stamp = Date.now().toString(36);
  const urls = [];
  for (let i = 0; i < frames.length; i += 1) {
    const name = `motion-${index}-${i}-${stamp}.png`;
    await runStill(frames[i], path.join(PREVIEW_DIR, name), tmpProps);
    urls.push(`/api/motion/preview/${name}`);
  }
  try {
    const files = fs
      .readdirSync(PREVIEW_DIR)
      .filter((name) => name.endsWith(".png"))
      .map((name) => ({ name, mtime: fs.statSync(path.join(PREVIEW_DIR, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const item of files.slice(18)) fs.rmSync(path.join(PREVIEW_DIR, item.name), { force: true });
  } catch {}
  return { urls, sceneIndex: index, frames };
}

export async function renderSceneStill(sceneIndex) {
  const props = readJson(PROPS_FILE, null);
  if (!props || !Array.isArray(props.scenes) || !props.scenes.length) {
    throw new Error("还没有分镜，先更新分镜后再试");
  }
  const config = motionLib.readMotion();
  const ui = readJson(UI_CONFIG, {});
  const layout = normalizeLayoutConfig(readJson(LAYOUT_CONFIG, {}));
  if (layout.mode !== "none" && layout.avatar?.src) {
    const rawSrc = String(layout.avatar.src);
    const base = path.basename(rawSrc);
    const candidates = [
      path.isAbsolute(rawSrc) ? rawSrc : path.resolve(PIPELINE_ROOT, rawSrc),
      path.join(AVATAR_DIR, base),
      path.join(PIPELINE_ROOT, "output", base),
      path.join(REMOTION_DIR, "public", "avatar", base),
    ];
    const found = candidates.find((file) => fileOk(file, 2));
    if (found) {
      const dstDir = path.join(REMOTION_DIR, "public", "avatar");
      fs.mkdirSync(dstDir, { recursive: true });
      const dst = path.join(dstDir, base);
      if (path.resolve(found) !== path.resolve(dst)) fs.copyFileSync(found, dst);
      layout.avatar.src = `avatar/${base}`;
    } else {
      layout.mode = "none";
    }
  }
  const index = Math.min(props.scenes.length - 1, Math.max(0, Math.round(Number(sceneIndex) || 0)));
  const latestSeries = loadSeries();
  const spec = resolveVideoSpec(ASPECT_RATIO_IDS.has(ui.aspectRatio) ? ui.aspectRatio : props?.meta?.aspectRatio || "9:16");
  const photoOrientation = PHOTO_ORIENTATION_IDS.has(ui.photoOrientation)
    ? ui.photoOrientation
    : props?.meta?.photoOrientation || "match";
  const merged = {
    ...props,
    meta: {
      ...(props.meta || {}),
      width: spec.width,
      height: spec.height,
      fps: spec.fps,
      aspectRatio: spec.aspectRatio,
      photoOrientation,
      ...(latestSeries.title ? { seriesTitle: latestSeries.title } : {}),
      ...(latestSeries.tagline ? { seriesTagline: latestSeries.tagline } : {}),
    },
    layout,
    style: resolvePropsStyle(ui.styleId || props?.style?.id || "amber", {
      motion: MOTION_IDS.has(ui.motion) ? ui.motion : props?.style?.motion || "standard",
      mastheadMode: MASTHEAD_MODES.has(ui.mastheadMode) ? ui.mastheadMode : props?.style?.mastheadMode || "first",
      aspectRatio: spec.aspectRatio,
      photoOrientation,
    }),
    scenes: props.scenes.map((scene, i) => ({
      ...scene,
      motion: motionLib.resolveMotionForScene(config, i) || scene.motion || null,
    })),
  };
  const tmpProps = path.join(PIPELINE_ROOT, "output", ".scene-still-props.json");
  fs.writeFileSync(tmpProps, JSON.stringify(merged), "utf8");

  let start = 0;
  for (let i = 0; i < index; i += 1) start += Number(props.scenes[i].durationInFrames) || 0;
  const duration = Math.max(1, Number(props.scenes[index].durationInFrames) || 1);
  const frame = start + Math.min(duration - 1, Math.max(1, Math.round(duration * 0.55)));

  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const stamp = Date.now().toString(36);
  const name = `still-${index}-${stamp}.png`;
  await runStill(frame, path.join(PREVIEW_DIR, name), tmpProps);
  try {
    const files = fs
      .readdirSync(PREVIEW_DIR)
      .filter((item) => item.endsWith(".png"))
      .map((item) => ({ name: item, mtime: fs.statSync(path.join(PREVIEW_DIR, item)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const item of files.slice(18)) fs.rmSync(path.join(PREVIEW_DIR, item.name), { force: true });
  } catch {}
  return { ok: true, url: `/api/motion/preview/${name}`, sceneIndex: index, frame };
}

export function promptDebugBundle(rawScene) {
  const rules = promptLib.readPromptRules();
  const status = storyboardStatus();
  const props = readJson(PROPS_FILE, null);
  const propsScenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const scenes = sceneList();
  const cfg = aiLib.loadAiConfig();
  const sentences = scriptSentences();
  const total = scenes.length || propsScenes.length;
  const index = total ? Math.min(total - 1, Math.max(0, Math.round(Number(rawScene) || 0))) : 0;
  const digest = sceneDigest(propsScenes, scenes);
  const motionConfig = motionLib.readMotion();
  const at = (i) => (i >= 0 && i < total ? motionLib.resolveMotionForScene(motionConfig, i) : null);
  const temperature = Math.min(0.85, Math.max(0.3, cfg.temperature ?? 0.55));

  const storyboard = {
    available: sentences.length > 0,
    note: sentences.length ? "" : "还没有文案，写入文案后这里会实时更新",
    system: promptLib.applyPromptRules(aiLib.PLAN_SYSTEM, "storyboard", rules),
    user: sentences.length ? aiLib.buildPlanUserPrompt(sentences, cfg.extraPrompt) : "",
    params: { model: cfg.model, temperature: cfg.temperature, maxTokens: cfg.maxTokens, timeoutMs: cfg.timeoutMs },
  };

  const motion = {
    available: digest.length > 0,
    note: digest.length ? "" : "还没有分镜，先生成一次分镜后再看动效 prompt",
    system: promptLib.applyPromptRules(motionLib.AUTO_SYSTEM, "motion", rules),
    user: digest.length ? motionLib.buildAutoUserPrompt(digest, "") : "",
    params: { model: cfg.model, temperature, maxTokens: 2200 },
  };

  const scene = {
    available: Boolean(digest[index]),
    index,
    total,
    title: digest[index]?.title || "",
    system: promptLib.applyPromptRules(motionLib.SCENE_SYSTEM, "motion", rules),
    user: digest[index]
      ? motionLib.buildSceneUserPrompt({
          scene: digest[index],
          sceneIndex: index,
          total,
          theme: motionConfig.auto?.theme || "",
          current: at(index),
          prev: at(index - 1),
          next: at(index + 1),
          hint: "",
        })
      : "",
    params: { model: cfg.model, temperature, maxTokens: 1800 },
  };

  const directorBundle = planInputBundle();
  const director = {
    available: sentences.length > 0,
    note: sentences.length ? "" : "还没有文案，写入文案后这里会实时更新",
    system: directorBundle.prompt,
    user: "",
    params: { version: planLib.PLAN_VERSION },
  };

  return {
    generatedAt: Date.now(),
    rules,
    ai: {
      enabled: Boolean(cfg.enabled),
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      temperature: cfg.temperature,
      maxTokens: cfg.maxTokens,
      timeoutMs: cfg.timeoutMs,
      keyEnv: cfg.keyEnv,
      hasKey: Boolean(aiLib.resolveApiKey(cfg)),
    },
    context: {
      scriptHash: currentScriptHash(),
      sentences: sentences.length,
      scenes: total,
      materials: listMaterials().items.length,
      storyboard: { stale: status.stale, reason: status.reason, planStale: status.planStale },
      sceneMaterials: scenes.map((item) => ({
        index: item.index,
        title: item.title,
        material: item.materialName || "",
        source: item.photoSource || "",
      })),
    },
    storyboard,
    motion,
    scene,
    director,
  };
}
