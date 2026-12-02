import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { measureLoudnorm } from "./audio-post.mjs";
import { isSuspiciousPhotoQuery } from "./photo-query.mjs";

const PHOTO_LAYOUTS = new Set(["hero", "band", "number", "closing"]);

export function auditStoryboardPhotos(props) {
  const scenes = Array.isArray(props?.scenes) ? props.scenes : [];
  const photoScenes = [];
  const warnings = [];
  const photoCounts = new Map();

  for (const scene of scenes) {
    if (!scene || typeof scene !== "object") continue;
    const needsPhoto = PHOTO_LAYOUTS.has(scene.layout);
    const hasPhotoMeta = Boolean(scene.photo || (scene.photoKey && scene.photoKey !== "topic") || scene.photoQuery);
    if (!needsPhoto && !hasPhotoMeta) continue;

    const photo = String(scene.photo || "").trim();
    const photoQuery = String(scene.photoQuery || "").trim();
    const photoSource = String(scene.photoSource || (scene.materialName ? "material" : "network"));
    photoScenes.push({
      sceneId: scene.id || "",
      role: scene.role || "",
      variant: scene.variant || "",
      photo,
      photoKey: scene.photoKey || "",
      photoQuery,
      photoSource,
    });

    if (needsPhoto && !photo) {
      warnings.push(`${scene.id || "未知幕"} 缺少配图`);
    }
    if (photoSource !== "material" && isSuspiciousPhotoQuery(photoQuery)) {
      warnings.push(`${scene.id || "未知幕"} 检索词「${photoQuery || "空"}」疑似跑偏或残缺`);
    }
    if (photo) {
      photoCounts.set(photo, (photoCounts.get(photo) || 0) + 1);
    }
  }

  if (photoScenes.length >= 3 && photoCounts.size > 0) {
    let topPhoto = "";
    let topCount = 0;
    for (const [photo, count] of photoCounts.entries()) {
      if (count > topCount) {
        topPhoto = photo;
        topCount = count;
      }
    }
    if (topCount >= 2 && topCount / photoScenes.length >= 0.5) {
      warnings.push(`同张配图（${path.basename(topPhoto)}）在 ${topCount}/${photoScenes.length} 幕重复使用`);
    }
  }

  const status = warnings.length ? "warn" : "pass";
  const detail = warnings.length
    ? `${warnings.slice(0, 2).join("；")}${warnings.length > 2 ? ` 等 ${warnings.length} 项` : ""}`
    : `${photoScenes.length} 幕配图与检索词无明显异常（请结合拼图目视确认主题一致）`;

  return {
    check: { id: "photo-audit", name: "配图覆盖与检索词", status, detail },
    visualReview: {
      photoScenes,
      warnings,
      needsVisualReview: true,
      hint: "自动化 QA 仅校验技术指标与检索词，交付前请目视核验 qa-contact-sheet.jpg 确认配图与主题一致",
    },
  };
}

function parseFps(rateText) {
  const clean = String(rateText || "").trim();
  if (!clean) return 0;
  if (clean.includes("/")) {
    const [a, b] = clean.split("/").map(Number);
    return b > 0 && Number.isFinite(a / b) ? Math.round((a / b) * 100) / 100 : 0;
  }
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Probe video & audio stream metadata via `ffprobe`.
 */
export function probeMedia(ffprobeBin, videoPath) {
  const bin = ffprobeBin || "ffprobe";
  const res = spawnSync(
    bin,
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,duration",
      "-of",
      "json",
      videoPath,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  if (res.error || res.status !== 0) {
    throw new Error(res.stderr?.trim() || res.error?.message || `ffprobe 失败 (code ${res.status})`);
  }
  const parsed = JSON.parse(res.stdout || "{}");
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === "video") || null;
  const audioStream = streams.find((s) => s.codec_type === "audio") || null;
  const formatDuration = Number(parsed.format?.duration) || 0;
  const videoDuration = Number(videoStream?.duration) || formatDuration;
  const audioDuration = Number(audioStream?.duration) || formatDuration;
  const sizeBytes = Number(parsed.format?.size) || (fs.existsSync(videoPath) ? fs.statSync(videoPath).size : 0);

  return {
    duration: Math.round(formatDuration * 1000) / 1000,
    sizeBytes,
    video: videoStream
      ? {
          codec: String(videoStream.codec_name || ""),
          width: Number(videoStream.width) || 0,
          height: Number(videoStream.height) || 0,
          fps: parseFps(videoStream.r_frame_rate),
          duration: Math.round(videoDuration * 1000) / 1000,
        }
      : null,
    audio: audioStream
      ? {
          codec: String(audioStream.codec_name || ""),
          duration: Math.round(audioDuration * 1000) / 1000,
        }
      : null,
  };
}

/**
 * Parse FFmpeg `blackdetect` stderr output into `{ start, end, duration }` intervals.
 */
export function parseBlackDetect(stderrText) {
  const intervals = [];
  const re = /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g;
  let m;
  while ((m = re.exec(String(stderrText || ""))) !== null) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    const duration = Number(m[3]);
    if (Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(duration)) {
      intervals.push({
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
        duration: Math.round(duration * 1000) / 1000,
      });
    }
  }
  return intervals;
}

