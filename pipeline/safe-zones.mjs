export const SAFE_ZONE_IDS = ["none", "tri-platform", "douyin", "wechat_channels", "xiaohongshu"];

export const SAFE_ZONE_LABELS = {
  none: "无安全区",
  "tri-platform": "三平台交集",
  douyin: "抖音",
  wechat_channels: "视频号",
  xiaohongshu: "小红书",
};

const PLATFORM_PROFILES = {
  douyin: {
    default: {
      top: 0.11,
      bottom: 0.2,
      left: 0.04,
      right: 0.14,
      rightBarY: [0.4, 0.82],
    },
  },
  wechat_channels: {
    default: {
      top: 0.1,
      bottom: 0.21,
      left: 0.04,
      right: 0.13,
      rightBarY: [0.45, 0.8],
      centerCrop: { aspect: 6 / 7, label: "微信转发裁剪区 (6:7)" },
    },
  },
  xiaohongshu: {
    "3:4": {
      top: 0.08,
      bottom: 0.15,
      left: 0.04,
      right: 0.11,
      rightBarY: [0.5, 0.85],
    },
    default: {
      top: 0.1,
      bottom: 0.19,
      left: 0.04,
      right: 0.13,
      rightBarY: [0.46, 0.82],
    },
  },
};

function inferAspect(width, height, aspectRatio = "") {
  const clean = String(aspectRatio || "").trim();
  if (clean) return clean;
  if (width === 1080 && height === 1440) return "3:4";
  if (width === 1920 && height === 1080) return "16:9";
  if (width === 1440 && height === 1080) return "4:3";
  if (width === 1080 && height === 1080) return "1:1";
  return "9:16";
}

function getPlatformProfile(platformId, aspect) {
  const table = PLATFORM_PROFILES[platformId];
  if (!table) return null;
  return table[aspect] || table.default;
}

function roundBox(norm, width, height, id, label) {
  const x = Math.round(norm.x * width);
  const y = Math.round(norm.y * height);
  const w = Math.round(norm.w * width);
  const h = Math.round(norm.h * height);
  return {
    id,
    label,
    x,
    y,
    width: w,
    height: h,
    norm: {
      x: Number(norm.x.toFixed(4)),
      y: Number(norm.y.toFixed(4)),
      w: Number(norm.w.toFixed(4)),
      h: Number(norm.h.toFixed(4)),
    },
  };
}

export function resolveSafeZone(zoneId = "tri-platform", width = 1080, height = 1920, aspectRatio = "") {
  const id = SAFE_ZONE_IDS.includes(String(zoneId || "")) ? String(zoneId) : "tri-platform";
  const w = Math.max(240, Number(width) || 1080);
  const h = Math.max(240, Number(height) || 1920);
  const aspect = inferAspect(w, h, aspectRatio);

  if (id === "none") {
    return {
      id,
      label: SAFE_ZONE_LABELS[id],
      width: w,
      height: h,
      aspectRatio: aspect,
      insets: { top: 0, bottom: 0, left: 0, right: 0 },
      safeRect: { x: 0, y: 0, width: w, height: h },
      occlusions: [],
      centerCrop: null,
      subtitleMinMarginV: 0,
      subtitleMarginR: 80,
    };
  }

  let topRatio = 0;
  let bottomRatio = 0;
  let leftRatio = 0;
  let rightRatio = 0;
  let rightBarTop = 0.45;
  let rightBarBottom = 0.82;
  let centerCrop = null;

  if (id === "tri-platform") {
    const list = [
      getPlatformProfile("douyin", aspect),
      getPlatformProfile("wechat_channels", aspect),
      getPlatformProfile("xiaohongshu", aspect),
    ].filter(Boolean);
    for (const item of list) {
      topRatio = Math.max(topRatio, item.top);
      bottomRatio = Math.max(bottomRatio, item.bottom);
      leftRatio = Math.max(leftRatio, item.left);
      rightRatio = Math.max(rightRatio, item.right);
      rightBarTop = Math.min(rightBarTop, item.rightBarY[0]);
      rightBarBottom = Math.max(rightBarBottom, item.rightBarY[1]);
      if (item.centerCrop) centerCrop = item.centerCrop;
    }
  } else {
    const prof = getPlatformProfile(id, aspect);
    topRatio = prof.top;
    bottomRatio = prof.bottom;
    leftRatio = prof.left;
    rightRatio = prof.right;
    rightBarTop = prof.rightBarY[0];
    rightBarBottom = prof.rightBarY[1];
    centerCrop = prof.centerCrop || null;
  }

  // Landscape videos have tighter vertical clearance; gently scale down top/bottom UI inset ratios
  if (w > h) {
    topRatio = Math.min(topRatio, 0.08);
    bottomRatio = Math.min(bottomRatio, 0.14);
  }

  const insets = {
    top: Math.round(h * topRatio),
    bottom: Math.round(h * bottomRatio),
    left: Math.round(w * leftRatio),
    right: Math.round(w * rightRatio),
  };

  const safeRect = {
    x: insets.left,
    y: insets.top,
    width: Math.max(120, w - insets.left - insets.right),
    height: Math.max(120, h - insets.top - insets.bottom),
  };

  const occlusions = [
    roundBox({ x: 0, y: 0, w: 1, h: topRatio }, w, h, "top-bar", "顶部状态与搜索栏"),
    roundBox({ x: 0, y: 1 - bottomRatio, w: 1, h: bottomRatio }, w, h, "bottom-caption", "底部昵称与文案区"),
    roundBox(
      { x: 1 - rightRatio, y: rightBarTop, w: rightRatio, h: Math.max(0.05, rightBarBottom - rightBarTop) },
      w,
      h,
      "right-actions",
      "右侧互动按钮区",
    ),
  ];

  let resolvedCenterCrop = null;
  if (centerCrop) {
    const targetH = Math.min(h, Math.round(w / centerCrop.aspect));
    const targetY = Math.round((h - targetH) / 2);
    resolvedCenterCrop = {
      aspect: centerCrop.aspect,
      label: centerCrop.label,
      x: 0,
      y: targetY,
      width: w,
      height: targetH,
      norm: {
        x: 0,
        y: Number((targetY / h).toFixed(4)),
        w: 1,
        h: Number((targetH / h).toFixed(4)),
      },
    };
  }

  return {
    id,
    label: SAFE_ZONE_LABELS[id],
    width: w,
    height: h,
    aspectRatio: aspect,
    insets,
    safeRect,
    occlusions,
    centerCrop: resolvedCenterCrop,
    subtitleMinMarginV: insets.bottom > 0 ? Math.round(insets.bottom + Math.round(h * 0.015)) : 0,
    subtitleMarginR: Math.max(80, insets.right),
  };
}

export function listSafeZonePresets(width = 1080, height = 1920, aspectRatio = "9:16") {
  return SAFE_ZONE_IDS.map((id) => resolveSafeZone(id, width, height, aspectRatio));
}
