import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { paths, ROOT } from "./config.mjs";
import { getChannel } from "./channels.mjs";
import { mergeTtsConfig, privatePaths, venvPython } from "./private.mjs";

const outDir = process.env.OD_OUTPUT_DIR
  ? path.resolve(ROOT, process.env.OD_OUTPUT_DIR)
  : paths.output;
fs.mkdirSync(outDir, { recursive: true });

function resolvePronunciationDict() {
  const dict = {};
  let channelId = String(process.env.OD_CHANNEL_ID || "").trim();
  if (!channelId && paths.episodeDir) {
    try {
      const ep = JSON.parse(fs.readFileSync(path.join(paths.episodeDir, "episode.json"), "utf8"));
      channelId = String(ep?.channelId || "").trim();
    } catch {}
  }
  const ch = getChannel(channelId || "default");
  if (ch?.pronunciationDict && typeof ch.pronunciationDict === "object") {
    Object.assign(dict, ch.pronunciationDict);
  }
  if (paths.episodeDir) {
    const reviewFile = path.join(paths.episodeDir, "contracts", "script.review.json");
    if (fs.existsSync(reviewFile)) {
      try {
        const review = JSON.parse(fs.readFileSync(reviewFile, "utf8"));
        for (const entry of Array.isArray(review?.polyphones) ? review.polyphones : []) {
          const w = String(entry?.word || "").trim();
          const r = String(entry?.reading || "").trim();
          if (w && r) dict[w] = r;
        }
      } catch {}
    }
  }
  return dict;
}

const mergedTts = mergeTtsConfig();
const pronDict = resolvePronunciationDict();
if (Object.keys(pronDict).length) {
  mergedTts.pronunciationDict = { ...(mergedTts.pronunciationDict || {}), ...pronDict };
}

const runtimeConfig = path.join(outDir, ".tts.config.json");
fs.writeFileSync(runtimeConfig, JSON.stringify(mergedTts, null, 2), "utf8");

const local = privatePaths();
const args = ["pipeline/02_tts.py", "--config", runtimeConfig, ...process.argv.slice(2)];
const child = spawn(paths.python, args, {
  cwd: ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    OD_ROOT: ROOT,
    OD_VOICESTUDIO_BACKEND: path.join(local.voiceStudioRoot, "backend"),
    OD_COSYVOICE_VENDOR: local.cosyvoiceVendor,
    OD_COSYVOICE_MODEL: local.cosyvoiceModel,
    OD_COSYVOICE3_MODEL: path.join(local.modelsRoot, "Fun-CosyVoice3-0.5B"),
    OD_COSYVOICE_PYTHON: venvPython(path.join(local.cosyvoiceVendor, ".venv")),
    OD_INDEXTTS_REPO: local.indexttsRepo,
    OD_INDEXTTS_PYTHON: local.indexttsPython,
    OD_VOICEREF: local.voiceRef,
  },
});

child.on("error", (err) => {
  console.error(`无法启动 Python：${paths.python}`);
  console.error(err?.message || err);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 1));
