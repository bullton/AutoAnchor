import {
  $,
  $$,
  AVATAR_CLIP,
  LAYOUT_MODES,
  MOTION_NOTES,
  ROLE_LABELS,
  SCENE_LAYOUT_DEFAULT_STYLE,
  STYLES,
  U,
  allStyles,
  api,
  avatarUrl,
  avatarsForMode,
  basename,
  clampNumber,
  computeSafeBox,
  currentUi,
  effectivePhotoOrientation,
  esc,
  isAvatarImageSrc,
  isAvatarVideoSrc,
  markDirty,
  materialBaseName,
  normalizeLayout,
  previewCanvasSpec,
  previewFitSize,
  previewTextUnits,
  previewTitleLines,
  shapeAspect,
  state,
  toast,
  uiDigitalHuman,
  uiHooks,
  uiLayout,
} from "./state.js";

export function renderLayoutPanel() {
  const layout = uiLayout();
  $("#layoutModeTag").textContent = LAYOUT_MODES[layout.mode] || "纯文案";
  $$("#modeSeg button").forEach((btn) => btn.classList.toggle("active", btn.dataset.mode === layout.mode));
  $("#avatarFields").classList.toggle("hidden", layout.mode === "none");
  $("#dhBlock")?.classList.toggle("hidden", layout.mode !== "video");
  renderAvatarOptions();
  renderLayoutPresets();
  syncLayoutControls();
  renderDigitalHumanControls();
}

export function renderDigitalHumanControls() {
  const dh = uiDigitalHuman();
  const layout = uiLayout();
  const rawRef = dh.reference || (layout.mode === "video" ? layout.avatar.src : "");
  const reference = isAvatarVideoSrc(rawRef) ? rawRef : "";
  const item = avatarsForMode("video").find((avatar) => avatar.src === reference);
  $("#dhEnabled").checked = layout.mode === "video" && dh.enabled;
  $("#dhVariant").value = dh.variant;
  $("#dhTimeout").value = String(dh.timeoutMin);
  $("#dhFields").classList.toggle("disabled", !dh.enabled);
  const hint = $("#dhHint");
  if (layout.mode !== "video") {
    hint.textContent = "切换为「动画+数字人」模式并选择视频后可开启。";
  } else if (!reference) {
    hint.textContent = "尚未选择数字人视频。请先在下方或“创作”页上传/选择视频素材，再开启生成。";
  } else {
    hint.textContent = `参考视频：${item?.name || reference.split("/").pop()}。首次运行需在 Kaggle 安装依赖，约 40–55 分钟；之后会复用数据集缓存。`;
  }
}

export function renderAvatarOptions() {
  const layout = uiLayout();
  const mode = layout.mode;
  const list = mode === "video" || mode === "image" ? avatarsForMode(mode) : [];
  const selectedSrc =
    (mode === "image" && isAvatarImageSrc(layout.avatar.src)) ||
    (mode === "video" && isAvatarVideoSrc(layout.avatar.src))
      ? layout.avatar.src
      : "";
  const emptyText =
    mode === "video"
      ? (list.length ? "选择数字人视频" : "暂无数字人视频，请先上传")
      : (list.length ? "选择头像图片" : "暂无头像图片，请先上传");
  $("#avatarSelect").innerHTML =
    `<option value="">${emptyText}</option>` +
    list
      .map((item) => `<option value="${esc(item.src)}" ${item.src === selectedSrc ? "selected" : ""}>${esc(item.name)}</option>`)
      .join("");
  const fileInput = $("#avatarFile");
  const fileLabel = $("#avatarUploadLabel");
  if (fileInput) {
    fileInput.accept =
      mode === "video"
        ? ".mp4,.webm,.mov,.mkv,video/mp4,video/webm,video/quicktime"
        : ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
  }
  if (fileLabel) {
    fileLabel.textContent = mode === "video" ? "＋ 上传数字人视频" : "＋ 上传头像图片";
  }
  uiHooks.renderInputOverview();
}

export function renderLayoutPresets() {
  const current = currentUi().presetId || "";
  $("#presetSelect").innerHTML =
    `<option value="">选择预设</option>` +
    (state.layoutPresets || [])
      .map((item) => `<option value="${esc(item.id)}" ${item.id === current ? "selected" : ""}>${esc(item.name)}</option>`)
      .join("");
}

export function syncLayoutControls() {
  const layout = uiLayout();
  const a = layout.avatar;
  const percent = (v) => `${Math.round(v * 100)}%`;
  $("#avatarWidth").value = String(Math.round(a.width * 100));
  $("#avatarWidthValue").textContent = percent(a.width);
  $("#avatarX").value = String(Math.round(a.x * 100));
  $("#avatarXValue").textContent = percent(a.x);
  $("#avatarY").value = String(Math.round(a.y * 100));
  $("#avatarYValue").textContent = percent(a.y);
  $("#avatarGap").value = String(layout.gap);
  $("#avatarGapValue").textContent = `${layout.gap}px`;
  $("#avatarShape").value = a.shape;
  $("#avatarMotion").value = a.motion;
  $("#borderWidth").value = String(a.borderWidth);
  $("#borderWidthValue").textContent = `${a.borderWidth}px`;
  $("#borderColor").value = a.borderColor;
  $("#borderColorValue").textContent = a.borderColor.toUpperCase();
  $("#frameInput").checked = a.frame !== false;
  $("#avoidInput").checked = layout.avoid !== false;
  const masthead = layout.masthead || { scale: 1, offsetX: 0, offsetY: 0 };
  const titleBar = layout.titleBar || { scale: 1, offsetX: 0, offsetY: 0 };
  if ($("#mastheadScale")) {
    $("#mastheadScale").value = String(Math.round(masthead.scale * 100));
    $("#mastheadScaleValue").textContent = `${Math.round(masthead.scale * 100)}%`;
  }
  if ($("#mastheadOffsetX")) {
    $("#mastheadOffsetX").value = String(masthead.offsetX);
    $("#mastheadOffsetXValue").textContent = `${masthead.offsetX}px`;
  }
  if ($("#mastheadOffsetY")) {
    $("#mastheadOffsetY").value = String(masthead.offsetY);
    $("#mastheadOffsetYValue").textContent = `${masthead.offsetY}px`;
  }
  if ($("#titleBarScale")) {
    $("#titleBarScale").value = String(Math.round(titleBar.scale * 100));
    $("#titleBarScaleValue").textContent = `${Math.round(titleBar.scale * 100)}%`;
  }
  if ($("#titleBarOffsetX")) {
    $("#titleBarOffsetX").value = String(titleBar.offsetX);
    $("#titleBarOffsetXValue").textContent = `${titleBar.offsetX}px`;
  }
  if ($("#titleBarOffsetY")) {
    $("#titleBarOffsetY").value = String(titleBar.offsetY);
    $("#titleBarOffsetYValue").textContent = `${titleBar.offsetY}px`;
  }
  const body = layout.body || { scale: 1, offsetX: 0, offsetY: 0, width: 100 };
  const mastheadMode = ["first", "pin-title", "pin-all"].includes(currentUi().mastheadMode)
    ? currentUi().mastheadMode
    : "first";
  if ($("#mastheadMode")) $("#mastheadMode").value = mastheadMode;
  if ($("#mastheadModeTag")) {
    $("#mastheadModeTag").textContent =
      { first: "仅首幕", "pin-title": "固定大标题", "pin-all": "大标题+副标题" }[mastheadMode] || "仅首幕";
  }
  $("#bodyScale").value = String(Math.round(clampNumber(body.scale, 0.6, 1.6, 1) * 100));
  $("#bodyScaleValue").textContent = `${Math.round(body.scale * 100)}%`;
  $("#bodyScaleTag").textContent = `${Math.round(body.scale * 100)}%`;
  $("#bodyOffsetY").value = String(clampNumber(body.offsetY, -400, 400, 0));
  $("#bodyOffsetYValue").textContent = `${body.offsetY}px`;
  $("#bodyOffsetX").value = String(clampNumber(body.offsetX, -260, 260, 0));
  $("#bodyOffsetXValue").textContent = `${body.offsetX}px`;
  $("#bodyWidth").value = String(clampNumber(body.width, 50, 115, 100));
  $("#bodyWidthValue").textContent = `${body.width}%`;
  const subtitle = layout.subtitle;
  $("#subtitlePlacement").value = subtitle.placement;
  $("#subtitlePlacementTag").textContent =
    { auto: "自动避让", bottom: "底部", middle: "居中", top: "顶部" }[subtitle.placement] || "自动避让";
  $("#subtitleAlign").value = subtitle.align;
  $("#subtitleOffsetX").value = String(subtitle.offsetX);
  $("#subtitleOffsetXValue").textContent = `${subtitle.offsetX}px`;
  $("#subtitleOffsetY").value = String(subtitle.offsetY);
  $("#subtitleOffsetYValue").textContent = `${subtitle.offsetY}px`;
  $("#subtitleFontSize").value = String(subtitle.fontSize);
  $("#subtitleFontSizeValue").textContent = `${subtitle.fontSize}px`;
  $$("#anchorGrid button").forEach((btn) =>
    btn.classList.toggle(
      "active",
      Math.abs(Number(btn.dataset.x) - a.x) < 0.04 && Math.abs(Number(btn.dataset.y) - a.y) < 0.04,
    ),
  );
  renderPreviewAvatar();
  schedulePreviewRefresh();
}

export function renderPreviewAvatar() {
  const layout = uiLayout();
  const phone = $("#stylePreview");
  const el = $("#previewAvatar");
  const safeEl = $("#previewSafe");
  if (!phone || !el || !safeEl) return;
  const show = layout.mode !== "none";
  el.classList.toggle("hidden", !show);
  safeEl.classList.toggle("hidden", !show || layout.avoid === false);
  if (!show) return;

  const W = phone.clientWidth || 300;
  const H = phone.clientHeight || 620;
  const a = layout.avatar;
  const wPct = a.width * 100;
  const aspect = shapeAspect(a.shape, a.aspect);
  el.style.left = `${a.x * 100}%`;
  el.style.top = `${a.y * 100}%`;
  el.style.width = `${wPct}%`;
  el.style.height = "auto";
  el.style.aspectRatio = String(aspect);
  el.style.transform = "translate(-50%, -50%)";

  const clip = AVATAR_CLIP[a.shape] || "";
  const radius =
    a.shape === "circle" || a.shape === "ellipse"
      ? "50%"
      : a.shape === "rounded"
        ? `${Math.max(6, Math.min(20, wPct * 0.9))}px`
        : "0px";
  const borderPx = (Number(a.borderWidth) || 0) * (W / 1080);
  el.style.clipPath = clip || "none";
  el.style.borderRadius = clip ? "0" : radius;
  el.style.background = borderPx > 0 ? a.borderColor : "transparent";
  el.style.filter = a.frame ? "drop-shadow(0 8px 16px rgba(0,0,0,0.45))" : "none";

  const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(a.src || "");
  const kind = a.src ? (isVideo ? "video" : "image") : "empty";
  if (el.dataset.kind !== kind || el.dataset.src !== a.src) {
    el.dataset.kind = kind;
    el.dataset.src = a.src || "";
    const media =
      kind === "video"
        ? `<video src="${esc(avatarUrl(a.src))}" muted loop autoplay playsinline></video>`
        : kind === "image"
          ? `<img src="${esc(avatarUrl(a.src))}" alt="" />`
          : `<span class="preview-avatar-empty">头像 / 数字人</span>`;
    el.innerHTML = `<div class="preview-avatar-inner">${media}</div>`;
  }

  const inner = el.firstElementChild;
  if (inner) {
    const inset = Math.max(0, Math.round(borderPx * 100) / 100);
    inner.style.inset = `${inset}px`;
    inner.style.clipPath = clip || "none";
    inner.style.borderRadius = clip ? "0" : radius;
    const mediaEl = inner.firstElementChild;
    if (mediaEl && mediaEl.tagName !== "SPAN") {
      mediaEl.style.objectFit = a.shape === "rounded" ? a.fit : "cover";
      mediaEl.style.objectPosition = "center 40%";
    }
  }

  const box = computeSafeBox(layout, W, H);
  const pct = (v, total) => `${(v / total) * 100}%`;
  safeEl.style.left = pct(box.left, W);
  safeEl.style.right = pct(box.right, W);
  safeEl.style.top = pct(box.top, H);
  safeEl.style.bottom = pct(box.bottom, H);
}

export async function probeAvatarAspect(src) {
  if (!src) return;
  const url = avatarUrl(src);
  const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(src);
  await new Promise((resolve) => {
    if (isVideo) {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        if (video.videoWidth && video.videoHeight) {
          uiLayout().avatar.aspect = Math.round((video.videoWidth / video.videoHeight) * 1000) / 1000;
        }
        resolve();
      };
      video.onerror = resolve;
      video.src = url;
    } else {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth && img.naturalHeight) {
          uiLayout().avatar.aspect = Math.round((img.naturalWidth / img.naturalHeight) * 1000) / 1000;
        }
        resolve();
      };
      img.onerror = resolve;
      img.src = url;
    }
  });
}