/**
 * Run FFmpeg `blackdetect` filter against a rendered video.
 */
export function detectBlackFrames(ffmpegBin, videoPath, { minDuration = 0.15, pixThreshold = 0.1 } = {}) {
  const bin = ffmpegBin || "ffmpeg";
  const res = spawnSync(
    bin,
    [
      "-hide_banner",
      "-i",
      videoPath,
      "-vf",
      `blackdetect=d=${minDuration}:pix_th=${pixThreshold}`,
      "-an",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 120000 },
  );
  if (res.error) return [];
  return parseBlackDetect(`${res.stdout || ""}\n${res.stderr || ""}`);
}

/**
 * Generate a 3x3 keyframe contact sheet image via FFmpeg `tile` filter.
 */
export function generateContactSheet(
  ffmpegBin,
  videoPath,
  outPath,
  { duration = 0, cols = 3, rows = 3, tileWidth = 360 } = {},
) {
  const bin = ffmpegBin || "ffmpeg";
  const safeDur = Math.max(0.5, Number(duration) || 1);
  const shortClip = safeDur < 1;
  const gridCols = shortClip ? 1 : cols;
  const gridRows = shortClip ? 1 : rows;
  const count = gridCols * gridRows;
  const fps = shortClip ? 1 : Math.max(0.05, count / safeDur);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const vf = `fps=${fps.toFixed(4)},scale=${tileWidth}:-1,tile=${gridCols}x${gridRows}:padding=8:margin=8:color=0x10151C`;
  const res = spawnSync(
    bin,
    ["-y", "-hide_banner", "-loglevel", "error", "-i", videoPath, "-vf", vf, "-frames:v", "1", "-q:v", "4", outPath],
    { encoding: "utf8", windowsHide: true, timeout: 120000 },
  );
  const ok = !res.error && res.status === 0 && fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
  return {
    ok,
    path: outPath,
    size: ok ? fs.statSync(outPath).size : 0,
    error: ok ? "" : (res.stderr?.trim() || res.error?.message || `tile 失败 (${res.status})`),
  };
}

/**
 * Evaluate probed metrics into structured QA checks and overall status (`pass` | `warn` | `fail`).
 */
export function parseFrameLumaStats(text) {
  const src = String(text || "");
  const avgMatch = src.match(/lavfi\.signalstats\.YAVG=([\d.]+)/);
  const maxMatch = src.match(/lavfi\.signalstats\.YMAX=([\d.]+)/);
  const yavg = avgMatch ? Number(avgMatch[1]) : null;
  const ymax = maxMatch ? Number(maxMatch[1]) : null;
  return {
    yavg: Number.isFinite(yavg) ? Math.round(yavg * 100) / 100 : null,
    ymax: Number.isFinite(ymax) ? Math.round(ymax * 100) / 100 : null,
  };
}

/**
 * Extract frame 0 (`cover-frame0.jpg`) and measure its luminance via FFmpeg `signalstats`.
 */
export function inspectFirstFrame(ffmpegBin, videoPath, coverPath = "") {
  const bin = ffmpegBin || "ffmpeg";
  if (coverPath) fs.mkdirSync(path.dirname(coverPath), { recursive: true });
  const args = coverPath
    ? [
        "-y",
        "-hide_banner",
        "-i",
        videoPath,
        "-vf",
        "signalstats,metadata=print:file=-",
        "-frames:v",
        "1",
        "-q:v",
        "2",
        coverPath,
      ]
    : [
        "-hide_banner",
        "-i",
        videoPath,
        "-vf",
        "signalstats,metadata=print:file=-",
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ];
  const res = spawnSync(bin, args, { encoding: "utf8", windowsHide: true, timeout: 60000 });
  const luma = parseFrameLumaStats(`${res.stdout || ""}\n${res.stderr || ""}`);
  const fileOk = coverPath
    ? !res.error && res.status === 0 && fs.existsSync(coverPath) && fs.statSync(coverPath).size > 0
    : !res.error && res.status === 0;
  return {
    ok: fileOk,
    path: coverPath || "",
    size: fileOk && coverPath ? fs.statSync(coverPath).size : 0,
    yavg: luma.yavg,
    ymax: luma.ymax,
    error: fileOk ? "" : (res.stderr?.trim() || res.error?.message || `首帧提取失败 (${res.status})`),
  };
}

