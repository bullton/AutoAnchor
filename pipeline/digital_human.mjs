import fs from "node:fs";
import path from "node:path";
import { ROOT, paths as projectPaths } from "./config.mjs";
import { privatePaths, readPrivate } from "./private.mjs";
import {
  SEGMENT_MODES,
  VIDEO_EXTS,
  resolveDigitalHumanProvider,
} from "./digital_human/providers/base.mjs";
import { runKaggleLatentSync } from "./digital_human/providers/kaggle-latentsync.mjs";
import {
  createAutoDlClient,
  createAutoDlLeaseManager,
  runAutoDlProDigitalHuman,
} from "./digital_human/providers/autodl-pro.mjs";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

function fail(message, code = 1) {
  console.error(`数字人失败：${message}`);
  process.exit(code);
}

function resolveFile(value, base = ROOT) {
  const text = String(value || "").trim();
  if (!text) return "";
  return path.isAbsolute(text) ? path.normalize(text) : path.resolve(base, text);
}

const outRoot = process.env.OD_OUTPUT_DIR
  ? path.resolve(ROOT, process.env.OD_OUTPUT_DIR)
  : projectPaths.output;
fs.mkdirSync(outRoot, { recursive: true });

const priv = readPrivate();
const local = privatePaths(priv);
const kaggle = priv.kaggle && typeof priv.kaggle === "object" ? priv.kaggle : {};
const autodl = priv.autodl && typeof priv.autodl === "object" ? priv.autodl : {};

if (process.argv.includes("--stop-lease")) {
  const tokenEnv = String(autodl.tokenEnv || "AUTODL_DEV_TOKEN").trim();
  const devToken = String(autodl.devToken || process.env[tokenEnv] || "").trim();
  const leaseFile = path.join(projectPaths.root, "output", ".autodl-lease.json");
  const mgr = createAutoDlLeaseManager({
    leaseFile,
    client: devToken ? createAutoDlClient({ apiBase: autodl.apiBase, devToken }) : null,
  });
  const res = await mgr.stopNow();
  console.log(res.stopped ? `已停止 AutoDL 弹性部署：${res.deploymentUuid}` : "当前无活跃 AutoDL 租约");
  process.exit(0);
}

const reference = resolveFile(arg("reference"));
if (!reference) fail("缺少数字人参考视频（--reference）");
if (!fs.existsSync(reference)) fail(`参考视频不存在：${reference}`);
if (!VIDEO_EXTS.has(path.extname(reference).toLowerCase())) {
  fail("参考素材必须是视频（mp4 / mov / webm / mkv），不能用人像图片生成口型");
}

const voice = resolveFile(arg("voice", path.join(outRoot, "voice.wav")));
if (!fs.existsSync(voice) || fs.statSync(voice).size < 1024) fail(`找不到配音文件：${voice}`);

const provider = resolveDigitalHumanProvider(arg("provider", autodl.provider || "auto"), priv);
const variant = ["closeup", "fullbody", "auto"].includes(arg("variant")) ? arg("variant") : "closeup";
const rawSegMode = arg("segment-mode", autodl.segmentMode || "full");
const segmentMode = SEGMENT_MODES.includes(rawSegMode) ? rawSegMode : "full";
const runId = arg("run-id", new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14));
const keepLease = process.argv.includes("--keep-lease");

try {
  if (provider === "autodl-pro") {
    await runAutoDlProDigitalHuman({
      outRoot,
      reference,
      voice,
      variant,
      maxSide: Number(arg("max-side", "1440")) || 1440,
      cropPct: arg("crop-pct", ""),
      timeoutMin: Number(arg("timeout", "120")) || 120,
      segmentMode,
      keepLease,
      autodl,
      ffmpegBin: local.ffmpeg || "ffmpeg",
      ffprobeBin: local.ffprobe || "ffprobe",
      leaseFile: path.join(projectPaths.root, "output", ".autodl-lease.json"),
    });
  } else {
    const python = [local.kagglePython, projectPaths.python].find((file) => file && fs.existsSync(file));
    await runKaggleLatentSync({
      root: ROOT,
      outRoot,
      reference,
      voice,
      variant,
      runId,
      maxSide: arg("max-side", ""),
      cropPct: arg("crop-pct", ""),
      timeoutMin: Number(arg("timeout", kaggle.timeoutMin || 120)) || 120,
      queueTimeoutMin: Number(arg("queue-timeout-min", kaggle.queueTimeoutMin ?? 3)) || 0,
      queueRetries: Number(arg("queue-retries", kaggle.queueRetries ?? 3)) || 3,
      python,
      kaggle,
      kaggleConfigDir: local.kaggleConfigDir,
      kaggleBin: local.kaggleBin,
    });
  }
} catch (err) {
  fail(err?.message || String(err));
}
