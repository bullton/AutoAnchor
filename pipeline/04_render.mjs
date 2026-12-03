import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { masterArtifactPaths, paths } from "./config.mjs";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

const tag = arg("tag", "");
const taggedPaths = masterArtifactPaths(paths.output, tag);
const propsPath = path.resolve(arg("props", taggedPaths.props));
const outPath = path.resolve(arg("out", taggedPaths.silentVideo));

if (!fs.existsSync(propsPath)) {
  console.error(`缺少 ${propsPath}，请先运行 timeline 步骤`);
  process.exit(1);
}

const cli = path.join(
  paths.remotion,
  "node_modules",
  "@remotion",
  "cli",
  "remotion-cli.js",
);

const args = [
  "render",
  "src/index.ts",
  "OralVideo",
  outPath,
  `--props=${propsPath}`,
  "--codec=h264",
  "--crf=18",
  "--pix-fmt=yuv420p",
  "--overwrite",
  "--concurrency=2",
];

function renderOnce() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: paths.remotion,
      stdio: "inherit",
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

console.log(`渲染中${tag ? ` [${tag}]` : ""}（首次会下载 Chromium，请耐心等待）...`);
let code = await renderOnce();
if (code !== 0) {
  console.log("");
  console.log("首次渲染失败，常见原因是 Chromium 首次下载超过 30s 超时；自动重试一次...");
  code = await renderOnce();
}
if (code !== 0) {
  console.error(`渲染失败，退出码 ${code}`);
  process.exit(code ?? 1);
}
console.log(`渲染完成：${outPath}`);
