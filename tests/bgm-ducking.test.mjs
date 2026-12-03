import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { paths } from "../pipeline/config.mjs";
import { recordBgmUsage, scanBgmLibrary, selectBgmTrack } from "../pipeline/bgm.mjs";
import { buildBgmDuckingFilter, measureLoudnorm } from "../pipeline/audio-post.mjs";

function makeToneWav(ffmpegBin, outPath, { freq = 440, duration = 2, volume = 0.25 } = {}) {
  const res = spawnSync(
    ffmpegBin,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${freq}:duration=${duration}`,
      "-af",
      `volume=${volume}`,
      "-ar",
      "48000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      outPath,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(res.status, 0, res.stderr);
}

test("selectBgmTrack gracefully skips when assets/bgm directory is empty or missing", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-bgm-empty-"));
  try {
    assert.deepEqual(scanBgmLibrary(path.join(tmp, "missing")), []);
    const emptySel = selectBgmTrack({
      bgmDir: tmp,
      historyFile: path.join(tmp, "history.json"),
      channelId: "default",
    });
    assert.equal(emptySel.enabled, false);
    assert.equal(emptySel.reason, "no-bgm-library");
    assert.equal(emptySel.track, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanBgmLibrary and selectBgmTrack match mood and rotate tracks without consecutive repeats", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-bgm-rot-"));
  try {
    const techDir = path.join(tmp, "tech");
    const calmDir = path.join(tmp, "calm");
    fs.mkdirSync(techDir, { recursive: true });
    fs.mkdirSync(calmDir, { recursive: true });
    const dummy = Buffer.alloc(512, 1);
    fs.writeFileSync(path.join(techDir, "alpha.mp3"), dummy);
    fs.writeFileSync(path.join(techDir, "beta.mp3"), dummy);
    fs.writeFileSync(path.join(calmDir, "piano.mp3"), dummy);

    const historyFile = path.join(tmp, "history.json");
    const first = selectBgmTrack({ bgmDir: tmp, historyFile, channelId: "ch1", mood: "tech" });
    assert.equal(first.enabled, true);
    assert.equal(first.track.mood, "tech");
    recordBgmUsage(historyFile, "ch1", first.track.id);

    const second = selectBgmTrack({ bgmDir: tmp, historyFile, channelId: "ch1", mood: "tech" });
    assert.equal(second.enabled, true);
    assert.equal(second.track.mood, "tech");
    assert.notEqual(second.track.id, first.track.id);

    const calmSel = selectBgmTrack({ bgmDir: tmp, historyFile, channelId: "ch1", mood: "calm" });
    assert.equal(calmSel.track.id, "calm/piano.mp3");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildBgmDuckingFilter produces stereo -16 LUFS mix and ducks BGM under active speech", () => {
  const ffmpegBin = paths.ffmpeg || "ffmpeg";
  const ffprobeBin = paths.ffprobe || "ffprobe";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-bgm-duck-"));
  try {
    const voicePath = path.join(tmp, "voice.wav");
    const bgmPath = path.join(tmp, "bgm.wav");
    const mixedPath = path.join(tmp, "mixed.wav");
    const duckedOnlyPath = path.join(tmp, "ducked-bgm.wav");

    // Voice: 1.5s silence + 1.5s loud speech tone + 1.0s silence = 4.0s
    const mkVoice = spawnSync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=mono:d=1.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=1.5",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=mono:d=1.0",
        "-filter_complex",
        "[1:a]volume=0.35[t];[0:a][t][2:a]concat=n=3:v=0:a=1[out]",
        "-map",
        "[out]",
        "-c:a",
        "pcm_s16le",
        voicePath,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(mkVoice.status, 0, mkVoice.stderr);

    makeToneWav(ffmpegBin, bgmPath, { freq: 220, duration: 5, volume: 0.35 });

    const stats = measureLoudnorm(ffmpegBin, voicePath);
    const duck = buildBgmDuckingFilter({
      voiceInput: "[0:a]",
      bgmInput: "[1:a]",
      voiceStats: stats,
      bgmVolumeDb: -14,
      duckDb: 18,
      totalDuration: 4,
      fadeIn: 0,
      fadeOut: 0,
    });

    const mixRes = spawnSync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        voicePath,
        "-stream_loop",
        "-1",
        "-i",
        bgmPath,
        "-filter_complex",
        duck.filterComplex,
        "-map",
        duck.outLabel,
        "-t",
        "4",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        mixedPath,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(mixRes.status, 0, mixRes.stderr);

    const probe = spawnSync(
      ffprobeBin,
      ["-v", "error", "-show_entries", "stream=channels,sample_rate", "-of", "json", mixedPath],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(probe.status, 0, probe.stderr);
    const info = JSON.parse(probe.stdout || "{}");
    assert.equal(info.streams?.[0]?.channels, 2);

    const outLoud = measureLoudnorm(ffmpegBin, mixedPath);
    assert.ok(outLoud && Number(outLoud.input_i) > -20 && Number(outLoud.input_i) < -12, `Unexpected LUFS: ${outLoud?.input_i}`);

    // Verify BGM branch itself drops significantly during voiced window (1.7..2.8s) vs silent window (0.2..1.2s)
    const isolatedFilter = `${duck.filterComplex.replace(/\[bgm_duck\];.*$/, "[bgm_duck]")};[v_main]anullsink`;
    const isoRes = spawnSync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        voicePath,
        "-stream_loop",
        "-1",
        "-i",
        bgmPath,
        "-filter_complex",
        isolatedFilter,
        "-map",
        "[bgm_duck]",
        "-t",
        "4",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        duckedOnlyPath,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(isoRes.status, 0, isoRes.stderr);

    const measureMeanDb = (start, end) => {
      const res = spawnSync(
        ffmpegBin,
        [
          "-hide_banner",
          "-i",
          duckedOnlyPath,
          "-af",
          `atrim=start=${start}:end=${end},volumedetect`,
          "-f",
          "null",
          "-",
        ],
        { encoding: "utf8", windowsHide: true },
      );
      const m = `${res.stdout || ""}\n${res.stderr || ""}`.match(/mean_volume:\s*([-\d.]+)\s*dB/);
      return m ? Number(m[1]) : NaN;
    };
    const silentWindowDb = measureMeanDb(0.2, 1.2);
    const voicedWindowDb = measureMeanDb(1.7, 2.8);
    assert.ok(Number.isFinite(silentWindowDb) && Number.isFinite(voicedWindowDb));
    assert.ok(
      silentWindowDb - voicedWindowDb >= 10,
      `Expected >=10 dB ducking during speech, got silent=${silentWindowDb} dB vs voiced=${voicedWindowDb} dB`,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
