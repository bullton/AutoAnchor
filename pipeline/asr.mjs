import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { paths } from "./config.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASR_SCRIPT = path.join(HERE, "asr_align.py");

const normText = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[\s，,。！？!?；;：:、“”"‘’'（）()《》<>·—\-]/g, "");

/**
 * Run optional Python ASR word-level alignment (`faster-whisper` / `whisper` / `funasr`).
 * Never throws when optional ASR dependencies are missing; returns `{ ok, available, engine, reason, words }`.
 */
export function runAsrAlignment({
  audioFile,
  outFile = "",
  pythonBin = paths.python || "python",
  engine = "auto",
  model = "base",
  language = "zh",
  log = console.log,
} = {}) {
  const fallback = { ok: false, available: false, engine: null, reason: "ASR 未执行", words: [] };
  if (!audioFile || !fs.existsSync(audioFile)) {
    return { ...fallback, reason: "音频文件不存在" };
  }
  const py = pythonBin && fs.existsSync(pythonBin) ? pythonBin : "python";
  const args = [
    ASR_SCRIPT,
    "--audio",
    audioFile,
    "--engine",
    String(engine || "auto"),
    "--model",
    String(model || "base"),
    "--language",
    String(language || "zh"),
  ];
  if (outFile) args.push("--out", outFile);

  const res = spawnSync(py, args, {
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    windowsHide: true,
    timeout: 300000,
  });
  if (res.error) {
    const reason = res.error.message || "Python ASR 调用失败";
    log?.(`[03] ASR 对齐跳过：${reason}`);
    return { ...fallback, reason };
  }
  try {
    const raw = outFile && fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : res.stdout;
    const lines = String(raw || "").trim().split(/\r?\n/);
    const parsed = JSON.parse(lines[lines.length - 1] || "{}");
    const words = Array.isArray(parsed.words)
      ? parsed.words
          .filter((w) => w && typeof w.word === "string" && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
          .map((w) => ({
            word: String(w.word),
            start: Number(w.start),
            end: Math.max(Number(w.start), Number(w.end)),
          }))
      : [];
    return {
      ok: Boolean(parsed.ok && words.length),
      available: Boolean(parsed.available),
      engine: parsed.engine || null,
      reason: String(parsed.reason || ""),
      words,
    };
  } catch (err) {
    return { ...fallback, reason: err?.message || "ASR 输出解析失败" };
  }
}

/**
 * Align a target text span to ASR word timestamps inside `[windowStart, windowEnd]`.
 */
export function alignTextSpanToWords(
  targetText,
  words,
  { windowStart = 0, windowEnd = Infinity, tolerance = 0.35 } = {},
) {
  const needle = normText(targetText);
  if (!needle || !Array.isArray(words) || !words.length) return null;

  const scoped = words.filter(
    (w) =>
      w &&
      Number.isFinite(Number(w.start)) &&
      Number.isFinite(Number(w.end)) &&
      Number(w.end) >= windowStart - tolerance &&
      Number(w.start) <= windowEnd + tolerance,
  );
  if (!scoped.length) return null;

  let stream = "";
  const charToWord = [];
  for (let i = 0; i < scoped.length; i += 1) {
    const token = normText(scoped[i].word);
    if (!token) continue;
    for (let j = 0; j < token.length; j += 1) {
      stream += token[j];
      charToWord.push(scoped[i]);
    }
  }
  if (!stream) return null;

  const idx = stream.indexOf(needle);
  if (idx < 0) return null;
  const firstWord = charToWord[idx];
  const lastWord = charToWord[idx + needle.length - 1];
  if (!firstWord || !lastWord) return null;
  return {
    start: Number(firstWord.start),
    end: Math.max(Number(firstWord.start), Number(lastWord.end)),
  };
}

/**
 * Refine split subtitle cue boundaries using ASR word timestamps while
 * keeping cues monotonic and >= 0.25s each.
 */
export function refineCaptionCuesWithWords(captionCues, words) {
  if (!Array.isArray(captionCues) || !captionCues.length || !Array.isArray(words) || !words.length) {
    return captionCues;
  }
  const out = captionCues.map((c) => ({ ...c }));
  // Group contiguous chunks sharing the same outer sentence bounds or tighten individually
  let i = 0;
  while (i < out.length) {
    const cur = out[i];
    const outerStart = Number(cur.start) || 0;
    const prevEnd = i > 0 ? Number(out[i - 1].end) || 0 : 0;
    const hit = alignTextSpanToWords(cur.text, words, {
      windowStart: Math.max(0, outerStart - 0.5),
      windowEnd: (Number(cur.end) || outerStart) + 0.5,
      tolerance: 0.4,
    });
    if (hit) {
      const nextStart = i + 1 < out.length ? Number(out[i + 1].start) : Infinity;
      const clampedStart = Math.max(prevEnd, Math.min(hit.start, (Number(cur.end) || hit.start) - 0.25));
      const clampedEnd = Math.min(nextStart, Math.max(clampedStart + 0.25, hit.end));
      if (clampedEnd - clampedStart >= 0.25) {
        cur.start = Number(clampedStart.toFixed(3));
        cur.end = Number(clampedEnd.toFixed(3));
      }
    }
    i += 1;
  }
  return out;
}
