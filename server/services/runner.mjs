import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { privateAi, readPrivate, runtimeState, setupState } from "../../pipeline/private.mjs";
import { createAutoDlClient, createAutoDlLeaseManager } from "../../pipeline/digital_human/providers/autodl-pro.mjs";
import { getChannel, listChannels } from "../../pipeline/channels.mjs";
import {
  getEpisode,
  listEpisodes,
  resolveEpisodeReview,
  syncEpisodeDeliverables,
  updateEpisode,
} from "../../pipeline/episodes.mjs";
import { normalizeMultilineTitle } from "../../pipeline/props-shared.mjs";
import { scanBgmLibrary } from "../../pipeline/bgm.mjs";
import { cleanupOldEpisodes } from "../../pipeline/maintenance.mjs";
import { listSafeZonePresets } from "../../pipeline/safe-zones.mjs";
import { getStylePack, listStylePacks } from "../../pipeline/style-packs.mjs";
import {
  AI_CONFIG,
  ANSI,
  ASPECT_RATIO_IDS,
  AVATAR_IMAGE_EXTS,
  AVATAR_VIDEO_EXTS,
  DH_VARIANTS,
  DH_VIDEO_EXTS,
  LAYOUT_CONFIG,
  MASTHEAD_MODES,
  MOTION_IDS,
  PHOTO_ORIENTATION_IDS,
  PIPELINE_ROOT,
  PLAN_FILE,
  PROPS_FILE,
  PROVIDER_IDS,
  RUNS_DIR,
  SAFE_ZONE_SET,
  SCRIPT_FILE,
  SERIES_FILE,
  SLIDES_FILE,
  STAGE_DEFS,
  STYLE_IDS,
  UI_CONFIG,
  aspectTag,
  broadcast,
  broadcastState,
  deepMerge,
  fileOk,
  hashScript,
  hydrateGlobalFromLatestRun,
  isInsideDir,
  loadScript,
  masterArtifactPaths,
  normalizeDigitalHuman,
  normalizeLayoutConfig,
  planLib,
  promptLib,
  propsSlidesConsistent,
  publicJob,
  readJson,
  saveSeries,
  splitScriptSentences,
  stamp,
  state,
  syncAutoSeriesFromGeneratedMeta,
  syncRunToGlobal,
  writeJson,
} from "../context.mjs";
import {
  currentConfigs,
  ensureVoiceStudio,
  envStatus,
  listAvatars,
  listVoices,
  readPresets,
  saveConfig,
  stopVoiceStudio,
  ttsMerged,
  workbuddyPublic,
} from "./config-env.mjs";
import { listMaterials } from "./media.mjs";
import { motionState, prepState, storyboardStatus } from "./plan-motion.mjs";
import { defaultQueue } from "./queue.mjs";

export function buildStages(digitalHuman = false, { stopAt = "", renderCovers = true, publishPack = true } = {}) {
  if (stopAt === "preview") {
    return [{ ...STAGE_DEFS.storyboard, weight: 100 }];
  }
  const weights = digitalHuman
    ? { storyboard: 5, voice: 30, digitalHuman: 19, timeline: 5, render: 23, compose: 8, qa: 4 }
    : { storyboard: 5, voice: 39, timeline: 5, render: 31, compose: 10, qa: 4 };
  if (renderCovers) weights.cover = 4;
  if (publishPack) weights.pack = 2;
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  if (sum !== 100) {
    weights.render = Math.max(10, weights.render + (100 - sum));
  }
  return Object.entries(weights).map(([key, weight]) => ({ ...STAGE_DEFS[key], weight }));
}

export function overall(job) {
  let score = 0;
  for (const stage of job.stages) {
    if (stage.status === "done") score += stage.weight;
    else if (stage.status === "running") score += stage.weight * (stage.progress || 0);
  }
  return Math.min(1, score / 100);
}

export function persist(job) {
  try {
    const file = path.join(job.dir, "job.json");
    const payload = { ...job, logs: job.logs.slice(-200) };
    writeJson(file, payload);
  } catch {}
}

export function addLog(job, stage, line, level = "info") {
  const entry = { t: Date.now(), stage, level, line };
  job.logs.push(entry);
  if (job.logs.length > 3000) job.logs.splice(0, job.logs.length - 3000);
  try {
    fs.appendFileSync(path.join(job.dir, "run.log"), `${line}\n`, "utf8");
  } catch {}
  broadcast("log", entry);
}

export function stageById(job, id) {
  return job.stages.find((stage) => stage.id === id);
}

export function setProgress(job, stageId, progress, note) {
  const stage = stageById(job, stageId);
  if (!stage) return;
  stage.progress = Math.max(stage.progress || 0, Math.min(1, progress));
  if (note) job.note = note;
  job.progress = overall(job);
  broadcastState();
}

export function parseLine(job, stageId, raw) {
  const line = raw.replace(ANSI, "").replace(/\r$/, "").trimEnd();
  if (!line.trim()) return;
  let level = "info";
  if (/(error|错误|失败|traceback|exception|cannot|not found)/i.test(line)) level = "error";
  else if (/(warn|警告|deprecated|clipping)/i.test(line)) level = "warn";

  if (stageId === 1) {
    if (/正在请求模型/.test(line)) setProgress(job, 1, 0.35, "请求 AI 分镜…");
    if (/AI 返回正常/.test(line)) setProgress(job, 1, 0.7, "AI 分镜已生成");
    const done = line.match(/分镜完成：(\d+) 句 \/ (\d+) 幕/);
    if (done) {
      job.segmentTotal = Number(done[1]) || job.segmentTotal;
      setProgress(job, 1, 1, `${done[1]} 句 / ${done[2]} 幕`);
    }
  }

  if (stageId === 3) {
    if (/Kaggle 账号|参考视频/.test(line)) setProgress(job, 3, 0.08, "准备数字人素材…");
    if (/余额校验|GPU 库存/.test(line)) setProgress(job, 3, 0.14, "校验 AutoDL 余额与 GPU 库存…");
    if (/拉起弹性容器|复用运行中弹性容器/.test(line)) setProgress(job, 3, 0.25, "准备 AutoDL 弹性容器…");
    if (/HeyGem Worker 就绪|样片指纹命中/.test(line)) setProgress(job, 3, 0.35, "HeyGem Worker 就绪…");
    const hgPct = line.match(/HeyGem 推理进度\s+(\d+)%/);
    if (hgPct) {
      const pct = Math.min(1, Math.max(0, Number(hgPct[1]) / 100));
      setProgress(job, 3, 0.35 + pct * 0.52, `HeyGem 生成中 ${hgPct[1]}%`);
    }
    if (/重点幕按需推理完成/.test(line)) setProgress(job, 3, 0.9, "拼接按需数字人片段…");
    if (/已停止弹性部署/.test(line)) setProgress(job, 3, 0.96, "已释放 AutoDL 弹性容器");
    if (/创建|更新.*数据集/.test(line)) setProgress(job, 3, 0.18, "上传数字人素材…");
    if (/推送 Notebook/.test(line)) setProgress(job, 3, 0.28, "提交 Kaggle 任务…");
    if (/等待运行/.test(line)) setProgress(job, 3, 0.35, "Kaggle GPU 生成中…");
    const poll = line.match(/\[(\d{2}):(\d{2}):(\d{2})\]\s+(\S+)/);
    if (poll) {
      job.dhPolls = (job.dhPolls || 0) + 1;
      setProgress(job, 3, Math.min(0.8, 0.35 + job.dhPolls * 0.02), `Kaggle 状态 ${poll[4]}`);
    }
    const queueMatch = line.match(/排队中\s+(\d+)\s*分\s*(\d+)\s*秒/);
    if (queueMatch) {
      setProgress(job, 3, Math.min(0.8, 0.35 + (job.dhPolls || 0) * 0.02), `Kaggle 排队中 ${queueMatch[1]} 分 ${queueMatch[2]} 秒…`);
    }
    if (/重新排队|已删除旧 kernel/.test(line)) {
      setProgress(job, 3, 0.3, "Kaggle 排队超时，重新排队中…");
    }
    const runMatch = line.match(/运行中\s+(\d+)\s*分\s*(\d+)\s*秒/);
    if (runMatch) {
      job.dhPolls = (job.dhPolls || 0) + 1;
      setProgress(job, 3, Math.min(0.8, 0.35 + job.dhPolls * 0.02), `Kaggle GPU 运行中 ${runMatch[1]} 分 ${runMatch[2]} 秒…`);
    }
    if (/状态查询异常/.test(line)) {
      setProgress(job, 3, Math.min(0.8, 0.35 + (job.dhPolls || 0) * 0.02), "Kaggle 状态查询波动，重试中…");
    }
    if (/下载成片/.test(line)) setProgress(job, 3, 0.86, "下载数字人成片…");
    if (/数字人完成/.test(line)) setProgress(job, 3, 1, "数字人成片已就绪");
  }

  if (stageId === 4) {
    const fetchHit = line.match(/\[03\] 补图 (\S+)/);
    if (fetchHit && !/完成|失败/.test(line)) setProgress(job, 4, 0.2, `配图 ${fetchHit[1]}`);
    const total = line.match(/\[03\] 时间轴：\d+ 句 \/ (\d+) 幕/);
    if (total) job.sceneTotal = Number(total[1]) || job.sceneTotal;
    const scene = line.match(/\[03\] (sc\d+)/);
    if (scene && job.sceneTotal) {
      const n = Number(scene[1].slice(2)) || 0;
      setProgress(job, 4, Math.min(0.95, n / job.sceneTotal), `幕 ${n}/${job.sceneTotal}`);
    }
  }

  if (stageId === 5) {
    const rendered = line.match(/Rendered\s+(\d+)\/(\d+)/);
    if (rendered) {
      const done = Number(rendered[1]);
      const total = Number(rendered[2]) || 1;
      setProgress(job, 5, 0.85 * (done / total), `已渲染 ${done}/${total} 帧`);
      const mark = Math.floor((done / total) * 10);
      if (mark > (job.renderMark || 0) && mark < 10) {
        job.renderMark = mark;
        addLog(job, 5, `渲染进度 ${mark * 10}%（${done}/${total} 帧）`);
      }
      return;
    }
    const encoded = line.match(/Encoded\s+(\d+)\/(\d+)/);
    if (encoded) {
      const done = Number(encoded[1]);
      const total = Number(encoded[2]) || 1;
      setProgress(job, 5, 0.85 + 0.15 * (done / total), `编码 ${done}/${total}`);
      return;
    }
  }

  addLog(job, stageId, line, level);

  if (stageId === 2) {
    const match = line.match(/^\s+(s\d+)\s+([\d.]+)s/);
    if (match) {
      const done = Number(match[1].slice(1));
      const total = job.segmentTotal || 8;
      setProgress(job, 2, done / total, `第 ${done}/${total} 句`);
    }
  }

  if (stageId === 6 && /成片完成|合成完成/.test(line)) {
    setProgress(job, 6, 1, "合成完成");
  }

  if (stageId === 7 && /\[06\] QA 报告：/.test(line)) {
    setProgress(job, 7, 1, "质检完成");
  }
}

