import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { privatePaths } from "../pipeline/private.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IGNORE_DIRS = new Set([
  "node_modules",
  "remotion",
  "output",
  "episodes",
  "deliverables",
  "logs",
  "assets",
  ".git",
  "vendor",
  "models",
  ".venv",
  ".workbuddy",
]);

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && /\.(mjs|js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

let failed = false;

// 1. Node syntax checks
const jsFiles = collectJsFiles(ROOT).sort();
let jsBad = 0;
for (const file of jsFiles) {
  const res = spawnSync(process.execPath, ["--check", file], {
    cwd: ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
  if (res.status !== 0) {
    jsBad += 1;
    failed = true;
    console.error(`[FAIL] node --check ${path.relative(ROOT, file)}`);
    if (res.stderr) console.error(res.stderr.trim());
  }
}
console.log(`[check] Node 语法检查：${jsFiles.length - jsBad}/${jsFiles.length} 通过`);

// 2. Remotion TypeScript check
const tscJs = path.join(ROOT, "remotion", "node_modules", "typescript", "bin", "tsc");
const tscBin = path.join(
  ROOT,
  "remotion",
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsc.cmd" : "tsc",
);
if (fs.existsSync(tscJs) || fs.existsSync(tscBin)) {
  const res = fs.existsSync(tscJs)
    ? spawnSync(process.execPath, [tscJs, "-p", path.join("remotion", "tsconfig.json"), "--noEmit"], {
        cwd: ROOT,
        encoding: "utf8",
        windowsHide: true,
      })
    : spawnSync(tscBin, ["-p", path.join("remotion", "tsconfig.json"), "--noEmit"], {
        cwd: ROOT,
        encoding: "utf8",
        shell: process.platform === "win32",
        windowsHide: true,
      });
  if (res.status !== 0) {
    failed = true;
    console.error("[FAIL] Remotion TypeScript 类型检查");
    if (res.stdout) console.error(res.stdout.trim());
    if (res.stderr) console.error(res.stderr.trim());
  } else {
    console.log("[check] Remotion TypeScript 类型检查：通过");
  }
} else {
  console.warn("[WARN] 未找到 remotion/node_modules/.bin/tsc，跳过 Remotion 类型检查");
}

// 3. Python bytecode compile check
const pyFiles = [
  "pipeline/02_tts.py",
  "pipeline/asr_align.py",
  "pipeline/photo_text_score.py",
  "pipeline/digital_human/run.py",
  "pipeline/digital_human/autodl_heygem_worker.py",
  "pipeline/tts/kaggle/run_kaggle_tts.py",
  "pipeline/tts/kaggle/bootstrap.py",
  "pipeline/tts/kaggle/worker.py",
].filter((rel) => fs.existsSync(path.join(ROOT, rel)));

const configuredPy = privatePaths().python;
const pyBin = configuredPy && fs.existsSync(configuredPy) ? configuredPy : "python";
const pyRes = spawnSync(pyBin, ["-m", "py_compile", ...pyFiles], {
  cwd: ROOT,
  encoding: "utf8",
  env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  windowsHide: true,
});
if (pyRes.status !== 0) {
  failed = true;
  console.error(`[FAIL] Python 语法检查 (${pyBin})`);
  if (pyRes.stderr) console.error(pyRes.stderr.trim());
} else {
  console.log(`[check] Python 语法检查：${pyFiles.length}/${pyFiles.length} 通过`);
}

if (failed) process.exit(1);
