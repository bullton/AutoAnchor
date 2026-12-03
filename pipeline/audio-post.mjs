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

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/**
 * Build an FFmpeg filter_complex graph that mixes voice + looped BGM with
 * `sidechaincompress` ducking (-14..-18 dB) and normalizes output to -16 LUFS stereo.
 */
export function buildBgmDuckingFilter({
  voiceInput = "[1:a]",
  bgmInput = "[2:a]",
  voiceStats = null,
  loudnormEnabled = true,
  target = LOUDNORM_TARGET,
  bgmVolumeDb = -16,
  duckDb = 16,
  totalDuration = 0,
  fadeIn = 0.8,
  fadeOut = 1.6,
  outLabel = "[aout]",
} = {}) {
  const t = { ...LOUDNORM_TARGET, ...(target || {}) };
  const volDb = Math.round(clamp(bgmVolumeDb, -32, -6, -16) * 10) / 10;
  const duck = Math.round(clamp(duckDb, 10, 22, 16) * 10) / 10;
  // Scale sidechaincompress ratio to target ~14-18 dB BGM attenuation under speech
  const ratio = Math.round(clamp(4 + (duck - 10) * 0.85, 4, 16, 9) * 10) / 10;
  const voiceNorm = loudnormEnabled ? `${buildLoudnormTwoPassFilter(voiceStats, t)},` : "";

  const fadeParts = [];
  if (fadeIn > 0) fadeParts.push(`afade=t=in:st=0:d=${Number(fadeIn).toFixed(2)}`);
  if (Number(totalDuration) > fadeOut + 0.5 && fadeOut > 0) {
    const fadeStart = Math.max(0, Number(totalDuration) - fadeOut);
    fadeParts.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${Number(fadeOut).toFixed(2)}`);
  }
  const fadeChain = fadeParts.length ? `,${fadeParts.join(",")}` : "";

  const chains = [
    `${voiceInput}${voiceNorm}aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[v_main][v_sc]`,
    `${bgmInput}aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${volDb}dB${fadeChain}[bgm_base]`,
    `[bgm_base][v_sc]sidechaincompress=threshold=0.012:ratio=${ratio}:attack=25:release=320:level_sc=1:makeup=1[bgm_duck]`,
    loudnormEnabled
      ? `[v_main][bgm_duck]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,loudnorm=I=${t.i}:TP=${t.tp}:LRA=${t.lra}${outLabel}`
      : `[v_main][bgm_duck]amix=inputs=2:duration=first:dropout_transition=2:normalize=0${outLabel}`,
  ];

  return {
    filterComplex: chains.join(";"),
    outLabel,
    stereo: true,
    bgmVolumeDb: volDb,
    duckDb: duck,
    ratio,
  };
}
