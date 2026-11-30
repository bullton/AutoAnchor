import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import {
  chromeCandidates,
  mergeTtsConfig,
  privateAi,
  privatePaths,
  readPrivate,
  setupState,
  venvPython,
  writePrivate,
} from "../../pipeline/private.mjs";
import { getStylePack } from "../../pipeline/style-packs.mjs";
import {
  AI_CONFIG,
  ASPECT_RATIO_IDS,
  AVATAR_DIR,
  AVATAR_EXTS,
  AVATAR_VIDEO_EXTS,
  LAYOUT_CONFIG,
  MASTHEAD_MODES,
  MOTION_IDS,
  PHOTO_ORIENTATION_IDS,
  PIPELINE_ROOT,
  PRESET_FILE,
  PROVIDER_IDS,
  PYTHON,
  STYLE_IDS,
  TTS_CONFIG,
  UI_CONFIG,
  VOICE_DIR,
  avatarSrc,
  binOk,
  clampNum,
  deepMerge,
  fileOk,
  normalizeDigitalHuman,
  normalizeLayoutConfig,
  readJson,
  state,
  writeJson,
} from "../context.mjs";

export function readPresets() {
  const data = readJson(PRESET_FILE, []);
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item && typeof item.id === "string" && item.config)
    .map((item) => ({
      id: String(item.id).slice(0, 60),
      name: String(item.name || "未命名预设").slice(0, 40),
      createdAt: Number(item.createdAt) || null,
      config: normalizeLayoutConfig(item.config),
    }));
}

export function writePresets(list) {
  writeJson(PRESET_FILE, list.slice(0, 40));
}

