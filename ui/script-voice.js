import {
  $,
  $$,
  PROVIDERS,
  U,
  api,
  avatarUrl,
  avatarsForMode,
  basename,
  currentUi,
  esc,
  isAvatarImageSrc,
  isAvatarVideoSrc,
  markDirty,
  materialBaseName,
  normalizeScriptCmp,
  renderEnv,
  scriptBigramSimilarity,
  state,
  switchTab,
  toast,
  uiHooks,
  uiLayout,
} from "./state.js";

export function clearSeriesFields({ silent = false } = {}) {
  state.series = { title: "", tagline: "", autoTitle: true, autoTagline: true };
  state.seriesScriptText = state.script;
  const titleEl = $("#seriesTitle");
  const taglineEl = $("#seriesTagline");
  if (titleEl && titleEl.value) titleEl.value = "";
  if (taglineEl && taglineEl.value) taglineEl.value = "";
  updateSeriesCounters();
  if (!silent) scheduleSeriesPreview();
}

export function handleScriptChanged(nextScript, { forceClearSeries = false } = {}) {
  state.script = String(nextScript ?? "");
  const hasTitle = Boolean(String(state.series?.title || "").trim());
  const hasTagline = Boolean(String(state.series?.tagline || "").trim());
  if (hasTitle || hasTagline) {
    if (forceClearSeries) {
      clearSeriesFields({ silent: true });
    } else {
      const baseNorm = normalizeScriptCmp(state.seriesScriptText || state.savedScript);
      const nextNorm = normalizeScriptCmp(state.script);
      if (!nextNorm) {
        clearSeriesFields({ silent: true });
      } else if (baseNorm && nextNorm !== baseNorm) {
        const sim = scriptBigramSimilarity(baseNorm, nextNorm);
        if (sim < 0.55) {
          clearSeriesFields({ silent: true });
        } else if (sim < 0.85 && (state.series?.autoTitle || state.series?.autoTagline)) {
          if (state.series.autoTitle) {
            state.series.title = "";
            const titleEl = $("#seriesTitle");
            if (titleEl) titleEl.value = "";
          }
          if (state.series.autoTagline) {
            state.series.tagline = "";
            const taglineEl = $("#seriesTagline");
            if (taglineEl) taglineEl.value = "";
          }
          state.seriesScriptText = state.script;
          updateSeriesCounters();
        }
      }
    }
  } else {
    state.seriesScriptText = state.script;
  }
  renderScriptStats();
  scheduleSeriesPreview();
  markDirty();
}

