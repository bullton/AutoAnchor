import { spawnSync } from "node:child_process";

export const LOUDNORM_TARGET = {
  i: -16,
  tp: -1.5,
  lra: 11,
};

const REQUIRED_FIELDS = ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"];

/**
 * Extract the last JSON block emitted by FFmpeg `loudnorm=...:print_format=json`.
 * Returns null if missing, malformed, or containing non-finite values (e.g. "-inf").
 */
export function parseLoudnormStats(stderrText) {
  const text = String(stderrText || "");
  const matches = text.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
  if (!matches || !matches.length) return null;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(matches[i]);
      if (!parsed || typeof parsed !== "object") continue;
      const valid = REQUIRED_FIELDS.every((key) => {
        const val = Number(parsed[key]);
        return Number.isFinite(val);
      });
      if (!valid) continue;
      return {
        input_i: String(parsed.input_i),
        input_tp: String(parsed.input_tp),
        input_lra: String(parsed.input_lra),
        input_thresh: String(parsed.input_thresh),
        target_offset: String(parsed.target_offset),
      };
    } catch {
      // try previous candidate block
    }
  }
  return null;
}

/**
 * Build a 2-pass linear FFmpeg loudnorm filter string when valid measurements
 * are present, otherwise fall back to single-pass loudnorm.
 */
export function buildLoudnormTwoPassFilter(stats, target = LOUDNORM_TARGET) {
  const t = { ...LOUDNORM_TARGET, ...(target || {}) };
  if (stats && REQUIRED_FIELDS.every((key) => Number.isFinite(Number(stats[key])))) {
    const inputI = Number(stats.input_i);
    if (inputI > -60) {
      return (
        `loudnorm=I=${t.i}:TP=${t.tp}:LRA=${t.lra}:` +
        `measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:` +
        `measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:` +
        `offset=${stats.target_offset}:linear=true`
      );
    }
  }
  return `loudnorm=I=${t.i}:TP=${t.tp}:LRA=${t.lra}`;
}

/**
 * Measure audio loudness using FFmpeg pass-1 loudnorm JSON output.
 */
export function measureLoudnorm(ffmpegBin, audioPath, target = LOUDNORM_TARGET) {
  const t = { ...LOUDNORM_TARGET, ...(target || {}) };
  const bin = ffmpegBin || "ffmpeg";
  const res = spawnSync(
    bin,
    [
      "-hide_banner",
      "-i",
      audioPath,
      "-af",
      `loudnorm=I=${t.i}:TP=${t.tp}:LRA=${t.lra}:print_format=json`,
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 120000 },
  );
  if (res.error) return null;
  return parseLoudnormStats(`${res.stdout || ""}\n${res.stderr || ""}`);
}

/**
 * Build the compose-stage FFmpeg audio filter string.
 */
export function buildComposeAudioFilter({ enabled = true, stats = null, target = LOUDNORM_TARGET } = {}) {
  if (!enabled) return "";
  return buildLoudnormTwoPassFilter(stats, target);
}
