import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { avatarRect, files, paths, video } from "./config.mjs";
import { buildComposeAudioFilter, measureLoudnorm } from "./audio-post.mjs";

for (const f of [files.silentVideo, files.voice, files.subtitlesAss]) {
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
try {
  const props = JSON.parse(fs.readFileSync(files.slidesTimed, "utf8"));
  const layout = props?.layout;
  renderedByRemotion = layout?.mode && layout.mode !== "none" && Boolean(layout?.avatar?.src);
  if (layout) overlayLayout = layout;
  canvasW = Number(props?.meta?.width) || video.width;
  canvasH = Number(props?.meta?.height) || video.height;
} catch {}
const useAvatar = !renderedByRemotion && fs.existsSync(avatarPath);
const assRel = path.relative(paths.root, files.subtitlesAss).replace(/\\/g, "/");

const outArgs = [
  "-y",
  "-hide_banner",
  "-loglevel", "error",
  "-guess_layout_max", "0",
  "-i", files.silentVideo,
  "-i", files.voice,
];

if (useAvatar) {
  const box = avatarRect(
    overlayLayout || { avatar: { width: 0.62, x: 0.5, y: 0.8, aspect: 1.317 } },
    canvasW,
    canvasH,
  );
  const filter = [
    `[2:v]scale=${box.width}:${box.height}:force_original_aspect_ratio=decrease,` +
      `pad=${box.width}:${box.height}:(ow-iw)/2:(oh-ih)/2:color=0x10151C[av]`,
    `[0:v][av]overlay=${box.x}:${box.y}:eof_action=pass[comp]`,
    `[comp]subtitles=${assRel},scale=in_range=full:out_range=limited,format=yuv420p[v]`,
  ].join(";");

  outArgs.push(
    "-stream_loop", "-1",
    "-i", avatarPath,
    "-filter_complex", filter,
    "-map", "[v]",
    "-map", "1:a:0",
  );
  console.log(`叠加外部数字人：${box.width}x${box.height} @ ${box.x},${box.y}`);
} else {
  outArgs.push(
    "-vf", `subtitles=${assRel},scale=in_range=full:out_range=limited,format=yuv420p`,
    "-map", "0:v:0",
    "-map", "1:a:0",
  );
}

const ffmpegBin = paths.ffmpeg || "ffmpeg";
const loudnormEnabled = !process.argv.includes("--no-loudnorm") && process.env.OD_NO_LOUDNORM !== "1";
let audioFilter = "";
if (loudnormEnabled) {
  const stats = measureLoudnorm(ffmpegBin, files.voice);
  audioFilter = buildComposeAudioFilter({ enabled: true, stats });
  if (stats) {
    console.log(`[05] 响度检测：${stats.input_i} LUFS / TP ${stats.input_tp} dBTP → 目标 -16 LUFS（两遍线性）`);
  } else {
    console.log("[05] 响度规范：单遍 loudnorm (-16 LUFS / TP -1.5 dBTP)");
  }
}

if (audioFilter) {
  outArgs.push("-af", audioFilter);
}

outArgs.push(
  "-c:v", "libx264",
  "-preset", "medium",
  "-crf", "18",
  "-pix_fmt", "yuv420p",
  "-c:a", "aac",
  "-b:a", "128k",
  "-ar", "48000",
  "-ac", "1",
  "-movflags", "+faststart",
  "-shortest",
  files.finalVideo,
);

console.log("合成音轨并烧录字幕...");
// 与 preflight 的探测保持一致：配置里指定了 ffmpeg 就用它。
// 系统自带/Homebrew 的精简版常常没有 libass，subtitles 滤镜缺失会直接烧字幕失败。
const child = spawn(ffmpegBin, outArgs, { cwd: paths.root, stdio: "inherit" });

child.on("exit", (code) => {
  if (code !== 0) {
    console.error(`合成失败，退出码 ${code}`);
    process.exit(code ?? 1);
  }
  console.log(`成片完成：${files.finalVideo}`);
});