export function runStage(job, stageId, args) {
  return new Promise((resolve, reject) => {
    const stage = stageById(job, stageId);
    stage.status = "running";
    stage.startedAt = Date.now();
    stage.progress = 0;
    job.stage = stageId;
    job.note = stage.name;
    job.progress = overall(job);
    addLog(job, stageId, `▶ 阶段开始：${stage.name}`);
    broadcastState();

    const env = {
      ...process.env,
      OD_OUTPUT_DIR: job.outputRel,
      ...(job.episodeDir ? { OD_EPISODE_DIR: job.episodeDir } : {}),
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
    };
    const child = spawn(process.execPath, args, {
      cwd: PIPELINE_ROOT,
      env,
      windowsHide: true,
    });
    job.child = child;

    const pipe = (stream) => {
      let buffer = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n|\r/);
        buffer = lines.pop() || "";
        for (const line of lines) parseLine(job, stageId, line);
      });
      stream.on("end", () => {
        if (buffer) parseLine(job, stageId, buffer);
      });
    };
    pipe(child.stdout);
    pipe(child.stderr);

    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      job.child = null;
      const seconds = ((Date.now() - stage.startedAt) / 1000).toFixed(1);
      if (job.cancelRequested) {
        addLog(job, stageId, `■ 阶段已取消：${stage.name}（${seconds}s）`, "warn");
        resolve(code ?? 130);
        return;
      }
      if (code === 0) {
        addLog(job, stageId, `✔ 阶段完成：${stage.name}（${seconds}s）`);
        resolve(0);
      } else {
        addLog(job, stageId, `✖ 阶段失败：${stage.name}（退出码 ${code}，${seconds}s）`, "error");
        reject(new Error(`${stage.name}失败，退出码 ${code}`));
      }
    });
  });
}

export function slidesSignature(file) {
  const payload = readJson(file, null);
  const slides = Array.isArray(payload?.slides) ? payload.slides : [];
  if (!slides.length) return "";
  return slides
    .map((slide) => `${slide.id}:${crypto.createHash("sha1").update(String(slide.speech || "")).digest("hex").slice(0, 8)}`)
    .join("|");
}

export function scriptSentenceSignature(raw) {
  const sentences = splitScriptSentences(raw);
  if (!sentences.length) return "";
  return sentences
    .map((s, idx) => `s${String(idx + 1).padStart(2, "0")}:${crypto.createHash("sha1").update(s).digest("hex").slice(0, 8)}`)
    .join("|");
}

export function fileSha1(file) {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return "";
  }
}

export function sameRefFile(a, b) {
  const na = path.basename(String(a || "").trim()).toLowerCase();
  const nb = path.basename(String(b || "").trim()).toLowerCase();
  return Boolean(na && nb && na === nb);
}

export function listRunDirsNewestFirst() {
  try {
    return fs
      .readdirSync(RUNS_DIR)
      .map((id) => {
        const dir = path.join(RUNS_DIR, id);
        const job = readJson(path.join(dir, "job.json"), null);
        if (!job) return null;
        return { id, dir, job };
      })
      .filter(Boolean)
      .sort((a, b) => (b.job.startedAt || 0) - (a.job.startedAt || 0));
  } catch {
    return [];
  }
}

export function matchVoiceCandidate(candidate, scriptHash, signature, tts, ui, strictConfig) {
  const voiceFile = path.join(candidate.dir, "voice.wav");
  const timelineFile = path.join(candidate.dir, "timeline.json");
  if (!fileOk(voiceFile, 1024) || !fileOk(timelineFile, 2)) return false;
  try {
    const runScript = fs.readFileSync(path.join(candidate.dir, "script.txt"), "utf8");
    const runHash = hashScript(runScript);
    if (runHash !== scriptHash) return false;
    const candSig = slidesSignature(path.join(candidate.dir, "slides.json")) || scriptSentenceSignature(runScript);
    if (candSig !== signature) return false;
    if (!strictConfig) return true;
    if (JSON.stringify(candidate.job.config || {}) !== JSON.stringify(tts || {})) return false;
    const prevUi = candidate.job.ui || {};
    if (Number(prevUi.gap ?? 0.26) !== Number(ui.gap ?? 0.26)) return false;
    if (Number(prevUi.leadIn ?? 0.25) !== Number(ui.leadIn ?? 0.25)) return false;
    if (Boolean(prevUi.tighten ?? true) !== Boolean(ui.tighten ?? true)) return false;
    return true;
  } catch {
    return false;
  }
}

export function matchDigitalHumanCandidate(candidate, scriptHash, digitalHuman) {
  if (!digitalHuman?.enabled) return null;
  const avatarFile = path.join(candidate.dir, "avatar.mp4");
  const manifestFile = path.join(candidate.dir, "digital-human.json");
  if (!fileOk(avatarFile, 1024) || !fileOk(manifestFile, 2)) return null;
  const manifest = readJson(manifestFile, null);
  if (!manifest) return null;
  try {
    const runScript = fs.readFileSync(path.join(candidate.dir, "script.txt"), "utf8");
    if (hashScript(runScript) !== scriptHash) return null;
  } catch {
    return null;
  }
  const wantVariant = String(digitalHuman.variant || "closeup");
  if (wantVariant !== "auto" && manifest.variant && manifest.variant !== wantVariant) return null;
  if (digitalHuman.reference && manifest.reference && !sameRefFile(manifest.reference, digitalHuman.reference)) {
    return null;
  }
  return { ...candidate, avatarFile, manifestFile, manifest };
}

export function findReusableVoice(scriptHash, tts, ui, slidesFile, { relaxConfig = false } = {}) {
  const signature = (slidesFile && slidesSignature(slidesFile)) || scriptSentenceSignature(loadScript());
  if (!signature) return null;
  const candidates = listRunDirsNewestFirst();
  for (const strict of relaxConfig ? [true, false] : [true]) {
    const hit = candidates.find((c) => matchVoiceCandidate(c, scriptHash, signature, tts, ui, strict));
    if (hit) return { ...hit, voiceFile: path.join(hit.dir, "voice.wav") };
  }
  return null;
}

export function findReusableDigitalHuman(scriptHash, digitalHuman, { voiceFile = "", preferredRunId = "", relaxVoiceHash = false } = {}) {
  if (!digitalHuman?.enabled) return null;
  const candidates = listRunDirsNewestFirst();
  if (preferredRunId) {
    candidates.sort((a, b) => (a.id === preferredRunId ? -1 : b.id === preferredRunId ? 1 : 0));
  }
  const matches = candidates
    .map((c) => matchDigitalHumanCandidate(c, scriptHash, digitalHuman))
    .filter(Boolean);
  if (!matches.length) return null;
  if (voiceFile && fileOk(voiceFile, 1024)) {
    const targetSha = fileSha1(voiceFile);
    const exact = matches.find((m) => fileSha1(path.join(m.dir, "voice.wav")) === targetSha);
    if (exact) return exact;
    if (!relaxVoiceHash) return null;
  }
  return matches[0];
}