export async function uploadAvatar(file, expectedKind = "") {
  if (!file || state.avatarBusy) return;
  const isVid = isAvatarVideoSrc(file.name);
  const isImg = isAvatarImageSrc(file.name);
  if (expectedKind === "image" && !isImg) {
    toast("头像只能上传图片（png / jpg / webp）", "error");
    $("#avatarFile").value = "";
    if ($("#inputAvatarUpload")) $("#inputAvatarUpload").value = "";
    return;
  }
  if (expectedKind === "video" && !isVid) {
    toast("数字人只能上传视频（mp4 / webm / mov / mkv）", "error");
    $("#avatarFile").value = "";
    if ($("#inputAvatarUpload")) $("#inputAvatarUpload").value = "";
    return;
  }
  state.avatarBusy = true;
  try {
    const res = await fetch(U("/api/avatars/upload"), {
      method: "POST",
      headers: { "x-file-name": encodeURIComponent(file.name) },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "上传失败");
    state.avatars = data.avatars || [];
    const layout = uiLayout();
    const dh = uiDigitalHuman();
    const kind = isAvatarVideoSrc(data.name) ? "video" : "image";
    if (kind === "video") {
      state.lastAvatarVideo = data.src;
      layout.mode = "video";
      layout.avatar.src = data.src;
      dh.reference = data.src;
    } else {
      state.lastAvatarImage = data.src;
      layout.mode = "image";
      layout.avatar.src = data.src;
      if (dh.enabled) dh.enabled = false;
    }
    await probeAvatarAspect(data.src);
    markDirty();
    renderLayoutPanel();
    toast(kind === "video" ? "数字人视频已上传" : "头像图片已上传", "ok");
  } catch (err) {
    toast(err.message, "error");
  } finally {
    state.avatarBusy = false;
    $("#avatarFile").value = "";
    if ($("#inputAvatarUpload")) $("#inputAvatarUpload").value = "";
  }
}

export async function saveLayoutPreset() {
  if (!state.online) {
    toast("服务未连接，无法保存预设", "error");
    return;
  }
  const name = window.prompt("预设名称", `布局 ${state.layoutPresets.length + 1}`);
  if (!name) return;
  try {
    const data = await api("/api/layout-presets", {
      method: "POST",
      body: JSON.stringify({ id: currentUi().presetId || "", name, config: normalizeLayout(uiLayout()) }),
    });
    state.layoutPresets = data.presets || [];
    currentUi().presetId = data.saved?.id || "";
    renderLayoutPresets();
    markDirty();
    toast("布局预设已保存", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export function renderStyleGrid() {
  const ui = currentUi();
  const copy = uiHooks.previewSeriesCopy();
  const titleFit = previewTitleLines(copy.title || "在这里写标题", 336, 22, 12, {
    hardMinSize: 11,
    maxHeight: 56,
    lineHeight: 1.24,
    maxLines: 3,
    preferSingleMaxUnits: 8,
    maxUnitsPerLine: 11,
  });
  const titleHtml = (titleFit?.lines || ["在这里写标题"]).map((line) => esc(line)).join("<br />");
  const stylesMap = allStyles();
  const activeId = stylesMap[ui.styleId] ? ui.styleId : Object.keys(stylesMap)[0];

  const picks = Object.entries(stylesMap)
    .map(([id, s]) => {
      const delBtn = s.custom
        ? `<span class="style-pick-del" data-delete-style-pack="${esc(id)}" title="删除风格包">×</span>`
        : "";
      return `<button class="style-pick ${activeId === id ? "active" : ""}" data-style="${esc(id)}" type="button"><i style="--s-accent:${s.accent}"></i><span>${esc(s.name)}</span>${delBtn}</button>`;
    })
    .join("");

  const s = stylesMap[activeId];
  const lk = s.look || {};
  const thumbSize = titleFit?.size || previewFitSize(copy.title || "", 336, 22, 12);
  const tagLines = String(copy.tagline || copy.sceneTitle || "")
    .split("\n")
    .map((line) => esc(line.trim()))
    .filter(Boolean)
    .join("<br />");
  const vars = `--s-bg:${s.bg};--s-ink:${s.ink};--s-dim:${s.dim};--s-accent:${s.accent};--s-font:${s.font};--s-display:${lk.display || s.font};--t-size:${thumbSize}px;--t-weight:${lk.weight || 800};--t-track:${lk.track || 0}px;--t-radius:${lk.radius || 0}px`;
  const lookClass = `look-${lk.marker || "bar"} pat-${lk.pattern || "none"} align-${lk.align || "left"}${lk.upper ? " is-upper" : ""}`;
  const preview = `<div class="style-preview">
      <div class="style-thumb ${lookClass}" style="${vars}">
        <div class="t-bar"></div>
        <div class="t-kicker">${esc(copy.kicker || s.code)}</div>
        <div class="t-title">${titleHtml}</div>
        <div class="t-rule"></div>
        <div class="t-caption">${tagLines}</div>
      </div>
      <div class="style-meta"><b>${esc(s.name)}</b><span>${esc(s.code)}${s.custom ? " · 风格包" : ""}</span></div>
    </div>`;

  const packBar = `<div class="style-pack-bar">
      <button class="btn tiny ghost" id="copyStylePromptBtn" type="button">复制风格提取 Prompt</button>
      <label class="btn tiny ghost file-btn">导入风格包 JSON<input type="file" id="stylePackFile" accept="application/json,.json" hidden /></label>
    </div>`;

  $("#styleGrid").innerHTML = `<div class="style-picks">${picks}</div><div class="style-preview-row">${preview}</div>${packBar}`;

  $$("#motionSeg button").forEach((btn) => btn.classList.toggle("active", btn.dataset.motion === ui.motion));
  $("#motionNote").textContent = MOTION_NOTES[ui.motion] || MOTION_NOTES.standard;
  $$("#aspectRatioSeg button").forEach((btn) => btn.classList.toggle("active", btn.dataset.aspect === ui.aspectRatio));
  $$("#photoOrientationSeg button").forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.orientation === ui.photoOrientation),
  );
  const badge = $("#photoOrientationBadge");
  if (badge) {
    const eff = effectivePhotoOrientation(ui.photoOrientation, ui.aspectRatio);
    const effLabel = { portrait: "竖图", landscape: "横图", any: "不限" }[eff] || "不限";
    badge.textContent = ui.photoOrientation === "match" ? `自动：${effLabel}` : `优先：${effLabel}`;
  }
  if ($("#avoidTextPhotos")) $("#avoidTextPhotos").checked = ui.avoidTextPhotos !== false;
  renderLayoutPanel();
  renderMaterials();
}


export function materialChapterNames() {
  const names = [];
  for (const name of state.materials?.chapterOptions || []) names.push(name);
  for (const scene of state.motion?.scenes || []) if (scene.chapter) names.push(scene.chapter);
  for (const chapter of state.materials?.chapters || []) names.push(chapter.name);
  return [...new Set(names.filter((name) => name && name !== "未分章"))];
}

export function materialChapterOptions(selected) {
  const names = materialChapterNames();
  if (selected && selected !== "未分章" && !names.includes(selected)) names.push(selected);
  return [
    ...names.map((name) => `<option value="${esc(name)}"${name === selected ? " selected" : ""}>${esc(name)}</option>`),
    `<option value="未分章"${selected === "未分章" ? " selected" : ""}>未分章</option>`,
    `<option value="__new">＋ 新建章节…</option>`,
  ].join("");
}


export function previewCanvasMetrics(width = 1080, height = 1920) {
  const w = Number.isFinite(width) && width > 0 ? width : 1080;
  const h = Number.isFinite(height) && height > 0 ? height : 1920;
  const scaleX = w / 1080;
  const scaleY = h / 1920;
  const isDefault = Math.round(w) === 1080 && Math.round(h) === 1920;
  const side = isDefault ? 66 : Math.round(66 * Math.min(1.35, Math.max(0.85, scaleX)));
  const safeBottom = isDefault ? 380 : Math.round(380 * Math.max(0.56, scaleY));
  const titleH = isDefault ? 636 : Math.round(Math.max(360, h * (636 / 1920)));
  const titleBarTop = isDefault ? 464 : Math.round(Math.max(228, titleH * (464 / 636)));
  const textAnchor = isDefault ? 714 : Math.round(titleH + Math.max(36, 78 * scaleY));
  return {
    width: w,
    height: h,
    scaleX,
    scaleY,
    isLandscape: w > h,
    side,
    safeBottom,
    titleH,
    titleBarTop,
    textAnchor,
    mastheadTop: isDefault ? 148 : Math.round(148 * Math.max(0.55, scaleY)),
    mastheadMaxHeight: isDefault ? 290 : Math.round(290 * Math.max(0.56, scaleY)),
    mastheadMaxSize: isDefault ? 152 : Math.round(152 * Math.max(0.6, scaleY)),
    mastheadMinSize: isDefault ? 60 : Math.round(60 * Math.max(0.7, scaleY)),
    mastheadTagMaxSize: isDefault ? 28 : Math.round(28 * Math.max(0.78, scaleY)),
    mastheadTagMinSize: isDefault ? 19 : Math.round(19 * Math.max(0.85, scaleY)),
    materialFullTop: isDefault ? 646 : Math.round(titleH + 10),
    materialTopTop: isDefault ? 980 : Math.round(h * 0.52),
    materialLeftTop: isDefault ? 700 : Math.round(titleH + 40),
    materialLeftSplit: isDefault ? 620 : Math.round(w * (620 / 1080)),
    materialTopBoxH: isDefault ? 560 : Math.round(Math.max(300, h * (560 / 1920))),
  };
}
export const PREVIEW_PALETTES = {
  amber: { bg: "#0E1116", bgSoft: "#161B23", ink: "#F5F1EA", inkDim: "rgba(245, 241, 234, 0.62)", inkFaint: "rgba(245, 241, 234, 0.34)", accent: "#E8A33D", accentSoft: "rgba(232, 163, 61, 0.16)", line: "rgba(245, 241, 234, 0.16)" },
  tech: { bg: "#06121B", bgSoft: "#0B1D29", ink: "#E9F7FF", inkDim: "rgba(233, 247, 255, 0.64)", inkFaint: "rgba(233, 247, 255, 0.36)", accent: "#38D6E6", accentSoft: "rgba(56, 214, 230, 0.14)", line: "rgba(233, 247, 255, 0.14)" },
  paper: { bg: "#F2EDE3", bgSoft: "#E9E1D4", ink: "#1C1916", inkDim: "rgba(28, 25, 22, 0.66)", inkFaint: "rgba(28, 25, 22, 0.38)", accent: "#B8452F", accentSoft: "rgba(184, 69, 47, 0.14)", line: "rgba(28, 25, 22, 0.16)" },
  mono: { bg: "#050505", bgSoft: "#0D0D0D", ink: "#FFFFFF", inkDim: "rgba(255, 255, 255, 0.64)", inkFaint: "rgba(255, 255, 255, 0.34)", accent: "#FFFFFF", accentSoft: "rgba(255, 255, 255, 0.10)", line: "rgba(255, 255, 255, 0.16)" },
  swiss: { bg: "#F5F5F2", bgSoft: "#E7E7E1", ink: "#101010", inkDim: "rgba(16, 16, 16, 0.62)", inkFaint: "rgba(16, 16, 16, 0.36)", accent: "#E12D24", accentSoft: "rgba(225, 45, 36, 0.12)", line: "rgba(16, 16, 16, 0.16)" },
  poster: { bg: "#101C4A", bgSoft: "#1B2C6B", ink: "#FFF6E4", inkDim: "rgba(255, 246, 228, 0.68)", inkFaint: "rgba(255, 246, 228, 0.38)", accent: "#FFC93C", accentSoft: "rgba(255, 201, 60, 0.16)", line: "rgba(255, 246, 228, 0.18)" },
  terminal: { bg: "#03100B", bgSoft: "#071C12", ink: "#D6FFE6", inkDim: "rgba(214, 255, 230, 0.62)", inkFaint: "rgba(214, 255, 230, 0.34)", accent: "#35F59B", accentSoft: "rgba(53, 245, 155, 0.12)", line: "rgba(214, 255, 230, 0.16)" },
  glass: { bg: "#101528", bgSoft: "#18203A", ink: "#F3F6FF", inkDim: "rgba(243, 246, 255, 0.64)", inkFaint: "rgba(243, 246, 255, 0.34)", accent: "#8FB3FF", accentSoft: "rgba(143, 179, 255, 0.16)", line: "rgba(243, 246, 255, 0.14)" },
};


export function previewPalette() {
  const id = currentUi().styleId;
  if (PREVIEW_PALETTES[id]) return PREVIEW_PALETTES[id];
  const entry = allStyles()[id];
  if (entry) {
    return {
      bg: entry.bg,
      bgSoft: entry.bgSoft || entry.bg,
      ink: entry.ink,
      inkDim: entry.dim,
      inkFaint: entry.inkFaint || entry.dim,
      accent: entry.accent,
      accentSoft: entry.accentSoft || "rgba(232, 163, 61, 0.16)",
      line: entry.line || "rgba(245, 241, 234, 0.16)",
    };
  }
  return PREVIEW_PALETTES.amber;
}

export function previewLook() {
  const s = allStyles()[currentUi().styleId] || STYLES.amber;
  return s.look || STYLES.amber.look;
}

export function previewMarker(look, color, top) {
  const kind = look?.marker || "bar";
  const base = "flex:none;background:" + color + (top ? ";margin-top:" + top + "px" : "");
  if (kind === "square") return '<div style="' + base + ";width:15px;height:15px\"></div>";
  if (kind === "diamond") return '<div style="' + base + ';width:13px;height:13px;transform:rotate(45deg)"></div>';
  if (kind === "dot") return '<div style="' + base + ';width:13px;height:13px;border-radius:50%"></div>';
  if (kind === "bracket") return '<div style="flex:none;font-size:30px;line-height:1;font-weight:700;color:' + color + (top ? ";margin-top:" + top + "px" : "") + '">[</div>';
  return '<div style="' + base + ';width:30px;height:4px;border-radius:' + (look?.radius > 0 ? 2 : 0) + 'px"></div>';
}

export function previewNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function previewPhotoUrl(scene) {
  const name = basename(scene?.photo);
  if (!name) return "";
  const base = `/media/photos/${encodeURIComponent(name)}`;
  return state.photoCacheEpoch ? `${base}?v=${state.photoCacheEpoch}` : base;
}

export function previewAvatarUrl(src) {
  if (!src) return "";
  if (/^https?:/i.test(src)) return src;
  const name = basename(src);
  return name ? `/media/avatar/${encodeURIComponent(name)}` : "";
}

export function previewShapeAspect(shape, aspect) {
  if (shape === "ellipse") return 1 / 1.22;
  if (shape === "hexagon") return 1 / 0.92;
  if (shape === "rounded") return previewNum(aspect, 0.2, 3, 0.75);
  return 1;
}

export function previewSafeBox(layout, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
  const cw = cm.width;
  const ch = cm.height;
  const box = { left: cm.side, right: cm.side, top: 0, bottom: cm.safeBottom };
  const avatar = layout?.avatar;
  const hasAvatar = layout?.mode !== "none" && Boolean(avatar && avatar.src);
  if (!hasAvatar || layout.avoid === false) return { ...box, contentBottom: cm.safeBottom };
  const width = Math.max(0, Math.min(cw, (Number(avatar.width) || 0.34) * cw));
  const ratio = previewShapeAspect(avatar.shape || "rounded", Number(avatar.aspect) || 0.75);
  const height = width / ratio;
  const cx = Math.min(cw, Math.max(0, (Number(avatar.x) || 0.5) * cw));
  const cy = Math.min(ch, Math.max(0, (Number(avatar.y) || 0.76) * ch));
  const rect = { left: cx - width / 2, top: cy - height / 2, width, height };
  const offCenter = cx <= cw * 0.46 || cx >= cw * 0.54;
  const overlapsTextBand = rect.top < ch * 0.62 && rect.top + height > ch * 0.18;
  const sideBySide = width < cw * 0.56 && offCenter && overlapsTextBand;
  const gap = Math.max(0, Number(layout.gap) || 0);
  let contentBottom = cm.safeBottom;
  if (sideBySide) {
    if (cx <= cw * 0.46) box.left = Math.max(box.left, rect.left + width + gap);
    else box.right = Math.max(box.right, cw - rect.left + gap);
    contentBottom = Math.max(cm.safeBottom, Math.round(ch - rect.top + gap));
  } else if (cy <= ch * 0.5) {
    box.top = Math.max(box.top, rect.top + height + gap);
  } else {
    box.bottom = Math.max(box.bottom, ch - rect.top + gap);
  }
  const maxInset = cw * 0.42;
  box.left = Math.min(box.left, maxInset);
  box.right = Math.min(box.right, maxInset);
  contentBottom = Math.max(contentBottom, box.bottom);
  return { ...box, contentBottom };
}

export function previewAvatar(layout, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
  const cw = cm.width;
  const ch = cm.height;
  const avatar = layout?.avatar;
  if (!layout || layout.mode === "none" || !avatar || !avatar.src) return "";
  const width = Math.max(0, Math.min(cw, (Number(avatar.width) || 0.34) * cw));
  const ratio = previewShapeAspect(avatar.shape || "rounded", Number(avatar.aspect) || 0.75);
  const height = width / ratio;
  const cx = Math.min(cw, Math.max(0, (Number(avatar.x) || 0.5) * cw));
  const cy = Math.min(ch, Math.max(0, (Number(avatar.y) || 0.76) * ch));
  const shape = avatar.shape || "rounded";
  const clip = shape === "diamond" ? "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" : shape === "hexagon" ? "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)" : "";
  const radius = shape === "circle" || shape === "ellipse" ? "50%" : shape === "rounded" ? Math.round(width * 0.07) + "px" : "0";
  const ring = Math.max(0, Math.min(32, Number(avatar.borderWidth) || 0));
  const shapeStyle = clip ? `clip-path:${clip};` : `border-radius:${radius};`;
  const innerRadius = radius === "50%" ? "50%" : Math.max(0, Number(parseInt(radius, 10)) - ring) + "px";
  const fit = shape === "rounded" && avatar.fit === "contain" ? "contain" : "cover";
  const mediaUrl = esc(previewAvatarUrl(avatar.src));
  const mediaStyle = "width:100%;height:100%;object-fit:" + fit + ";object-position:center 40%;display:block";
  const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(avatar.src || "");
  const media = isVideo
    ? '<video src="' + mediaUrl + '" style="' + mediaStyle + '" muted loop autoplay playsinline preload="auto"></video>'
    : '<img src="' + mediaUrl + '" style="' + mediaStyle + '" alt="" />';
  const tag = isVideo
    ? '<span class="mp-avatar-tag">数字人视频</span>'
    : "";
  return '<div style="position:absolute;left:' + (cx - width / 2) + "px;top:" + (cy - height / 2) + "px;width:" + width + "px;height:" + height + "px;z-index:15;background:" + (ring > 0 ? esc(avatar.borderColor || "#E8A33D") : "transparent") + ";" + shapeStyle + "box-sizing:border-box;filter:drop-shadow(0 22px 46px rgba(14,17,22,0.8))" + '">' +
    '<div style="position:absolute;inset:' + ring + "px;background:#161B23;" + (clip ? `clip-path:${clip};` : `border-radius:${innerRadius};overflow:hidden;`) + '">' +
      media +
    '</div>' +
    tag +
  '</div>';
}

export function previewSubtitle(layout, scene, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
  const cw = cm.width;
  const ch = cm.height;
  const s = layout?.subtitle || {};
  const placement = ["auto", "bottom", "middle", "top"].includes(s.placement) ? s.placement : "auto";
  const align = ["left", "center", "right"].includes(s.align) ? s.align : "center";
  const offsetX = previewNum(s.offsetX, -300, 300, 0);
  const offsetY = previewNum(s.offsetY, -360, 360, 0);
  const defaultFontSize =
    cw === 1080 && ch === 1920 ? 54 : Math.round(54 * Math.max(0.82, Math.min(1, ch / 1600)));
  const defaultMarginV = ch === 1920 ? 240 : Math.round(240 * cm.scaleY);
  const fontSize = Math.round(previewNum(s.fontSize, 34, 80, defaultFontSize));
  const sample = Array.from(
    String(scene?.bullets?.[0] || scene?.kicker || scene?.title || "字幕位置预览"),
  ).slice(0, 16).join("");
  let x = cw / 2 + offsetX;
  let y = ch - defaultMarginV + offsetY;
  let translateX = "-50%";
  let translateY = "-100%";
  let width = cw - 160;
  if (placement !== "auto") {
    if (placement === "top") {
      y = Math.round(300 * cm.scaleY) + offsetY;
      translateY = "0";
    } else if (placement === "middle") {
      y = ch / 2 + offsetY;
      translateY = "-50%";
    } else {
      y = ch - Math.round(270 * cm.scaleY) + offsetY;
      translateY = "-100%";
    }
  } else {
    const avatar = layout?.avatar;
    const hasAvatar = layout?.mode !== "none" && Boolean(avatar && avatar.src);
    if (hasAvatar && layout.avoid !== false) {
      const w = Math.max(0, Math.min(cw, (Number(avatar.width) || 0.34) * cw));
      const h = w / previewShapeAspect(avatar.shape || "rounded", Number(avatar.aspect) || 0.75);
      const cx = Math.min(cw, Math.max(0, (Number(avatar.x) || 0.5) * cw));
      const cy = Math.min(ch, Math.max(0, (Number(avatar.y) || 0.76) * ch));
      const gap = Math.max(0, Number(layout.gap) || 0);
      if (Math.abs((Number(avatar.x) || 0.5) - 0.5) < 0.09) {
        const top = Math.max(0, cy - h / 2);
        const marginV = Math.max(defaultMarginV, Math.min(ch * 0.62, ch - top + gap));
        y = ch - marginV + offsetY;
        translateY = "-100%";
      } else {
        const left = cx - w / 2;
        const right = cx + w / 2;
        const edge = (Number(avatar.x) || 0.5) > 0.5 ? left : cw - right;
        x = Math.round(edge / 2) + 9 + offsetX;
        y = Math.round(cy) + offsetY;
        translateX = align === "left" ? "0" : align === "right" ? "-100%" : "-50%";
        translateY = "-50%";
        width = Math.max(320, edge - 80);
      }
    }
  }
  return '<div class="mp-subtitle" style="position:absolute;left:' + x + "px;top:" + y + "px;width:" + width +
    "px;transform:translate(" + translateX + "," + translateY + ");z-index:18;pointer-events:none;text-align:" + align +
    ";font-family:Microsoft YaHei,'PingFang SC',sans-serif;font-size:" + fontSize +
    "px;font-weight:700;line-height:1.3;color:#f5f1ea;letter-spacing:1px;text-shadow:0 2px 6px rgba(0,0,0,0.8),0 0 3px rgba(0,0,0,0.9)\">" +
    esc(sample) + "</div>";
}

export function previewMasthead(pal, { hideTagline = false, layout = uiLayout(), cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height) } = {}) {
  const cw = cm.width;
  const copy = uiHooks.previewSeriesCopy();
  const look = previewLook();
  const m = layout?.masthead || {};
  const tb = layout?.titleBar || {};
  const mScale = clampNumber(m.scale, 0.5, 1.8, 1);
  const mOffX = Math.round(clampNumber(m.offsetX, -320, 320, 0));
  const mOffY = Math.round(clampNumber(m.offsetY, -120, 480, 0));
  const tbScale = clampNumber(tb.scale, 0.5, 1.8, 1);
  const tbOffX = Math.round(clampNumber(tb.offsetX, -320, 320, 0));
  const tbOffY = Math.round(clampNumber(tb.offsetY, -280, 360, 0));
  const centered = look.align === "center";
  const rightReserve = centered ? 0 : 28;
  const barWidth = look.rule === "hairline" ? 3 : 6;
  const leadGap = centered ? 16 : 22;
  const mastheadInnerW = cw - cm.side * 2;
  const mastheadTextW = Math.max(240, mastheadInnerW - (centered ? 0 : barWidth + leadGap) - rightReserve);
  const fit = previewTitleLines(copy.title, mastheadTextW, cm.mastheadMaxSize, cm.mastheadMinSize, {
    hardMinSize: 32,
    maxHeight: cm.mastheadMaxHeight,
    lineHeight: 1.06,
    letterSpacing: look.track || 0,
    maxLines: 3,
    preferSingleMaxUnits: cm.isLandscape ? 14 : 8,
    maxUnitsPerLine: cm.isLandscape ? 18 : 11,
  });
  if (!fit || !fit.lines.length) return "";
  const lines = fit.lines;
  const size = Math.max(28, Math.round(fit.size * mScale));
  const barHeight = Math.round(size * 1.06 * lines.length + (lines.length > 1 ? 6 : 0));
  const titleHtml = lines
    .map(
      (line, i) =>
        '<div style="font-family:' + look.display + ";font-size:" + size + "px;line-height:1.06;font-weight:" + look.weight +
        ";letter-spacing:" + look.track + "px;text-transform:" + (look.upper ? "uppercase" : "none") + ";color:" +
        (i === 0 ? pal.ink : pal.accent) + ";white-space:normal;overflow-wrap:anywhere;text-align:" + (centered ? "center" : "left") +
        ";text-shadow:0 4px 26px rgba(0," + (i === 0 ? "0,0,0.55)" : "0,0,0.5)") +
        '">' + esc(line) + "</div>",
    )
    .join("");
  const tagFit = !hideTagline && copy.tagline
    ? previewTitleLines(copy.tagline, cw - cm.side * 2, cm.mastheadTagMaxSize, cm.mastheadTagMinSize, {
        hardMinSize: 18,
        maxHeight: Math.round(120 * Math.max(0.7, cm.scaleY)),
        lineHeight: 1.3,
        letterSpacing: (look.track || 0) + 3,
        maxLines: 3,
        preferSingleMaxUnits: cm.isLandscape ? 28 : 18,
        maxUnitsPerLine: cm.isLandscape ? 36 : 24,
      })
    : null;
  const tagSize = tagFit ? Math.max(16, Math.round(tagFit.size * tbScale)) : 28;
  const tagHtml = tagFit?.lines?.length
    ? '<div style="position:absolute;left:' + (cm.side + tbOffX) + "px;width:" + (cw - cm.side * 2) + "px;top:" +
      (cm.mastheadTop + mOffY + barHeight + (centered ? 46 : 22) + tbOffY) + "px;font-family:" + look.display + ";font-size:" + tagSize +
      "px;line-height:1.3;letter-spacing:" + (look.track + 3) + "px;text-transform:" + (look.upper ? "uppercase" : "none") +
      ";font-weight:500;color:" + pal.inkDim + ";text-align:" + (centered ? "center" : "left") + ';overflow-wrap:anywhere">' +
      tagFit.lines.map((row) => "<div>" + esc(row) + "</div>").join("") + "</div>"
    : "";
  const cornerTop = cm.mastheadTop + mOffY + Math.round(86 * Math.max(0.65, cm.scaleY));
  const corner =
    look.marker === "square"
      ? '<div style="position:absolute;right:' + cm.side + "px;top:" + cornerTop + 'px;width:14px;height:14px;background:' + pal.accent + ';opacity:0.9"></div>'
      : look.marker === "dot"
        ? '<div style="position:absolute;right:' + cm.side + "px;top:" + cornerTop + 'px;width:14px;height:14px;border-radius:50%;background:' + pal.accent + ';opacity:0.9"></div>'
        : look.marker === "bracket"
          ? '<div style="position:absolute;right:' + cm.side + "px;top:" + (cm.mastheadTop + mOffY + 8) + 'px;width:16px;height:22px;border-top:2.5px solid ' + pal.accent + ";border-right:2.5px solid " + pal.accent + ';opacity:0.9"></div>'
          : '<div style="position:absolute;right:' + cm.side + "px;top:" + cornerTop + "px;width:" + (look.marker === "bar" ? 26 : 12) + "px;height:" + (look.marker === "bar" ? 4 : 12) + 'px;' + (look.marker === "diamond" ? "transform:rotate(45deg);" : "") + "background:" + pal.accent + ';opacity:0.9"></div>';
  const lead = centered
    ? '<div style="width:88px;height:' + (look.radius > 0 ? 8 : 6) + 'px;border-radius:' + (look.radius > 0 ? 999 : 0) + 'px;background:' + pal.accent + ";box-shadow:0 0 22px " + pal.accent + '44"></div>'
    : '<div style="flex:none;width:' + barWidth + "px;height:" + barHeight + 'px;margin-top:8px;border-radius:' + (look.radius > 0 ? 3 : 0) + 'px;background:linear-gradient(180deg,' + pal.accent + "," + pal.accent + '66 78%,transparent);box-shadow:0 0 22px ' + pal.accent + '44"></div>';
  return '<div style="position:absolute;inset:0;z-index:60;pointer-events:none">' +
    '<div style="position:absolute;left:' + (cm.side + mOffX) + "px;width:" + mastheadInnerW + "px;top:" + (cm.mastheadTop + mOffY) + 'px;display:flex;' + (centered ? "flex-direction:column;align-items:center;gap:16px" : "gap:22px") + '">' +
      lead +
      '<div style="min-width:0;max-width:100%;flex:1;padding-right:' + rightReserve + "px;text-align:" + (centered ? "center" : "left") + '">' + titleHtml + '</div>' +
    '</div>' +
    tagHtml +
    corner +
  '</div>';
}

export function previewTitleBar(scene, pal, hasPhoto = true, { layout = uiLayout(), boxW = 948, boxLeft = 66, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height) } = {}) {
  const text = String(scene?.title || "").trim();
  if (!text) return "";
  const look = previewLook();
  const tb = layout?.titleBar || {};
  const tbScale = clampNumber(tb.scale, 0.5, 1.8, 1);
  const tbOffX = Math.round(clampNumber(tb.offsetX, -320, 320, 0));
  const tbOffY = Math.round(clampNumber(tb.offsetY, -280, 360, 0));
  const centered = look.align === "center";
  const fit = previewTitleLines(text, boxW, Math.round(52 * Math.max(0.76, cm.scaleY)), Math.round(28 * Math.max(0.78, cm.scaleY)), {
    hardMinSize: 22,
    maxHeight: Math.round(136 * Math.max(0.7, cm.scaleY)),
    lineHeight: 1.2,
    letterSpacing: look.track || 0,
    maxLines: 3,
    preferSingleMaxUnits: cm.isLandscape ? 16 : 11,
    maxUnitsPerLine: cm.isLandscape ? 20 : 14,
  });
  const size = Math.max(22, Math.round((fit?.size ?? 38) * tbScale));
  const linesHtml = (fit?.lines || [text])
    .map((line) => '<div style="overflow-wrap:anywhere">' + esc(line) + "</div>")
    .join("");
  const bgCss = hasPhoto
    ? "none"
    : "linear-gradient(180deg," + pal.bg + "F2 0%," + pal.bg + "DE 42%," + pal.bg + "A8 68%," + pal.bg + "52 86%," + pal.bg + "00 100%)";
  return '<div style="position:absolute;left:0;top:0;width:' + cm.width + "px;height:" + cm.titleH + "px;overflow:" + (hasPhoto ? "visible" : "hidden") + ";z-index:20;background:" + bgCss + '">' +
    '<div style="position:absolute;left:' + (boxLeft + tbOffX) + "px;top:" + (cm.titleBarTop + tbOffY) + "px;width:" + boxW + "px;min-height:" + Math.round(136 * Math.max(0.65, cm.scaleY)) + "px;display:flex;align-items:center;justify-content:" + (centered ? "center" : "flex-start") + '">' +
      '<div style="font-family:' + look.display + ";font-size:" + size + "px;line-height:1.2;letter-spacing:" + look.track + "px;font-weight:" + look.weight + ";text-transform:" + (look.upper ? "uppercase" : "none") + ";color:" + pal.ink + ";width:100%;max-width:" + boxW + "px;text-align:" + (centered ? "center" : "left") + ';display:flex;flex-direction:column;justify-content:center;text-shadow:0 4px 26px rgba(0,0,0,0.68)">' + linesHtml + '</div>' +
    '</div>' +
  '</div>';
}

