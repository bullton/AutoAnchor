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
const coverFramePath = path.resolve(arg("cover", path.join(path.dirname(reportPath), "cover-frame0.jpg")));
const strict = process.argv.includes("--strict");

if (!fs.existsSync(videoPath)) {
  console.error(`[06] 缺少成片文件：${videoPath}`);
  process.exit(1);
}

let expectedSpec = null;
let propsData = null;
try {
  const explicitProps = arg("props");
  const candidateProps = explicitProps
    ? path.resolve(explicitProps)
    : path.join(path.dirname(videoPath), "props.json");
  const propsFile = fs.existsSync(candidateProps)
    ? candidateProps
    : videoPath === path.resolve(files.finalVideo) && fs.existsSync(files.slidesTimed)
      ? files.slidesTimed
      : "";
  if (propsFile) {
    propsData = JSON.parse(fs.readFileSync(propsFile, "utf8"));
    if (propsData?.meta?.width && propsData?.meta?.height) {
      expectedSpec = { width: Number(propsData.meta.width), height: Number(propsData.meta.height) };
    }
  }
} catch {}

const report = runVideoQa({
  videoPath,
  reportPath,
  contactSheetPath,
  coverFramePath,
  ffmpegBin: paths.ffmpeg || "ffmpeg",
  ffprobeBin: paths.ffprobe || "ffprobe",
  expectedSpec,
  props: propsData,
});

for (const check of report.checks) {
  const icon = check.status === "pass" ? "✔" : check.status === "warn" ? "▲" : "✖";
  console.log(`[06] ${icon} ${check.name}：${check.detail}`);
}
console.log(`[06] QA 报告：${reportPath}`);

if (strict && report.status === "fail") {
  process.exit(2);
}
