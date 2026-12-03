import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

function pickVariant(summary, requested) {
  const variants = summary?.variants && typeof summary.variants === "object" ? summary.variants : {};
  if (requested && requested !== "auto") return requested;
  const ok = Object.keys(variants).find((name) => variants[name]?.ok);
  return ok || Object.keys(variants)[0] || "closeup";
}

function probeSize(summary, variant) {
  const probe = summary?.variants?.[variant]?.probe || {};
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const video = streams.find((item) => item.codec_name === "h264") || streams.find((item) => item.width && item.height) || {};
  const width = Number(video.width) || 0;
  const height = Number(video.height) || 0;
  const duration = Number(probe?.format?.duration) || 0;
  return { width, height, aspect: width && height ? width / height : 0, duration };
}

export async function runKaggleLatentSync({
  root,
  outRoot,
  reference,
  voice,
  variant = "closeup",
  runId,
  maxSide = "",
  cropPct = "",
  timeoutMin = 120,
  queueTimeoutMin = 3,
  queueRetries = 3,
  python,
  kaggle = {},
  kaggleConfigDir,
  kaggleBin = "",
}) {
  if (!python || !fs.existsSync(python)) {
    throw new Error("找不到可用的 Python，请在 setup 里填写 kagglePython 或 python");
  }
  const runDir = path.join(outRoot, "digital-human");
  const manifestFile = path.join(outRoot, "digital-human.json");
  fs.mkdirSync(runDir, { recursive: true });

  const env = {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
  };
  const hasStoredCredentials = Boolean(kaggle.username && (kaggle.key || kaggle.token));
  const hasProjectCredentials = ["kaggle.json", "access_token"].some((name) =>
    fs.existsSync(path.join(kaggleConfigDir, name)),
  );
  if (hasStoredCredentials || hasProjectCredentials) {
    env.KAGGLE_CONFIG_DIR = kaggleConfigDir;
  }
  if (kaggle.username) env.KAGGLE_USERNAME = String(kaggle.username);
  if (kaggle.key || kaggle.token) env.KAGGLE_KEY = String(kaggle.key || kaggle.token);
  if (hasStoredCredentials) {
    try {
      fs.mkdirSync(kaggleConfigDir, { recursive: true });
      fs.writeFileSync(
        path.join(kaggleConfigDir, "kaggle.json"),
        JSON.stringify({ username: String(kaggle.username), key: String(kaggle.key || kaggle.token) }, null, 2),
        { encoding: "utf8", mode: 0o600 },
      );
    } catch (err) {
      console.warn(`数字人：写入 Kaggle 临时凭据失败（${err?.message || err}），继续使用环境变量`);
    }
  }
  if (kaggleBin && fs.existsSync(kaggleBin)) {
    env.PATH = `${path.dirname(kaggleBin)}${path.delimiter}${env.PATH || ""}`;
  }

  const args = [
    path.join(root, "pipeline", "digital_human", "run.py"),
    "--video", reference,
    "--audio", voice,
    "--run-id", runId,
    "--output-dir", runDir,
    "--json-out", manifestFile,
    "--timeout", String(Math.max(10, Number(timeoutMin) || 120)),
    "--queue-timeout-min", String(Math.max(0, Number(queueTimeoutMin) || 0)),
    "--queue-retries", String(Math.max(1, Number(queueRetries) || 3)),
  ];
  if (variant !== "auto") args.push("--only", variant);
  if (kaggle.dataset) args.push("--dataset", String(kaggle.dataset));
  if (kaggle.kernel && kaggle.kernel !== "latentsync-dual") args.push("--kernel", String(kaggle.kernel));
  if (kaggle.accelerator && kaggle.accelerator !== "NvidiaTeslaT4") args.push("--accel", String(kaggle.accelerator));
  if (maxSide) args.push("--max-side", String(maxSide));
  if (cropPct) args.push("--crop-pct", String(cropPct));
  if (kaggle.cli) args.push("--kaggle", String(kaggle.cli));

  console.log(`数字人：Kaggle LatentSync · ${variant === "auto" ? "自动选版" : variant}`);
  console.log(`参考视频：${reference}`);
  console.log(`配音：${voice}`);
  console.log(`Kaggle 账号：${kaggle.username || "自动探测"}`);

  const { code, tail } = await new Promise((resolve, reject) => {
    const child = spawn(python, args, { cwd: root, env, windowsHide: true });
    let lastLine = "";
    const pipe = (stream) => {
      let buffer = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n|\r/);
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (line.trim()) {
            lastLine = line.trim();
            console.log(line);
          }
        }
      });
      stream.on("end", () => {
        if (buffer.trim()) {
          lastLine = buffer.trim();
          console.log(buffer);
        }
      });
    };
    pipe(child.stdout);
    pipe(child.stderr);
    child.on("error", reject);
    child.on("close", (exitCode) => resolve({ code: exitCode ?? 1, tail: lastLine }));
  });

  if (code !== 0) {
    throw new Error(`Kaggle 数字人任务失败（退出码 ${code}）${tail ? `：${tail}` : ""}`);
  }

  let summary = {};
  try {
    summary = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch {}
  const chosen = pickVariant(summary, variant);
  const produced = path.join(runDir, runId, chosen, "video_out.mp4");
  if (!fs.existsSync(produced) || fs.statSync(produced).size < 1024) {
    throw new Error(`成片未找到：${produced}`);
  }
  const dest = path.join(outRoot, "avatar.mp4");
  fs.copyFileSync(produced, dest);
  const size = probeSize(summary, chosen);
  const manifest = {
    version: 1,
    provider: "kaggle-latentsync",
    reference,
    voice,
    variant: chosen,
    video: dest,
    source: produced,
    width: size.width,
    height: size.height,
    aspect: Math.round(size.aspect * 1000) / 1000,
    duration: size.duration,
    kernel: summary.kernel || "",
    kernelUrl: summary.kernel_url || "",
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");
  console.log(`数字人完成：${chosen} · ${size.width}x${size.height} · ${size.duration}s`);
  console.log(`数字人成片：${dest}`);
  return manifest;
}
