import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const DIGITAL_HUMAN_PROVIDERS = ["auto", "autodl-pro", "kaggle-latentsync"];
export const SEGMENT_MODES = ["full", "active-scenes"];
export const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"]);

export function resolveDigitalHumanProvider(requested = "auto", priv = {}) {
  const req = String(requested || "auto").trim().toLowerCase();
  if (req === "autodl-pro" || req === "kaggle-latentsync") return req;
  const autodl = priv?.autodl && typeof priv.autodl === "object" ? priv.autodl : {};
  const tokenEnv = String(autodl.tokenEnv || "AUTODL_DEV_TOKEN").trim();
  const hasToken = Boolean(String(autodl.devToken || "").trim() || String(process.env[tokenEnv] || "").trim());
  const hasWorker = Boolean(String(autodl.workerBaseUrl || "").trim());
  return hasToken || hasWorker ? "autodl-pro" : "kaggle-latentsync";
}

export function computeFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let read = 0;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

export function probeVideoMeta(ffprobeBin, videoPath) {
  const bin = ffprobeBin || "ffprobe";
  const res = spawnSync(
    bin,
    ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", videoPath],
    { encoding: "utf8", windowsHide: true, timeout: 20000 },
  );
  if (res.error || res.status !== 0) return { width: 0, height: 0, aspect: 0, duration: 0 };
  try {
    const parsed = JSON.parse(res.stdout || "{}");
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vs = streams.find((s) => s.codec_type === "video" && s.width && s.height) || {};
    const width = Number(vs.width) || 0;
    const height = Number(vs.height) || 0;
    const duration = Number(parsed.format?.duration) || 0;
    return {
      width,
      height,
      aspect: width && height ? Math.round((width / height) * 1000) / 1000 : 0,
      duration: Math.round(duration * 1000) / 1000,
    };
  } catch {
    return { width: 0, height: 0, aspect: 0, duration: 0 };
  }
}

export function planActiveAvatarSegments(
  scenesOrProps = {},
  timeline = {},
  { segmentMode = "full", paddingSec = 0.15, mergeGapSec = 0.6 } = {},
) {
  const scenes = Array.isArray(scenesOrProps)
    ? scenesOrProps
    : Array.isArray(scenesOrProps?.scenes)
      ? scenesOrProps.scenes
      : [];
  const items = Array.isArray(timeline?.items) ? timeline.items : [];
  const totalFromItems = items.length ? Number(items[items.length - 1]?.end) || 0 : 0;
  const totalSeconds = Math.max(0.1, Number(timeline?.total) || totalFromItems || 1);

  if (segmentMode !== "active-scenes" || !scenes.length) {
    return {
      mode: "full",
      segments: [{ id: "seg01", startSec: 0, endSec: Number(totalSeconds.toFixed(3)), sceneIds: scenes.map((s) => s.id).filter(Boolean) }],
      activeSeconds: Number(totalSeconds.toFixed(3)),
      totalSeconds: Number(totalSeconds.toFixed(3)),
      savedRatio: 0,
    };
  }

  const byId = new Map(items.map((it) => [it.id, it]));
  const rawActive = [];
  let cursor = 0;
  for (const scene of scenes) {
    const lineItems = (Array.isArray(scene.lineIds) ? scene.lineIds : []).map((id) => byId.get(id)).filter(Boolean);
    const start = Number.isFinite(Number(scene.audioStart))
      ? Number(scene.audioStart)
      : lineItems.length
        ? Number(lineItems[0].start)
        : cursor;
    const end = Number.isFinite(Number(scene.audioEnd))
      ? Number(scene.audioEnd)
      : lineItems.length
        ? Number(lineItems[lineItems.length - 1].end)
        : start + Math.max(0.5, (Number(scene.durationInFrames) || 90) / 30);
    cursor = Math.max(cursor, end);

    const preset = String(scene?.avatar?.preset || "").trim();
    if (preset === "hidden") continue;
    rawActive.push({
      startSec: Math.max(0, start - paddingSec),
      endSec: Math.min(totalSeconds, end + paddingSec),
      sceneIds: [scene.id].filter(Boolean),
    });
  }

  if (!rawActive.length) {
    return {
      mode: "active-scenes",
      segments: [],
      activeSeconds: 0,
      totalSeconds: Number(totalSeconds.toFixed(3)),
      savedRatio: 1,
    };
  }

  rawActive.sort((a, b) => a.startSec - b.startSec);
  const merged = [];
  for (const cur of rawActive) {
    const prev = merged[merged.length - 1];
    if (prev && cur.startSec - prev.endSec <= mergeGapSec) {
      prev.endSec = Math.max(prev.endSec, cur.endSec);
      prev.sceneIds.push(...cur.sceneIds);
    } else {
      merged.push({ ...cur, sceneIds: [...cur.sceneIds] });
    }
  }

  const segments = merged.map((seg, idx) => ({
    id: `seg${String(idx + 1).padStart(2, "0")}`,
    startSec: Number(seg.startSec.toFixed(3)),
    endSec: Number(seg.endSec.toFixed(3)),
    sceneIds: seg.sceneIds,
  }));
  const activeSeconds = Number(segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0).toFixed(3));
  const savedRatio = Math.max(0, Math.min(1, Number(((totalSeconds - activeSeconds) / totalSeconds).toFixed(3))));
  return {
    mode: "active-scenes",
    segments,
    activeSeconds,
    totalSeconds: Number(totalSeconds.toFixed(3)),
    savedRatio,
  };
}

