import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Sanitize an ASS font name so it cannot break `Style: Default,<font>,...` fields.
 */
export function sanitizeAssFont(name) {
  return String(name || "")
    .replace(/[,\r\n]/g, "")
    .trim()
    .slice(0, 80);
}

/**
 * Resolve a cross-platform CJK subtitle font suitable for libass/ASS rendering.
 */
export function resolveSubtitleFont({
  preferred = "",
  platform = process.platform,
  env = process.env,
  existsSync = fs.existsSync,
  execFileSyncFn = execFileSync,
} = {}) {
  const manual = sanitizeAssFont(preferred) || sanitizeAssFont(env?.OD_SUBTITLE_FONT);
  if (manual) return manual;

  if (platform === "win32") {
    const winDir = env?.WINDIR || "C:\\Windows";
    const fontDir = path.join(winDir, "Fonts");
    const candidates = [
      { files: ["msyhbd.ttc", "msyh.ttc"], family: "Microsoft YaHei" },
      { files: ["simhei.ttf"], family: "SimHei" },
      { files: ["NotoSansSC-Bold.otf", "NotoSansCJKsc-Bold.otf"], family: "Noto Sans CJK SC" },
    ];
    for (const entry of candidates) {
      if (entry.files.some((name) => existsSync(path.join(fontDir, name)))) {
        return entry.family;
      }
    }
    return "Microsoft YaHei";
  }

  if (platform === "darwin") {
    const dirs = ["/System/Library/Fonts", "/Library/Fonts"];
    const candidates = [
      { files: ["PingFang.ttc"], family: "PingFang SC" },
      { files: ["Hiragino Sans GB.ttc"], family: "Hiragino Sans GB" },
      { files: ["STHeiti Medium.ttc", "STHeiti Light.ttc"], family: "Heiti SC" },
    ];
    for (const entry of candidates) {
      if (dirs.some((dir) => entry.files.some((name) => existsSync(path.join(dir, name))))) {
        return entry.family;
      }
    }
    return "PingFang SC";
  }

  // Linux / other Unix-like: probe fontconfig if available
  try {
    const out = execFileSyncFn("fc-list", [":", "family"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    const families = String(out || "");
    for (const candidate of [
      "Noto Sans CJK SC",
      "Source Han Sans SC",
      "WenQuanYi Micro Hei",
      "Droid Sans Fallback",
    ]) {
      if (families.includes(candidate)) return candidate;
    }
  } catch {
    // fallback cleanly when fc-list is absent
  }
  return "Noto Sans CJK SC";
}