export const previewStrip = (text) => String(text || "").replace(/[“”"]/g, "").replace(/[。！？!?]+$/g, "").trim();

export const previewFitTextSize = (text, min, max, availWidth = 900, targetLines = 2, hardMin = 22) => {
  const clean = previewStrip(text);
  const rawLines = clean
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!rawLines.length) return max;
  const unitOf = typeof window !== "undefined" && window.OdTitleBreak ? window.OdTitleBreak.textUnits : previewTextUnits;
  const lineMaxUnits = Math.max(1, ...rawLines.map((line) => unitOf(line)));
  const maxFitSingleLine = Math.floor(availWidth / (lineMaxUnits * 1.08));
  if (targetLines <= 1 || rawLines.length > 1) {
    return Math.max(hardMin, Math.min(max, maxFitSingleLine));
  }
  const perLineUnits = Math.max(1, lineMaxUnits / targetLines);
  const est = Math.floor(availWidth / (perLineUnits * 1.08));
  const softMinBounded = Math.max(min, Math.min(max, est));
  const singleSafe = Math.max(hardMin, Math.min(max, Math.floor(availWidth / (Math.min(lineMaxUnits, perLineUnits * 1.35) * 1.08))));
  return Math.max(hardMin, Math.min(softMinBounded, Math.max(hardMin, singleSafe)));
};

export const previewDensityScale = (items, zoneHeight = 780) => {
  const unitOf = typeof window !== "undefined" && window.OdTitleBreak ? window.OdTitleBreak.textUnits : previewTextUnits;
  const totalUnits = items.reduce((sum, item) => sum + unitOf(previewStrip(item)), 0);
  const hFactor = zoneHeight < 520 ? 0.84 : zoneHeight < 620 ? 0.91 : 1;
  const cFactor = totalUnits > 95 ? 0.84 : totalUnits > 68 ? 0.92 : 1;
  return Math.max(0.78, Math.min(1, hFactor * cFactor));
};

export function previewItemsOf(scene) {
  const list = ((scene?.bullets?.length ? scene.bullets : scene?.lines) || []).map(previewStrip).filter(Boolean);
  return list.length ? list : [previewStrip(scene?.title)].filter(Boolean);
}

export function previewHighlightHtml(text, scene, pal) {
  const str = String(text || "");
  const words = (Array.isArray(scene?.emphasis) ? scene.emphasis : [])
    .map((w) => String(w || "").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!str || !words.length) return esc(str);
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  let out = "";
  let cursor = 0;
  for (const m of str.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > cursor) out += esc(str.slice(cursor, idx));
    out += `<span style="color:${pal.accent};font-weight:700;border-bottom:3px solid ${pal.accent};padding-bottom:1px">${esc(m[0])}</span>`;
    cursor = idx + m[0].length;
  }
  if (cursor < str.length) out += esc(str.slice(cursor));
  return out || esc(str);
}