export function evaluateQaReport({
  videoPath = "",
  probe,
  blackIntervals = [],
  loudness = null,
  contactSheet = null,
  firstFrame = null,
  expectedSpec = null,
  props = null,
} = {}) {
  const checks = [];

  // 1. Streams & resolution check
  const hasVideo = Boolean(probe?.video && probe.video.width > 0 && probe.video.height > 0);
  const hasAudio = Boolean(probe?.audio);
  let streamStatus = "pass";
  let streamDetail = hasVideo && hasAudio
    ? `${probe.video.width}x${probe.video.height} @ ${probe.video.fps || "?"}fps · ${probe.video.codec}/${probe.audio.codec}`
    : "缺少视频流或音频流";
  if (!hasVideo || !hasAudio || (probe?.duration || 0) <= 0) {
    streamStatus = "fail";
  } else if (expectedSpec?.width && expectedSpec?.height) {
    if (probe.video.width !== expectedSpec.width || probe.video.height !== expectedSpec.height) {
      streamStatus = "warn";
      streamDetail += `（预期 ${expectedSpec.width}x${expectedSpec.height}）`;
    }
  }
  checks.push({ id: "streams", name: "音画流与分辨率", status: streamStatus, detail: streamDetail });

  // 2. A/V duration diff check
  const avDiff = hasVideo && hasAudio
    ? Math.round(Math.abs(probe.video.duration - probe.audio.duration) * 1000) / 1000
    : null;
  let avStatus = "pass";
  let avDetail = avDiff === null ? "无法计算音画差" : `音画时长差 ${avDiff.toFixed(3)}s`;
  if (avDiff === null) avStatus = "fail";
  else if (avDiff > 0.8) avStatus = "fail";
  else if (avDiff > 0.35) avStatus = "warn";
  checks.push({ id: "av-sync", name: "音画时长同步", status: avStatus, detail: avDetail });

  // 3. Black frames check (head / tail / mid)
  const dur = probe?.duration || 0;
  const headBlack = blackIntervals.filter((b) => b.start <= 0.1 && b.duration >= 0.25);
  const tailBlack = blackIntervals.filter((b) => dur > 0 && b.end >= dur - 0.15 && b.duration >= 0.35);
  const midBlack = blackIntervals.filter(
    (b) => !headBlack.includes(b) && !tailBlack.includes(b) && b.duration >= 0.5,
  );
  let blackStatus = "pass";
  let blackDetail = blackIntervals.length ? `检测到 ${blackIntervals.length} 段暗场（均在阈值内）` : "无异常黑帧";
  if (headBlack.length || tailBlack.length) {
    blackStatus = "fail";
    blackDetail = `首尾黑帧（首 ${headBlack.length} / 尾 ${tailBlack.length}）`;
  } else if (midBlack.length) {
    blackStatus = "warn";
    blackDetail = `片中存在 ${midBlack.length} 段 >=0.5s 黑屏`;
  }
  checks.push({ id: "black-frames", name: "首尾与片中黑帧", status: blackStatus, detail: blackDetail });

  // 4. Loudness check
  const lufs = loudness && Number.isFinite(Number(loudness.input_i)) ? Number(loudness.input_i) : null;
  const tp = loudness && Number.isFinite(Number(loudness.input_tp)) ? Number(loudness.input_tp) : null;
  let loudStatus = "pass";
  let loudDetail = lufs !== null ? `${lufs.toFixed(1)} LUFS / TP ${tp !== null ? tp.toFixed(1) : "?"} dBTP` : "响度未测得";
  if (lufs === null) {
    loudStatus = "warn";
  } else if (lufs < -21 || lufs > -11 || (tp !== null && tp > 0)) {
    loudStatus = "fail";
  } else if (lufs < -18.5 || lufs > -13.5 || (tp !== null && tp > -0.8)) {
    loudStatus = "warn";
  }
  checks.push({ id: "loudness", name: "成片响度", status: loudStatus, detail: loudDetail });

  // 5. Contact sheet check
  const sheetOk = Boolean(contactSheet?.ok);
  checks.push({
    id: "contact-sheet",
    name: "关键帧拼图",
    status: sheetOk ? "pass" : "warn",
    detail: sheetOk ? `${path.basename(contactSheet.path)} (${Math.round((contactSheet.size || 0) / 1024)} KB)` : (contactSheet?.error || "未生成拼图"),
  });

  // 6. Storyboard photo coverage & query check (non-blocking warn + visual review hint)
  let visualReview = null;
  if (props && Array.isArray(props.scenes)) {
    const audit = auditStoryboardPhotos(props);
    checks.push(audit.check);
    visualReview = audit.visualReview;
  }

  // 7. First-frame usability check (cover-frame0.jpg)
  if (firstFrame) {
    const yavg = Number.isFinite(firstFrame.yavg) ? Number(firstFrame.yavg) : null;
    const ymax = Number.isFinite(firstFrame.ymax) ? Number(firstFrame.ymax) : null;
    let firstStatus = "pass";
    let firstDetail = "";
    if (!firstFrame.ok && yavg === null) {
      firstStatus = "warn";
      firstDetail = firstFrame.error || "首帧提取失败";
    } else if (yavg !== null && yavg < 18 && (ymax === null || ymax < 40)) {
      firstStatus = "fail";
      firstDetail = `第 0 帧全黑（YAVG ${yavg.toFixed(1)}, YMAX ${ymax ?? "?"}），不可用作封面`;
    } else if (!firstFrame.ok || (yavg !== null && yavg < 26)) {
      firstStatus = "warn";
      firstDetail = !firstFrame.ok
        ? firstFrame.error || "封面图未写出"
        : `第 0 帧偏暗（YAVG ${yavg.toFixed(1)}）`;
    } else {
      const label = firstFrame.path ? `${path.basename(firstFrame.path)} ` : "";
      firstDetail = yavg !== null ? `${label}(YAVG ${yavg.toFixed(1)})` : `${label}已提取`;
    }
    checks.push({ id: "first-frame", name: "首帧封面可用性", status: firstStatus, detail: firstDetail });
  }

  const hasFail = checks.some((c) => c.status === "fail");
  const hasWarn = checks.some((c) => c.status === "warn");
  const status = hasFail ? "fail" : hasWarn ? "warn" : "pass";

  const summaryParts = [];
  if (lufs !== null) summaryParts.push(`${lufs.toFixed(1)} LUFS`);
  if (avDiff !== null) summaryParts.push(`音画差 ${avDiff.toFixed(2)}s`);
  summaryParts.push(blackIntervals.length ? `黑帧 ${blackIntervals.length} 处` : "无黑帧");

  return {
    version: 1,
    checkedAt: new Date().toISOString(),
    videoPath,
    status,
    summary: summaryParts.join(" · "),
    metrics: {
      duration: probe?.duration ?? 0,
      videoDuration: probe?.video?.duration ?? 0,
      audioDuration: probe?.audio?.duration ?? 0,
      avDiff,
      width: probe?.video?.width ?? 0,
      height: probe?.video?.height ?? 0,
      fps: probe?.video?.fps ?? 0,
      sizeBytes: probe?.sizeBytes ?? 0,
      integratedLufs: lufs,
      truePeakDbtp: tp,
      blackCount: blackIntervals.length,
      ...(firstFrame ? { firstFrameYavg: firstFrame.yavg ?? null } : {}),
    },
    blackIntervals,
    contactSheet: sheetOk ? path.basename(contactSheet.path) : null,
    ...(firstFrame?.ok && firstFrame.path ? { coverFrame: path.basename(firstFrame.path) } : {}),
    ...(visualReview ? { visualReview } : {}),
    checks,
  };
}

