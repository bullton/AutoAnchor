import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { avatarRect, files, masterArtifactPaths, paths, video } from "./config.mjs";
import { buildBgmDuckingFilter, buildComposeAudioFilter, measureLoudnorm } from "./audio-post.mjs";
import { defaultBgmHistoryFile, recordBgmUsage, selectBgmTrack } from "./bgm.mjs";
import { getChannel } from "./channels.mjs";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

const tag = arg("tag", "");
const taggedPaths = masterArtifactPaths(paths.output, tag);
const silentVideoPath = path.resolve(arg("silent", taggedPaths.silentVideo));
const propsPath = path.resolve(arg("props", taggedPaths.props));
const subtitlesAssPath = path.resolve(arg("ass", taggedPaths.subtitlesAss));
const outVideoPath = path.resolve(arg("out", taggedPaths.finalVideo));

for (const f of [silentVideoPath, files.voice, subtitlesAssPath]) {
  if (!fs.existsSync(f)) {
    console.error(`缺少合成输入：${f}`);
    process.exit(1);
  }
}

const avatarPath = path.join(paths.output, "avatar.mp4");
let renderedByRemotion = false;
let overlayLayout = null;
let canvasW = video.width;
let canvasH = video.height;
let propsBgmMood = "";
try {
  const props = JSON.parse(fs.readFileSync(propsPath, "utf8"));
  const layout = props?.layout;
  renderedByRemotion = layout?.mode && layout.mode !== "none" && Boolean(layout?.avatar?.src);
  if (layout) overlayLayout = layout;
  canvasW = Number(props?.meta?.width) || video.width;
  canvasH = Number(props?.meta?.height) || video.height;
  propsBgmMood = String(props?.meta?.bgmMood || "").trim();
} catch {}
const useAvatar = !renderedByRemotion && fs.existsSync(avatarPath);
const assRel = path.relative(paths.root, subtitlesAssPath).replace(/\\/g, "/");

let channelId = arg("channel", "");
if (!channelId && paths.episodeDir) {
  try {
    const ep = JSON.parse(fs.readFileSync(path.join(paths.episodeDir, "episode.json"), "utf8"));
    channelId = String(ep?.channelId || "");
  } catch {}
}
const channel = getChannel(channelId || "default") || getChannel("default");
const chBgm = channel?.bgm || { enabled: true, mood: "auto", volumeDb: -16, duckDb: 16 };

let planBgmMood = "";
const planFile = paths.episodeDir
  ? path.join(paths.episodeDir, "contracts", "plan.json")
  : path.join(paths.output, "plan.json");
if (fs.existsSync(planFile)) {
  try {
    const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
    planBgmMood = String(plan?.bgmMood || plan?.meta?.bgmMood || "").trim();
  } catch {}
}

const bgmFlag = arg("bgm", "");
const noBgm = process.argv.includes("--no-bgm") || process.env.OD_NO_BGM === "1" || bgmFlag === "none";
const wantBgmEnabled = !noBgm && (bgmFlag ? true : chBgm.enabled !== false);
const wantMood = arg("bgm-mood", "") || propsBgmMood || planBgmMood || chBgm.mood || "auto";
const wantVolDb = Number(arg("bgm-volume", String(chBgm.volumeDb ?? -16)));
const wantDuckDb = Number(arg("bgm-duck", String(chBgm.duckDb ?? 16)));
const bgmHistoryFile = defaultBgmHistoryFile();

const bgmSelection = selectBgmTrack({
  historyFile: bgmHistoryFile,
  channelId: channel?.id || "default",
  mood: wantMood,
  enabled: wantBgmEnabled,
  explicitPath: bgmFlag && bgmFlag !== "auto" && bgmFlag !== "none" ? bgmFlag : "",
});

const ffmpegBin = paths.ffmpeg || "ffmpeg";
const ffprobeBin = paths.ffprobe || "ffprobe";
const loudnormEnabled = !process.argv.includes("--no-loudnorm") && process.env.OD_NO_LOUDNORM !== "1";
const stats = loudnormEnabled ? measureLoudnorm(ffmpegBin, files.voice) : null;
if (loudnormEnabled) {
  if (stats) {
    console.log(`[05] 响度检测：${stats.input_i} LUFS / TP ${stats.input_tp} dBTP → 目标 -16 LUFS（两遍线性）`);
  } else {
    console.log("[05] 响度规范：单遍 loudnorm (-16 LUFS / TP -1.5 dBTP)");
  }
}

let voiceDuration = 0;
if (bgmSelection.enabled && bgmSelection.track) {
  try {
    const probe = spawnSync(
      ffprobeBin,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", files.voice],
      { encoding: "utf8", windowsHide: true, timeout: 15000 },
    );
    const d = Number(String(probe.stdout || "").trim());
    if (Number.isFinite(d) && d > 0) voiceDuration = d;
  } catch {}
}