export function findMatchedVoiceAndDigitalHuman(scriptHash, tts, ui, slidesFile, digitalHuman, { relaxConfig = false } = {}) {
  const signature = (slidesFile && slidesSignature(slidesFile)) || scriptSentenceSignature(loadScript());
  if (!signature) return { voice: null, digitalHuman: null };
  const candidates = listRunDirsNewestFirst();

  if (digitalHuman?.enabled) {
    for (const strict of relaxConfig ? [true, false] : [true]) {
      for (const c of candidates) {
        if (!matchVoiceCandidate(c, scriptHash, signature, tts, ui, strict)) continue;
        const dh = matchDigitalHumanCandidate(c, scriptHash, digitalHuman);
        if (dh) {
          return {
            voice: { ...c, voiceFile: path.join(c.dir, "voice.wav") },
            digitalHuman: dh,
          };
        }
      }
    }
  }

  const voice = findReusableVoice(scriptHash, tts, ui, slidesFile, { relaxConfig });
  const dh = digitalHuman?.enabled
    ? findReusableDigitalHuman(scriptHash, digitalHuman, {
        voiceFile: voice?.voiceFile || "",
        preferredRunId: voice?.id || "",
        relaxVoiceHash: false,
      })
    : null;
  return { voice, digitalHuman: dh };
}

export function computeRunPlan(tts, ui) {
  const status = storyboardStatus();
  const dhCfg = ui?.digitalHuman && typeof ui.digitalHuman === "object" ? ui.digitalHuman : {};
  const slidesRef = !status.stale && fileOk(SLIDES_FILE, 2) ? SLIDES_FILE : "";
  const pair = findMatchedVoiceAndDigitalHuman(status.currentHash, tts, ui, slidesRef, dhCfg, { relaxConfig: true });
  const skipStage1 = !status.stale;
  const skipStage2 = Boolean(pair.voice);
  const skipStage3 = Boolean(dhCfg.enabled && pair.digitalHuman);
  const fromStage = !skipStage1 ? 1 : !skipStage2 ? 2 : dhCfg.enabled && !skipStage3 ? 3 : 4;
  return {
    storyboard: skipStage1,
    voice: skipStage2,
    voiceFrom: pair.voice?.id || null,
    digitalHuman: skipStage3,
    digitalHumanFrom: pair.digitalHuman?.id || null,
    skipStage1,
    skipStage2,
    skipStage3,
    fromStage,
  };
}

export function copyArtifact(from, to) {
  try {
    if (!fileOk(from, 2)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    return true;
  } catch {
    return false;
  }
}

export function markStageReused(job, stageId, note) {
  const stage = stageById(job, stageId);
  if (!stage) return;
  stage.status = "done";
  stage.reused = true;
  stage.progress = 1;
  stage.startedAt = Date.now();
  stage.finishedAt = Date.now();
  stage.note = note;
  if (!job.reusedStages.includes(stageId)) job.reusedStages.push(stageId);
}

export function prepareJobReuse(
  job,
  { resume = true, forceStoryboard = false, forceAll = false, reuseVoice = true, reuseDigitalHuman = true } = {},
) {
  if (!resume || forceAll) return;
  const isEpisode = Boolean(job.episodeDir);
  if (isEpisode) {
    const epSlides = path.join(job.dir, "slides.json");
    const epProps = path.join(job.dir, "props.json");
    const epHash = job.scriptHash || "";
    const slidesObj = readJson(epSlides, null);
    if (
      !forceStoryboard &&
      !job.planFile &&
      fileOk(epSlides, 2) &&
      fileOk(epProps, 2) &&
      propsSlidesConsistent(job.dir) &&
      (!epHash || slidesObj?.meta?.scriptHash === epHash)
    ) {
      markStageReused(job, 1, "复用剧集分镜");
    }
    if (!reuseVoice || job.stopAt === "preview") return;
    const epVoice = path.join(job.dir, "voice.wav");
    const epTimeline = path.join(job.dir, "timeline.json");
    const epSlidesMatched = !epHash || !slidesObj?.meta?.scriptHash || slidesObj.meta.scriptHash === epHash;
    if (epSlidesMatched && fileOk(epVoice, 4096) && fileOk(epTimeline, 10)) {
      markStageReused(job, 2, "复用本集配音");
      job.reuseVoiceFrom = job.episodeId || "episode";
    }
    const pair = findMatchedVoiceAndDigitalHuman(
      epHash,
      job.config,
      job.ui,
      fileOk(epSlides, 2) ? epSlides : "",
      job.digitalHuman,
      { relaxConfig: true },
    );
    if (!job.reuseVoiceFrom && pair.voice) {
      const copiedVoice = copyArtifact(path.join(pair.voice.dir, "voice.wav"), path.join(job.dir, "voice.wav"));
      const copiedTimeline = copyArtifact(path.join(pair.voice.dir, "timeline.json"), path.join(job.dir, "timeline.json"));
      if (copiedVoice && copiedTimeline) {
        markStageReused(job, 2, `复用配音（${pair.voice.id}）`);
        job.reuseVoiceFrom = pair.voice.id;
      }
    }
    if (job.digitalHuman?.enabled && reuseDigitalHuman && pair.digitalHuman && job.reuseVoiceFrom) {
      const destAvatar = path.join(job.dir, "avatar.mp4");
      const copiedAvatar = copyArtifact(pair.digitalHuman.avatarFile, destAvatar);
      if (copiedAvatar) {
        const nextManifest = {
          ...pair.digitalHuman.manifest,
          video: destAvatar,
          voice: path.join(job.dir, "voice.wav"),
          reusedFrom: pair.digitalHuman.id,
        };
        writeJson(path.join(job.dir, "digital-human.json"), nextManifest);
        markStageReused(job, 3, `复用数字人（${pair.digitalHuman.id}）`);
        job.reuseDigitalHumanFrom = pair.digitalHuman.id;
      }
    }
    return;
  }

  const status = storyboardStatus();
  if (!forceStoryboard && !status.stale && fileOk(SLIDES_FILE, 2) && propsSlidesConsistent(path.dirname(PROPS_FILE))) {
    const copiedSlides = copyArtifact(SLIDES_FILE, path.join(job.dir, "slides.json"));
    const copiedProps = copiedSlides && copyArtifact(PROPS_FILE, path.join(job.dir, "props.json"));
    if (fileOk(PLAN_FILE, 2)) copyArtifact(PLAN_FILE, path.join(job.dir, "plan.json"));
    if (copiedSlides && copiedProps) {
      markStageReused(job, 1, "复用上次分镜");
    }
  }
  if (!reuseVoice) return;
  const slidesPath = fileOk(path.join(job.dir, "slides.json"), 2) ? path.join(job.dir, "slides.json") : "";
  const pair = findMatchedVoiceAndDigitalHuman(
    status.currentHash,
    job.config,
    job.ui,
    slidesPath,
    job.digitalHuman,
    { relaxConfig: true },
  );
  if (pair.voice) {
    const copiedVoice = copyArtifact(path.join(pair.voice.dir, "voice.wav"), path.join(job.dir, "voice.wav"));
    const copiedTimeline = copyArtifact(path.join(pair.voice.dir, "timeline.json"), path.join(job.dir, "timeline.json"));
    if (copiedVoice && copiedTimeline) {
      markStageReused(job, 2, `复用配音（${pair.voice.id}）`);
      job.reuseVoiceFrom = pair.voice.id;
    }
  }
  if (job.digitalHuman?.enabled && reuseDigitalHuman && pair.digitalHuman && job.reuseVoiceFrom) {
    const destAvatar = path.join(job.dir, "avatar.mp4");
    const copiedAvatar = copyArtifact(pair.digitalHuman.avatarFile, destAvatar);
    if (copiedAvatar) {
      const nextManifest = {
        ...pair.digitalHuman.manifest,
        video: destAvatar,
        voice: path.join(job.dir, "voice.wav"),
        reusedFrom: pair.digitalHuman.id,
      };
      writeJson(path.join(job.dir, "digital-human.json"), nextManifest);
      markStageReused(job, 3, `复用数字人（${pair.digitalHuman.id}）`);
      job.reuseDigitalHumanFrom = pair.digitalHuman.id;
    }
  }
}

export function runAux(job, args, label) {
  return new Promise((resolve, reject) => {
    addLog(job, 1, `… ${label}`);
    const child = spawn(process.execPath, args, {
      cwd: PIPELINE_ROOT,
      env: {
        ...process.env,
        OD_OUTPUT_DIR: job.outputRel,
        ...(job.episodeDir ? { OD_EPISODE_DIR: job.episodeDir } : {}),
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
      windowsHide: true,
    });
    let tail = "";
    const pipe = (stream) => {
      let buffer = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n|\r/);
        buffer = lines.pop() || "";
        for (const line of lines) {
          parseLine(job, 1, line);
          tail = line.trim() || tail;
        }
      });
      stream.on("end", () => {
        if (buffer) {
          parseLine(job, 1, buffer);
          tail = buffer.trim() || tail;
        }
      });
    };
    pipe(child.stdout);
    pipe(child.stderr);
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(tail || `${label}失败，退出码 ${code}`));
    });
  });
}