/**
 * Run end-to-end automated QA on a rendered MP4 and write `qa-report.json` + `qa-contact-sheet.jpg`.
 */
export function runVideoQa({
  videoPath,
  reportPath,
  contactSheetPath,
  coverFramePath = "",
  ffmpegBin = "ffmpeg",
  ffprobeBin = "ffprobe",
  expectedSpec = null,
  props = null,
  log = console.log,
} = {}) {
  const probe = probeMedia(ffprobeBin, videoPath);
  const blackIntervals = detectBlackFrames(ffmpegBin, videoPath);
  const loudness = measureLoudnorm(ffmpegBin, videoPath);
  const contactSheet = contactSheetPath
    ? generateContactSheet(ffmpegBin, videoPath, contactSheetPath, { duration: probe.duration })
    : { ok: false, error: "未指定拼图路径" };
  const firstFrame = coverFramePath ? inspectFirstFrame(ffmpegBin, videoPath, coverFramePath) : null;

  const report = evaluateQaReport({
    videoPath,
    probe,
    blackIntervals,
    loudness,
    contactSheet,
    firstFrame,
    expectedSpec,
    props,
  });

  if (reportPath) {
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  log?.(`[06] QA 状态：${report.status.toUpperCase()} · ${report.summary}`);
  return report;
}
