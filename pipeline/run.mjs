import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { aspectTag, masterArtifactPaths, paths } from "./config.mjs";

function getArg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

const script = getArg("script");
const provider = getArg("provider");
const pagePause = getArg("page-pause");
const digital = process.argv.includes("--digital");
const digitalReference = getArg("digital-reference", "");
const digitalVariant = getArg("digital-variant", "closeup");
const targetsRaw = getArg("targets", "");
const safeZone = getArg("safe-zone", "");
const noCovers = process.argv.includes("--no-covers");
const noBgm = process.argv.includes("--no-bgm");
const noPack = process.argv.includes("--no-pack");

const targets = targetsRaw
  ? [...new Set(targetsRaw.split(",").map((s) => s.trim()).filter(Boolean))]
  : [];

const work = [
  { name: "生成分镜", cmd: process.execPath, args: ["pipeline/01_storyboard.mjs", ...(script ? ["--script", script] : [])] },
  { name: "合成配音", cmd: process.execPath, args: ["pipeline/02_tts.mjs", ...(provider ? ["--provider", provider] : []), ...(pagePause ? ["--page-pause", pagePause] : [])] },
];
if (digital) {
  work.push({
    name: "生成数字人",
    cmd: process.execPath,
    args: [
      "pipeline/digital_human.mjs",
      ...(digitalReference ? ["--reference", digitalReference] : []),
      "--variant", digitalVariant,
    ],
  });
}

const copySafe = (from, to) => {
  if (from !== to && fs.existsSync(from)) fs.copyFileSync(from, to);
};

if (targets.length > 1) {
  targets.forEach((aspect, index) => {
    const tag = aspectTag(aspect);
    work.push(
      {
        name: `对齐时间轴与字幕 [${tag}]`,
        cmd: process.execPath,
        args: ["pipeline/03_timeline.mjs", "--aspect", aspect, "--tag", tag, ...(safeZone ? ["--safe-zone", safeZone] : [])],
        after: index === 0 ? () => {
          const tagged = masterArtifactPaths(paths.output, tag);
          const base = masterArtifactPaths(paths.output, "");
          copySafe(tagged.props, base.props);
          copySafe(tagged.subtitlesAss, base.subtitlesAss);
          copySafe(tagged.subtitlesSrt, base.subtitlesSrt);
        } : null,
      },
      { name: `渲染动画 [${tag}]`, cmd: process.execPath, args: ["pipeline/04_render.mjs", "--tag", tag] },
      {
        name: `合成成片 [${tag}]`,
        cmd: process.execPath,
        args: ["pipeline/05_compose.mjs", "--tag", tag, ...(noBgm ? ["--no-bgm"] : [])],
        after: index === 0 ? () => {
          const tagged = masterArtifactPaths(paths.output, tag);
          const base = masterArtifactPaths(paths.output, "");
          copySafe(tagged.finalVideo, base.finalVideo);
        } : null,
      },
      {
        name: `自动质检 [${tag}]`,
        cmd: process.execPath,
        args: ["pipeline/06_qa.mjs", "--tag", tag],
        after: index === 0 ? () => {
          const tagged = masterArtifactPaths(paths.output, tag);
          const base = masterArtifactPaths(paths.output, "");
          copySafe(tagged.qaReport, base.qaReport);
          copySafe(tagged.qaContactSheet, base.qaContactSheet);
          copySafe(tagged.coverFrame0, base.coverFrame0);
        } : null,
      },
    );
  });
} else {
  const singleAspect = targets[0] || "";
  work.push(
    {
      name: "对齐时间轴与字幕",
      cmd: process.execPath,
      args: [
        "pipeline/03_timeline.mjs",
        ...(singleAspect ? ["--aspect", singleAspect] : []),
        ...(safeZone ? ["--safe-zone", safeZone] : []),
      ],
    },
    { name: "渲染动画", cmd: process.execPath, args: ["pipeline/04_render.mjs"] },
    { name: "合成成片", cmd: process.execPath, args: ["pipeline/05_compose.mjs", ...(noBgm ? ["--no-bgm"] : [])] },
  );
  if (!process.argv.includes("--no-qa")) {
    work.push({ name: "自动质检", cmd: process.execPath, args: ["pipeline/06_qa.mjs"] });
  }
}

if (!noCovers) {
  work.push({ name: "渲染多平台封面", cmd: process.execPath, args: ["pipeline/04b_cover.mjs"] });
}
if (!noPack) {
  work.push({
    name: "打包三平台成品",
    cmd: process.execPath,
    args: ["pipeline/05b_publish_pack.mjs", ...(targets.length ? ["--targets", targets.join(",")] : [])],
  });
}

const steps = work.map((step, index) => ({ ...step, name: `${index + 1}/${work.length} ${step.name}` }));

function runStep(step) {
  return new Promise((resolve, reject) => {
    console.log(`\n=== ${step.name} ===`);
    const child = spawn(step.cmd, step.args, { cwd: paths.root, stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) {
        if (typeof step.after === "function") step.after();
        resolve();
      } else {
        reject(new Error(`${step.name} 失败，退出码 ${code}`));
      }
    });
  });
}

for (const step of steps) {
  await runStep(step);
}

console.log(`\n全部完成：${path.join(paths.output, "final.mp4")}`);