export function readSlidesCount(dir) {
  const slides = readJson(path.join(dir, "slides.json"), null);
  return Array.isArray(slides?.slides) ? slides.slides.length : 0;
}

export function finishJob(job, status, error = "") {
  job.status = status;
  job.finishedAt = Date.now();
  job.running = false;
  for (const stage of job.stages) {
    if (stage.status === "running") stage.status = status === "canceled" ? "canceled" : (status === "error" ? "error" : "done");
    if (stage.status === "done") stage.progress = 1;
  }
  if (status === "done") {
    const timeline = readJson(path.join(job.dir, "timeline.json"), null);
    job.duration = Number(timeline?.total) || null;
    job.segmentTotal = readSlidesCount(job.dir) || job.segmentTotal;
    const final = path.join(job.dir, "final.mp4");
    if (fileOk(final, 1024)) {
      job.finalVideo = final;
      job.size = fs.statSync(final).size;
    }
    if (!job.episodeDir) {
      syncRunToGlobal(job, ["props.json", "slides.json", "qa-report.json", "qa-contact-sheet.jpg"]);
    }
    const qaReport = readJson(path.join(job.dir, "qa-report.json"), null);
    if (qaReport && typeof qaReport === "object") {
      job.qa = {
        status: qaReport.status || "warn",
        summary: qaReport.summary || "",
        contactSheet: qaReport.contactSheet || null,
        metrics: qaReport.metrics || {},
        checks: Array.isArray(qaReport.checks) ? qaReport.checks : [],
      };
    }
    job.progress = 1;
  } else if (error) {
    job.error = error;
  }
  if (job.vsStarted) {
    const stopped = stopVoiceStudio();
    job.vsStarted = false;
    if (stopped) addLog(job, 6, "任务结束，已关闭后台 VoiceStudio 服务");
    else addLog(job, 6, "任务结束，VoiceStudio 服务已自行退出");
  }
  if (job.episodeId) {
    try {
      if (status === "done" && job.stopAt !== "preview") {
        syncEpisodeDeliverables(job.episodeId, { channelId: job.channelId || "" });
        resolveEpisodeReview(job.episodeId, {
          channelId: job.channelId || "",
          runId: job.id,
          note: "重新渲染完成后自动消警",
        });
      }
      const nextEpStatus =
        status === "done"
          ? job.stopAt === "preview"
            ? "planned"
            : "qa_review"
          : status === "canceled"
            ? "planned"
            : "error";
      const updatedEp = updateEpisode(
        job.episodeId,
        {
          status: nextEpStatus,
          activeRunId: null,
          latestRunId: job.id,
          error: status === "error" ? error || job.error || "" : "",
        },
        { channelId: job.channelId || "" },
      );
      broadcast("episode", updatedEp);
      if (status === "done" && job.stopAt !== "preview") {
        try {
          const maint = readPrivate().maintenance || {};
          if (maint.autoCleanup !== false) {
            cleanupOldEpisodes({ retentionDays: Number(maint.retentionDays ?? 7) });
          }
        } catch {}
      }
    } catch {}
  }
  persist(job);
  broadcastState();
  state.activeJob = null;
}