export function previewStatRows(scene) {
  const rows = [];
  if (scene?.number) {
    rows.push({
      label: previewStrip(scene.barTitle || scene.title).slice(0, 10),
      value: String(scene.number),
      unit: String(scene.unit || ""),
    });
  }
  const re = /(\d+(?:\.\d+)?)\s*(%|％|倍|亿|万|年|个月|台|个|小时|分钟|天|周|页|条|人|次)/g;
  const corpus = [...(scene?.bullets || []), ...(scene?.lines || []), ...(scene?.emphasis || [])].join("，");
  for (const clause of corpus.split(/[，,、；;。]/)) {
    const m = clause.match(re);
    if (!m) continue;
    const value = m[1];
    const unit = m[2] === "％" ? "%" : m[2];
    if (rows.some((r) => r.value === value && r.unit === unit)) continue;
    const label = previewStrip(clause.replace(m[0], "")).slice(0, 10) || "数据";
    rows.push({ label, value, unit });
    if (rows.length >= 3) break;
  }
  return rows;
}

export function previewPlotGrid(pal, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
  const cwTotal = cm.width;
  const cols = [0.16, 0.1, 0.13, 0.09, 0.14, 0.11, 0.12];
  const rows = [0.3, 0.36, 0.34];
  const h = Math.round(cm.height * 0.62);
  let x = 0;
  let rects = "";
  let idx = 0;
  for (const cw of cols) {
    let y = 0;
    for (const rh of rows) {
      const fill = idx === 12 ? pal.accentSoft : "rgba(255,255,255,0.018)";
      const op = idx === 12 ? 0.42 : 0.16;
      rects += `<rect x="${x + 6}" y="${y + 6}" width="${cwTotal * cw - 12}" height="${h * rh - 12}" rx="8" fill="${fill}" stroke="${pal.accent}" stroke-opacity="${op}" stroke-width="1.5"/>`;
      y += h * rh;
      idx += 1;
    }
    x += cwTotal * cw;
  }
  return `<div style="position:absolute;left:0;top:0;width:${cwTotal}px;height:${h}px;overflow:hidden"><svg width="${cwTotal}" height="${h}"><rect x="0" y="0" width="${cwTotal}" height="${h}" fill="${pal.bg}"/>${rects}</svg><div style="position:absolute;inset:0;background:linear-gradient(180deg,transparent 18%,${pal.bg}38 34%,${pal.bg}80 50%,${pal.bg}B8 64%,${pal.bg}D9 78%,${pal.bg}E8 92%)"></div></div>`;
}

export const previewIsLightHex = (hex) => {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
};

export const previewSoftCardBg = (pal) =>
  previewIsLightHex(pal?.bg) ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.10)";