export function previewSeriesCopy() {
  const meta = state.motion?.meta || {};
  const story = uiHooks.storyboardData();
  const scenes = state.motion?.scenes || [];
  const first = scenes[0] || {};
  const lines = String(state.script || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const stripMultiline = (value) =>
    String(value || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((row) => row.replace(/[。！？!?；;，,、：:\s]+$/u, "").trim())
      .filter(Boolean)
      .join("\n");
  const scriptUnsavedChanged = normalizeScriptCmp(state.script) !== normalizeScriptCmp(state.savedScript);
  const allowStoryFallback = !scriptUnsavedChanged && !story.stale;
  const rawTitle = stripMultiline(
    state.series?.title || (allowStoryFallback ? meta.seriesTitle || story.seriesTitle : ""),
  );
  const firstTitle = allowStoryFallback ? stripMultiline(first.title || first.barTitle) : "";
  let title = rawTitle;
  if (!state.series?.title && firstTitle && rawTitle && !rawTitle.includes("\n") && !firstTitle.includes("\n")) {
    const rawChars = Array.from(rawTitle);
    const firstChars = Array.from(firstTitle);
    if (firstChars.length > rawChars.length && firstChars.slice(0, rawChars.length).join("") === rawTitle) {
      title = firstChars.slice(0, 18).join("");
    }
  }
  if (!title) title = Array.from(stripMultiline(lines[0])).slice(0, 18).join("");
  const tagline =
    stripMultiline(
      state.series?.tagline || (allowStoryFallback ? meta.seriesTagline || story.seriesTagline : ""),
    ) || stripMultiline(lines[1] || "");
  const kicker = allowStoryFallback
    ? stripMultiline(
        (first.chapter && first.chapter !== "未分章" ? first.chapter : "") || first.kicker || first.barTitle,
      ).split("\n")[0] || ""
    : "";
  return { title, tagline, kicker, sceneTitle: firstTitle };
}

export function updateSeriesCounters() {
  const title = $("#seriesTitleCount");
  if (title) title.textContent = `${Array.from(String(state.series?.title || "")).length}/40`;
  const tagline = $("#seriesTaglineCount");
  if (tagline) tagline.textContent = `${Array.from(String(state.series?.tagline || "")).length}/80`;
}

let seriesPreviewTimer = 0;
export function scheduleSeriesPreview() {
  updateSeriesCounters();
  window.clearTimeout(seriesPreviewTimer);
  seriesPreviewTimer = window.setTimeout(() => {
    uiHooks.renderStyleGrid();
    uiHooks.schedulePreviewRefresh();
  }, 220);
}


export function providerVoiceFile(provider) {
  const c = state.config;
  if (provider === "cosyvoice") return basename(c.cosyvoice?.refWav);
  if (provider === "voicestudio") return basename(c.voicestudio?.refWav);
  if (provider === "local3") return basename(c.local3?.refWav);
  if (provider === "indextts") return basename(c.indextts?.promptWav);
  if (provider === "kaggle") return basename(c.kaggle?.promptWav);
  return "";
}

export function renderProviders() {
  const provider = state.config.provider;
  const envMap = Object.fromEntries(state.env.map((item) => [item.key, item]));
  const grid = $("#providerGrid");
  grid.innerHTML = Object.entries(PROVIDERS)
    .map(([key, p]) => {
      const env = p.envKey ? envMap[p.envKey] : null;
      const ready = !env || env.ok;
      return `<button class="provider-card ${key === provider ? "active" : ""} ${ready ? "" : "offline"}" data-provider="${key}" type="button">
        <span class="badge ${p.badge}">${p.badgeText}</span>
        <h3>${esc(p.label)}</h3>
        <p>${esc(p.desc)}</p>
        <div class="provider-foot">
          <span>${env ? esc(env.text) : "系统内置"}</span>
          <span class="check">✓</span>
        </div>
      </button>`;
    })
    .join("");

  const p = PROVIDERS[provider];
  $("#providerHint").textContent = `${p.label} · ${p.short}`;
  $("#providerNote").textContent = p.note;

  const envRows = state.env.length
    ? state.env.map((item) => `<div><span>${esc(item.label)}</span><b class="${item.ok ? "good" : "bad"}">${esc(item.text)}</b></div>`).join("")
    : `<div><span>控制台服务</span><b class="bad">未连接</b></div>`;
  $("#providerEnv").innerHTML = envRows;
  if (provider === "voicestudio" && !state.vs?.ok) {
    const row = document.createElement("div");
    row.className = "vs-start";
    row.innerHTML = `<button class="btn small primary" id="vsStartBtn" type="button">现在启动（可选）</button><span class="vs-start-hint">不点也行：出片时会自动在后台启动</span>`;
    $("#providerEnv").appendChild(row);
    $("#vsStartBtn").addEventListener("click", startVoiceStudio);
  }

  renderAdvanced();
  renderVoiceOptions();
}

export function renderAdvanced() {
  const provider = state.config.provider;
  const config = state.config[provider] || {};
  const fields = PROVIDERS[provider].fields(config);
  const wrap = $("#advancedFields");

  wrap.innerHTML = fields
    .map((f) => {
      if (f.t === "text") {
        return `<div class="field"><label>${esc(f.label)}</label><input type="text" data-k="${f.k}" data-t="text" value="${esc(f.v)}" placeholder="${esc(f.ph || "")}" /></div>`;
      }
      if (f.t === "select") {
        const opts = f.options.map(([val, text]) => `<option value="${esc(val)}" ${String(val) === String(f.v) ? "selected" : ""}>${esc(text)}</option>`).join("");
        return `<div class="field"><label>${esc(f.label)}</label><select data-k="${f.k}" data-t="select">${opts}</select></div>`;
      }
      if (f.t === "range") {
        return `<div class="range-field"><div class="range-head"><label>${esc(f.label)}</label><b data-out="${f.k}">${esc(f.fmt(Number(f.v)))}</b></div><input type="range" data-k="${f.k}" data-t="range" data-fmt="${f.fmt === undefined ? "" : "num"}" min="${f.min}" max="${f.max}" step="${f.step}" value="${Number(f.v)}" /></div>`;
      }
      return `<label class="switch-row"><input type="checkbox" data-k="${f.k}" data-t="check" ${f.v ? "checked" : ""} /><span class="switch"></span><span><b>${esc(f.label)}</b><small>${esc(f.desc || "")}</small></span></label>`;
    })
    .join("");

  if (!fields.length) wrap.innerHTML = `<div class="muted small">该方案没有额外参数。</div>`;
}

export function updateVoiceMeta(name) {
  const meta = state.voices.find((v) => v.name === name);
  $("#voiceMeta").textContent = meta
    ? `${meta.name} · ${Math.max(1, Math.round(meta.size / 1024))} KB · 参考音色`
    : "参考音色目录";
}

export function syncVoiceControls() {
  const edge = state.config.provider === "edge";
  $("#playVoice").disabled = edge || !$("#voiceSelect").value;
  $("#uploadVoice").disabled = edge || state.runActive;
  $("#inputVoiceUploadBtn").disabled = edge || state.runActive;
  $("#trimPreview").disabled = state.runActive;
  $("#trimSave").disabled = state.runActive;
}

export function renderVoiceOptions() {
  const provider = state.config.provider;
  const select = $("#voiceSelect");
  const current = providerVoiceFile(provider);
  const edge = provider === "edge";

  const names = state.voices.map((v) => v.name);
  if (current && !names.includes(current)) names.unshift(current);
  if (!names.length) {
    select.innerHTML = `<option value="">（未找到参考音频）</option>`;
    select.disabled = true;
  } else {
    select.disabled = false;
    select.innerHTML = names
      .map((name) => {
        const info = state.voices.find((v) => v.name === name);
        const size = info ? ` · ${Math.max(1, Math.round(info.size / 1024))} KB` : "";
        return `<option value="${esc(name)}" ${name === current ? "selected" : ""}>${esc(name)}${size}</option>`;
      })
      .join("");
  }

  $("#voiceModeTag").textContent = edge ? "内置" : "克隆";
  if (edge) {
    select.disabled = true;
    $("#voiceMeta").textContent = "使用 Edge 内置中文音色，无需参考音频。";
  } else {
    updateVoiceMeta(select.value);
  }
  syncVoiceControls();
  renderInputOverview();
}

export async function refreshVoiceStudio() {
  try {
    state.vs = await api("/api/voicestudio/status");
  } catch {
    state.vs = { ok: false, text: "未启动" };
  }
  const idx = state.env.findIndex((item) => item.key === "voicestudio");
  const row = state.config.provider === "local3"
    ? { key: "voicestudio", label: "CosyVoice3", ok: true, text: "直连" }
    : { key: "voicestudio", label: "VoiceStudio", ok: Boolean(state.vs?.ok), text: state.vs?.text || "未启动" };
  if (idx >= 0) state.env[idx] = row;
  else state.env.push(row);
  renderEnv();
  renderProviders();
}

export async function startVoiceStudio() {
  const btn = $("#vsStartBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "正在启动…";
  }
  toast("正在启动 VoiceStudio，首次加载模型需要一点时间…");
  try {
    state.vs = await api("/api/voicestudio/start", { method: "POST" });
    toast(state.vs.ok ? "VoiceStudio 已就绪" : "服务还没起来，稍后再试或查看终端日志", state.vs.ok ? "ok" : "error");
  } catch (err) {
    toast(err.message, "error");
  }
  renderProviders();
}

export function fmtSeconds(seconds) {
  return `${(Number(seconds) || 0).toFixed(1)}s`;
}

export function openTrim(name, total) {
  state.trim = { name, total, start: 0, length: Math.min(10, total) };
  const panel = $("#trimPanel");
  panel.classList.remove("hidden");
  $("#trimTotal").textContent = `${fmtSeconds(total)} 原始`;

  const maxLen = Math.max(0.4, Math.min(12, total));
  const minLen = total >= 3 ? 3 : Math.max(0.4, Math.min(0.5, maxLen));
  const lengthInput = $("#trimLength");
  lengthInput.min = minLen.toFixed(1);
  lengthInput.max = maxLen.toFixed(1);
  lengthInput.value = Math.min(10, maxLen).toFixed(1);

  const startInput = $("#trimStart");
  startInput.value = "0";
  startInput.max = Math.max(0, total - Number(lengthInput.value)).toFixed(1);

  $("#trimNote").textContent =
    total < 3
      ? `这段只有 ${fmtSeconds(total)}，克隆效果可能不稳定，建议换一段更长的录音。`
      : total > 12
        ? "已给出前 10 秒的建议片段，拖动起点和长度可以换一段。"
        : "建议 3–10 秒，选人声干净、没有背景音乐的一段。";
  updateTrimUI();
}

export function updateTrimUI() {
  const trim = state.trim;
  if (!trim) return;
  const total = trim.total;
  const lengthInput = $("#trimLength");
  const startInput = $("#trimStart");
  const length = Math.min(Number(lengthInput.value) || 0.4, Math.min(12, total));
  const maxStart = Math.max(0, total - length);
  let start = Math.max(0, Math.min(Number(startInput.value) || 0, maxStart));
  startInput.max = maxStart.toFixed(1);
  startInput.value = start.toFixed(1);

  trim.start = start;
  trim.length = length;
  $("#trimStartValue").textContent = fmtSeconds(start);
  $("#trimLengthValue").textContent = fmtSeconds(length);
  $("#trimRange").style.left = `${(start / total) * 100}%`;
  $("#trimRange").style.width = `${(length / total) * 100}%`;
  syncVoiceControls();
}

export function previewTrim() {
  const trim = state.trim;
  if (!trim) return;
  const audio = $("#voiceAudio");
  if (audio.dataset.mode === "trim" && !audio.paused) {
    audio.pause();
    return;
  }
  audio.dataset.mode = "trim";
  const src = U(`/media/voice/${encodeURIComponent(trim.name)}`);
  if (audio.getAttribute("src") !== src) audio.setAttribute("src", src);
  const start = () => {
    audio.currentTime = trim.start;
    audio.play().catch(() => toast("无法播放该音频", "error"));
  };
  if (audio.readyState >= 1) start();
  else audio.addEventListener("loadedmetadata", start, { once: true });
}

export async function discardTrim(quiet = true) {
  const trim = state.trim;
  state.trim = null;
  $("#trimPanel").classList.add("hidden");
  const audio = $("#voiceAudio");
  audio.pause();
  audio.dataset.mode = "";
  if (trim?.name?.startsWith("_upload-")) {
    try {
      await fetch(U(`/api/voices/${encodeURIComponent(trim.name)}`), { method: "DELETE" });
    } catch {}
  }
  if (!quiet) toast("已取消上传");
}

export async function uploadVoice(file, { fromInput = false } = {}) {
  if (!state.online) {
    toast("服务未连接，无法上传", "error");
    return;
  }
  if (state.runActive) {
    toast("任务运行中，暂不能替换音色", "error");
    return;
  }
  if (state.config.provider === "edge") {
    toast("Edge 方案使用内置音色，无需上传", "error");
    return;
  }
  if (!/\.(wav|mp3|m4a|flac)$/i.test(file.name)) {
    toast("仅支持 wav / mp3 / m4a / flac", "error");
    return;
  }
  if (file.size > 40 * 1024 * 1024) {
    toast("文件超过 40MB", "error");
    return;
  }
  const button = $("#uploadVoice");
  const inputButton = $("#inputVoiceUploadBtn");
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "上传中…";
  if (inputButton) inputButton.disabled = true;
  try {
    const res = await fetch(U("/api/voices/upload"), {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `上传失败 (${res.status})`);
    if (state.trim) await discardTrim();
    openTrim(data.name, Number(data.duration) || 0);
    if (fromInput) {
      switchTab("voice");
      window.setTimeout(() => $("#trimPanel")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 80);
      toast(`已上传 ${data.original || file.name}，请截取参考片段`, "ok");
    } else {
      toast(`已上传 ${data.original || file.name} · ${fmtSeconds(data.duration)}`, "ok");
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    button.textContent = label;
    if (inputButton) inputButton.disabled = false;
    syncVoiceControls();
  }
}

export async function saveTrim() {
  const trim = state.trim;
  if (!trim) return;
  if (state.runActive) {
    toast("任务运行中，暂不能替换音色", "error");
    return;
  }
  const button = $("#trimSave");
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "保存中…";
  try {
    const data = await api("/api/voices/clip", {
      method: "POST",
      body: JSON.stringify({ name: trim.name, start: trim.start, duration: trim.length }),
    });
    state.trim = null;
    $("#trimPanel").classList.add("hidden");
    const audio = $("#voiceAudio");
    audio.pause();
    audio.dataset.mode = "";
    state.voices = state.voices.filter((voice) => voice.name !== data.name);
    state.voices.push({ name: data.name, size: data.size, mtime: Date.now() });
    state.voices.sort((a, b) => a.name.localeCompare(b.name));

    const provider = state.config.provider;
    const key = provider === "cosyvoice" ? "refWav" : provider === "kaggle" || provider === "indextts" ? "promptWav" : "";
    if (key) state.config[provider][key] = data.name;

    renderVoiceOptions();
    renderInputOverview();
    updateVoiceMeta(data.name);
    markDirty();
    toast(`已截取 ${fmtSeconds(data.duration)} 并选中`, "ok");
  } catch (err) {
    toast(err.message, "error");
  } finally {
    button.textContent = label;
    syncVoiceControls();
  }
}


export function scriptStats() {
  const lines = state.script
    .split(/\r?\n/)
    .flatMap((line) => line.split(/(?<=[。！？!?；;])/))
    .map((line) => line.trim())
    .filter(Boolean);
  const chars = lines.join("").replace(/\s/g, "").length;
  const gap = Number(currentUi().gap) || 0;
  const seconds = chars / 4.7 + Math.max(0, lines.length - 1) * gap;
  return { lines, chars, seconds };
}

export function renderScriptStats() {
  const { lines, chars, seconds } = scriptStats();
  $("#scriptCount").textContent = `${chars} 字`;
  $("#statSentences").textContent = String(lines.length);
  $("#statChars").textContent = String(chars);
  $("#statDuration").textContent = `约 ${Math.round(seconds)}s`;
  const render = state.render;
  $("#statRender").textContent = render
    ? `${render.scenes} 幕 · ${render.photos} 图 · ${render.seconds.toFixed(1)}s`
    : "—";
  $("#statProvider").textContent = PROVIDERS[state.config.provider]?.short || "—";
  $("#sentenceList").innerHTML = lines.length
    ? lines
        .map(
          (line, idx) =>
            `<li><div class="sentence-row"><span class="sentence-text">${esc(line)}</span>` +
            `<button class="btn-tts-line" type="button" data-tts-preview="${idx}" title="点击试听该句（按住 Shift 强制重配）">试听</button></div></li>`,
        )
        .join("")
    : `<li class="empty">还没有文案。</li>`;
}


export function currentInputMaterial() {
  const items = state.materials?.items || [];
  if (!items.length) {
    state.inputMaterialId = "";
    return null;
  }
  let index = items.findIndex((item) => item.id === state.inputMaterialId || item.key === state.inputMaterialId);
  if (index < 0) index = 0;
  state.inputMaterialId = items[index].id;
  return { item: items[index], index, total: items.length };
}

export function stepInputMaterial(delta) {
  const items = state.materials?.items || [];
  if (items.length < 2) return;
  const current = currentInputMaterial();
  const index = ((current?.index || 0) + delta + items.length) % items.length;
  state.inputMaterialId = items[index].id;
  renderInputOverview();
}

export function renderInputOverview() {
  const layout = uiLayout();
  const mode = ["none", "image", "video"].includes(layout.mode) ? layout.mode : "none";
  $$("#inputAvatarModeSeg button[data-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });

  const validSrc =
    mode === "image"
      ? (isAvatarImageSrc(layout.avatar.src) ? layout.avatar.src : "")
      : mode === "video"
        ? (isAvatarVideoSrc(layout.avatar.src) ? layout.avatar.src : "")
        : "";
  const list = mode === "image" || mode === "video" ? avatarsForMode(mode) : [];

  const mediaLabel = $("#inputAvatarMediaLabel");
  if (mediaLabel) {
    mediaLabel.textContent =
      mode === "image"
        ? "头像图片（仅列出图片素材）"
        : mode === "video"
          ? "数字人参考 / 出镜视频（仅列出视频素材）"
          : "当前纯文案出片，不叠加头像或数字人";
  }

  const avatarSelect = $("#inputAvatarSelect");
  if (avatarSelect) {
    if (mode === "none") {
      avatarSelect.disabled = true;
      avatarSelect.innerHTML = `<option value="">不使用头像与数字人</option>`;
    } else {
      avatarSelect.disabled = false;
      const placeholder =
        mode === "video"
          ? (list.length ? "选择数字人视频" : "暂无数字人视频，请先上传")
          : (list.length ? "选择头像图片" : "暂无头像图片，请先上传");
      avatarSelect.innerHTML =
        `<option value="">${placeholder}</option>` +
        list
          .map((item) => `<option value="${esc(item.src)}" ${validSrc && item.src === validSrc ? "selected" : ""}>${esc(item.name)}</option>`)
          .join("");
    }
  }

  const uploadBtn = $("#inputAvatarUploadBtn");
  const uploadInput = $("#inputAvatarUpload");
  const uploadLabel = $("#inputAvatarUploadLabel");
  if (uploadBtn) uploadBtn.classList.toggle("hidden", mode === "none");
  if (uploadInput) {
    uploadInput.accept =
      mode === "video"
        ? ".mp4,.webm,.mov,.mkv,video/mp4,video/webm,video/quicktime"
        : ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
  }
  if (uploadLabel) {
    uploadLabel.textContent = mode === "video" ? "上传数字人视频" : "上传头像图片";
  }

  const avatarPreview = $("#inputAvatarPreview");
  if (avatarPreview) {
    const key = `${mode}|${validSrc}`;
    if (avatarPreview.dataset.key !== key) {
      avatarPreview.dataset.key = key;
      if (mode === "none") {
        avatarPreview.innerHTML = `<span class="io-thumb-empty">未启用</span>`;
      } else if (!validSrc) {
        avatarPreview.innerHTML = `<span class="io-thumb-empty">${mode === "video" ? "未选视频" : "未选图片"}</span>`;
      } else if (mode === "video") {
        avatarPreview.innerHTML = `<video src="${esc(avatarUrl(validSrc))}" muted autoplay loop playsinline></video><i class="io-thumb-badge">视频</i>`;
      } else {
        avatarPreview.innerHTML = `<img src="${esc(avatarUrl(validSrc))}" alt="" /><i class="io-thumb-badge">图片</i>`;
      }
    }
  }
  const avatarNote = $("#inputAvatarNote");
  if (avatarNote) {
    const current = list.find((item) => item.src === validSrc);
    if (mode === "none") {
      avatarNote.textContent = "切换为「头像(图)」或「数字人(视频)」后可选择对应素材";
    } else if (current) {
      avatarNote.textContent = `当前${mode === "video" ? "视频" : "图片"}：${current.name}`;
    } else {
      avatarNote.textContent = mode === "video"
        ? "仅支持视频文件（mp4 / webm / mov / mkv）"
        : "仅支持图片文件（png / jpg / webp）";
    }
  }
  const voiceSelect = $("#inputVoiceSelect");
  if (voiceSelect) {
    const current = providerVoiceFile(state.config.provider);
    const names = (state.voices || []).map((voice) => voice.name);
    if (current && !names.includes(current)) names.unshift(current);
    voiceSelect.innerHTML = names.length
      ? names.map((name) => `<option value="${esc(name)}" ${name === current ? "selected" : ""}>${esc(name)}</option>`).join("")
      : `<option value="">（未找到参考音频）</option>`;
  }
  const title = $("#seriesTitle");
  const tagline = $("#seriesTagline");
  if (title && document.activeElement !== title) title.value = state.series?.title || "";
  if (tagline && document.activeElement !== tagline) tagline.value = state.series?.tagline || "";
  updateSeriesCounters();
  const summary = $("#inputMaterialSummary");
  if (summary) {
    const items = state.materials?.items?.length || 0;
    const chapters = (state.materials?.chapters || []).filter((chapter) => chapter.name !== "未分章").length;
    summary.textContent = `${items} 张 · ${chapters} 章`;
  }
  const current = currentInputMaterial();
  const materialPreview = $("#inputMaterialPreview");
  if (materialPreview) {
    if (!current) {
      materialPreview.dataset.key = "";
      materialPreview.innerHTML = `<span class="io-thumb-empty">还没有素材</span>`;
    } else {
      const key = `${current.item.id}|${current.index}`;
      if (materialPreview.dataset.key !== key) {
        materialPreview.dataset.key = key;
        materialPreview.innerHTML = `<img src="${esc(U(current.item.src))}" alt="${esc(current.item.name)}" /><i class="io-thumb-badge">${current.index + 1}/${current.total}</i>`;
      }
    }
  }
  const nameInput = $("#inputMaterialName");
  if (nameInput) {
    nameInput.disabled = !current;
    if (document.activeElement !== nameInput) nameInput.value = current ? materialBaseName(current.item.name) : "";
    nameInput.placeholder = current ? "只改名称，扩展名保持不变" : "先上传一张素材";
  }
  const chapterTag = $("#inputMaterialChapter");
  if (chapterTag) chapterTag.textContent = current?.item?.chapter || "未分章";
  const pos = $("#inputMaterialPos");
  if (pos) pos.textContent = current ? `${current.index + 1} / ${current.total}` : "0 / 0";
  const renameBtn = $("#inputMaterialRename");
  if (renameBtn) renameBtn.disabled = !current;
  const deleteBtn = $("#inputMaterialDelete");
  if (deleteBtn) deleteBtn.disabled = !current;
  const prevBtn = $("#inputMaterialPrev");
  const nextBtn = $("#inputMaterialNext");
  if (prevBtn) prevBtn.disabled = !current || current.total < 2;
  if (nextBtn) nextBtn.disabled = !current || current.total < 2;
}


export function renderAiConfig() {
  const ai = state.config.ai || {};
  $("#aiEnabled").checked = ai.enabled === true;
  $("#aiBaseUrl").value = ai.baseUrl || "https://api.openai.com/v1";
  $("#aiModel").value = ai.model || "gpt-4o-mini";
  $("#aiApiKey").value = ai.apiKey || "";
  $("#aiKeyEnv").value = ai.keyEnv || "OPENAI_API_KEY";
  const temp = Number(ai.temperature ?? 0.4);
  $("#aiTemperature").value = String(temp);
  $("#aiTemperatureValue").textContent = temp.toFixed(2);
  const planner = state.render?.planner || "";
  const sb = uiHooks.storyboardData();
  const fallbackReason = sb?.aiFallbackReason || "";
  $("#aiState").textContent = ai.enabled
    ? sb?.planner === "heuristic" && fallbackReason
      ? `已启用 · ${ai.model || "默认模型"}（上次已回退：${fallbackReason}）`
      : `已启用 · ${ai.model || "默认模型"}`
    : planner.startsWith("ai:")
      ? `上次由 ${planner.slice(3)} 生成`
      : "未启用（走规则版）";
}