export function killTree(job) {
  if (!job?.child) return;
  try {
    spawn("taskkill", ["/pid", String(job.child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
  } catch {
    try {
      job.child.kill();
    } catch {}
  }
}

export function stageArgs(job, stageId, { aspect = "", tag = "" } = {}) {
  const config = job.config;
  const ui = job.ui;
  const safeZone = SAFE_ZONE_SET.has(ui?.safeZone) ? ui.safeZone : "tri-platform";
  if (stageId === 1) {
    const args = ["pipeline/01_storyboard.mjs", "--script", path.join(job.dir, "script.txt")];
    if (job.planFile) args.push("--plan", job.planFile);
    if (job.seriesTitle) args.push("--series-title", job.seriesTitle);
    if (job.seriesTagline) args.push("--series-tagline", job.seriesTagline);
    return args;
  }
  if (stageId === 2) {
    const args = [
      "pipeline/02_tts.mjs",
      "--provider", config.provider || "kaggle",
      "--gap", String(ui.gap),
      "--lead-in", String(ui.leadIn),
    ];
    if (!ui.tighten) args.push("--no-tighten");
    const vs = config.voicestudio || {};
    const pagePause = Number(vs.pagePauseSeconds);
    if (config.provider === "voicestudio" && vs.singlePass !== false && Number.isFinite(pagePause)) {
      args.push("--page-pause", String(pagePause));
    }
    return args;
  }
  if (stageId === 3) {
    const dh = ui.digitalHuman || {};
    const queuedCount = defaultQueue.snapshot().counts?.queued || 0;
    const args = [
      "pipeline/digital_human.mjs",
      "--provider", String(dh.provider || "auto"),
      "--segment-mode", String(dh.segmentMode || "full"),
      "--reference", String(dh.reference || ""),
      "--voice", path.join(job.dir, "voice.wav"),
      "--variant", DH_VARIANTS.has(dh.variant) ? dh.variant : "closeup",
      "--run-id", job.id,
      "--max-side", String(dh.maxSide || 1440),
      "--timeout", String(dh.timeoutMin || 120),
    ];
    if (dh.cropPct) args.push("--crop-pct", dh.cropPct);
    if (queuedCount > 0) args.push("--keep-lease");
    return args;
  }
  if (stageId === 4) {
    const args = ["pipeline/03_timeline.mjs", "--safe-zone", safeZone];
    if (aspect) args.push("--aspect", aspect);
    if (tag) args.push("--tag", tag);
    return args;
  }
  if (stageId === 5) {
    const args = ["pipeline/04_render.mjs"];
    if (tag) args.push("--tag", tag);
    return args;
  }
  if (stageId === 6) {
    const args = ["pipeline/05_compose.mjs"];
    if (tag) args.push("--tag", tag);
    if (job.channelId) args.push("--channel", job.channelId);
    if (job.bgm?.enabled === false) args.push("--no-bgm");
    else if (job.bgm?.mood) args.push("--bgm-mood", String(job.bgm.mood));
    if (Number.isFinite(Number(job.bgm?.volumeDb))) args.push("--bgm-volume", String(job.bgm.volumeDb));
    if (Number.isFinite(Number(job.bgm?.duckDb))) args.push("--bgm-duck", String(job.bgm.duckDb));
    return args;
  }
  if (stageId === 7) {
    const args = ["pipeline/06_qa.mjs"];
    if (tag) args.push("--tag", tag);
    return args;
  }
  if (stageId === 8) {
    const args = ["pipeline/04b_cover.mjs", "--out-dir", job.dir];
    if (job.episodeDir) {
      const pubFile = path.join(job.episodeDir, "contracts", "publish.json");
      if (fs.existsSync(pubFile)) args.push("--publish", pubFile);
    }
    return args;
  }
  const args = ["pipeline/05b_publish_pack.mjs", "--artifacts", job.dir];
  if (job.episodeDir) args.push("--episode-dir", job.episodeDir);
  else args.push("--out-dir", path.join(job.dir, "deliverables"));
  const targets = Array.isArray(job.targets) && job.targets.length ? job.targets : [ui?.aspectRatio || "9:16"];
  args.push("--targets", targets.join(","));
  return args;
}

function syncPrimaryMasterAliases(jobDir, tag, stageId) {
  if (!tag) return;
  const tagged = masterArtifactPaths(jobDir, tag);
  const base = masterArtifactPaths(jobDir, "");
  if (stageId === 4) {
    copyArtifact(tagged.props, base.props);
    copyArtifact(tagged.subtitlesAss, base.subtitlesAss);
    copyArtifact(tagged.subtitlesSrt, base.subtitlesSrt);
  } else if (stageId === 6) {
    copyArtifact(tagged.finalVideo, base.finalVideo);
  } else if (stageId === 7) {
    copyArtifact(tagged.qaReport, base.qaReport);
    copyArtifact(tagged.qaContactSheet, base.qaContactSheet);
    copyArtifact(tagged.coverFrame0, base.coverFrame0);
  }
}

export async function executeJob(job) {
  const targets = Array.isArray(job.targets) && job.targets.length
    ? job.targets
    : [job.ui?.aspectRatio || "9:16"];
  const isDualMaster = targets.length > 1;
  try {
    for (let i = 0; i < job.stages.length; i += 1) {
      const stage = job.stages[i];
      if (job.cancelRequested) break;
      if (stage.reused) {
        addLog(job, stage.id, `↺ ${stage.note || "复用上次结果"}`);
        job.progress = overall(job);
        persist(job);
        broadcastState();
        continue;
      }
      if (stage.id === 2 && job.config.provider === "voicestudio" && !job.vsStarted) {
        addLog(job, 2, "检查 VoiceStudio 后台服务…");
        const vs = await ensureVoiceStudio();
        if (vs.started) job.vsStarted = true;
        if (vs.started) addLog(job, 2, "已在后台启动 VoiceStudio 服务（任务结束后自动关闭）");
        else if (vs.ok) addLog(job, 2, "复用已在运行的 VoiceStudio 服务");
        if (!vs.ok) throw new Error(vs.error || "VoiceStudio 服务不可用");
        if (job.cancelRequested) break;
      }
      if (isDualMaster && stage.id >= 4 && stage.id <= 7) {
        for (let tIdx = 0; tIdx < targets.length; tIdx += 1) {
          if (job.cancelRequested) break;
          const aspect = targets[tIdx];
          const tag = aspectTag(aspect);
          addLog(job, stage.id, `↳ 母版 [${tag}] (${aspect})`);
          await runStage(job, stage.id, stageArgs(job, stage.id, { aspect, tag }));
          if (tIdx === 0) syncPrimaryMasterAliases(job.dir, tag, stage.id);
        }
      } else {
        const singleAspect = targets[0] || "";
        await runStage(job, stage.id, stageArgs(job, stage.id, { aspect: stage.id === 4 ? singleAspect : "" }));
      }
      if (job.cancelRequested) {
        stage.status = "canceled";
        break;
      }
      stage.status = "done";
      stage.finishedAt = Date.now();
      stage.progress = 1;
      if (stage.id === 1) {
        try {
          await runAux(job, ["pipeline/01b_preview_props.mjs"], "准备分镜画面预览");
        } catch (err) {
          addLog(job, 1, `分镜画面预览失败：${err?.message || err}`, "warn");
        }
        if (!job.episodeDir) {
          syncRunToGlobal(job, ["props.json", "slides.json", "plan.json"]);
          syncAutoSeriesFromGeneratedMeta();
        }
      }
      if (stage.id === 4 && !job.episodeDir) syncRunToGlobal(job, ["props.json", "slides.json"]);
      if (stage.id === 1 || stage.id === 2) job.segmentTotal = readSlidesCount(job.dir) || job.segmentTotal;
      job.progress = overall(job);
      persist(job);
      broadcastState();
    }
    if (job.cancelRequested) {
      finishJob(job, "canceled");
      return { status: "canceled", runId: job.id, error: "" };
    }
    finishJob(job, "done");
    return { status: "done", runId: job.id, error: "" };
  } catch (err) {
    const errMsg = err?.message || String(err);
    if (job.cancelRequested) {
      finishJob(job, "canceled");
      return { status: "canceled", runId: job.id, error: "" };
    }
    finishJob(job, "error", errMsg);
    return { status: "error", runId: job.id, error: errMsg };
  }
}

export function startJob({
  script,
  config,
  resume = true,
  forceStoryboard = false,
  forceAll = false,
  reuseVoice = true,
  reuseDigitalHuman = true,
  seriesTitle = "",
  seriesTagline = "",
  source = "ui",
  externalPlan = null,
}) {
  if (state.activeJob) throw new Error("已有任务在运行");
  const input = config || {};
  const inputUi = input.ui && typeof input.ui === "object" ? input.ui : {};
  const inputLayout = normalizeLayoutConfig(
    inputUi.layout && typeof inputUi.layout === "object"
      ? inputUi.layout
      : { layout: inputUi.layout, avatarVideo: inputUi.avatarVideo, avatarHeight: inputUi.avatarHeight },
  );
  const candidateDigitalHuman = normalizeDigitalHuman(inputUi.digitalHuman, inputLayout);
  const avatarSrcRaw = String(inputLayout.avatar?.src || "").trim();
  if (inputLayout.mode === "image" && avatarSrcRaw) {
    const ext = path.extname(avatarSrcRaw).toLowerCase();
    if (!AVATAR_IMAGE_EXTS.has(ext)) {
      throw new Error("头像模式只能选择图片素材（png / jpg / webp）");
    }
  }
  if (inputLayout.mode === "video" && avatarSrcRaw && !candidateDigitalHuman.enabled) {
    const ext = path.extname(avatarSrcRaw).toLowerCase();
    if (!AVATAR_VIDEO_EXTS.has(ext)) {
      throw new Error("数字人模式只能选择视频素材（mp4 / webm / mov / mkv）");
    }
  }
  if (candidateDigitalHuman.enabled) {
    if (!candidateDigitalHuman.reference && inputLayout.avatar.src) {
      candidateDigitalHuman.reference = inputLayout.avatar.src;
    }
    const ref = path.isAbsolute(candidateDigitalHuman.reference)
      ? candidateDigitalHuman.reference
      : path.resolve(PIPELINE_ROOT, candidateDigitalHuman.reference || "");
    if (!fileOk(ref, 1024)) throw new Error("数字人参考视频不存在，请先在创作输入里选择视频素材");
    if (!DH_VIDEO_EXTS.has(path.extname(ref).toLowerCase())) throw new Error("数字人参考必须是视频文件");
  }
  const saved = saveConfig(input);
  const digitalHuman = saved.ui.digitalHuman || candidateDigitalHuman;
  const providerCfg = saved.tts[saved.tts.provider] || {};
  const builtinVoice = saved.tts.provider === "edge"
    || (saved.tts.provider === "cosyvoice" && String(providerCfg.mode || "").toLowerCase() === "sft");
  if (!builtinVoice) {
    const voiceValue = saved.tts.provider === "indextts" || saved.tts.provider === "kaggle"
      ? providerCfg.promptWav
      : providerCfg.refWav;
    const voiceFile = voiceValue
      ? (path.isAbsolute(voiceValue) ? voiceValue : path.resolve(PIPELINE_ROOT, voiceValue))
      : "";
    if (!voiceFile || !fileOk(voiceFile, 1024)) {
      throw new Error("缺少样本声音：请先在首次配置中上传或选择你自己的声音");
    }
  }
  const text = (script || loadScript()).trim();
  if (!text) throw new Error("文案为空");
  const textHash = hashScript(text);
  fs.mkdirSync(path.dirname(SCRIPT_FILE), { recursive: true });
  fs.writeFileSync(SCRIPT_FILE, text + "\n", "utf8");
  if (seriesTitle || seriesTagline) {
    saveSeries(seriesTitle, seriesTagline, {
      scriptHash: textHash,
      autoTitle: !normalizeMultilineTitle(seriesTitle || "", 40, 3),
      autoTagline: !normalizeMultilineTitle(seriesTagline || "", 80, 3),
    });
  } else {
    const existingSeries = readJson(SERIES_FILE, null);
    if (existingSeries && existingSeries.scriptHash !== textHash) {
      saveSeries("", "", { scriptHash: textHash, autoTitle: true, autoTagline: true });
    }
  }

  const id = stamp();
  const dir = path.join(RUNS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "script.txt"), text + "\n", "utf8");
  writeJson(path.join(dir, "config.json"), { tts: saved.tts, ui: saved.ui });
  let planFile = "";
  if (externalPlan) {
    planFile = path.join(dir, "plan.input.json");
    writeJson(planFile, {
      version: planLib.PLAN_VERSION,
      ...(externalPlan.seriesTitle ? { seriesTitle: externalPlan.seriesTitle } : {}),
      ...(externalPlan.seriesTagline ? { seriesTagline: externalPlan.seriesTagline } : {}),
      meta: {
        source: "external",
        model: externalPlan.model,
        scriptHash: textHash,
        ...(externalPlan.seriesTitle ? { seriesTitle: externalPlan.seriesTitle } : {}),
        ...(externalPlan.seriesTagline ? { seriesTagline: externalPlan.seriesTagline } : {}),
        createdAt: new Date().toISOString(),
      },
      scenes: externalPlan.scenes,
    });
  }

  const outputRel = path.relative(PIPELINE_ROOT, dir).replaceAll("\\", "/");
  const job = {
    id,
    dir,
    outputRel,
    planFile,
    status: "running",
    running: true,
    source: source === "agent" ? "agent" : "ui",
    seriesTitle: normalizeMultilineTitle(seriesTitle || "", 40, 3),
    seriesTagline: normalizeMultilineTitle(seriesTagline || "", 80, 3),
    startedAt: Date.now(),
    finishedAt: null,
    progress: 0,
    stage: 0,
    note: "准备中",
    provider: saved.tts.provider,
    styleId: saved.ui.styleId,
    targets: Array.isArray(input.targets) && input.targets.length
      ? [...new Set(input.targets.filter((item) => ASPECT_RATIO_IDS.has(item)))]
      : [saved.ui.aspectRatio || "9:16"],
    bgm: input.bgm && typeof input.bgm === "object"
      ? input.bgm
      : { enabled: true, mood: "auto", volumeDb: -16, duckDb: 16 },
    renderCovers: input.renderCovers !== false,
    duration: null,
    size: null,
    finalVideo: null,
    error: "",
    cancelRequested: false,
    vsStarted: false,
    segmentTotal: 0,
    scriptPreview: text.replace(/\s+/g, " ").slice(0, 80),
    config: saved.tts,
    ui: saved.ui,
    reusedStages: [],
    reuseVoiceFrom: null,
    reuseDigitalHumanFrom: null,
    stages: buildStages(digitalHuman.enabled, {
      renderCovers: input.renderCovers !== false,
      publishPack: true,
    }).map((stage) => ({
      id: stage.id,
      name: stage.name,
      weight: stage.weight,
      status: "queued",
      progress: 0,
      startedAt: null,
      finishedAt: null,
    })),
    digitalHuman,
    logs: [],
  };
  prepareJobReuse(job, {
    resume,
    forceStoryboard,
    forceAll,
    reuseVoice: reuseVoice !== false,
    reuseDigitalHuman: reuseDigitalHuman !== false,
  });
  fs.writeFileSync(path.join(dir, "run.log"), "", "utf8");
  persist(job);
  state.currentJob = job;
  state.activeJob = job;
  broadcastState();
  job.donePromise = executeJob(job);
  return job;
}

export function buildEpisodeConfigs(channel, overrideConfig = {}, baseConfigsOverride = null) {
  const baseConfigs = baseConfigsOverride || currentConfigs();
  const ch = channel || getChannel("default");
  const isDefaultChannel = !ch || ch.id === "default";
  const vp = ch.voiceProfile || {};
  const tts = deepMerge(baseConfigs.tts, overrideConfig.tts || {});
  tts.provider = PROVIDER_IDS.has(overrideConfig.provider)
    ? overrideConfig.provider
    : isDefaultChannel
      ? PROVIDER_IDS.has(baseConfigs.tts?.provider)
        ? baseConfigs.tts.provider
        : PROVIDER_IDS.has(vp.provider)
          ? vp.provider
          : "voicestudio"
      : PROVIDER_IDS.has(vp.provider)
        ? vp.provider
        : tts.provider || "voicestudio";

  const baseUi = baseConfigs.ui || {};
  tts.gapSeconds = Number.isFinite(Number(overrideConfig.gapSeconds))
    ? Number(overrideConfig.gapSeconds)
    : isDefaultChannel
      ? Number.isFinite(Number(baseUi.gap))
        ? Number(baseUi.gap)
        : Number(tts.gapSeconds ?? vp.gapSeconds ?? 0.26)
      : Number.isFinite(Number(vp.gapSeconds))
        ? Number(vp.gapSeconds)
        : tts.gapSeconds ?? 0.26;
  if (!isDefaultChannel && vp.voice && tts.provider !== "edge") {
    const absVoice = path.isAbsolute(vp.voice) ? vp.voice : path.join(PIPELINE_ROOT, vp.voice.includes("/") ? vp.voice : path.join("assets", "voice-ref", vp.voice));
    if (fileOk(absVoice, 1024)) {
      const targetCfg = tts[tts.provider] || (tts[tts.provider] = {});
      if (tts.provider === "indextts" || tts.provider === "kaggle") targetCfg.promptWav = absVoice;
      else targetCfg.refWav = absVoice;
    }
  }

  const chDh = ch.digitalHuman || {};
  const uiOverride = overrideConfig.ui && typeof overrideConfig.ui === "object" ? overrideConfig.ui : {};
  const layout = normalizeLayoutConfig(uiOverride.layout || baseUi.layout || {});
  const digitalHuman = normalizeDigitalHuman(
    uiOverride.digitalHuman ||
      (isDefaultChannel
        ? {
            ...(baseUi.digitalHuman || {}),
            ...(baseUi.digitalHuman?.enabled === undefined && chDh.enabled !== undefined
              ? { enabled: chDh.enabled === true }
              : {}),
          }
        : {
            ...(baseUi.digitalHuman || {}),
            enabled: chDh.enabled === true,
            ...(chDh.provider ? { provider: chDh.provider } : {}),
            ...(chDh.segmentMode ? { segmentMode: chDh.segmentMode } : {}),
            ...(chDh.reference ? { reference: chDh.reference } : {}),
            ...(chDh.variant ? { variant: chDh.variant } : {}),
          }),
    layout,
  );
  if (digitalHuman.enabled) {
    layout.mode = "video";
    if (!digitalHuman.reference && layout.avatar.src) digitalHuman.reference = layout.avatar.src;
  } else if (!isDefaultChannel && !uiOverride.layout) {
    if (layout.mode === "video") layout.mode = "none";
    if (layout.avatar?.src && DH_VIDEO_EXTS.has(path.extname(String(layout.avatar.src)).toLowerCase())) {
      layout.avatar.src = "";
    }
  }
  const styleCandidate = uiOverride.styleId || (isDefaultChannel ? baseUi.styleId || ch.stylePack || ch.styleId : ch.stylePack || ch.styleId || baseUi.styleId);
  const mastheadCandidate = uiOverride.mastheadMode || (isDefaultChannel ? baseUi.mastheadMode || ch.mastheadMode : ch.mastheadMode || baseUi.mastheadMode);
  const motionCandidate = uiOverride.motion || (isDefaultChannel ? baseUi.motion || ch.motion : ch.motion || baseUi.motion);
  const aspectCandidate = uiOverride.aspectRatio || (isDefaultChannel ? baseUi.aspectRatio || ch.aspectRatio : ch.aspectRatio || baseUi.aspectRatio);
  const orientCandidate = uiOverride.photoOrientation || (isDefaultChannel ? baseUi.photoOrientation || ch.photoOrientation : ch.photoOrientation || baseUi.photoOrientation);
  const avoidTextPhotos =
    uiOverride.avoidTextPhotos !== undefined
      ? Boolean(uiOverride.avoidTextPhotos)
      : isDefaultChannel
        ? baseUi.avoidTextPhotos !== undefined
          ? Boolean(baseUi.avoidTextPhotos)
          : ch.avoidTextPhotos !== false
        : ch.avoidTextPhotos !== false;
  const ui = {
    styleId: STYLE_IDS.has(styleCandidate) || getStylePack(styleCandidate) ? styleCandidate : "amber",
    mastheadMode: MASTHEAD_MODES.has(mastheadCandidate) ? mastheadCandidate : "first",
    motion: MOTION_IDS.has(motionCandidate) ? motionCandidate : "standard",
    aspectRatio: ASPECT_RATIO_IDS.has(aspectCandidate) ? aspectCandidate : "9:16",
    photoOrientation: PHOTO_ORIENTATION_IDS.has(orientCandidate) ? orientCandidate : "match",
    avoidTextPhotos,
    asrAlign: uiOverride.asrAlign !== undefined ? Boolean(uiOverride.asrAlign) : baseUi.asrAlign === true,
    safeZone: SAFE_ZONE_SET.has(uiOverride.safeZone)
      ? uiOverride.safeZone
      : SAFE_ZONE_SET.has(ch.safeZone)
        ? ch.safeZone
        : SAFE_ZONE_SET.has(baseUi.safeZone)
          ? baseUi.safeZone
          : "tri-platform",
    layout,
    digitalHuman,
    presetId: typeof baseUi.presetId === "string" ? baseUi.presetId : "",
    gap: Number.isFinite(Number(uiOverride.gap))
      ? Number(uiOverride.gap)
      : isDefaultChannel
        ? Number(baseUi.gap ?? vp.gapSeconds ?? 0.26)
        : Number(vp.gapSeconds ?? baseUi.gap ?? 0.26),
    leadIn: Number.isFinite(Number(uiOverride.leadIn))
      ? Number(uiOverride.leadIn)
      : isDefaultChannel
        ? Number(baseUi.leadIn ?? vp.leadIn ?? 0.25)
        : Number(vp.leadIn ?? baseUi.leadIn ?? 0.25),
    tighten:
      uiOverride.tighten !== undefined
        ? Boolean(uiOverride.tighten)
        : isDefaultChannel
          ? baseUi.tighten !== undefined
            ? Boolean(baseUi.tighten)
            : vp.tighten !== false
          : vp.tighten !== false,
  };
  const overrideTargets = Array.isArray(overrideConfig.targets)
    ? overrideConfig.targets.filter((item) => ASPECT_RATIO_IDS.has(item))
    : [];
  const channelTargets = Array.isArray(ch.targets)
    ? ch.targets.filter((item) => ASPECT_RATIO_IDS.has(item))
    : [];
  const targets = [...new Set(
    overrideTargets.length
      ? overrideTargets
      : uiOverride.aspectRatio
        ? [ui.aspectRatio]
        : isDefaultChannel
          ? channelTargets.length > 1
            ? channelTargets
            : [ui.aspectRatio]
          : channelTargets.length
            ? channelTargets
            : [ui.aspectRatio],
  )];
  const bgm = {
    enabled: overrideConfig.bgm?.enabled !== undefined ? overrideConfig.bgm.enabled !== false : ch.bgm?.enabled !== false,
    mood: String(overrideConfig.bgm?.mood || ch.bgm?.mood || "auto"),
    volumeDb: Number.isFinite(Number(overrideConfig.bgm?.volumeDb))
      ? Number(overrideConfig.bgm.volumeDb)
      : Number(ch.bgm?.volumeDb ?? -16),
    duckDb: Number.isFinite(Number(overrideConfig.bgm?.duckDb))
      ? Number(overrideConfig.bgm.duckDb)
      : Number(ch.bgm?.duckDb ?? 16),
  };
  const renderCovers = overrideConfig.renderCovers !== false;
  return { tts, ui, digitalHuman, targets, bgm, renderCovers };
}

export function startEpisodeJob(
  episodeId,
  {
    channelId = "",
    stopAt = "",
    resume = true,
    forceStoryboard = false,
    forceAll = false,
    reuseVoice = true,
    reuseDigitalHuman = true,
    config: overrideConfig = {},
    source = "episode",
  } = {},
) {
  if (state.activeJob) throw new Error("已有任务在运行");
  const detail = getEpisode(episodeId, { channelId });
  if (!detail) throw new Error(`剧集不存在：${episodeId}`);
  const { episode, paths: epPaths, script, series } = detail;
  const text = String(script || "").trim();
  if (!text) throw new Error("剧集文案为空");
  const textHash = hashScript(text);

  const channel = getChannel(episode.channelId) || getChannel("default");
  const { tts, ui, digitalHuman, targets, bgm, renderCovers } = buildEpisodeConfigs(channel, overrideConfig);
  const previewOnly = stopAt === "preview";

  if (!previewOnly) {
    if (digitalHuman.enabled) {
      const ref = path.isAbsolute(digitalHuman.reference)
        ? digitalHuman.reference
        : path.resolve(PIPELINE_ROOT, digitalHuman.reference || "");
      if (!fileOk(ref, 1024)) throw new Error("数字人参考视频不存在");
      if (!DH_VIDEO_EXTS.has(path.extname(ref).toLowerCase())) throw new Error("数字人参考必须是视频文件");
    }
    const providerCfg = tts[tts.provider] || {};
    const builtinVoice =
      tts.provider === "edge" || (tts.provider === "cosyvoice" && String(providerCfg.mode || "").toLowerCase() === "sft");
    if (!builtinVoice) {
      const voiceValue = tts.provider === "indextts" || tts.provider === "kaggle" ? providerCfg.promptWav : providerCfg.refWav;
      const voiceFile = voiceValue
        ? path.isAbsolute(voiceValue)
          ? voiceValue
          : path.resolve(PIPELINE_ROOT, voiceValue)
        : "";
      if (!voiceFile || !fileOk(voiceFile, 1024)) {
        throw new Error("缺少样本声音：请先上传参考音色或改用内置音色（如 edge）");
      }
    }
  }

  const dir = epPaths.artifactsDir;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "script.txt"), `${text}\n`, "utf8");
  writeJson(path.join(dir, "config.json"), { tts, ui });
  writeJson(path.join(dir, "ui.json"), ui);
  writeJson(path.join(dir, "layout.json"), { version: 2, ...ui.layout });

  const contractPlanFile = path.join(epPaths.contractsDir, "plan.json");
  const planFile = fs.existsSync(contractPlanFile) ? contractPlanFile : "";
  const id = `${episode.id}-${stamp()}`;
  const outputRel = path.relative(PIPELINE_ROOT, dir).replaceAll("\\", "/");
  const seriesTitle = series?.autoTitle ? "" : normalizeMultilineTitle(series?.title || "", 40, 3);
  const seriesTagline = series?.autoTagline ? "" : normalizeMultilineTitle(series?.tagline || "", 80, 3);

  const job = {
    id,
    dir,
    outputRel,
    episodeDir: epPaths.root,
    episodeId: episode.id,
    channelId: episode.channelId,
    stopAt: previewOnly ? "preview" : "",
    scriptHash: textHash,
    planFile,
    status: "running",
    running: true,
    source: source === "agent" ? "agent" : "episode",
    seriesTitle,
    seriesTagline,
    startedAt: Date.now(),
    finishedAt: null,
    progress: 0,
    stage: 0,
    note: previewOnly ? "预生成分镜与预览…" : "准备中",
    provider: tts.provider,
    styleId: ui.styleId,
    targets,
    bgm,
    renderCovers,
    duration: null,
    size: null,
    finalVideo: null,
    error: "",
    cancelRequested: false,
    vsStarted: false,
    segmentTotal: 0,
    scriptPreview: text.replace(/\s+/g, " ").slice(0, 80),
    config: tts,
    ui,
    reusedStages: [],
    reuseVoiceFrom: null,
    reuseDigitalHumanFrom: null,
    stages: buildStages(digitalHuman.enabled, {
      stopAt: previewOnly ? "preview" : "",
      renderCovers,
      publishPack: true,
    }).map((stage) => ({
      id: stage.id,
      name: stage.name,
      weight: stage.weight,
      status: "queued",
      progress: 0,
      startedAt: null,
      finishedAt: null,
    })),
    digitalHuman,
    logs: [],
  };

  prepareJobReuse(job, {
    resume,
    forceStoryboard: forceStoryboard || Boolean(planFile),
    forceAll,
    reuseVoice: reuseVoice !== false,
    reuseDigitalHuman: reuseDigitalHuman !== false,
  });
  fs.writeFileSync(path.join(dir, "run.log"), "", "utf8");
  persist(job);

  try {
    const runningEp = updateEpisode(
      episode.id,
      { status: "running", activeRunId: job.id, error: "" },
      { channelId: episode.channelId },
    );
    broadcast("episode", runningEp);
  } catch {}

  state.currentJob = job;
  state.activeJob = job;
  broadcastState();
  job.donePromise = executeJob(job);
  return job;
}

