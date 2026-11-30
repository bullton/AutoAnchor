import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildComposeAudioFilter,
  buildLoudnormTwoPassFilter,
  measureLoudnorm,
  parseLoudnormStats,
} from "../pipeline/audio-post.mjs";
import { resolveSubtitleFont, sanitizeAssFont } from "../pipeline/fonts.mjs";
import { alignTextSpanToWords, refineCaptionCuesWithWords, runAsrAlignment } from "../pipeline/asr.mjs";
import { alignEmphasisCues } from "../pipeline/props-shared.mjs";
import { paths } from "../pipeline/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("parseLoudnormStats and buildLoudnormTwoPassFilter handle valid, -inf, and missing stats", () => {
  const sampleStderr = `[Parsed_loudnorm_0 @ 000001] {
    "input_i" : "-20.42",
    "input_tp" : "-3.10",
    "input_lra" : "4.20",
    "input_thresh" : "-30.85",
    "output_i" : "-16.01",
    "output_tp" : "-1.50",
    "output_lra" : "3.90",
    "output_thresh" : "-26.40",
    "normalization_type" : "dynamic",
    "target_offset" : "4.42"
  }`;
  const stats = parseLoudnormStats(sampleStderr);
  assert.deepEqual(stats, {
    input_i: "-20.42",
    input_tp: "-3.10",
    input_lra: "4.20",
    input_thresh: "-30.85",
    target_offset: "4.42",
  });

  const twoPass = buildLoudnormTwoPassFilter(stats);
  assert.match(twoPass, /measured_I=-20\.42/);
  assert.match(twoPass, /linear=true/);

  const infStats = parseLoudnormStats('{"input_i":"-inf","input_tp":"-inf","input_lra":"0.00","input_thresh":"-inf","target_offset":"inf"}');
  assert.equal(infStats, null);

  const singlePass = buildComposeAudioFilter({ enabled: true, stats: null });
  assert.equal(singlePass, "loudnorm=I=-16:TP=-1.5:LRA=11");
  assert.equal(buildComposeAudioFilter({ enabled: false, stats }), "");
});

test("measureLoudnorm measures a real synthetic WAV file with FFmpeg", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-loudnorm-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const wav = path.join(tmpDir, "tone.wav");
  const ffmpegBin = paths.ffmpeg || "ffmpeg";
  const gen = spawnSync(
    ffmpegBin,
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-af", "volume=-10dB", wav],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(gen.status, 0, `ffmpeg sine failed: ${gen.stderr}`);
  const stats = measureLoudnorm(ffmpegBin, wav);
  assert.ok(stats, "Expected finite loudnorm stats from FFmpeg");
  assert.ok(Number(stats.input_i) < -5 && Number(stats.input_i) > -40);
});

test("resolveSubtitleFont detects fonts cross-platform and sanitizes commas", () => {
  assert.equal(sanitizeAssFont("PingFang SC, Bold\n"), "PingFang SC Bold");
  assert.equal(resolveSubtitleFont({ preferred: "Source Han Sans SC, Heavy" }), "Source Han Sans SC Heavy");

  const winFont = resolveSubtitleFont({
    platform: "win32",
    env: { WINDIR: "C:\\Windows" },
    existsSync: (p) => p.endsWith("msyh.ttc"),
  });
  assert.equal(winFont, "Microsoft YaHei");

  const macFont = resolveSubtitleFont({
    platform: "darwin",
    env: {},
    existsSync: (p) => p.endsWith("PingFang.ttc"),
  });
  assert.equal(macFont, "PingFang SC");

  const linuxFont = resolveSubtitleFont({
    platform: "linux",
    env: {},
    execFileSyncFn: () => "DejaVu Sans\nNoto Sans CJK SC\n",
  });
  assert.equal(linuxFont, "Noto Sans CJK SC");

  const linuxFallback = resolveSubtitleFont({
    platform: "linux",
    env: {},
    execFileSyncFn: () => {
      throw new Error("no fc-list");
    },
  });
  assert.equal(linuxFallback, "Noto Sans CJK SC");
});

test("ASR word alignment refines emphasis cues and split caption boundaries", () => {
  const words = [
    { word: "今天", start: 5.0, end: 5.3 },
    { word: "我们", start: 5.3, end: 5.55 },
    { word: "来看", start: 5.55, end: 5.85 },
    { word: "82%", start: 5.9, end: 6.45 },
    { word: "升到", start: 6.45, end: 6.85 },
    { word: "99.5%", start: 6.85, end: 7.5 },
  ];

  const span = alignTextSpanToWords("99.5%", words, { windowStart: 5.0, windowEnd: 8.0 });
  assert.ok(span);
  assert.equal(span.start, 6.85);
  assert.equal(span.end, 7.5);

  const aligned = alignEmphasisCues(
    { emphasis: ["99.5%", "不存在的词"] },
    [{ text: "今天我们来看82%升到99.5%", at: 0, end: 2.6 }],
    2.6,
    { words, sceneStart: 5.0 },
  );
  const hit = aligned.find((e) => e.text === "99.5%");
  assert.equal(hit?.source, "asr");
  assert.ok(Math.abs(hit.at - 1.85) < 0.02);

  const captions = [
    { start: 5.0, end: 6.2, text: "今天我们来看" },
    { start: 6.2, end: 7.5, text: "82%升到99.5%" },
  ];
  const refined = refineCaptionCuesWithWords(captions, words);
  assert.equal(refined[0].start, 5.0);
  assert.ok(refined[0].end <= refined[1].start);
  assert.ok(refined[1].start >= 5.85 && refined[1].start <= 5.95);
});

test("asr_align.py exits cleanly with valid JSON whether or not ASR packages are installed", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-asr-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const outJson = path.join(tmpDir, "asr.json");
  const wav = path.join(tmpDir, "sample.wav");
  const ffmpegBin = paths.ffmpeg || "ffmpeg";
  const gen = spawnSync(
    ffmpegBin,
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.4", "-ar", "16000", "-ac", "1", wav],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(gen.status, 0);

  const res = runAsrAlignment({ audioFile: wav, outFile: outJson, pythonBin: paths.python || "python" });
  assert.equal(typeof res.ok, "boolean");
  assert.ok(Array.isArray(res.words));
  assert.ok(fs.existsSync(outJson));
  assert.ok(fs.existsSync(path.join(ROOT, "pipeline", "asr_align.py")));
});