export function previewVariantBody(scene, pal, look, geom = {}) {
  const variant = String(scene?.variant || "");
  const items = previewItemsOf(scene);
  const hl = (t) => previewHighlightHtml(t, scene, pal);
  const rad = look.radius || 0;
  const boxW = Math.max(360, Number(geom.boxW) || 948);
  const boxH = Math.max(320, Number(geom.boxH) || 780);
  const ds = previewDensityScale(items, boxH);
  const cardBg = previewSoftCardBg(pal);

  if (variant === "hero-backdrop") {
    const shownItems = items.slice(0, 2);
    const hDs = previewDensityScale(shownItems, boxH);
    const availW = Math.max(360, boxW - 42);
    const titleFit = previewTitleLines(scene.title, boxW, 108, 60, {
      hardMinSize: 34,
      maxHeight: 360,
      lineHeight: 1.18,
      letterSpacing: look.track || 0,
      maxLines: 3,
      preferSingleMaxUnits: 10,
      maxUnitsPerLine: 13,
    });
    const tLines = (titleFit?.lines || [previewStrip(scene.title)]).map((row) => `<div style="overflow-wrap:anywhere">${esc(row)}</div>`).join("");
    return `<div style="width:100%">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px"><div style="width:34px;height:3px;background:${pal.accent}"></div><div style="font-size:32px;letter-spacing:6px;font-weight:600;color:${pal.accent}">${esc(scene.barTitle || scene.kicker || "")}</div></div>
      <div style="font-family:${look.display};font-size:${titleFit?.size || 62}px;line-height:1.18;font-weight:900;color:${pal.ink};text-shadow:0 6px 30px rgba(0,0,0,0.55)">${tLines}</div>
      <div style="width:96px;height:4px;background:${pal.accent};margin:24px 0"></div>
      <div style="display:flex;flex-direction:column;gap:16px">${shownItems.map((t, i) => {
        const bodySize = Math.round((i === 0 ? previewFitTextSize(t, 38, 44, availW, 2, 30) : previewFitTextSize(t, 34, 40, availW, 2, 28)) * hDs);
        return `<div style="display:flex;gap:12px;align-items:flex-start">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${bodySize}px;line-height:1.5;color:${i === 0 ? pal.ink : pal.inkDim};font-weight:${i === 0 ? 600 : 400};overflow-wrap:break-word">${hl(t)}</div></div>`;
      }).join("")}</div>
    </div>`;
  }
  if (variant === "hero-mask" || variant === "reveal-split") {
    const kw = previewStrip((scene.emphasis && scene.emphasis[0]) || (variant === "hero-mask" ? scene.barTitle : "") || scene.title);
    const support = scene.bullets?.[0] || scene.lines?.[0] || previewStrip(scene.title);
    const kwSize = variant === "hero-mask" ? previewFitTextSize(kw, 56, 132, boxW, 1, 36) : previewFitTextSize(kw, 48, 92, boxW, 1, 34);
    return `<div style="width:100%;text-align:center;display:flex;flex-direction:column;align-items:center">
      <div style="font-family:${look.display};font-size:${kwSize}px;line-height:1.1;font-weight:900;color:${pal.accent};max-width:100%;overflow-wrap:anywhere;text-shadow:0 4px 26px rgba(0,0,0,0.5)">${esc(kw)}</div>
      <div style="width:92px;height:4px;background:${pal.accent};border-radius:2px;margin:24px 0"></div>
      <div style="font-size:42px;line-height:1.5;color:${pal.inkDim};max-width:${Math.min(840, boxW)}px;overflow-wrap:break-word">${hl(support)}</div>
    </div>`;
  }
  if (variant === "hero-split") {
    const lead = previewStrip(scene.number || scene.emphasis?.[0] || scene.bullets?.[0] || scene.title);
    const rest = items.filter((t) => t !== lead).slice(0, 3);
    const leftW = Math.min(320, Math.round(boxW * 0.34));
    const leadSize = previewFitTextSize(lead, 40, 74, leftW, 2, 30);
    const rDs = previewDensityScale(rest, boxH);
    return `<div style="display:flex;gap:26px;width:100%;align-items:flex-start">
      <div style="flex:0 0 ${leftW}px;min-width:0"><div style="width:54px;height:3px;background:${pal.accent};margin-bottom:16px"></div><div style="font-family:${look.display};font-size:${leadSize}px;line-height:1.18;font-weight:900;color:${pal.accent};overflow-wrap:anywhere">${esc(lead)}</div></div>
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:16px">${rest.map((t, i) => `<div style="display:flex;gap:12px;align-items:flex-start">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${Math.round(42 * rDs)}px;line-height:1.5;color:${i === 0 ? pal.ink : pal.inkDim};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>
    </div>`;
  }
  if (variant === "stat-row") {
    const rows = previewStatRows(scene).slice(0, 3);
    const shownBullets = (scene.bullets || []).slice(0, 2);
    const bDs = previewDensityScale(shownBullets, boxH);
    const availW = Math.max(360, boxW - 42);
    return `<div style="display:flex;gap:14px;width:100%;align-items:stretch">${rows.map((r, i) => {
      const len = Array.from(`${String(r.value || "")}${String(r.unit || "")}`).length;
      const valSize = len <= 4 ? 92 : len <= 6 ? 70 : len <= 8 ? 54 : 44;
      const unitSize = len <= 4 ? 40 : 28;
      return `<div style="flex:1 1 0;min-width:0;overflow:hidden;padding:24px 14px;text-align:center;text-shadow:0 2px 18px rgba(0,0,0,0.75)"><div style="font-size:32px;line-height:1.3;color:${pal.ink};letter-spacing:2px;overflow-wrap:anywhere">${esc(r.label)}</div><div style="margin-top:10px;font-family:${look.display};font-size:${valSize}px;font-weight:${look.weight};color:${i === 0 ? pal.accent : pal.ink};line-height:1.06;overflow-wrap:anywhere">${esc(r.value)}${r.unit ? `<span style="font-size:${unitSize}px;margin-left:4px">${esc(r.unit)}</span>` : ""}</div></div>`;
    }).join("")}</div>${shownBullets.length ? `<div style="margin-top:30px;display:flex;flex-direction:column;gap:14px;width:100%">${shownBullets.map((t, i) => `<div style="display:flex;gap:12px;align-items:flex-start">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${Math.round(previewFitTextSize(t, 40, 48, availW, 2, 32) * bDs)}px;line-height:1.5;color:${pal.inkDim};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>` : ""}`;
  }
  if (variant === "stat-hero" || variant === "progress") {
    const num = String(scene.number || previewStatRows(scene)[0]?.value || "—");
    const unit = String(scene.unit || previewStatRows(scene)[0]?.unit || "");
    const numSize = variant === "progress"
      ? previewFitTextSize(num, 110, 174, Math.round(boxW * 0.68), 1, 88)
      : previewFitTextSize(num, 120, 196, Math.round(boxW * 0.7), 1, 90);
    const unitSize = Math.round((variant === "progress" ? 56 : 60) * Math.min(1, numSize / 155));
    const shownBullets = (variant === "progress" ? items : (scene.bullets || [])).slice(0, 2);
    const bDs = previewDensityScale(shownBullets, boxH);
    const availW = Math.max(360, boxW - 42);
    const subRows = variant === "stat-hero" ? previewStatRows(scene).filter((r) => r.value !== num).slice(0, 2) : [];
    const bar = variant === "progress" ? `<div style="margin:24px 0;width:100%;height:24px;background:${pal.line};border-radius:${rad > 0 ? 12 : 0}px;overflow:hidden"><div style="width:76%;height:100%;background:linear-gradient(90deg,${pal.accent}66,${pal.accent})"></div></div>` : `<div style="width:100%;height:3px;background:linear-gradient(90deg,${pal.accent},${pal.line});margin:28px 0"></div>`;
    const bodyList = subRows.length
      ? subRows.map((row) => `<div style="display:flex;align-items:baseline;gap:12px"><div style="font-family:${look.display};font-size:${Math.round(44 * bDs)}px;font-weight:800;color:${pal.ink};flex-shrink:0">${esc(row.value)}<span style="font-size:${Math.round(28 * bDs)}px;color:${pal.inkDim};margin-left:4px">${esc(row.unit)}</span></div><div style="font-size:${Math.round(36 * bDs)}px;color:${pal.inkDim};min-width:0;overflow-wrap:break-word">${esc(row.label)}</div></div>`).join("")
      : shownBullets.map((t, i) => {
          const bSize = variant === "progress" ? Math.round(previewFitTextSize(t, 40, 46, availW, 2, 32) * bDs) : Math.round(42 * bDs);
          return `<div style="display:flex;gap:12px;align-items:flex-start">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${bSize}px;line-height:1.5;color:${pal.inkDim};overflow-wrap:break-word">${hl(t)}</div></div>`;
        }).join("");
    return `<div style="width:100%"><div style="display:flex;align-items:flex-end;gap:14px"><div style="font-family:${look.display};font-size:${numSize}px;line-height:0.9;font-weight:900;color:${pal.accent};letter-spacing:-5px">${esc(num)}</div>${unit ? `<div style="font-family:${look.display};font-size:${unitSize}px;font-weight:800;color:${pal.ink};padding-bottom:14px">${esc(unit)}</div>` : ""}</div>${bar}<div style="display:flex;flex-direction:column;gap:16px">${bodyList}</div></div>`;
  }
  if (variant === "bars") {
    const rows = previewStatRows(scene).slice(0, 3);
    const bDs = previewDensityScale(rows.map((r) => r.label), boxH);
    const max = Math.max(1, ...rows.map((r) => Number.parseFloat(r.value) || 0));
    return `<div style="width:100%">${rows.map((r, i) => {
      const pct = Math.min(100, Math.max(10, ((Number.parseFloat(r.value) || 0) / max) * 100));
      const hi = i === 0;
      return `<div style="margin-bottom:32px"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:12px"><div style="flex:1;min-width:0;font-size:${Math.round(38 * bDs)}px;color:${hi ? pal.ink : pal.inkDim};font-weight:${hi ? 700 : 500};overflow-wrap:break-word">${esc(r.label)}</div><div style="flex-shrink:0;font-family:${look.display};font-size:${Math.round(50 * bDs)}px;font-weight:800;color:${hi ? pal.accent : pal.ink}">${esc(r.value)}<span style="font-size:${Math.round(28 * bDs)}px;color:${pal.inkDim};margin-left:3px">${esc(r.unit)}</span></div></div><div style="width:100%;height:${hi ? 28 : 20}px;background:${pal.line};border-radius:${rad}px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${hi ? `linear-gradient(90deg,${pal.accent}88,${pal.accent})` : pal.inkFaint}"></div></div></div>`;
    }).join("")}</div>`;
  }
  if (variant === "compare-split") {
    const left = items[0] || previewStrip(scene.title);
    const right = items[1] || items[0] || "";
    const colW = Math.max(200, Math.floor((boxW - 3) / 2) - 52);
    const cDs = previewDensityScale([left, right], boxH);
    return `<div style="display:flex;width:100%;gap:3px">${[left, right].map((t, i) => {
      const acc = i === 1;
      const colSize = Math.round(previewFitTextSize(t, 34, 44, colW, 3, 26) * cDs);
      return `<div style="flex:1 1 0;min-width:0;min-height:300px;padding:30px 24px;background:${cardBg};border-top:3px solid ${acc ? pal.accent : pal.line};display:flex;flex-direction:column;gap:16px"><div style="font-family:${look.display};font-size:30px;font-weight:800;letter-spacing:4px;color:${acc ? pal.accent : pal.inkFaint}">${i === 0 ? "A" : "B"}</div><div style="font-size:${colSize}px;line-height:1.48;color:${acc ? pal.ink : pal.inkDim};font-weight:${acc ? 700 : 500};overflow-wrap:anywhere">${hl(t)}</div></div>`;
    }).join("")}</div>`;
  }
  if (variant === "compare-stack") {
    const sides = items.length >= 2 ? items.slice(0, 2) : [previewStrip(scene.title), items[0] || ""];
    const cDs = previewDensityScale(sides, boxH);
    return `<div style="display:flex;flex-direction:column;gap:20px;width:100%">${sides.map((t, i) => {
      const acc = i === 1;
      const size = Math.round(previewFitTextSize(t, 36, 44, Math.max(300, boxW - 140), 2, 28) * cDs);
      return `<div style="background:${cardBg};border:1.5px solid ${acc ? `${pal.accent}66` : pal.line};border-left:5px solid ${acc ? pal.accent : pal.inkFaint};border-radius:${rad}px;padding:26px 26px;display:flex;gap:18px;align-items:center"><div style="flex:0 0 52px;font-family:${look.display};font-size:36px;font-weight:800;color:${acc ? pal.accent : pal.inkFaint}">${i === 0 ? "A" : "B"}</div><div style="flex:1;min-width:0;font-size:${size}px;line-height:1.45;color:${acc ? pal.ink : pal.inkDim};font-weight:${acc ? 700 : 500};overflow-wrap:break-word">${hl(t)}</div></div>`;
    }).join("")}</div>`;
  }
  if (variant === "timeline") {
    const list = items.slice(0, 3);
    const tDs = previewDensityScale(list, boxH);
    const textW = Math.max(360, boxW - 84);
    const dotRadius = rad > 0 ? "50%" : "3px";
    const dotTransform = rad > 0 ? "" : "transform:rotate(45deg);";
    return `<div style="width:100%;position:relative;padding-left:52px;display:flex;flex-direction:column;gap:24px"><div style="position:absolute;left:16px;top:26px;bottom:26px;width:4px;background:linear-gradient(180deg,${pal.accent},${pal.line});border-radius:2px"></div>${list.map((t, i) => {
      const itemSize = Math.round(previewFitTextSize(t, 40, i === 0 ? 48 : 44, textW, 2, 32) * tDs);
      const dotShadow = i === 0 ? `box-shadow:0 0 18px ${pal.accent}88;` : "";
      return `<div style="position:relative"><div style="position:absolute;left:-45px;top:50%;width:22px;height:22px;margin-top:-11px;border-radius:${dotRadius};${dotTransform}background:${i === 0 ? pal.accent : pal.bg};border:3px solid ${i === 0 ? pal.accent : pal.inkFaint};${dotShadow}"></div><div style="padding:22px 26px;background:${cardBg};border:1px solid ${i === 0 ? `${pal.accent}66` : pal.line};border-left:4px solid ${i === 0 ? pal.accent : pal.inkFaint};border-radius:${rad}px"><div style="font-size:${itemSize}px;line-height:1.44;font-weight:${i === 0 ? 700 : 500};color:${i === 0 ? pal.ink : pal.inkDim};text-shadow:0 2px 14px rgba(0,0,0,0.65);overflow-wrap:break-word">${hl(t)}</div></div></div>`;
    }).join("")}</div>`;
  }
  if (variant === "steps") {
    const list = items.slice(0, 3);
    const sDs = previewDensityScale(list, boxH);
    const stepW = Math.max(320, boxW - 64);
    return `<div style="position:relative;width:100%;padding-left:54px"><div style="position:absolute;left:20px;top:24px;bottom:20px;width:2px;background:linear-gradient(180deg,${pal.accent},${pal.line})"></div>${list.map((t, i) => `<div style="position:relative;padding-bottom:34px"><div style="position:absolute;left:-43px;top:16px;width:20px;height:20px;border-radius:50%;background:${i === 0 ? pal.accent : pal.bg};border:3px solid ${i === 0 ? pal.accent : pal.inkFaint}"></div><div style="font-size:${Math.round(previewFitTextSize(t, 40, 46, stepW, 2, 30) * sDs)}px;line-height:1.48;color:${i === 0 ? pal.ink : pal.inkDim};font-weight:${i === 0 ? 700 : 500};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>`;
  }
  if (variant === "list-stack" || variant === "reveal-stack") {
    const isStack = variant === "list-stack";
    const list = items.slice(0, 3);
    const lDs = previewDensityScale(list, boxH);
    return `<div style="width:100%;display:flex;flex-direction:column">${list.map((t, i) => `<div style="display:flex;gap:16px;align-items:flex-start;padding:${isStack ? 28 : 22}px 0;border-bottom:1px solid ${pal.line}">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 18)}<div style="flex:1;min-width:0;font-size:${Math.round((i === 0 ? (isStack ? 48 : 52) : (isStack ? 40 : 42)) * lDs)}px;line-height:1.44;font-weight:${i === 0 ? (isStack ? 700 : 800) : 500};color:${i === 0 ? pal.ink : pal.inkDim};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>`;
  }
  if (variant === "list-cards") {
    const list = items.slice(0, 3);
    const lDs = previewDensityScale(list, boxH);
    const cardTextW = Math.max(340, boxW - 108);
    return `<div style="display:flex;flex-direction:column;gap:18px;width:100%">${list.map((t, i) => `<div style="display:flex;align-items:center;gap:18px;background:${cardBg};border:1px solid ${i === 0 ? `${pal.accent}66` : pal.line};border-radius:${rad}px;padding:26px 28px">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 0)}<div style="flex:1;min-width:0;font-size:${Math.round((i === 0 ? previewFitTextSize(t, 42, 48, cardTextW, 2, 30) : previewFitTextSize(t, 38, 44, cardTextW, 2, 28)) * lDs)}px;line-height:1.45;color:${i === 0 ? pal.ink : pal.inkDim};font-weight:${i === 0 ? 700 : 500};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>`;
  }
  if (variant === "list-chips") {
    return `<div style="display:flex;gap:18px;flex-wrap:wrap;width:100%">${items.slice(0, 4).map((t, i) => `<div style="padding:18px 30px;border-radius:${rad}px;border:1.5px solid ${i === 0 ? pal.accent : pal.line};background:${cardBg};color:${i === 0 ? pal.accent : pal.inkDim};font-size:38px;font-weight:600;max-width:100%;overflow-wrap:anywhere">${esc(t)}</div>`).join("")}</div>`;
  }
  if (variant === "quote-card" || variant === "quote-mask") {
    const bgTint = variant === "quote-mask" ? `background:${cardBg};border-radius:${rad}px;padding:24px 28px;` : "padding:10px 0 10px 28px;";
    const shownSub = items.slice(1, 3);
    const qDs = previewDensityScale([items[0] || "", ...shownSub].filter(Boolean), boxH);
    const textAvailW = Math.max(360, boxW - 70);
    const leadSize = Math.round(previewFitTextSize(items[0] || "", 48, 72, textAvailW, 2, 30) * qDs);
    return `<div style="width:100%;${bgTint}border-left:4px solid ${pal.accent};text-shadow:0 3px 22px rgba(0,0,0,0.78)"><div style="font-family:${look.display};font-size:132px;line-height:0.8;color:${pal.accent};opacity:0.5;font-weight:800">“</div><div style="margin-top:12px;font-family:${look.display};font-size:${leadSize}px;line-height:1.42;font-weight:${look.weight};color:${pal.ink};overflow-wrap:break-word">${hl(items[0] || "")}</div>${shownSub.map((t) => `<div style="margin-top:16px;font-size:${Math.round(previewFitTextSize(t, 38, 48, textAvailW, 2, 30) * qDs)}px;line-height:1.5;color:${pal.inkDim};overflow-wrap:break-word">${hl(t)}</div>`).join("")}</div>`;
  }
  if (variant === "location-card") {
    const list = items.slice(0, 2);
    const lDs = previewDensityScale(list, boxH);
    const availW = Math.max(320, boxW - 100);
    return `<div style="width:100%;background:${cardBg};border:1.5px solid ${pal.line};border-radius:${rad}px;padding:32px 32px"><div style="display:flex;align-items:center;gap:10px;margin-bottom:18px"><div style="width:10px;height:10px;border-radius:5px;background:${pal.accent}"></div><div style="font-size:32px;letter-spacing:5px;font-weight:600;color:${pal.accent}">${esc(scene.barTitle || scene.kicker || "")}</div></div>${list.map((t, i) => `<div style="display:flex;gap:12px;align-items:flex-start;margin-top:${i === 0 ? 0 : 16}px">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${Math.round((i === 0 ? previewFitTextSize(t, 42, 46, availW, 2, 32) : previewFitTextSize(t, 38, 42, availW, 2, 30)) * lDs)}px;line-height:1.5;color:${i === 0 ? pal.ink : pal.inkDim};font-weight:${i === 0 ? 700 : 500};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>`;
  }
  if (variant === "location-full") {
    const titleFit = previewTitleLines(scene.title, boxW, 84, 52, {
      hardMinSize: 30,
      maxHeight: 280,
      lineHeight: 1.2,
      letterSpacing: look.track || 0,
      maxLines: 3,
      preferSingleMaxUnits: 12,
      maxUnitsPerLine: 15,
    });
    const tLines = (titleFit?.lines || [previewStrip(scene.title)]).map((row) => `<div style="overflow-wrap:anywhere">${esc(row)}</div>`).join("");
    const list = items.slice(0, 2);
    const lDs = previewDensityScale(list, boxH);
    return `<div style="width:100%"><div style="font-family:${look.display};font-size:${titleFit?.size || 52}px;line-height:1.2;font-weight:900;color:${pal.ink};text-shadow:0 6px 28px rgba(0,0,0,0.6)">${tLines}</div><div style="display:flex;align-items:center;gap:10px;margin:24px 0"><div style="width:8px;height:8px;border-radius:4px;background:${pal.accent}"></div><div style="flex:1;height:1px;background:linear-gradient(90deg,${pal.accent},${pal.line})"></div></div>${list.map((t, i) => `<div style="display:flex;gap:12px;align-items:flex-start;margin-top:${i === 0 ? 0 : 14}px">${previewMarker(look, i === 0 ? pal.accent : pal.inkFaint, 16)}<div style="flex:1;min-width:0;font-size:${Math.round((i === 0 ? 44 : 40) * lDs)}px;line-height:1.5;color:${i === 0 ? pal.ink : pal.inkDim};font-weight:${i === 0 ? 600 : 400};overflow-wrap:break-word">${hl(t)}</div></div>`).join("")}</div>`;
  }
  if (variant === "closing-cta" || variant === "closing-minimal" || scene.layout === "closing") {
    const line = previewStrip(scene.lines?.[scene.lines.length - 1] || scene.title);
    const lineFit = previewTitleLines(line, boxW, 74, 48, {
      hardMinSize: 28,
      maxHeight: 300,
      lineHeight: 1.38,
      letterSpacing: look.track || 0,
      maxLines: 3,
      preferSingleMaxUnits: 12,
      maxUnitsPerLine: 15,
    });
    const lineHtml = (lineFit?.lines || [line]).map((row) => `<div style="overflow-wrap:anywhere">${esc(row)}</div>`).join("");
    const pills = variant === "closing-minimal" ? "" : `<div style="display:flex;justify-content:center;gap:16px;margin-top:34px;flex-wrap:wrap">${items.slice(0, 2).map((t, i) => `<div style="padding:18px 34px;border-radius:${rad}px;border:1.5px solid ${i === 0 ? pal.accent : pal.line};background:${cardBg};color:${i === 0 ? pal.accent : pal.inkDim};font-size:38px;font-weight:600;max-width:100%;overflow-wrap:anywhere">${esc(t)}</div>`).join("")}</div>`;
    return `<div style="width:100%;text-align:center"><div style="font-size:32px;letter-spacing:8px;font-weight:600;color:${pal.accent};margin-bottom:22px">${esc(scene.barTitle || scene.kicker || "")}</div><div style="font-family:${look.display};font-size:${lineFit?.size || 52}px;line-height:1.38;font-weight:${look.weight};color:${pal.ink}">${lineHtml}</div><div style="width:120px;height:3px;background:${pal.accent};margin:30px auto 0"></div>${pills}</div>`;
  }
  if (variant === "statement-side") {
    const lead = items[0] || previewStrip(scene.title);
    const rest = items.slice(1, 3);
    const shownRight = rest.length ? rest : items.slice(0, 2);
    const sDs = previewDensityScale([lead, ...shownRight], boxH);
    const leftW = Math.min(300, Math.round(boxW * 0.34));
    const rightW = Math.max(260, boxW - leftW - 28);
    const leftSize = previewFitTextSize(lead, 38, 56, leftW, 2, 28);
    return `<div style="display:flex;gap:28px;width:100%;align-items:flex-start"><div style="flex:0 0 ${leftW}px;min-width:0"><div style="width:54px;height:3px;background:${pal.accent};margin-bottom:18px"></div><div style="font-family:${look.display};font-size:${leftSize}px;line-height:1.36;font-weight:${look.weight};color:${pal.ink};overflow-wrap:break-word">${hl(lead)}</div></div><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:16px;padding-top:6px">${shownRight.map((t) => `<div style="font-size:${Math.round(previewFitTextSize(t, 38, 44, rightW, 2, 28) * sDs)}px;line-height:1.55;color:${pal.inkDim};border-bottom:1px solid ${pal.line};padding-bottom:18px;overflow-wrap:break-word">${hl(t)}</div>`).join("")}</div></div>`;
  }
  // statement & default
  const list = items.slice(0, 2);
  const sDs = previewDensityScale(list, boxH);
  const availW = Math.max(360, boxW - 36);
  return `<div style="display:flex;flex-direction:column;width:100%;gap:18px">${list.map((t, i) => `<div style="border-left:3px solid ${i === 0 ? pal.accent : pal.line};padding-left:24px;margin-top:10px;font-size:${i === 0 ? Math.round(previewFitTextSize(t, 48, 66, availW, 2, 30) * sDs) : Math.round(previewFitTextSize(t, 40, 48, availW, 2, 30) * sDs)}px;line-height:1.45;font-weight:${i === 0 ? 700 : 500};color:${i === 0 ? pal.ink : pal.inkDim};text-shadow:0 2px 18px rgba(0,0,0,0.6);overflow-wrap:break-word">${hl(t)}</div>`).join("")}</div>`;
}