export function startAgentJob(spec = {}) {
  let text = String(spec.script || "").trim();
  if (!text && spec.scriptFile) {
    const file = path.resolve(PIPELINE_ROOT, String(spec.scriptFile));
    if (!isInsideDir(file, PIPELINE_ROOT)) throw new Error("scriptFile 必须位于项目内");
    if (!fileOk(file, 2)) throw new Error(`找不到文案文件：${spec.scriptFile}`);
    text = fs.readFileSync(file, "utf8").trim();
  }
  if (!text) throw new Error("Job Spec 缺少 script 或 scriptFile");

  let externalPlan = null;
  let rawPlan = spec.plan && typeof spec.plan === "object" && !Array.isArray(spec.plan) ? spec.plan : null;
  if (!rawPlan && spec.planFile) {
    const planFilePath = path.resolve(PIPELINE_ROOT, String(spec.planFile));
    if (!isInsideDir(planFilePath, PIPELINE_ROOT)) throw new Error("planFile 必须位于项目内");
    if (!fileOk(planFilePath, 2)) throw new Error(`找不到分镜文件：${spec.planFile}`);
    try {
      rawPlan = JSON.parse(fs.readFileSync(planFilePath, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      throw new Error(`无法解析 planFile：${err?.message || err}`);
    }
  }
  if (rawPlan) {
    const planBody = rawPlan?.plan && typeof rawPlan.plan === "object" ? rawPlan.plan : rawPlan;
    const sentences = splitScriptSentences(text);
    const detailed = planLib.normalizePlanDetailed(planBody, sentences.length);
    if (!detailed.ok || !detailed.scenes) {
      const bounds = planLib.sceneCountBounds(sentences.length);
      const reason = detailed.errors?.[0] || `需要 ${bounds.min}-${bounds.max} 幕，sentences 从 1 开始连续覆盖全部 ${sentences.length} 句，且每幕有 title。`;
      throw new Error(`外部导演方案不合格：${reason}`);
    }
    externalPlan = {
      model: String(rawPlan?.model || planBody?.meta?.model || "agent").slice(0, 60),
      seriesTitle: detailed.seriesTitle || "",
      seriesTagline: detailed.seriesTagline || "",
      scenes: detailed.scenes,
    };
  }
  const base = ttsMerged();
  const prevUi = readJson(UI_CONFIG, {});
  const provider = PROVIDER_IDS.has(spec.provider) ? spec.provider : base.provider || "voicestudio";
  const uiIn = spec.ui && typeof spec.ui === "object" ? spec.ui : {};
  const prevAi = privateAi() || readJson(AI_CONFIG, {});
  const aiIn = spec.ai && typeof spec.ai === "object" ? spec.ai : {};
  const brief = String(spec.aiBrief || aiIn.brief || "").trim();
  const styleId = spec.stylePack || uiIn.styleId || spec.styleId || prevUi.styleId;
  const mastheadMode = uiIn.mastheadMode || spec.mastheadMode || prevUi.mastheadMode;
  const motion = uiIn.motion || spec.motion || prevUi.motion;
  const aspectRatio = uiIn.aspectRatio || spec.aspectRatio || prevUi.aspectRatio;
  const photoOrientation = uiIn.photoOrientation || spec.photoOrientation || prevUi.photoOrientation;
  const safeZone = uiIn.safeZone || spec.safeZone || prevUi.safeZone || "tri-platform";
  const targetsIn = Array.isArray(spec.targets) ? spec.targets.filter((item) => ASPECT_RATIO_IDS.has(item)) : [];
  const gap = Number(spec.gapSeconds ?? uiIn.gap ?? base.gapSeconds ?? 0.26);
  const config = {
    provider,
    voice: String(spec.voice || ""),
    gapSeconds: gap,
    targets: targetsIn.length ? [...new Set(targetsIn)] : [ASPECT_RATIO_IDS.has(aspectRatio) ? aspectRatio : "9:16"],
    renderCovers: spec.renderCovers !== false,
    bgm: spec.bgm && typeof spec.bgm === "object" ? spec.bgm : undefined,
    ui: {
      styleId: STYLE_IDS.has(styleId) || getStylePack(styleId) ? styleId : "amber",
      mastheadMode: MASTHEAD_MODES.has(mastheadMode) ? mastheadMode : "first",
      motion: MOTION_IDS.has(motion) ? motion : "standard",
      aspectRatio: ASPECT_RATIO_IDS.has(aspectRatio) ? aspectRatio : "9:16",
      photoOrientation: PHOTO_ORIENTATION_IDS.has(photoOrientation) ? photoOrientation : "match",
      safeZone: SAFE_ZONE_SET.has(safeZone) ? safeZone : "tri-platform",
      avoidTextPhotos:
        uiIn.avoidTextPhotos !== undefined
          ? Boolean(uiIn.avoidTextPhotos)
          : spec.avoidTextPhotos !== undefined
            ? Boolean(spec.avoidTextPhotos)
            : prevUi.avoidTextPhotos !== false,
      asrAlign:
        uiIn.asrAlign !== undefined
          ? Boolean(uiIn.asrAlign)
          : spec.asrAlign !== undefined
            ? Boolean(spec.asrAlign)
            : prevUi.asrAlign === true,
      layout: spec.layout && typeof spec.layout === "object" ? spec.layout : uiIn.layout || prevUi.layout,
      digitalHuman: spec.digitalHuman && typeof spec.digitalHuman === "object"
        ? spec.digitalHuman
        : uiIn.digitalHuman || prevUi.digitalHuman,
      gap,
      leadIn: Number(spec.leadIn ?? uiIn.leadIn ?? prevUi.leadIn ?? 0.25),
      tighten: spec.tighten !== false && uiIn.tighten !== false,
    },
    ai: {
      ...prevAi,
      ...aiIn,
      enabled: brief ? true : aiIn.enabled !== false && (aiIn.enabled === true || prevAi.enabled === true),
      extraPrompt: [prevAi.extraPrompt, brief].filter(Boolean).join("；").slice(0, 800),
    },
    kaggle: spec.tts?.kaggle,
    cosyvoice: spec.tts?.cosyvoice,
    voicestudio: spec.tts?.voicestudio,
    local3: spec.tts?.local3,
    indextts: spec.tts?.indextts,
    edge: spec.tts?.edge,
  };
  return startJob({
    script: text,
    config,
    resume: spec.resume !== false,
    forceStoryboard: spec.forceStoryboard === true || spec.forceAll === true || Boolean(externalPlan),
    forceAll: spec.forceAll === true,
    reuseVoice: spec.reuseVoice !== false,
    reuseDigitalHuman: spec.reuseDigitalHuman !== false,
    seriesTitle: spec.seriesTitle || "",
    seriesTagline: spec.seriesTagline || "",
    source: "agent",
    externalPlan,
  });
}

export function listRuns() {
  try {
    return fs.readdirSync(RUNS_DIR)
      .map((id) => readJson(path.join(RUNS_DIR, id, "job.json"), null))
      .filter(Boolean)
      .map((job) => ({
        id: job.id,
        status: job.status,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        provider: job.provider,
        styleId: job.styleId,
        duration: job.duration,
        size: job.size,
        error: job.error || "",
        scriptPreview: job.scriptPreview || "",
        progress: job.progress || 0,
      }))
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  } catch {
    return [];
  }
}

export function renderSummary() {
  const props = readJson(path.join(PIPELINE_ROOT, "output", "props.json"), null);
  const scenes = props?.scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) return null;
  const fps = Number(props?.meta?.fps) || 30;
  const frames = scenes.reduce((sum, s) => sum + (Number(s.durationInFrames) || 0), 0);
  const seconds = Number(props?.meta?.totalSeconds) || frames / fps;
  const photoLayouts = new Set(["hero", "band", "number", "closing"]);
  return {
    scenes: scenes.length,
    photos: scenes.filter((s) => s.photo && photoLayouts.has(s.layout)).length,
    seconds: Math.round(seconds * 10) / 10,
    layouts: scenes.map((s) => s.layout),
    planner: props?.meta?.planner || "heuristic",
    builtAt: props?.meta?.createdAt || null,
  };
}

export function bootstrap() {
  hydrateGlobalFromLatestRun();
  const { tts, ui, ai } = currentConfigs();
  const runs = listRuns();
  const latest = state.currentJob
    ? publicJob(state.currentJob)
    : (runs[0] ? readJson(path.join(RUNS_DIR, runs[0].id, "job.json"), null) : null);
  return {
    pipelineRoot: PIPELINE_ROOT,
    scriptFile: path.relative(PIPELINE_ROOT, SCRIPT_FILE).replaceAll("\\", "/"),
    runtime: runtimeState(),
    setup: setupState(),
    workbuddy: workbuddyPublic(),
    env: envStatus(tts),
    config: { ...tts, ui, ai },
    channels: listChannels(),
    episodes: listEpisodes(),
    queue: defaultQueue.snapshot(),
    script: loadScript(),
    series: syncAutoSeriesFromGeneratedMeta(),
    voices: listVoices(),
    avatars: listAvatars(),
    materials: listMaterials(),
    safeZones: listSafeZonePresets(),
    bgmLibraryCount: scanBgmLibrary().length,
    layoutPresets: readPresets(),
    stylePacks: listStylePacks(),
    motion: motionState(),
    promptRules: promptLib.readPromptRules(),
    prep: prepState(),
    runPlan: computeRunPlan(tts, ui),
    runs,
    render: renderSummary(),
    active: state.activeJob ? publicJob(state.activeJob) : null,
    latest,
  };
}

export async function releaseIdleAutoDlLease() {
  const leaseFile = path.join(PIPELINE_ROOT, "output", ".autodl-lease.json");
  if (!fs.existsSync(leaseFile)) return { stopped: false };
  const priv = readPrivate();
  const autodl = priv.autodl || {};
  const tokenEnv = String(autodl.tokenEnv || "AUTODL_DEV_TOKEN").trim();
  const devToken = String(autodl.devToken || process.env[tokenEnv] || "").trim();
  const mgr = createAutoDlLeaseManager({
    leaseFile,
    client: devToken ? createAutoDlClient({ apiBase: autodl.apiBase, devToken }) : null,
  });
  return mgr.stopNow().catch(() => ({ stopped: false }));
}

defaultQueue.setExecutor(
  (item, { onJobCreated } = {}) => {
    let job;
    if (item.kind === "episode" && item.episodeId) {
      job = startEpisodeJob(item.episodeId, {
        channelId: item.channelId || "",
        stopAt: item.stopAt || "",
        ...(item.options || {}),
      });
    } else if (item.payload?.source === "agent") {
      job = startAgentJob(item.payload.spec || {});
    } else {
      job = startJob(item.payload || {});
    }
    if (typeof onJobCreated === "function") onJobCreated(job);
    return Promise.resolve(job.donePromise).finally(async () => {
      const remaining = defaultQueue.snapshot().counts?.queued || 0;
      if (remaining === 0) {
        await releaseIdleAutoDlLease();
      }
    });
  },
  () => {
    if (state.activeJob) {
      state.activeJob.cancelRequested = true;
      killTree(state.activeJob);
    }
  },
);
