import fs from "node:fs";
import path from "node:path";
import { files, paths } from "./config.mjs";
import { runVideoQa } from "./qa-checks.mjs";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const videoPath = path.resolve(arg("video", files.finalVideo));
const reportPath = path.resolve(arg("out", files.qaReport));
const contactSheetPath = path.resolve(arg("sheet", files.qaContactSheet));
const strict = process.argv.includes("--strict");

if (!fs.existsSync(videoPath)) {
  console.error(`[06] 缺少成片文件：${videoPath}`);
  process.exit(1);
}

let expectedSpec = null;
try {
  if (fs.existsSync(files.slidesTimed)) {
    const props = JSON.parse(fs.readFileSync(files.slidesTimed, "utf8"));
    if (props?.meta?.width && props?.meta?.height) {
      expectedSpec = { width: Number(props.meta.width), height: Number(props.meta.height) };
    }
  }
} catch {}

const report = runVideoQa({
  videoPath,
  reportPath,
  contactSheetPath,
  ffmpegBin: paths.ffmpeg || "ffmpeg",
  ffprobeBin: paths.ffprobe || "ffprobe",
  expectedSpec,
});

for (const check of report.checks) {
  const icon = check.status === "pass" ? "✔" : check.status === "warn" ? "▲" : "✖";
  console.log(`[06] ${icon} ${check.name}：${check.detail}`);
}
console.log(`[06] QA 报告：${reportPath}`);

if (strict && report.status === "fail") {
  process.exit(2);
}
