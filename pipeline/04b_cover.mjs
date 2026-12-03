import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { files, paths } from "./config.mjs";

export const COVER_SPECS = {
  xhs_3x4: {
    id: "xhs_3x4",
    platform: "xiaohongshu",
    filename: "cover_xhs_3x4.png",
    width: 1080,
    height: 1440,
    label: "小红书 3:4",
  },
  wx_3x4: {
    id: "wx_3x4",
    platform: "wechat_channels",
    filename: "cover_wx_3x4.png",
    width: 1080,
    height: 1440,
    label: "视频号 3:4（含转发安全框）",
  },
  dy_9x16: {
    id: "dy_9x16",
    platform: "douyin",
    filename: "cover_dy_9x16.png",
    width: 1080,
    height: 1920,
    label: "抖音 9:16",
  },
};

function cleanCoverText(value, max = 36) {
  return String(value || "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

function pickCoverTitle(props, publishContract, platform) {
  const pubTitle = cleanCoverText(publishContract?.platforms?.[platform]?.title, 36);
  if (pubTitle && pubTitle.length <= 28) return pubTitle;
  const seriesTitle = cleanCoverText(props?.meta?.seriesTitle, 36);
  if (seriesTitle) return seriesTitle;
  const firstTitle = cleanCoverText(props?.scenes?.[0]?.title, 36);
  return firstTitle || "口播深度解析";
}

export function buildCoverSpecs(
  props = {},
  publishContract = null,
  { variants = ["xhs_3x4", "wx_3x4", "dy_9x16"] } = {},
) {
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const firstScene = scenes[0] || {};
  const heroScene = scenes.find((s) => s && s.photo) || firstScene;
  const subtitle = cleanCoverText(props?.meta?.seriesTagline || firstScene.barTitle || "", 48);
  const badge = cleanCoverText(firstScene.tag || props?.meta?.channelName || "深度解读", 18);
  const photo = heroScene?.photo || null;
  const style = props?.style || { id: "amber", motion: "standard" };

  return variants
    .map((key) => COVER_SPECS[key])
    .filter(Boolean)
    .map((spec) => ({
      ...spec,
      props: {
        variant: spec.id,
        width: spec.width,
        height: spec.height,
        title: pickCoverTitle(props, publishContract, spec.platform),
        subtitle,
        badge,
        photo,
        style,
      },
    }));
}

function renderStillOnce(cli, outFile, propsFile) {
  return new Promise((resolve) => {
    const args = [
      cli,
      "still",
      "src/index.ts",
      "CoverImage",
      outFile,
      `--props=${propsFile}`,
      "--image-format=png",
      "--overwrite",
    ];
    const child = spawn(process.execPath, args, {
      cwd: paths.remotion,
      stdio: "inherit",
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const propsPath = path.resolve(arg("props", files.slidesTimed));
  if (!fs.existsSync(propsPath)) {
    console.error(`[04b] 缺少 ${propsPath}，请先运行 timeline 步骤`);
    process.exit(1);
  }
  const props = JSON.parse(fs.readFileSync(propsPath, "utf8").replace(/^\uFEFF/, ""));
  const outDir = path.resolve(arg("out-dir", path.dirname(propsPath)));
  fs.mkdirSync(outDir, { recursive: true });

  let publishContract = null;
  const explicitPub = arg("publish");
  const candidatePub = explicitPub
    ? path.resolve(explicitPub)
    : paths.episodeDir
      ? path.join(paths.episodeDir, "contracts", "publish.json")
      : "";
  if (candidatePub && fs.existsSync(candidatePub)) {
    try {
      publishContract = JSON.parse(fs.readFileSync(candidatePub, "utf8").replace(/^\uFEFF/, ""));
    } catch {}
  }

  const variantsRaw = arg("variants", "xhs_3x4,wx_3x4,dy_9x16");
  const variants = variantsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const specs = buildCoverSpecs(props, publishContract, { variants });
  const dryRun = process.argv.includes("--dry-run");
  const cli = path.join(paths.remotion, "node_modules", "@remotion", "cli", "remotion-cli.js");

  const results = [];
  for (const item of specs) {
    const outFile = path.join(outDir, item.filename);
    const tmpProps = path.join(outDir, `.cover.${item.id}.props.json`);
    fs.writeFileSync(tmpProps, `${JSON.stringify(item.props, null, 2)}\n`, "utf8");
    try {
      if (!dryRun) {
        let code = await renderStillOnce(cli, outFile, tmpProps);
        if (code !== 0) {
          console.log(`[04b] 封面 ${item.id} 首次渲染重试一次...`);
          code = await renderStillOnce(cli, outFile, tmpProps);
        }
        if (code !== 0) {
          throw new Error(`封面渲染失败（${item.id}，退出码 ${code}）`);
        }
      }
      results.push({
        id: item.id,
        platform: item.platform,
        label: item.label,
        filename: item.filename,
        path: outFile,
        width: item.width,
        height: item.height,
        title: item.props.title,
      });
      console.log(`[04b] 封面已生成：${item.filename} (${item.width}x${item.height})`);
    } finally {
      fs.rmSync(tmpProps, { force: true });
    }
  }

  const manifestFile = path.join(outDir, "covers.json");
  fs.writeFileSync(
    manifestFile,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), covers: results }, null, 2)}\n`,
    "utf8",
  );
  console.log(`[04b] 封面清单：${manifestFile}（共 ${results.length} 张）`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(`[04b] ${err?.message || err}`);
    process.exit(1);
  });
}