export function listVoices() {
  try {
    return fs.readdirSync(VOICE_DIR)
      .filter((name) => /\.(wav|mp3|m4a|flac)$/i.test(name) && !name.startsWith("_upload-"))
      .map((name) => {
        const stat = fs.statSync(path.join(VOICE_DIR, name));
        return { name, size: stat.size, mtime: stat.mtimeMs };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export function listAvatars() {
  try {
    return fs
      .readdirSync(AVATAR_DIR)
      .filter((name) => AVATAR_EXTS.has(path.extname(name).toLowerCase()))
      .map((name) => {
        const stat = fs.statSync(path.join(AVATAR_DIR, name));
        const ext = path.extname(name).toLowerCase();
        return {
          name,
          src: avatarSrc(name),
          kind: AVATAR_VIDEO_EXTS.has(ext) ? "video" : "image",
          size: stat.size,
          mtime: stat.mtimeMs,
        };
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

export function ttsBase() {
  return readJson(TTS_CONFIG, {});
}

export function clampVoicestudioConfig(vs) {
  if (!vs || typeof vs !== "object") return vs;
  const out = { ...vs };
  const raw = Number(out.chunkChars);
  out.chunkChars = Number.isFinite(raw) && raw > 0 ? Math.min(130, Math.max(50, Math.round(raw))) : 100;
  return out;
}

export function ttsMerged() {
  const merged = mergeTtsConfig(ttsBase(), readPrivate());
  if (merged.voicestudio) merged.voicestudio = clampVoicestudioConfig(merged.voicestudio);
  return merged;
}

export function kaggleToken() {
  const priv = readPrivate();
  const kaggle = priv.kaggle || {};
  if (String(kaggle.username || "").trim() && String(kaggle.key || kaggle.token || "").trim()) return true;
  const local = privatePaths(priv);
  const dirs = [
    local.kaggleConfigDir,
    process.env.KAGGLE_CONFIG_DIR || "",
    path.join(os.homedir(), ".kaggle"),
  ].filter(Boolean);
  return dirs.some((dir) => ["access_token", "kaggle.json"].some((name) => fileOk(path.join(dir, name), 20)));
}

export function gpuName() {
  if (state.gpuCache !== undefined) return state.gpuCache;
  try {
    const out = execFileSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], {
      encoding: "utf8",
      timeout: 3000,
      windowsHide: true,
    }).trim().split(/\r?\n/)[0];
    state.gpuCache = out || "未知";
    return state.gpuCache;
  } catch {
    if (process.platform === "darwin") {
      try {
        const out = execFileSync("system_profiler", ["SPDisplaysDataType"], { encoding: "utf8", timeout: 8000 });
        const chip = String(out).match(/Chipset Model:\s*(.+)/)?.[1]?.trim();
        if (chip) {
          state.gpuCache = `${chip}（Metal）`;
          return state.gpuCache;
        }
      } catch {}
    }
    try {
      const out = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name"],
        { encoding: "utf8", timeout: 8000, windowsHide: true },
      );
      const names = out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const pick = names.find((name) => /NVIDIA/i.test(name)) || names.find((name) => /AMD|Radeon|Intel/i.test(name)) || names[0];
      state.gpuCache = pick || "未检测";
      return state.gpuCache;
    } catch {
      state.gpuCache = "未检测";
      return state.gpuCache;
    }
  }
}

export function voicestudioBase() {
  const tts = ttsMerged();
  return String(tts.voicestudio?.apiBase || "http://127.0.0.1:3900").replace(/\/+$/, "");
}

export async function probeVoiceStudio() {
  const base = voicestudioBase();
  try {
    const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2500) });
    const data = res.ok ? await res.json().catch(() => ({})) : null;
    state.vsStatus = res.ok
      ? { ok: true, text: data?.engine ? `已连接 · ${data.engine}` : "已连接", checkedAt: Date.now() }
      : { ok: false, text: "未启动", checkedAt: Date.now() };
  } catch {
    state.vsStatus = { ok: false, text: "未启动", checkedAt: Date.now() };
  }
  return { ...state.vsStatus, base };
}

export function voicestudioPort() {
  try {
    const url = new URL(voicestudioBase());
    return Number(url.port) || (url.protocol === "https:" ? 443 : 80);
  } catch {
    return 3900;
  }
}

export function stopVoiceStudio() {
  const port = voicestudioPort();
  try {
    const out = execFileSync("powershell.exe", [
      "-NoProfile",
      "-Command",
      `$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { taskkill /PID $($c.OwningProcess) /T /F | Out-Null; 'killed' } else { 'none' }`,
    ], { encoding: "utf8", timeout: 20000, windowsHide: true });
    return /killed/.test(out);
  } catch {
    return false;
  }
}

export function launchVoiceStudio() {
  const root = privatePaths().voiceStudioRoot;
  const spec = readJson(path.join(root, "server.env.json"), null);
  if (!spec?.python || !fileOk(spec.python, 1024)) {
    return { ok: false, error: "缺少 VoiceStudio 启动配置或 Python 环境" };
  }
  const port = Number(spec.port) || 3900;
  const logDir = path.join(root, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const outFd = fs.openSync(path.join(logDir, "server.out.log"), "a");
  const errFd = fs.openSync(path.join(logDir, "server.err.log"), "a");
  try {
    const child = spawn(
      spec.python,
      ["-m", "uvicorn", "main:app", "--app-dir", "backend", "--host", "127.0.0.1", "--port", String(port)],
      {
        cwd: root,
        env: { ...process.env, ...(spec.env || {}) },
        detached: true,
        stdio: ["ignore", outFd, errFd],
        windowsHide: true,
      },
    );
    child.unref();
  } catch (err) {
    return { ok: false, error: err?.message || "启动失败" };
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
  }
  return { ok: true };
}

export async function ensureVoiceStudio() {
  const current = await probeVoiceStudio();
  if (current.ok) return { ok: true, started: false };
  const launch = launchVoiceStudio();
  if (!launch.ok) return { ok: false, started: false, error: launch.error };
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const status = await probeVoiceStudio();
    if (status.ok) return { ok: true, started: true };
  }
  return { ok: false, started: true, error: "VoiceStudio 启动超时" };
}

export function envStatus(tts) {
  const local = privatePaths();
  const cosy = tts.cosyvoice || {};
  const modelDir = path.resolve(cosy.modelPath || local.cosyvoiceModel);
  const cosyReady = ["llm.pt", "flow.pt", "hift.pt", "speech_tokenizer_v2.onnx"]
    .every((name) => fileOk(path.join(modelDir, name), 1024));
  const inde = tts.indextts || {};
  const indeRepo = path.resolve(inde.repoPath || local.indexttsRepo);
  const indeReady = fileOk(path.join(inde.modelDir || local.indexttsModel || path.join(indeRepo, "checkpoints"), "config.yaml"));
  const kaggleBin = path.resolve(local.kaggleBin || inde.kaggleBin || "kaggle");
  const hasToken = kaggleToken();
  const kaggleReady = hasToken && binOk(kaggleBin);
  const cosyInstalled = fs.existsSync(modelDir);
  const vsInstalled = fs.existsSync(local.voiceStudioRoot);
  const indeRoot = inde.repoPath || local.indexttsRepo;
  const indeInstalled = Boolean(indeRoot) && fs.existsSync(path.resolve(indeRoot));
  return [
    { key: "node", label: "Node", ok: true, text: process.version },
    { key: "python", label: "Python", ok: fileOk(PYTHON, 1024), text: fileOk(PYTHON, 1024) ? "已就绪" : "未找到" },
    { key: "gpu", label: "GPU", ok: gpuName() !== "未检测", text: gpuName() },
    { key: "kaggle", label: "Kaggle", ok: kaggleReady, text: hasToken ? (kaggleReady ? "已连接" : "缺少 CLI") : "缺少凭据" },
    {
      key: "cosyvoice",
      label: "CosyVoice",
      ok: cosyReady,
      text: cosyReady ? "模型完整" : cosyInstalled ? "模型不完整" : "未安装（可选）",
    },
    {
      key: "voicestudio",
      label: "VoiceStudio",
      ok: state.vsStatus.ok,
      text: state.vsStatus.ok ? state.vsStatus.text : vsInstalled ? state.vsStatus.text : "未安装（可选）",
    },
    {
      key: "indextts",
      label: "IndexTTS",
      ok: indeReady,
      text: indeReady ? "本机可用" : indeInstalled ? "未就绪" : "未安装（可选）",
    },
  ];
}

export const COSY_FILES = ["llm.pt", "flow.pt", "hift.pt", "speech_tokenizer_v2.onnx"];

export function providerReady(key, local = privatePaths(), tts = ttsMerged()) {
  if (key === "edge") return true;
  if (key === "voicestudio") return fs.existsSync(path.join(local.voiceStudioRoot, "server.env.json"));
  if (key === "cosyvoice") {
    const dir = path.resolve(tts.cosyvoice?.modelPath || local.cosyvoiceModel);
    return COSY_FILES.every((name) => fileOk(path.join(dir, name), 1024));
  }
  if (key === "local3") {
    const dir = path.resolve(tts.local3?.modelDir || tts.local3?.modelPath || path.join(local.modelsRoot, "Fun-CosyVoice3-0.5B"));
    return COSY_FILES.every((name) => fileOk(path.join(dir, name), 1024));
  }
  if (key === "indextts") {
    const repo = path.resolve(tts.indextts?.repoPath || local.indexttsRepo || "");
    const dir = path.resolve(tts.indextts?.modelDir || local.indexttsModel || path.join(repo, "checkpoints"));
    return fileOk(path.join(dir, "config.yaml"));
  }
  if (key === "kaggle") {
    const bin = path.resolve(local.kaggleBin || tts.kaggle?.kaggleBin || "kaggle");
    return binOk(bin) && kaggleToken();
  }
  return false;
}

export function providerReason(key, local = privatePaths()) {
  if (key === "edge") return "";
  if (key === "voicestudio") return `未找到 ${path.join(local.voiceStudioRoot, "server.env.json")}`;
  if (key === "cosyvoice") return "CosyVoice2 权重不完整";
  if (key === "local3") return "CosyVoice3 权重不完整";
  if (key === "indextts") return "IndexTTS 未安装或模型不完整";
  if (key === "kaggle") return "缺少 Kaggle CLI 或凭据";
  return "未知方案";
}

export function recommendedProvider() {
  return ["voicestudio", "local3", "cosyvoice", "indextts", "kaggle"].find((key) => providerReady(key)) || "edge";
}

export function sanitizeAi(raw = {}) {
  const base = String(raw.baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  const envName = /^[A-Z][A-Z0-9_]{2,}$/;
  let keyEnv = String(raw.keyEnv || "OPENAI_API_KEY").trim() || "OPENAI_API_KEY";
  let apiKey = String(raw.apiKey || "").trim();
  if (!apiKey && keyEnv && !envName.test(keyEnv)) {
    apiKey = keyEnv;
    keyEnv = "OPENAI_API_KEY";
  }
  const rawMax = Number(raw.maxTokens);
  return {
    enabled: raw.enabled === true,
    baseUrl: /^https?:\/\//i.test(base) ? base : "https://api.openai.com/v1",
    model: String(raw.model || "gpt-4o-mini").trim() || "gpt-4o-mini",
    keyEnv,
    apiKey,
    temperature: Math.min(2, Math.max(0, Number(raw.temperature ?? 0.4) || 0)),
    maxTokens: Math.min(16000, Math.max(400, !Number.isFinite(rawMax) || rawMax <= 0 || rawMax === 2400 ? 6144 : rawMax)),
    extraPrompt: String(raw.extraPrompt || "").slice(0, 800),
  };
}

export function maskAi(raw = {}) {
  const ai = sanitizeAi(raw);
  const hasApiKey = Boolean(String(ai.apiKey || process.env[ai.keyEnv || ""] || "").trim());
  return { ...ai, apiKey: "", hasApiKey };
}

export const PRIVATE_TTS_FIELDS = new Set([
  "repoPath",
  "python",
  "modelDir",
  "vendorPath",
  "modelPath",
  "enginePython",
  "dspBackendDir",
  "kaggleBin",
  "refWav",
  "promptWav",
  "refText",
  "profileId",
]);

export function stripPrivateTts(tts = {}) {
  const out = JSON.parse(JSON.stringify(tts));
  for (const value of Object.values(out)) {
    if (!value || typeof value !== "object") continue;
    for (const key of PRIVATE_TTS_FIELDS) {
      if (key in value) value[key] = "";
    }
  }
  return out;
}

export function publicVoicePath(file) {
  const text = String(file || "").trim();
  if (!text) return "";
  if (!path.isAbsolute(text)) return text.replaceAll("\\", "/");
  const rel = path.relative(PIPELINE_ROOT, text);
  return rel.startsWith("..") ? text : rel.replaceAll("\\", "/");
}

export function currentConfigs() {
  const tts = ttsMerged();
  const ui = readJson(UI_CONFIG, {});
  const layout = normalizeLayoutConfig(
    ui.layout && typeof ui.layout === "object"
      ? ui.layout
      : { layout: ui.layout, avatarVideo: ui.avatarVideo, avatarHeight: ui.avatarHeight },
  );
  return {
    tts,
    ai: maskAi(privateAi() || readJson(AI_CONFIG, {})),
    ui: {
      styleId: STYLE_IDS.has(ui.styleId) || getStylePack(ui.styleId) ? ui.styleId : "amber",
      mastheadMode: MASTHEAD_MODES.has(ui.mastheadMode) ? ui.mastheadMode : "first",
      motion: MOTION_IDS.has(ui.motion) ? ui.motion : "standard",
      aspectRatio: ASPECT_RATIO_IDS.has(ui.aspectRatio) ? ui.aspectRatio : "9:16",
      photoOrientation: PHOTO_ORIENTATION_IDS.has(ui.photoOrientation) ? ui.photoOrientation : "match",
      avoidTextPhotos: ui.avoidTextPhotos !== false,
      asrAlign: ui.asrAlign === true,
      layout,
      digitalHuman: normalizeDigitalHuman(ui.digitalHuman, layout),
      presetId: ui.presetId || "",
      gap: Number.isFinite(Number(ui.gap)) ? Number(ui.gap) : 0.26,
      leadIn: Number.isFinite(Number(ui.leadIn)) ? Number(ui.leadIn) : 0.25,
      tighten: ui.tighten !== false,
    },
  };
}

export function saveConfig(payload) {
  const before = ttsBase();
  const tts = deepMerge({}, before);
  const provider = PROVIDER_IDS.has(payload.provider) ? payload.provider : tts.provider || "kaggle";
  tts.provider = provider;
  const speakRate = Number(payload.speakRate);
  if (Number.isFinite(speakRate) && speakRate > 0) tts.speakRate = speakRate;
  const uiIn = payload.ui || {};
  const gap = Number(payload.gapSeconds);
  tts.gapSeconds = Number.isFinite(gap) ? gap : (Number(uiIn.gap) || 0.26);

  const voice = payload.voice || "";
  for (const key of ["kaggle", "cosyvoice", "voicestudio", "local3", "indextts", "edge"]) {
    if (payload[key]) tts[key] = deepMerge(tts[key], payload[key]);
  }
  if (tts.voicestudio) tts.voicestudio = clampVoicestudioConfig(tts.voicestudio);
  if (voice && provider !== "edge") {
    const absVoice = path.isAbsolute(voice) ? voice : path.join(VOICE_DIR, voice);
    const voicePath = publicVoicePath(absVoice);
    const prev = ttsMerged();
    const prevCfg = prev[provider] || {};
    const prevVoice = prevCfg.refWav || prevCfg.promptWav || "";
    const prevAbs = prevVoice
      ? (path.isAbsolute(prevVoice) ? prevVoice : path.join(PIPELINE_ROOT, prevVoice))
      : "";
    const sameVoice = Boolean(prevAbs && path.resolve(prevAbs) === path.resolve(absVoice));
    let refText = "";
    try {
      refText = fs.readFileSync(absVoice.replace(/\.[^.]+$/, ".txt"), "utf8").trim();
    } catch {}
    if (!refText && sameVoice) refText = String(prevCfg.refText || "").trim();
    writePrivate({
      tts: {
        kaggle: { promptWav: voicePath },
        cosyvoice: { refWav: voicePath, refText },
        voicestudio: { refWav: voicePath, refText },
        local3: { refWav: voicePath, refText },
        indextts: { promptWav: voicePath },
      },
    });
  }
  const publicTts = stripPrivateTts(tts);
  writeJson(TTS_CONFIG, publicTts);

  const layout = normalizeLayoutConfig(
    uiIn.layout && typeof uiIn.layout === "object"
      ? uiIn.layout
      : { layout: uiIn.layout, avatarVideo: uiIn.avatarVideo, avatarHeight: uiIn.avatarHeight },
  );
  const digitalHuman = normalizeDigitalHuman(uiIn.digitalHuman, layout);
  if (digitalHuman.enabled) {
    layout.mode = "video";
    if (!digitalHuman.reference && layout.avatar.src) digitalHuman.reference = layout.avatar.src;
  } else if (layout.mode === "video") {
    layout.mode = layout.avatar?.src ? "image" : "none";
  }
  const ui = {
    styleId: STYLE_IDS.has(uiIn.styleId) || getStylePack(uiIn.styleId) ? uiIn.styleId : "amber",
    mastheadMode: MASTHEAD_MODES.has(uiIn.mastheadMode) ? uiIn.mastheadMode : "first",
    motion: MOTION_IDS.has(uiIn.motion) ? uiIn.motion : "standard",
    aspectRatio: ASPECT_RATIO_IDS.has(uiIn.aspectRatio) ? uiIn.aspectRatio : "9:16",
    photoOrientation: PHOTO_ORIENTATION_IDS.has(uiIn.photoOrientation) ? uiIn.photoOrientation : "match",
    avoidTextPhotos: uiIn.avoidTextPhotos !== false,
    asrAlign: uiIn.asrAlign === true,
    layout,
    digitalHuman,
    presetId: typeof uiIn.presetId === "string" ? uiIn.presetId : "",
    gap: Number.isFinite(Number(uiIn.gap)) ? Number(uiIn.gap) : 0.26,
    leadIn: Number.isFinite(Number(uiIn.leadIn)) ? Number(uiIn.leadIn) : 0.25,
    tighten: uiIn.tighten !== false,
  };
  writeJson(UI_CONFIG, ui);
  writeJson(LAYOUT_CONFIG, { version: 2, ...ui.layout });

  const prevAi = privateAi() || readJson(AI_CONFIG, {});
  const aiIn = payload.ai || {};
  const aiKey = String(aiIn.apiKey || "").trim();
  const ai = sanitizeAi({
    ...prevAi,
    ...aiIn,
    apiKey: aiKey || prevAi.apiKey || "",
  });
  writePrivate({ ai, source: readPrivate().source || "manual" });
  writeJson(AI_CONFIG, { ...ai, apiKey: "" });
  return { tts: ttsMerged(), ui, ai: maskAi(ai) };
}

export function workbuddyCandidates() {
  const home = os.homedir();
  const appData = process.env.APPDATA || "";
  const localAppData = process.env.LOCALAPPDATA || "";
  return [
    process.env.OD_WORKBUDDY_MODELS,
    path.join(home, ".workbuddy", "models.json"),
    path.join(home, ".workbuddy-ai", "models.json"),
    ...(appData ? [path.join(appData, "WorkBuddy", "models.json"), path.join(appData, "workbuddy", "models.json")] : []),
    ...(localAppData ? [path.join(localAppData, "WorkBuddy", "models.json")] : []),
  ].filter(Boolean);
}

export function collectWorkbuddyModels(data) {
  const out = [];
  const seen = new Set();
  const add = (entry, inherited = {}) => {
    if (!entry || typeof entry !== "object") return;
    const model = String(entry.model || entry.modelId || entry.id || entry.name || "").trim();
    const baseUrl = String(entry.baseUrl || entry.base_url || entry.endpoint || inherited.baseUrl || "").trim().replace(/\/+$/, "");
    if (!model || !/^https?:\/\//i.test(baseUrl)) return;
    const key = `${baseUrl}|${model}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: `wb-${out.length}`,
      name: String(entry.label || entry.name || inherited.label || model).slice(0, 60),
      model,
      baseUrl,
      apiKey: String(entry.apiKey || entry.api_key || entry.key || inherited.apiKey || ""),
    });
  };
  const walk = (node, inherited = {}, depth = 0) => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, inherited, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const baseUrl = node.baseUrl || node.base_url || node.endpoint || inherited.baseUrl;
    const apiKey = node.apiKey || node.api_key || node.key || inherited.apiKey;
    const label = node.label || node.name || inherited.label;
    if (node.models && Array.isArray(node.models)) {
      for (const item of node.models) {
        if (typeof item === "string") add({ model: item }, { baseUrl, apiKey, label });
        else add(item, { baseUrl, apiKey, label });
      }
    }
    if (typeof node.model === "string") add(node, { baseUrl, apiKey, label });
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") walk(value, { baseUrl, apiKey, label }, depth + 1);
    }
  };
  walk(data);
  return out;
}

export function readWorkbuddyModels() {
  for (const file of workbuddyCandidates()) {
    if (!fileOk(file, 2)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      const models = collectWorkbuddyModels(data);
      if (models.length) return { found: true, file, models };
      return { found: true, file, models: [] };
    } catch {
      return { found: true, file, models: [], error: "models.json 解析失败" };
    }
  }
  return { found: false, file: "", models: [] };
}

export function workbuddyPublic() {
  const data = readWorkbuddyModels();
  return {
    found: data.found,
    file: data.file,
    error: data.error || "",
    models: data.models.map(({ id, name, model, baseUrl }) => ({ id, name, model, baseUrl })),
  };
}

export function setupDetect() {
  const local = privatePaths();
  const candidates = [
    { key: "python", label: "Python", values: [local.python, venvPython(path.join(PIPELINE_ROOT, ".venv")), process.env.OD_PYTHON].filter(Boolean) },
    { key: "ffmpeg", label: "FFmpeg", values: [local.ffmpeg, "ffmpeg"] },
    { key: "chrome", label: "Chrome", values: chromeCandidates(local.chrome) },
    { key: "modelsRoot", label: "模型目录", values: [local.modelsRoot, path.join(PIPELINE_ROOT, "models")] },
    { key: "vendorRoot", label: "依赖目录", values: [local.vendorRoot, path.join(PIPELINE_ROOT, "vendor")] },
    { key: "voiceStudioRoot", label: "VoiceStudio", values: [local.voiceStudioRoot, path.join(PIPELINE_ROOT, "vendor", "VoiceStudio")] },
    { key: "cosyvoiceVendor", label: "CosyVoice", values: [local.cosyvoiceVendor, path.join(PIPELINE_ROOT, "vendor", "CosyVoice")] },
    { key: "indexttsRepo", label: "IndexTTS", values: [local.indexttsRepo, path.join(PIPELINE_ROOT, "vendor", "indextts")] },
    { key: "kagglePython", label: "Kaggle Python", values: [local.kagglePython, venvPython(path.join(PIPELINE_ROOT, "pipeline", "tts", ".venv-kaggle"))] },
    { key: "kaggleBin", label: "Kaggle CLI", values: [local.kaggleBin, venvPython(path.join(PIPELINE_ROOT, "pipeline", "tts", ".venv-kaggle"), "kaggle")] },
  ];
  const paths = {};
  for (const item of candidates) {
    const hit = item.values.find((value) => value && (value === "ffmpeg" || value === "ffprobe" || fs.existsSync(value)));
    paths[item.key] = hit || item.values[0] || "";
  }
  return {
    paths,
    recommendedProvider: recommendedProvider(),
    providers: [...PROVIDER_IDS].map((key) => ({
      key,
      ok: providerReady(key, local),
      reason: providerReady(key, local) ? "" : providerReason(key, local),
    })),
    workbuddy: workbuddyPublic(),
    setup: setupState(),
    env: envStatus(ttsMerged()),
  };
}

export function saveSetup(body = {}) {
  const pathsIn = body.paths && typeof body.paths === "object" ? body.paths : {};
  const paths = {};
  for (const key of ["python", "ffmpeg", "ffprobe", "chrome", "modelsRoot", "vendorRoot", "cosyvoiceVendor", "cosyvoiceModel", "voiceStudioRoot", "indexttsRepo", "indexttsPython", "indexttsModel", "kagglePython", "kaggleBin", "kaggleConfigDir", "voiceRef"]) {
    if (pathsIn[key] !== undefined) paths[key] = String(pathsIn[key] || "").trim();
  }
  const patch = {
    version: 1,
    setupCompleted: true,
    source: String(body.source || "manual").slice(0, 20),
    paths,
  };
  const ttsIn = body.tts && typeof body.tts === "object" ? body.tts : null;
  if (ttsIn && PROVIDER_IDS.has(ttsIn.provider)) {
    const local = privatePaths();
    if (!providerReady(ttsIn.provider, local)) {
      throw new Error(`配音方案 ${ttsIn.provider} 当前不可用：${providerReason(ttsIn.provider, local)}。请改选 ${recommendedProvider()}。`);
    }
    if (ttsIn.provider !== "edge") {
      const cfg = ttsIn[ttsIn.provider] || {};
      const value = cfg.refWav || cfg.promptWav;
      const file = value ? (path.isAbsolute(value) ? value : path.resolve(PIPELINE_ROOT, value)) : "";
      if (!file || !fileOk(file, 1024)) throw new Error(`${ttsIn.provider} 需要样本声音，请先上传或选择你自己的录音。`);
    }
  }
  if (ttsIn) {
    patch.tts = {};
    if (PROVIDER_IDS.has(ttsIn.provider)) patch.tts.provider = ttsIn.provider;
    for (const provider of PROVIDER_IDS) {
      if (ttsIn[provider] && typeof ttsIn[provider] === "object") {
        patch.tts[provider] = { ...ttsIn[provider] };
      }
    }
  }
  if (body.kaggle && typeof body.kaggle === "object") {
    const prev = readPrivate().kaggle || {};
    const k = body.kaggle;
    patch.kaggle = {
      ...prev,
      username: String(k.username ?? prev.username ?? "").trim().slice(0, 80),
      cli: String(k.cli ?? prev.cli ?? "").trim().slice(0, 300),
      dataset: String(k.dataset ?? prev.dataset ?? "").trim().slice(0, 120),
      kernel: String(k.kernel ?? prev.kernel ?? "latentsync-dual").trim().slice(0, 80) || "latentsync-dual",
      accelerator: String(k.accelerator ?? prev.accelerator ?? "NvidiaTeslaT4").trim().slice(0, 60) || "NvidiaTeslaT4",
      timeoutMin: Math.round(clampNum(k.timeoutMin ?? prev.timeoutMin, 10, 360, 120)),
      queueTimeoutMin: Math.round(clampNum(k.queueTimeoutMin ?? prev.queueTimeoutMin, 0, 60, 3)),
      queueRetries: Math.round(clampNum(k.queueRetries ?? prev.queueRetries, 1, 10, 3)),
    };
    const key = String(k.key || "").trim();
    const token = String(k.token || "").trim();
    if (key) patch.kaggle.key = key;
    if (token) patch.kaggle.token = token;
  }
  if (body.ai && typeof body.ai === "object") {
    const prev = privateAi() || readJson(AI_CONFIG, {});
    const key = String(body.ai.apiKey || "").trim();
    patch.ai = sanitizeAi({ ...prev, ...body.ai, apiKey: key || prev.apiKey || "" });
  }
  writePrivate(patch);
  return { setup: setupState(), env: envStatus(ttsMerged()), workbuddy: workbuddyPublic() };
}

export function applyWorkbuddyModel(id) {
  const data = readWorkbuddyModels();
  const model = data.models.find((item) => item.id === String(id || ""));
  if (!model) throw new Error("WorkBuddy 模型不存在或已变化");
  const ai = sanitizeAi({
    ...(privateAi() || {}),
    enabled: true,
    baseUrl: model.baseUrl,
    model: model.model,
    apiKey: model.apiKey,
    source: "workbuddy",
  });
  writePrivate({ ai: { ...ai, source: "workbuddy" }, source: "workbuddy", setupCompleted: true });
  return { ai: maskAi(ai), workbuddy: workbuddyPublic() };
}