export function resolvePreviewSceneLayout(layout, scene, cm) {
  const av = scene?.avatar;
  if (!layout || layout.mode === "none" || !layout.avatar?.src || !av || typeof av !== "object") {
    return layout;
  }
  const preset = String(av.preset || "").trim();
  if (preset === "hidden") {
    return { ...layout, avoid: false, _hiddenScene: true };
  }
  const nextAvatar = { ...layout.avatar };
  const isThreeFour = cm.width < cm.height && Math.abs(cm.width / cm.height - 0.75) < 0.04;
  if (preset === "hero-full") {
    nextAvatar.x = 0.5;
    nextAvatar.y = 0.5;
    nextAvatar.width = 1;
    nextAvatar.shape = "square";
    nextAvatar.fit = "cover";
    nextAvatar.borderWidth = 0;
  } else if (preset === "half-split") {
    nextAvatar.x = 0.5;
    nextAvatar.y = isThreeFour ? 0.78 : 0.77;
    nextAvatar.width = isThreeFour ? 0.88 : 0.92;
    nextAvatar.shape = av.shape || "rounded";
    nextAvatar.fit = "cover";
  } else if (preset === "corner-pip") {
    nextAvatar.x = isThreeFour ? 0.8 : 0.79;
    nextAvatar.y = 0.76;
    nextAvatar.width = isThreeFour ? 0.28 : 0.3;
    nextAvatar.shape = av.shape || "circle";
    nextAvatar.fit = "cover";
  } else if (preset === "bottom-center") {
    nextAvatar.x = 0.5;
    nextAvatar.y = isThreeFour ? 0.79 : 0.78;
    nextAvatar.width = isThreeFour ? 0.4 : 0.44;
    nextAvatar.shape = av.shape || "rounded";
  }
  if (Number.isFinite(Number(av.x))) nextAvatar.x = Number(av.x);
  if (Number.isFinite(Number(av.y))) nextAvatar.y = Number(av.y);
  if (Number.isFinite(Number(av.width))) nextAvatar.width = Number(av.width);
  if (av.shape) nextAvatar.shape = av.shape;
  return {
    ...layout,
    avoid: preset === "hero-full" ? false : layout.avoid,
    avatar: nextAvatar,
    _zLayer: av.zLayer || "front",
  };
}