export function sliceAudioForSegments(ffmpegBin, voicePath, segments, workDir) {
  const bin = ffmpegBin || "ffmpeg";
  fs.mkdirSync(workDir, { recursive: true });
  const out = [];
  for (const seg of segments) {
    const dur = Math.max(0.1, seg.endSec - seg.startSec);
    const wavPath = path.join(workDir, `${seg.id}.wav`);
    const res = spawnSync(
      bin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        String(seg.startSec.toFixed(3)),
        "-t",
        String(dur.toFixed(3)),
        "-i",
        voicePath,
        "-ar",
        "24000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        wavPath,
      ],
      { encoding: "utf8", windowsHide: true, timeout: 60000 },
    );
    if (res.error || res.status !== 0) {
      throw new Error(`切片音频失败 (${seg.id})：${res.stderr || res.error?.message || res.status}`);
    }
    out.push({ ...seg, audioPath: wavPath });
  }
  return out;
}

function makeFillerClip(ffmpegBin, outPath, durationSec, width, height, fps) {
  const res = spawnSync(
    ffmpegBin,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      `color=c=0x0E1116:s=${width}x${height}:r=${fps}:d=${durationSec.toFixed(3)}`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      outPath,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  if (res.error || res.status !== 0) {
    throw new Error(`生成占位视频段失败：${res.stderr || res.error?.message || res.status}`);
  }
}

export function stitchAvatarSegments(
  ffmpegBin,
  ffprobeBin,
  segmentClips,
  segments,
  totalDuration,
  outPath,
  { width = 720, height = 1280, fps = 30, workDir = "" } = {},
) {
  const bin = ffmpegBin || "ffmpeg";
  const dir = workDir || path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });

  const firstClip = segmentClips.find((c) => c && fs.existsSync(c));
  let targetW = width;
  let targetH = height;
  if (firstClip) {
    const probed = probeVideoMeta(ffprobeBin, firstClip);
    if (probed.width > 0 && probed.height > 0) {
      targetW = probed.width;
      targetH = probed.height;
    }
  }

  const timelineParts = [];
  let cursor = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const clip = segmentClips[i];
    if (seg.startSec - cursor > 0.04) {
      const filler = path.join(dir, `filler-pre-${i}.mp4`);
      makeFillerClip(bin, filler, seg.startSec - cursor, targetW, targetH, fps);
      timelineParts.push(filler);
    }
    const normClip = path.join(dir, `norm-${seg.id}.mp4`);
    const targetDur = Math.max(0.1, seg.endSec - seg.startSec);
    const normRes = spawnSync(
      bin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        clip,
        "-vf",
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=0x0E1116,fps=${fps}`,
        "-an",
        "-t",
        targetDur.toFixed(3),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        normClip,
      ],
      { encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    if (normRes.error || normRes.status !== 0) {
      throw new Error(`规整数字人片段失败 (${seg.id})：${normRes.stderr || normRes.error?.message || normRes.status}`);
    }
    timelineParts.push(normClip);
    cursor = Math.max(cursor, seg.endSec);
  }

  if (totalDuration - cursor > 0.04) {
    const tail = path.join(dir, "filler-tail.mp4");
    makeFillerClip(bin, tail, totalDuration - cursor, targetW, targetH, fps);
    timelineParts.push(tail);
  }

  if (!timelineParts.length) {
    makeFillerClip(bin, outPath, Math.max(0.2, totalDuration), targetW, targetH, fps);
    return outPath;
  }

  const listFile = path.join(dir, "stitch-concat.txt");
  fs.writeFileSync(
    listFile,
    timelineParts.map((p) => `file '${p.replaceAll("\\", "/")}'`).join("\n"),
    "utf8",
  );
  const concatRes = spawnSync(
    bin,
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", outPath],
    { encoding: "utf8", windowsHide: true, timeout: 120000 },
  );
  if (concatRes.error || concatRes.status !== 0) {
    throw new Error(`拼接数字人视频失败：${concatRes.stderr || concatRes.error?.message || concatRes.status}`);
  }
  return outPath;
}