const outArgs = [
  "-y",
  "-hide_banner",
  "-loglevel", "error",
  "-guess_layout_max", "0",
  "-i", silentVideoPath,
  "-i", files.voice,
];

const videoFilterParts = [];
if (useAvatar) {
  outArgs.push("-stream_loop", "-1", "-i", avatarPath);
  const box = avatarRect(
    overlayLayout || { avatar: { width: 0.62, x: 0.5, y: 0.8, aspect: 1.317 } },
    canvasW,
    canvasH,
  );
  videoFilterParts.push(
    `[2:v]scale=${box.width}:${box.height}:force_original_aspect_ratio=decrease,` +
      `pad=${box.width}:${box.height}:(ow-iw)/2:(oh-ih)/2:color=0x10151C[av]`,
    `[0:v][av]overlay=${box.x}:${box.y}:eof_action=pass[comp]`,
    `[comp]subtitles=${assRel},scale=in_range=full:out_range=limited,format=yuv420p[v]`,
  );
  console.log(`叠加外部数字人：${box.width}x${box.height} @ ${box.x},${box.y}`);
}

const useBgm = Boolean(bgmSelection.enabled && bgmSelection.track);
let audioChannels = "1";
let audioBitrate = "128k";

if (useBgm) {
  const bgmInputIdx = useAvatar ? 3 : 2;
  outArgs.push("-stream_loop", "-1", "-i", bgmSelection.track.path);
  const duck = buildBgmDuckingFilter({
    voiceInput: "[1:a]",
    bgmInput: `[${bgmInputIdx}:a]`,
    voiceStats: stats,
    loudnormEnabled,
    bgmVolumeDb: wantVolDb,
    duckDb: wantDuckDb,
    totalDuration: voiceDuration,
    outLabel: "[aout]",
  });
  const filterGraph = [];
  if (videoFilterParts.length) {
    filterGraph.push(...videoFilterParts);
  } else {
    filterGraph.push(`[0:v]subtitles=${assRel},scale=in_range=full:out_range=limited,format=yuv420p[v]`);
  }
  filterGraph.push(duck.filterComplex);
  outArgs.push("-filter_complex", filterGraph.join(";"), "-map", "[v]", "-map", duck.outLabel);
  audioChannels = "2";
  audioBitrate = "160k";
  console.log(
    `[05] BGM：${bgmSelection.track.title}（${bgmSelection.track.mood}，${duck.bgmVolumeDb}dB，闪避 ${duck.duckDb}dB）`,
  );
  try {
    fs.writeFileSync(
      path.join(paths.output, "bgm-selection.json"),
      `${JSON.stringify({ ...bgmSelection, bgmVolumeDb: duck.bgmVolumeDb, duckDb: duck.duckDb, channelId: channel?.id || "default" }, null, 2)}\n`,
      "utf8",
    );
  } catch {}
} else {
  console.log(
    `[05] BGM 跳过：${bgmSelection.reason === "no-bgm-library" ? "assets/bgm/ 暂无曲库" : bgmSelection.reason}`,
  );
  if (videoFilterParts.length) {
    outArgs.push("-filter_complex", videoFilterParts.join(";"), "-map", "[v]", "-map", "1:a:0");
  } else {
    outArgs.push(
      "-vf", `subtitles=${assRel},scale=in_range=full:out_range=limited,format=yuv420p`,
      "-map", "0:v:0",
      "-map", "1:a:0",
    );
  }
  const audioFilter = buildComposeAudioFilter({ enabled: loudnormEnabled, stats });
  if (audioFilter) {
    outArgs.push("-af", audioFilter);
  }
}

outArgs.push(
  "-c:v", "libx264",
  "-preset", "medium",
  "-crf", "18",
  "-pix_fmt", "yuv420p",
  "-c:a", "aac",
  "-b:a", audioBitrate,
  "-ar", "48000",
  "-ac", audioChannels,
  "-movflags", "+faststart",
  "-shortest",
  outVideoPath,
);

console.log(`合成音轨并烧录字幕${tag ? ` [${tag}]` : ""}...`);
// 与 preflight 的探测保持一致：配置里指定了 ffmpeg 就用它。
// 系统自带/Homebrew 的精简版常常没有 libass，subtitles 滤镜缺失会直接烧字幕失败。
const child = spawn(ffmpegBin, outArgs, { cwd: paths.root, stdio: "inherit" });

child.on("exit", (code) => {
  if (code !== 0) {
    console.error(`合成失败，退出码 ${code}`);
    process.exit(code ?? 1);
  }
  if (useBgm && bgmSelection.track?.id) {
    try {
      recordBgmUsage(bgmHistoryFile, channel?.id || "default", bgmSelection.track.id);
    } catch {}
  }
  console.log(`成片完成：${outVideoPath}`);
});