export function previewSceneHtml(scene, styleOverride) {
  const pal = previewPalette();
  const spec = previewCanvasSpec();
  const cm = previewCanvasMetrics(spec.width, spec.height);
  const cw = cm.width;
  const ch = cm.height;
  const material = Boolean(scene && scene.photoSource === "material" && scene.layout !== "closing");
  const style = normalizeSceneLayoutClient(styleOverride || scene?.layoutStyle);
  const preset = material ? style.preset : "full";
  const baseLayout = state.dirty ? uiLayout() : state.motion?.layout || uiLayout();
  const layout = resolvePreviewSceneLayout(baseLayout, scene, cm);
  const box = previewSafeBox(layout, cm);
  const topBoxTop = Math.round(cm.titleH * (500 / 590));
  const photoBox = preset === "top"
    ? { left: 0, top: topBoxTop, width: cw, height: Math.round(440 * Math.max(0.65, cm.scaleY)) }
    : preset === "left"
      ? { left: 0, top: topBoxTop, width: cm.materialTopBoxH, height: Math.max(360, ch - topBoxTop - cm.safeBottom) }
      : { left: 0, top: 0, width: cw, height: ch };
  const contentBottomInset = Math.max(cm.safeBottom, box.bottom);
  const contentMinTop = material
    ? preset === "full"
      ? cm.materialFullTop
      : preset === "top"
        ? cm.materialTopTop
        : cm.materialLeftTop
    : cm.textAnchor;
  const contentMaxTop = Math.max(contentMinTop, ch - contentBottomInset - Math.round(200 * Math.max(0.6, cm.scaleY)));
  const contentTop = contentMinTop + (style.contentY / 100) * (contentMaxTop - contentMinTop);
  const baseLeft = preset === "left" ? cm.materialLeftSplit : box.left;
  const baseWidth = preset === "left" ? cw - box.right - cm.materialLeftSplit : cw - box.left - box.right;
  const shift = Math.round((style.contentX / 100) * Math.min(180, baseWidth * 0.22));
  const contentLeft = baseLeft + shift;
  const contentWidth = Math.max(240, baseWidth - shift);
  const justify = style.contentAlign === "center" ? "center" : style.contentAlign === "right" ? "flex-end" : "flex-start";
  const body = layout.body || {};
  const bodyScale = clampNumber(body.scale, 0.5, 2, 1);
  const bodyOffsetX = Math.round(clampNumber(body.offsetX, -540, 540, 0));
  const bodyOffsetY = Math.round(clampNumber(body.offsetY, -960, 960, 0));
  const bodyWidth = Math.round(clampNumber(body.width, 40, 120, 100));
  const look = previewLook();
  const variant = String(scene?.variant || "");
  const photoUrl = previewPhotoUrl(scene);
  const noTitleBar = !material && new Set(["hero-backdrop", "hero-mask", "location-full", "closing-cta"]).has(variant);
  const hasTitleBar = !noTitleBar && Boolean(String(scene?.title || "").trim());
  const topBound = hasTitleBar ? cm.titleH + 16 : cm.titleBarTop;
  const availHeight = Math.max(320, ch - contentBottomInset - topBound);
  const bodyWrapStyle =
    "width:" +
    bodyWidth +
    "%;max-width:100%;box-sizing:border-box;overflow-wrap:break-word;transform:translate(" +
    bodyOffsetX +
    "px," +
    bodyOffsetY +
    "px) scale(" +
    bodyScale +
    ");transform-origin:" +
    (material ? "center top" : "center center") +
    ";";
  const photo = photoUrl
    ? '<div style="position:absolute;left:' + photoBox.left + "px;top:" + photoBox.top + "px;width:" + photoBox.width + "px;height:" + photoBox.height + 'px;overflow:hidden;background:' + pal.bgSoft + '">' +
        '<div style="position:absolute;inset:0;background-image:url(\'' + photoUrl + '\');background-size:cover;background-position:' + style.photoX + "% " + style.photoY + "%;transform:scale(" + style.photoScale + ");transform-origin:" + style.photoX + "% " + style.photoY + '%;filter:brightness(1.06) saturate(1.04)"></div>' +
      '</div>'
    : !material
      ? previewPlotGrid(pal, cm)
      : '<div style="position:absolute;inset:0;background:linear-gradient(155deg,' + pal.bgSoft + "," + pal.bg + ')"></div>';
  const dimScale = !material && scene?.focal === "photo" ? 0.58 : 1;
  const topScrim = photoUrl
    ? '<div style="position:absolute;inset:0;z-index:2;opacity:' + dimScale + ';background:linear-gradient(180deg,' + pal.bg + 'E6 0%,' + pal.bg + 'A8 22%,' + pal.bg + '33 38%,' + pal.bg + '00 52%)"></div>'
    : "";
  const bottomScrim = photoUrl
    ? '<div style="position:absolute;inset:0;z-index:3;opacity:' + dimScale + ';background:linear-gradient(180deg,' + pal.bg + '00 0%,' + pal.bg + '00 38%,' + pal.bg + '33 52%,' + pal.bg + 'AA 68%,' + pal.bg + 'E6 84%,' + pal.bg + 'F2 100%)"></div>'
    : "";
  const usableW = Math.max(240, cw - box.left - box.right);
  const titleBarOpacity = !material && scene?.focal === "quote" ? 0.72 : 1;
  const titleBar = noTitleBar ? "" : `<div style="opacity:${titleBarOpacity}">${previewTitleBar(scene, pal, Boolean(photoUrl), { layout, boxW: usableW, boxLeft: box.left, cm })}</div>`;
  const copy = uiHooks.previewSeriesCopy();
  const mastheadMode = ["first", "pin-title", "pin-all"].includes(currentUi().mastheadMode) ? currentUi().mastheadMode : "first";
  const showMasthead =
    Boolean(copy.title) &&
    (mastheadMode !== "first" ||
      ((scene?.index ?? 0) === 0 &&
        !(state.motion?.scenes || []).some((sc) => String(sc?.title || "").replace(/[\s，。！？、“”"'：:；;·—\-]/g, "") === String(copy.title).replace(/[\s，。！？、“”"'：:；;·—\-]/g, ""))));
  const masthead = showMasthead ? previewMasthead(pal, { hideTagline: mastheadMode === "pin-title", layout, cm }) : "";
  const kickerMark = previewMarker(look, pal.accent, 0);
  const kicker = scene?.kicker
    ? '<div style="display:flex;align-items:center;gap:12px;margin-bottom:18px">' + kickerMark + '<div style="font-family:' + look.display + ";font-size:30px;letter-spacing:" + (look.track + 4) + "px;text-transform:" + (look.upper ? "uppercase" : "none") + ";color:" + pal.accent + ';font-weight:600">' + esc(scene.kicker) + '</div></div>'
    : "";
  let innerBody = "";
  if (material) {
    const bullets = (scene?.bullets || []).slice(0, 3).map((text, i) =>
      '<div style="display:flex;gap:12px;align-items:flex-start;justify-content:' + justify + ';margin-top:8px">' +
        previewMarker(look, i === 0 ? pal.accent : pal.inkDim, 14) +
        '<div style="flex:1;min-width:0;font-size:' + (preset === "left" ? 27 : 31) + "px;line-height:1.5;font-weight:" + (i === 0 ? 700 : 500) + ";color:" + pal.ink + ";opacity:" + (i === 0 ? 1 : 0.86) + ';overflow-wrap:break-word;text-shadow:0 2px 18px rgba(0,0,0,0.7)">' + esc(text) + '</div>' +
      '</div>',
    ).join("");
    innerBody = '<div>' + bullets + '</div>';
  } else {
    innerBody = previewVariantBody(scene, pal, look, { boxW: contentWidth, boxH: availHeight });
  }
  const containerPosStyle = material
    ? 'position:absolute;left:' + contentLeft + "px;top:" + contentTop + "px;width:" + contentWidth + "px;z-index:10;display:flex;flex-direction:column;align-items:flex-start;text-align:" + style.contentAlign
    : 'position:absolute;left:' + contentLeft + "px;top:" + topBound + "px;width:" + contentWidth + "px;height:" + availHeight + "px;z-index:10;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;text-align:" + style.contentAlign;
  return '<div style="position:absolute;inset:0;background:' + pal.bg + '">' +
    photo + topScrim + bottomScrim +
    titleBar +
    masthead +
    '<div style="' + containerPosStyle + '">' +
      '<div style="' + bodyWrapStyle + 'display:flex;flex-direction:column;align-items:flex-start">' +
        kicker +
        innerBody +
      '</div>' +
    '</div>' +
    (layout._hiddenScene ? "" : previewAvatar(layout, cm)) +
    previewSubtitle(layout, scene, cm) +
  '</div>';
}

export function previewScene() {
  const scenes = state.motion?.scenes || [];
  if (!scenes.length) return null;
  const found = scenes.find((scene) => scene.id === state.previewSceneId);
  if (found) return found;
  const fallback = scenes.find((scene) => scene.photoSource === "material" && scene.layout !== "closing") || scenes[0];
  state.previewSceneId = fallback.id;
  return fallback;
}

export function previewSceneSource(scene) {
  if (!scene) return "";
  if (scene.layout === "closing") return "收尾";
  if (scene.photoSource === "material") {
    const chapter = scene.chapter && scene.chapter !== "未分章" ? scene.chapter : "";
    return chapter ? `素材 · ${chapter}` : "素材图";
  }
  return scene.photoKey ? `网络图 · ${scene.photoKey}` : "内置版式";
}

export function safeZoneOverlayHtml() {
  const zoneId = state.safeZoneOverlay || "none";
  if (zoneId === "none") return "";
  const spec = previewCanvasSpec();
  const is34 = spec.aspectRatio === "3:4";
  const presets = {
    douyin: { top: 0.11, bottom: 0.2, right: 0.14, rTop: 0.4, rBot: 0.82 },
    wechat_channels: { top: 0.1, bottom: 0.21, right: 0.13, rTop: 0.45, rBot: 0.8, centerAspect: 6 / 7 },
    xiaohongshu: is34
      ? { top: 0.08, bottom: 0.15, right: 0.11, rTop: 0.5, rBot: 0.85 }
      : { top: 0.1, bottom: 0.19, right: 0.13, rTop: 0.46, rBot: 0.82 },
  };
  let prof;
  if (zoneId === "tri-platform") {
    prof = {
      top: Math.max(presets.douyin.top, presets.wechat_channels.top, presets.xiaohongshu.top),
      bottom: Math.max(presets.douyin.bottom, presets.wechat_channels.bottom, presets.xiaohongshu.bottom),
      right: Math.max(presets.douyin.right, presets.wechat_channels.right, presets.xiaohongshu.right),
      rTop: Math.min(presets.douyin.rTop, presets.wechat_channels.rTop, presets.xiaohongshu.rTop),
      rBot: Math.max(presets.douyin.rBot, presets.wechat_channels.rBot, presets.xiaohongshu.rBot),
      centerAspect: 6 / 7,
    };
  } else {
    prof = presets[zoneId];
  }
  if (!prof) return "";
  const pct = (n) => `${(n * 100).toFixed(2)}%`;
  let cropHtml = "";
  if (prof.centerAspect) {
    const ch = Math.min(1, spec.width / spec.height / prof.centerAspect);
    const topPct = ((1 - ch) / 2) * 100;
    cropHtml = `<div class="sz-crop" style="left:0;right:0;top:${topPct.toFixed(2)}%;height:${(ch * 100).toFixed(2)}%"><span>微信转发裁剪区 (6:7)</span></div>`;
  }
  return `<div class="safe-zone-overlay" aria-hidden="true">` +
    `<div class="sz-occ" style="left:0;right:0;top:0;height:${pct(prof.top)}">顶部 UI 遮挡区</div>` +
    `<div class="sz-occ" style="left:0;right:0;bottom:0;height:${pct(prof.bottom)}">底部文案 / 昵称区</div>` +
    `<div class="sz-occ" style="right:0;top:${pct(prof.rTop)};width:${pct(prof.right)};height:${pct(prof.rBot - prof.rTop)}">互动区</div>` +
    cropHtml +
    `</div>`;
}

export function previewCanvasMarkup(scene, styleOverride) {
  const spec = previewCanvasSpec();
  return `<div class="mp-canvas" style="width:${spec.width}px;height:${spec.height}px">${previewSceneHtml(scene, styleOverride)}</div>${safeZoneOverlayHtml()}`;
}

export function fitMaterialPreview() {
  const spec = previewCanvasSpec();
  document.querySelectorAll("#mpStage").forEach((stage) => {
    stage.style.setProperty("--stage-ratio", String(spec.width / spec.height));
    const canvas = stage.querySelector(".mp-canvas");
    if (!canvas) return;
    canvas.style.width = `${spec.width}px`;
    canvas.style.height = `${spec.height}px`;
    const width = stage.clientWidth;
    if (!width) return;
    canvas.style.transform = `scale(${width / spec.width})`;
  });
}

export function refreshPreviewCanvas() {
  const stage = $("#mpStage");
  const scene = previewScene();
  if (!stage || !scene) return;
  const prevVideo = stage.querySelector(".mp-canvas video");
  const prevSrc = prevVideo ? prevVideo.getAttribute("src") || "" : "";
  const draft = state.previewDraft && state.previewDraft.sceneId === scene.id ? state.previewDraft.style : null;
  stage.innerHTML = previewCanvasMarkup(scene, draft);
  fitMaterialPreview();
  const nextVideo = stage.querySelector(".mp-canvas video");
  if (nextVideo && prevVideo && prevSrc && prevSrc === nextVideo.getAttribute("src")) {
    prevVideo.style.cssText = nextVideo.style.cssText;
    nextVideo.replaceWith(prevVideo);
  }
}

let previewRefreshQueued = false;
export function schedulePreviewRefresh() {
  state.stillPreview = null;
  if (previewRefreshQueued) return;
  previewRefreshQueued = true;
  window.requestAnimationFrame(() => {
    previewRefreshQueued = false;
    refreshPreviewCanvas();
  });
}

export function rememberPreviewScene(id) {
  state.previewSceneId = id;
  try {
    localStorage.setItem("od-preview-scene", id);
  } catch {}
}

export function renderNetworkPicker(picker) {
  const candidates = Array.isArray(picker.candidates) ? picker.candidates : [];
  const grid = picker.loading
    ? `<div class="network-picker-hint">正在找图…</div>`
    : picker.error
      ? `<div class="network-picker-hint error">${esc(picker.error)}</div>`
      : candidates.length
        ? `<div class="network-picker-grid">${candidates
            .map((item, index) => {
              const hasRatio = typeof item.textAreaRatio === "number";
              const pct = hasRatio ? Math.round(item.textAreaRatio * 100) : 0;
              const tagHtml = hasRatio
                ? item.isTextHeavy || pct >= 8
                  ? `<i class="network-candidate-tag warn">多字 ${pct}%</i>`
                  : pct <= 3
                    ? `<i class="network-candidate-tag clean">纯图</i>`
                    : ""
                : "";
              return `<div class="network-candidate" role="button" tabindex="0" data-network-candidate="${index}" title="${esc(item.title || "")}">
                ${tagHtml}
                <button type="button" class="network-candidate-ban" data-network-blacklist="${index}" title="拉黑此图源（后续搜图与自动补图不再采用）">拉黑</button>
                <img src="${esc(item.thumb || "")}" alt="" loading="lazy" referrerpolicy="no-referrer" />
                <span>${esc(String(item.title || "").replace(/^File:/i, ""))}</span>
              </div>`;
            })
            .join("")}</div>${
            candidates.some((item) => item.provider === "baidu")
              ? `<div class="network-picker-hint">中文网页图来自公开搜索结果，版权需自行确认。</div>`
              : ""
          }`
        : picker.searched
          ? `<div class="network-picker-hint warn">没找到相关图片，换成更短的关键词或切换图源再试。</div>`
          : `<div class="network-picker-hint">输入关键词后搜索，自动优先中文网站；点一张图即可替换这一幕。</div>`;
  const orient = picker.orientation || currentUi().photoOrientation || "match";
  return `<div class="network-picker">
      <form class="network-picker-form" data-network-form="${esc(picker.sceneId)}">
        <input type="text" data-network-query value="${esc(picker.query || "")}" placeholder="中文/英文关键词，如 万项、football training" />
        <select data-network-source aria-label="图源">
          <option value="auto"${picker.source === "auto" ? " selected" : ""}>自动（中文优先）</option>
          <option value="baidu"${picker.source === "baidu" ? " selected" : ""}>中文网页</option>
          <option value="wikimedia"${picker.source === "wikimedia" ? " selected" : ""}>Wikimedia</option>
          <option value="openverse"${picker.source === "openverse" ? " selected" : ""}>Openverse</option>
        </select>
        <select data-network-orientation aria-label="取向">
          <option value="match"${orient === "match" ? " selected" : ""}>跟随画幅</option>
          <option value="portrait"${orient === "portrait" ? " selected" : ""}>竖图</option>
          <option value="landscape"${orient === "landscape" ? " selected" : ""}>横图</option>
          <option value="any"${orient === "any" ? " selected" : ""}>不限</option>
        </select>
        <button type="submit" class="btn tiny" ${picker.loading ? "disabled" : ""}>搜索</button>
        <button type="button" class="btn tiny ghost" data-network-close>收起</button>
      </form>
      ${grid}
    </div>`;
}

export function openNetworkPicker(sceneId) {
  const scene = (state.motion?.scenes || []).find((item) => item.id === sceneId);
  if (!scene) return;
  const rawQuery = String(scene.networkPhotoQuery || scene.photoQuery || "").trim();
  const hasCjk = /[\u3400-\u9fff]/.test(rawQuery);
  const titleHint = String(scene.title || "")
    .replace(/\r?\n/g, " ")
    .replace(/[《》“”"'？！。，、；：]/g, " ")
    .trim();
  const defaultQuery = hasCjk ? rawQuery : titleHint || rawQuery || String(scene.photoKey || "").replace(/-/g, " ");
  state.networkPicker = {
    sceneId,
    query: defaultQuery,
    source: "auto",
    orientation: currentUi().photoOrientation || "match",
    candidates: [],
    loading: false,
    searched: false,
    error: "",
  };
  renderMaterials();
}

export async function searchSceneNetwork(sceneId, query, source = "auto", orientation = "") {
  const clean = String(query || "").trim();
  const orient = orientation || currentUi().photoOrientation || "match";
  state.networkPicker = {
    sceneId,
    query: clean,
    source,
    orientation: orient,
    candidates: [],
    loading: true,
    searched: false,
    error: "",
  };
  renderMaterials();
  try {
    const data = await api("/api/scene/network/search", {
      method: "POST",
      body: JSON.stringify({
        sceneId,
        query: clean,
        source,
        orientation: orient,
        avoidText: currentUi().avoidTextPhotos !== false,
      }),
    });
    state.networkPicker = {
      sceneId,
      query: data.query || clean,
      source,
      orientation: orient,
      candidates: data.candidates || [],
      loading: false,
      searched: true,
      error: "",
    };
  } catch (err) {
    state.networkPicker = {
      sceneId,
      query: clean,
      source,
      orientation: orient,
      candidates: [],
      loading: false,
      searched: true,
      error: err.message || "搜索失败",
    };
  }
  renderMaterials();
}

export async function applySceneNetwork(sceneId, candidate) {
  const picker = state.networkPicker;
  try {
    const data = await api("/api/scene/network/apply", {
      method: "POST",
      body: JSON.stringify({ sceneId, candidate, query: picker?.query || "" }),
    });
    if (data.motion) state.motion = data.motion;
    state.networkPicker = null;
    renderMaterials();
    uiHooks.renderMotionLab();
    toast("已更换网络配图", "ok");
    await uiHooks.refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "换图失败", "error");
  }
}

export async function blacklistNetworkCandidate(index) {
  const picker = state.networkPicker;
  const candidate = picker?.candidates?.[index];
  if (!picker || !candidate) return;
  try {
    await api("/api/photos/blacklist", {
      method: "POST",
      body: JSON.stringify({
        url: candidate.remoteThumb || candidate.downloadUrl || "",
        title: candidate.fileTitle || candidate.title || "",
        reason: "WebUI 选图拉黑低质/带水印图源",
      }),
    });
    picker.candidates.splice(index, 1);
    renderMaterials();
    toast("已加入图源黑名单，后续搜图将自动过滤", "ok");
  } catch (err) {
    toast(err.message || "拉黑失败", "error");
  }
}

export async function reassignSceneNetworkImage(sceneId) {
  if (state.networkBusy) return;
  state.networkBusy = sceneId;
  renderMaterials();
  try {
    const data = await api("/api/scene/network/reassign", {
      method: "POST",
      body: JSON.stringify({
        sceneId,
        orientation: currentUi().photoOrientation || "match",
        avoidText: currentUi().avoidTextPhotos !== false,
      }),
    });
    if (data.motion) state.motion = data.motion;
    state.networkPicker = null;
    state.networkBusy = "";
    renderMaterials();
    uiHooks.renderMotionLab();
    const title = String(data.candidate?.title || "")
      .replace(/^File:/i, "")
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ");
    toast(title ? `已重配本幕：${title}` : "已重配本幕网络图", "ok");
    await uiHooks.refreshStoryboardMeta();
  } catch (err) {
    state.networkBusy = "";
    renderMaterials();
    toast(err.message || "重配失败", "error");
  }
}

export function renderMaterials() {
  const host = $("#materialChapters");
  if (!host) return;
  const chapters = state.materials?.chapters || [];
  const items = state.materials?.items || [];
  const total = items.length;
  const matched = items.filter((item) => item.chapter && item.chapter !== "未分章").length;
  const summary = $("#materialSummary");
  if (summary) {
    summary.textContent = total
      ? `${total} 张 · ${chapters.filter((chapter) => chapter.name !== "未分章").length} 章${
          matched < total ? ` · ${total - matched} 张未分章` : ""
        }`
      : "还没有素材";
  }
  const byName = new Map(chapters.map((chapter) => [chapter.name, chapter]));
  const groups = materialChapterNames().map((name) => byName.get(name) || { name, count: 0, items: [] });
  for (const chapter of chapters) {
    if (chapter.name !== "未分章" && !groups.some((group) => group.name === chapter.name)) groups.push(chapter);
  }
  const unmatched = byName.get("未分章");
  if (unmatched?.count) groups.push(unmatched);
  if (!total) {
    host.innerHTML = `<div class="material-empty">把图片拖进来，或点「上传图片」。文件名里带章节名就会自动分到对应章节，也可以拖到下方章节里。</div>`;
  } else {
    const emptyChapters = groups.filter((chapter) => chapter.name !== "未分章" && !chapter.count);
    const filledChapters = groups.filter((chapter) => chapter.count);
    const shelf = emptyChapters.length
      ? `<div class="material-drop-shelf">
          <span class="material-drop-shelf-label">拖到章节</span>
          ${emptyChapters
            .map(
              (chapter) => `<div class="material-drop-chip" data-material-drop="${esc(chapter.name)}">
                <b>${esc(chapter.name)}</b><span>拖入</span>
              </div>`,
            )
            .join("")}
        </div>`
      : "";
    host.innerHTML =
      shelf +
      filledChapters
        .map(
          (chapter) => `<div class="material-group" data-material-drop="${esc(chapter.name)}">
          <div class="material-group-head">
            <b>${esc(chapter.name)}</b>
            <span>${chapter.count} 张</span>
            <span class="material-group-tag mini-tag">${
              chapter.name === "未分章" ? "未匹配章节 · 可拖入上方章节" : "拖入或拖出可调整"
            }</span>
          </div>
          <div class="material-grid">
            ${chapter.items
              .map(
                (item) => `<figure class="material-item" draggable="true" data-material-id="${esc(item.id)}" title="拖到其他章节即可移动">
                  <img src="${esc(item.src)}" alt="${esc(item.name)}" loading="lazy" />
                  <figcaption title="${esc(item.name)}">${esc(materialBaseName(item.name))}</figcaption>
                  <div class="material-item-actions">
                    <select data-material-chapter="${esc(item.id)}" aria-label="所属章节">${materialChapterOptions(item.chapter)}</select>
                    <button type="button" data-material-delete="${esc(item.id)}">删除</button>
                  </div>
                </figure>`,
              )
              .join("")}
          </div>
        </div>`,
        )
        .join("");
  }
  const sceneHost = $("#materialSceneMap");
  if (sceneHost) {
    const scenes = state.motion?.scenes || [];
    const current = previewScene();
    const rail = $("#sceneList");
    const railCount = $("#sceneRailCount");
    if (!current) {
      if (rail) rail.innerHTML = "";
      if (railCount) railCount.textContent = "—";
      sceneHost.innerHTML = `<div class="material-empty">还没有分镜，更新分镜后会显示每一幕的排版预览。</div>`;
    } else {
      const material = current.photoSource === "material" && current.layout !== "closing";
      const draft = state.previewDraft && state.previewDraft.sceneId === current.id ? state.previewDraft.style : null;
      const canNetwork = Boolean(current.canRestoreNetwork || current.materialName || current.photoSource === "material");
      const sourceDetail = current.materialName
        ? `${current.chapter && current.chapter !== "未分章" ? `${current.chapter} · ` : ""}${materialBaseName(current.materialName)}`
        : current.photoKey
          ? `网络图 · ${current.photoKey}`
          : "内置版式";
      const restore = canNetwork
        ? `<button type="button" class="scene-photo-restore" data-scene-photo="${esc(current.id)}" data-photo-source="network">换回网络图</button>`
        : current.canRestoreMaterial
          ? `<button type="button" class="scene-photo-restore" data-scene-photo="${esc(current.id)}" data-photo-source="material">用回素材图</button>`
          : "";
      const networkButton = `<button type="button" class="scene-photo-restore" data-network-pick="${esc(current.id)}">换网络素材</button>`;
      const reassignSource = String(current.networkPhotoQuery || current.networkPhotoKey || "").trim();
      const canReassign = Boolean(reassignSource) && reassignSource !== "topic" && current.layout !== "closing";
      const busy = state.networkBusy === current.id;
      const rerollButton = canReassign
        ? `<button type="button" class="scene-photo-restore" data-network-reassign="${esc(current.id)}" ${busy ? "disabled" : ""}>${busy ? "重配中…" : "重配本幕图"}</button>`
        : "";
      const picker = state.networkPicker?.sceneId === current.id ? renderNetworkPicker(state.networkPicker) : "";
      const layoutButton = material
        ? `<button type="button" class="scene-layout-btn${state.layoutSceneId === current.id ? " active" : ""}" data-scene-layout="${esc(current.id)}">${state.layoutSceneId === current.id ? "收起布局" : "调整布局"}</button>`
        : "";
      const items = scenes
        .map((scene) => {
          const thumbUrl = previewPhotoUrl(scene);
          const thumb = thumbUrl
            ? `<img src="${esc(thumbUrl)}" alt="" loading="lazy" />`
            : `<div class="mp-noimg">${esc(scene.layout || "无图")}</div>`;
          const badge = scene.layout === "closing" ? "收尾" : scene.photoSource === "material" ? "素材" : "网络";
          const roleTag = scene.role ? ` · ${ROLE_LABELS[scene.role] || scene.role}${scene.variant ? `/${scene.variant}` : ""}` : "";
          return `<button type="button" class="mp-item${scene.id === current.id ? " active" : ""}" data-scene-select="${esc(scene.id)}">
            ${thumb}
            <span class="mp-item-copy"><b>${esc(scene.kicker || "")} ${esc(scene.barTitle || scene.title || "")}</b><span>${esc(previewSceneSource(scene))}${esc(roleTag)}</span></span>
            <span class="mp-item-tag${scene.photoSource === "material" ? " material" : ""}">${badge}</span>
          </button>`;
        })
        .join("");
      const stillActive = state.stillPreview?.sceneId === current.id && Boolean(state.stillPreview.url);
      const stillLoading = state.stillPreview?.sceneId === current.id && Boolean(state.stillPreview.loading);
      const stillButton = `<button type="button" class="scene-layout-btn${stillActive ? " active" : ""}" data-scene-still="${esc(current.id)}" ${stillLoading ? "disabled" : ""}>${stillLoading ? "渲染真实帧…" : stillActive ? "返回实时预览" : "真实帧校验"}</button>`;
      const stageInner = stillActive
        ? `<img class="mp-still-img" src="${esc(state.stillPreview.url)}" alt="真实渲染帧" />`
        : previewCanvasMarkup(current, draft);
      const stageBadge = stillActive
        ? `<span class="mp-badge">Remotion 真实帧 · 所见即所得</span>`
        : `<span class="mp-badge${material ? "" : " muted"}">${material ? "素材排版" : "内置版式 · 24变体实时预览"}</span>`;
      if (rail) rail.innerHTML = items;
      if (railCount) railCount.textContent = `${scenes.length} 幕`;
      const stageSpec = previewCanvasSpec();
      const stageRatio = stageSpec.width / stageSpec.height;
      sceneHost.innerHTML = `<div class="mp-stage-wrap">
          <div class="mp-stage" id="mpStage" style="--stage-ratio:${stageRatio}">${stageInner}</div>
          <div class="mp-meta">
            ${stageBadge}
            <b>${esc(current.kicker || "")} ${esc(current.barTitle || current.title || "")}${current.role ? ` · ${esc(ROLE_LABELS[current.role] || current.role)}${current.variant ? `/${esc(current.variant)}` : ""}` : ""}</b>
            <span title="${esc(sourceDetail)}">${esc(sourceDetail)}</span>
          </div>
          <div class="mp-actions">${restore}${rerollButton}${networkButton}${layoutButton}${stillButton}</div>
          ${uiHooks.renderDirectorBar(current)}
          ${picker}
        </div>`;
      window.requestAnimationFrame(fitMaterialPreview);
    }
  }
  uiHooks.renderInputOverview();
  renderSceneLayoutEditor();
}


export function normalizeSceneLayoutClient(raw, preset) {
  const p = raw?.preset === "top" || raw?.preset === "left" ? raw.preset : preset || "full";
  const base = SCENE_LAYOUT_DEFAULT_STYLE[p];
  const num = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    preset: p,
    photoScale: Math.round(num(raw?.photoScale, 1, 1.8, base.photoScale) * 100) / 100,
    photoX: Math.round(num(raw?.photoX, 0, 100, base.photoX)),
    photoY: Math.round(num(raw?.photoY, 0, 100, base.photoY)),
    contentX: Math.round(num(raw?.contentX, 0, 100, base.contentX)),
    contentY: Math.round(num(raw?.contentY, 0, 100, base.contentY)),
    contentAlign: ["left", "center", "right"].includes(raw?.contentAlign) ? raw.contentAlign : base.contentAlign,
  };
}

export function currentLayoutStyleFromEditor() {
  const host = $("#sceneLayoutEditor");
  if (!host) return normalizeSceneLayoutClient({});
  const preset = host.querySelector("[data-layout-preset].active")?.dataset.layoutPreset || "full";
  const value = (field) => Number(host.querySelector(`[data-layout-field="${field}"]`)?.value);
  const align = host.querySelector("[data-layout-align].active")?.dataset.layoutAlign || "left";
  return normalizeSceneLayoutClient(
    {
      preset,
      photoScale: value("photoScale") / 100,
      photoX: value("photoX"),
      photoY: value("photoY"),
      contentX: value("contentX"),
      contentY: value("contentY"),
      contentAlign: align,
    },
    preset,
  );
}

export function sceneLayoutRange(field, label, min, max, value, suffix = "") {
  return `<label class="sle-field">
    <span>${label}<output data-layout-output="${field}">${value}${suffix}</output></span>
    <input type="range" min="${min}" max="${max}" step="1" value="${value}" data-layout-field="${field}" />
  </label>`;
}

export function renderSceneLayoutEditor() {
  const host = $("#sceneLayoutEditor");
  if (!host) return;
  const scenes = state.motion?.scenes || [];
  const index = scenes.findIndex((scene) => scene.id === state.layoutSceneId);
  if (index < 0) {
    host.classList.add("hidden");
    host.innerHTML = "";
    return;
  }
  const scene = scenes[index];
  const style = normalizeSceneLayoutClient(scene.layoutStyle);
  const presets = [
    ["full", "满屏"],
    ["top", "上图下文"],
    ["left", "左图右文"],
  ];
  const alignments = [
    ["left", "左对齐"],
    ["center", "居中"],
    ["right", "右对齐"],
  ];
  const title =
    scene.chapter && scene.chapter !== "未分章"
      ? scene.chapter
      : scene.barTitle || scene.title || `第 ${index + 1} 幕`;
  host.classList.remove("hidden");
  host.innerHTML = `
    <div class="sle-head">
      <div>
        <b>调整布局 · ${esc(title)}</b>
        <span>${scene.chapter && scene.chapter !== "未分章" ? "本章分镜共用这套布局" : "当前这一幕单独保存"}</span>
      </div>
      <button type="button" class="btn tiny ghost" data-layout-close>收起</button>
    </div>
    <div class="sle-presets">
      ${presets
        .map(
          ([id, label]) =>
            `<button type="button" data-layout-preset="${id}" class="${style.preset === id ? "active" : ""}">${label}</button>`,
        )
        .join("")}
    </div>
    <div class="sle-fields">
      ${sceneLayoutRange("photoScale", "图片大小", 100, 180, Math.round(style.photoScale * 100), "%")}
      ${sceneLayoutRange("photoX", "图片左右", 0, 100, style.photoX)}
      ${sceneLayoutRange("photoY", "图片上下", 0, 100, style.photoY)}
      ${sceneLayoutRange("contentX", "内容左右", 0, 100, style.contentX)}
      ${sceneLayoutRange("contentY", "内容上下", 0, 100, style.contentY)}
    </div>
    <div class="sle-align">
      <span>内容对齐</span>
      ${alignments
        .map(
          ([id, label]) =>
            `<button type="button" data-layout-align="${id}" class="${style.contentAlign === id ? "active" : ""}">${label}</button>`,
        )
        .join("")}
    </div>
    <div class="sle-actions">
      <button type="button" class="btn tiny ghost" data-layout-reset>恢复默认</button>
      <button type="button" class="btn tiny" data-layout-preview>预览本章</button>
    </div>
    <div class="sle-preview" id="sceneLayoutPreview"></div>`;
}

export async function saveSceneLayout(scene) {
  if (!scene) return;
  const style = currentLayoutStyleFromEditor();
  try {
    const data = await api("/api/scene/layout", {
      method: "POST",
      body: JSON.stringify({ sceneId: scene.id, layoutStyle: style }),
    });
    if (data.motion) state.motion = data.motion;
    scene.layoutStyle = data.layoutStyle || style;
    state.previewDraft = null;
    if (state.layoutSceneId === scene.id) rememberPreviewScene(scene.id);
    renderMaterials();
    const status = $("#sceneLayoutEditor .sle-status");
    if (status) status.textContent = "已保存";
    toast("布局已应用，预览和成片都会使用这套设置", "ok");
  } catch (err) {
    toast(err.message || "布局保存失败", "error");
  }
}

export async function previewSceneLayout(scene) {
  const host = $("#sceneLayoutPreview");
  if (!host || !scene) return;
  const scenes = state.motion?.scenes || [];
  const index = scenes.findIndex((item) => item.id === scene.id);
  host.innerHTML = `<span class="muted small">正在渲染本章预览…</span>`;
  try {
    const data = await api("/api/motion/preview", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: index }),
    });
    const stamp = Date.now();
    host.innerHTML = (data.urls || [])
      .map(
        (url, i) =>
          `<figure><img src="${url}?t=${stamp}" alt="布局预览" /><figcaption>${["开场", "中段", "收尾"][i] || i + 1}</figcaption></figure>`,
      )
      .join("");
  } catch (err) {
    host.innerHTML = `<span class="muted small">${esc(err.message || "预览失败")}</span>`;
  }
}

export async function uploadMaterials(files) {
  if (!files?.length || state.materialBusy) return;
  state.materialBusy = true;
  let last = null;
  let uploaded = 0;
  const assigned = new Set();
  try {
    for (const file of files) {
      const res = await fetch(U("/api/materials/upload"), {
        method: "POST",
        headers: { "x-file-name": encodeURIComponent(file.name) },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `${file.name} 上传失败`);
      last = data;
      uploaded += 1;
      if (data.item?.chapter && data.item.chapter !== "未分章") assigned.add(data.item.chapter);
    }
    if (last) {
      state.materials = last;
      if (last.item?.id) state.inputMaterialId = last.item.id;
    }
    renderMaterials();
    const autoNote = assigned.size ? `，${assigned.size} 个章节已自动归类` : "";
    toast(`已上传 ${uploaded} 张素材${autoNote}${state.autoPrep ? "，正在重新分镜…" : ""}`, "ok");
    if (state.autoPrep) {
      await uiHooks.requestStoryboardPrep({ force: true, reason: "素材更新" });
    } else {
      await uiHooks.refreshStoryboardMeta();
    }
  } catch (err) {
    toast(err.message || "素材上传失败", "error");
  } finally {
    state.materialBusy = false;
    $("#materialFiles").value = "";
  }
}

export async function renameMaterial(id, name) {
  if (!id || !name || state.materialBusy) return;
  state.materialBusy = true;
  try {
    const data = await api("/api/materials/update", {
      method: "POST",
      body: JSON.stringify({ id, name }),
    });
    state.materials = data;
    state.inputMaterialId = id;
    renderMaterials();
    toast("已更新素材名称，扩展名保持不变", "ok");
    if (state.autoPrep) await uiHooks.requestStoryboardPrep({ force: true, reason: "素材重命名" });
    else await uiHooks.refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "重命名失败", "error");
    uiHooks.renderInputOverview();
  } finally {
    state.materialBusy = false;
  }
}

export async function updateMaterialChapter(id, chapter) {
  const current = state.materials?.items?.find((item) => item.id === id || item.key === id);
  if (current?.chapter === chapter) return;
  try {
    const data = await api("/api/materials/update", {
      method: "POST",
      body: JSON.stringify({ id, chapter }),
    });
    state.materials = data;
    renderMaterials();
    toast(`已移到「${chapter || "未分章"}」`, "ok");
    if (state.autoPrep) await uiHooks.requestStoryboardPrep({ force: true, reason: "素材章节调整" });
    else await uiHooks.refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "修改章节失败", "error");
    renderMaterials();
  }
}

export function clearMaterialDropHighlight() {
  document.querySelectorAll("[data-material-drop].drop-target").forEach((group) => group.classList.remove("drop-target"));
}

export function materialDragStart(event) {
  const item = event.target.closest(".material-item");
  if (!item || state.materialBusy) return;
  if (event.target.closest("select, button")) {
    event.preventDefault();
    return;
  }
  const id = item.dataset.materialId || "";
  if (!id || !event.dataTransfer) return;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", id);
  item.classList.add("dragging");
}

export function materialDragOver(event) {
  const group = event.target.closest("[data-material-drop]");
  if (!group) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  if (!group.classList.contains("drop-target")) {
    clearMaterialDropHighlight();
    group.classList.add("drop-target");
  }
}

export function materialDragLeave(event) {
  const group = event.target.closest("[data-material-drop]");
  if (!group || group.contains(event.relatedTarget)) return;
  group.classList.remove("drop-target");
}

export function materialDrop(event) {
  const group = event.target.closest("[data-material-drop]");
  if (!group) return;
  event.preventDefault();
  const id = event.dataTransfer?.getData("text/plain") || "";
  const chapter = group.dataset.materialDrop || "未分章";
  clearMaterialDropHighlight();
  document.querySelectorAll(".material-item.dragging").forEach((item) => item.classList.remove("dragging"));
  if (!id) return;
  void updateMaterialChapter(id, chapter);
}

export async function restoreSceneNetwork(sceneId, source = "network") {
  try {
    const data = await api("/api/scene/photo", {
      method: "POST",
      body: JSON.stringify({ sceneId, source }),
    });
    if (data.motion) state.motion = data.motion;
    renderMaterials();
    uiHooks.renderMotionLab();
    toast(source === "network" ? "已换回网络配图" : "已用回素材图", "ok");
    await uiHooks.refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "切换配图失败", "error");
  }
}

export async function deleteMaterial(id) {
  if (!window.confirm("删除这张素材？已生成的成片不会受影响。")) return;
  try {
    const data = await api("/api/materials/delete", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    state.materials = data;
    renderMaterials();
    if (state.autoPrep) await uiHooks.requestStoryboardPrep({ force: true, reason: "素材删除" });
    else await uiHooks.refreshStoryboardMeta();
    toast("已删除素材", "ok");
  } catch (err) {
    toast(err.message || "删除失败", "error");
  }
}

