import {
  $,
  $$,
  STAGES,
  STAGE_NAMES,
  STATUS_TEXT,
  U,
  api,
  currentUi,
  esc,
  fmtClock,
  fmtDate,
  fmtDur,
  fmtSize,
  markDirty,
  normalizeDigitalHuman,
  normalizeLayout,
  providerLabel,
  renderEnv,
  setDirty,
  setRangeLabels,
  state,
  styleName,
  switchTab,
  toast,
  uiDigitalHuman,
  uiHooks,
  uiLayout,
} from "./state.js";

export function renderAll() {
  $("#scriptInput").value = state.script;
  renderEnv();
  uiHooks.renderProviders();
  setRangeLabels();
  uiHooks.renderStyleGrid();
  uiHooks.renderAiConfig();
  uiHooks.renderScriptStats();
  uiHooks.renderInputOverview();
  uiHooks.renderMaterials();
  uiHooks.renderStoryboardStatus();
  uiHooks.renderMotionLab();
  uiHooks.renderM1Panels();
}

export function payload() {
  const ui = {
    ...currentUi(),
    layout: normalizeLayout(uiLayout()),
    digitalHuman: normalizeDigitalHuman(uiDigitalHuman()),
  };
  const provider = state.config.provider;
  const voice = provider === "edge" ? "" : $("#voiceSelect").value;
  return {
    provider,
    voice,
    gapSeconds: Number(ui.gap),
    ui,
    ai: { ...(state.config.ai || {}) },
    kaggle: { ...state.config.kaggle },
    cosyvoice: { ...state.config.cosyvoice },
    voicestudio: { ...state.config.voicestudio },
    local3: { ...state.config.local3 },
    indextts: { ...state.config.indextts },
    edge: { ...state.config.edge },
  };
}

export async function saveAll(quiet = false, autoPrepare = true) {
  if (!state.online) {
    toast("服务未连接，无法保存", "error");
    return false;
  }
  const previousScript = state.savedScript;
  try {
    await uiHooks.ensurePromptRulesSaved();
    const [saved] = await Promise.all([
      api("/api/config", { method: "POST", body: JSON.stringify(payload()) }),
      api("/api/script", { method: "POST", body: JSON.stringify({ script: state.script }) }),
    ]);
    const savedSeries = await api("/api/series", {
      method: "POST",
      body: JSON.stringify({
        title: state.series?.title || "",
        tagline: state.series?.tagline || "",
        autoTitle: Boolean(state.series?.autoTitle ?? !String(state.series?.title || "").trim()),
        autoTagline: Boolean(state.series?.autoTagline ?? !String(state.series?.tagline || "").trim()),
      }),
    });
    if (savedSeries && typeof savedSeries === "object") {
      state.series = {
        title: savedSeries.title || "",
        tagline: savedSeries.tagline || "",
        autoTitle: savedSeries.autoTitle !== undefined ? Boolean(savedSeries.autoTitle) : !savedSeries.title,
        autoTagline: savedSeries.autoTagline !== undefined ? Boolean(savedSeries.autoTagline) : !savedSeries.tagline,
      };
      state.seriesScriptText = state.script;
    }
    if (saved?.ui) state.config.ui = { ...state.config.ui, ...saved.ui };
    if (saved?.ui?.layout) state.motion = { ...state.motion, layout: saved.ui.layout };
    if (saved?.ai) state.config.ai = { ...state.config.ai, ...saved.ai };
    setDirty(false);
    if (!quiet) toast("配置与文案已保存", "ok");
    uiHooks.renderScriptStats();
    const scriptChanged = previousScript !== state.script;
    state.savedScript = state.script;
    if (scriptChanged && autoPrepare) {
      if (state.autoPrep && !state.runActive) {
        await uiHooks.requestStoryboardPrep({ force: true, reason: "文案更新" });
      } else {
        await uiHooks.refreshStoryboardMeta();
      }
    }
    return true;
  } catch (err) {
    toast(err.message, "error");
    return false;
  }
}

export async function startRun(options = {}) {
  if (!state.online) {
    toast("服务未连接，先运行 node server.mjs", "error");
    return;
  }
  if (!state.runActive && state.prep?.state === "running") {
    toast("分镜正在编排，完成后再开始生成", "error");
    return;
  }
  try {
    await uiHooks.ensurePromptRulesSaved();
    const body = {
      script: state.script,
      config: payload(),
      seriesTitle: state.series?.autoTitle ? "" : state.series?.title || "",
      seriesTagline: state.series?.autoTagline ? "" : state.series?.tagline || "",
      ...(state.activeEpisodeId ? { episodeId: state.activeEpisodeId, channelId: state.activeChannelId } : {}),
    };
    if (options.fromScratch) {
      body.resume = false;
      body.forceStoryboard = true;
      body.forceAll = true;
      body.reuseVoice = false;
      body.reuseDigitalHuman = false;
    } else if (options.animationOnly) {
      body.resume = true;
      body.forceStoryboard = false;
      body.forceAll = false;
      body.reuseVoice = true;
      body.reuseDigitalHuman = true;
    } else {
      body.resume = true;
      body.forceStoryboard = false;
      body.reuseVoice = $("#reuseVoiceCheck")?.checked !== false;
      body.reuseDigitalHuman = $("#reuseDhCheck")?.checked !== false;
    }
    const res = await api("/api/run", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (res.queued) {
      toast(`已加入批量队列（排第 ${res.position || 1} 位）`, "ok");
      switchTab("run");
      void uiHooks.refreshQueue();
      return;
    }
    state.runActive = true;
    state.follow = true;
    state.savedScript = state.script;
    state.seriesScriptText = state.script;
    setDirty(false);
    state.logs = [];
    state.logsRunId = null;
    state.logSource = "entries";
    $("#logView").innerHTML = `<span class="log-empty">任务已创建，等待日志……</span>`;
    switchTab("run");
    const reused = Array.isArray(res.reusedStages) ? res.reusedStages : [];
    const labels = reused.map((id) => (id === 1 ? "分镜" : id === 2 ? "配音" : id === 3 ? "数字人" : `阶段${id}`));
    toast(
      labels.length ? `已开始：${res.id}，复用${labels.join("、")}` : `已开始：${res.id}`,
      "ok",
    );
    uiHooks.refreshStoryboardMeta();
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function cancelRun() {
  if (!state.runActive) return;
  try {
    await api("/api/run/cancel", { method: "POST" });
    toast("已请求取消", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export function stageStateText(stage, job) {
  if (stage.status === "done") return stage.reused ? "复用上次结果" : "完成";
  if (stage.status === "running") return job?.note || "执行中";
  if (stage.status === "error") return "中断";
  if (stage.status === "canceled") return "已取消";
  return "等待";
}

export function buildStageGrid() {
  $("#stageGrid").innerHTML = STAGES.map(
    (s) => `<div class="stage" data-stage="${s.id}">
      <div class="stage-num">STAGE 0${s.id}</div>
      <div class="stage-name">${esc(s.name)}</div>
      <div class="stage-sub">${esc(s.sub)}</div>
    </div>`
  ).join("");
}

export function renderStageGrid(job) {
  const list = job?.stages || [];
  for (const def of STAGES) {
    const el = $(`.stage[data-stage="${def.id}"]`);
    if (!el) continue;
    const found = list.find((s) => s.id === def.id);
    const stage = found || { status: "queued", progress: 0 };
    el.className = `stage ${stage.status || "queued"}`;
    el.querySelector(".stage-sub").textContent = found ? stageStateText(stage, job) : job ? "未启用" : "等待";
    const pct = stage.status === "done" ? 100 : Math.round((stage.progress || 0) * 100);
    el.style.setProperty("--p", `${pct}%`);
  }
}

export function updateRunButtons() {
  $("#runBtn").disabled = state.runActive;
  $("#cancelBtn").classList.toggle("hidden", !state.runActive);
  uiHooks.syncVoiceControls();
  const dot = $("#railDot");
  const status = state.job?.status;
  dot.className = `status-dot ${state.runActive ? "running" : status === "done" ? "done" : status === "error" ? "error" : ""}`;
  $("#railStatus").textContent = state.runActive ? "运行中" : status ? STATUS_TEXT[status] || "空闲" : "空闲";
  const stage = state.job?.stages?.find((s) => s.status === "running");
  $("#railStage").textContent = state.runActive ? (stage ? stage.name : state.job?.note || "准备中") : status === "done" ? "成片已就绪" : status === "error" ? "任务失败" : "等待开始";
  uiHooks.renderStoryboardStatus();
}

export function jobMediaUrl(job, filename) {
  const name = encodeURIComponent(String(filename || ""));
  if (job?.episodeId) {
    const ch = encodeURIComponent(String(job.channelId || "default"));
    const ep = encodeURIComponent(String(job.episodeId));
    return U(`/media/episode/${ch}/${ep}/${name}`);
  }
  return U(`/media/run/${encodeURIComponent(String(job?.id || ""))}/${name}`);
}

export function syncResultVideoFrame(video, source = null) {
  if (!video) return;
  if (video.videoWidth > 0 && video.videoHeight > 0) {
    const ratio = video.videoWidth / video.videoHeight;
    const landscape = ratio > 1.08;
    video.classList.toggle("is-landscape", landscape);
    video.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
    video.style.width = landscape ? "100%" : ratio >= 0.88 ? "min(100%, 440px)" : "";
    return;
  }
  const ar = String(source?.ui?.aspectRatio || source?.aspectRatio || currentUi().aspectRatio || "9:16");
  const landscape = ar === "16:9" || ar === "4:3";
  const ratioMap = { "16:9": "16 / 9", "4:3": "4 / 3", "3:4": "3 / 4", "1:1": "1 / 1", "9:16": "9 / 16" };
  video.classList.toggle("is-landscape", landscape);
  video.style.aspectRatio = ratioMap[ar] || "9 / 16";
  video.style.width = landscape ? "100%" : ar === "1:1" || ar === "3:4" ? "min(100%, 440px)" : "";
}

export function applyJob(job) {
  state.job = job;
  if (!job) {
    resetRunUI();
    updateRunButtons();
    return;
  }

  $("#runTitle").textContent = `运行 ${job.id}`;
  const note =
    job.status === "running"
      ? job.note || "执行中"
      : job.status === "done"
        ? "全部阶段完成，可在右侧播放成片。"
        : job.status === "error"
          ? `失败：${job.error || "未知错误"}`
          : job.status === "canceled"
            ? "任务已取消。"
            : "等待开始。";
  $("#runNote").textContent = note;
  $("#runStatus").textContent = STATUS_TEXT[job.status] || "空闲";

  const pct = Math.round((job.progress || 0) * 100);
  $("#runBar").style.width = `${pct}%`;
  $("#runBar").classList.toggle("running", job.status === "running");
  $("#runPct").textContent = `${pct}%`;
  $("#railBar").style.width = `${pct}%`;
  $("#railBar").classList.toggle("running", job.status === "running");

  renderStageGrid(job);
  renderRunMeta();

  const hasVideo = job.status === "done" && job.finalVideo;
  if (hasVideo && state.renderFor !== job.id) {
    state.renderFor = job.id;
    uiHooks.refreshRenderSummary();
    uiHooks.refreshMotionPanel();
  }
  const video = $("#resultVideo");
  if (hasVideo) {
    const src = jobMediaUrl(job, "final.mp4");
    if (video.getAttribute("src") !== src) {
      video.setAttribute("src", src);
      syncResultVideoFrame(video, job);
      video.load();
    }
    video.classList.remove("hidden");
    $("#resultEmpty").classList.add("hidden");
    $("#downloadVideo").classList.remove("hidden");
    $("#downloadVideo").setAttribute("href", `${src}?download=1`);
    $("#downloadVideo").setAttribute("download", `${job.id}.mp4`);
    $("#resultTag").textContent = fmtDur(job.duration);
    const mw = job.qa?.metrics?.width || 1080;
    const mh = job.qa?.metrics?.height || 1920;
    const mfps = job.qa?.metrics?.fps || 30;
    $("#resultMeta").textContent = `时长 ${fmtDur(job.duration)} · 大小 ${fmtSize(job.size)} · ${mw}×${mh} · ${mfps}fps`;
    renderResultMastersAndCovers(job);
    renderQaCard(job);
    if (!job.qa && state.qaFetchedFor !== job.id) {
      state.qaFetchedFor = job.id;
      api(`/api/runs/${job.id}/qa`)
        .then((report) => {
          if (state.job?.id === job.id) {
            state.job.qa = report;
            renderQaCard(state.job);
          }
        })
        .catch(() => {});
    }
  } else {
    if (!video.paused) video.pause();
    video.removeAttribute("src");
    video.load();
    video.classList.add("hidden");
    $("#resultEmpty").classList.remove("hidden");
    $("#downloadVideo").classList.add("hidden");
    $("#resultTag").textContent = job.status === "running" ? "渲染中" : "—";
    $("#resultMeta").textContent = job.status === "error" ? job.error || "" : "";
    renderQaCard(null);
  }

  $("#logDownload").setAttribute("href", U(`/api/runs/${job.id}/log`));
  $("#logDownload").setAttribute("download", `${job.id}.log`);
  $("#openFolder").disabled = false;

  updateRunButtons();
}

export function renderResultMastersAndCovers(source) {
  const mastersEl = $("#resultMasters");
  const coverEl = $("#coverGallery");
  if (!mastersEl || !coverEl) return;
  if (!source) {
    mastersEl.classList.add("hidden");
    mastersEl.innerHTML = "";
    coverEl.classList.add("hidden");
    coverEl.innerHTML = "";
    return;
  }

  const ep = source.episode || (source.episodeId ? source : null);
  const isEp = Boolean(ep?.id && ep?.channelId);
  const baseUrl = isEp
    ? `/media/episode/${encodeURIComponent(ep.channelId)}/${encodeURIComponent(ep.id)}`
    : source.id
      ? `/media/run/${encodeURIComponent(source.id)}`
      : "";

  const masters = Array.isArray(source.masters) && source.masters.length
    ? source.masters
    : (Array.isArray(source.targets) && source.targets.length > 1
        ? source.targets.map((ar) => {
            const tag = String(ar).replace(":", "x");
            return { tag, aspectRatio: ar, filename: `video_${tag}.mp4`, url: baseUrl ? `${baseUrl}/video_${tag}.mp4` : "" };
          })
        : []);

  if (masters.length > 1 && baseUrl) {
    const activeTag = state.activeMasterTag || masters[0].tag;
    mastersEl.classList.remove("hidden");
    mastersEl.innerHTML = masters
      .map(
        (m) =>
          `<button class="master-pill${m.tag === activeTag ? " active" : ""}" data-master-tag="${esc(m.tag)}" data-master-url="${esc(U(m.url))}" data-master-ar="${esc(m.aspectRatio)}" type="button">${esc(m.aspectRatio)} (${esc(m.filename)})</button>`,
      )
      .join("");
  } else {
    mastersEl.classList.add("hidden");
    mastersEl.innerHTML = "";
  }

  const covers = Array.isArray(source.covers) && source.covers.length
    ? source.covers
    : [
        { id: "xhs_3x4", label: "小红书 3:4", url: baseUrl ? `${baseUrl}/cover_xhs_3x4.png` : "" },
        { id: "wx_3x4", label: "视频号 3:4", url: baseUrl ? `${baseUrl}/cover_wx_3x4.png` : "" },
        { id: "dy_9x16", label: "抖音 9:16", url: baseUrl ? `${baseUrl}/cover_dy_9x16.png` : "" },
      ];
  if (baseUrl && source.renderCovers !== false && covers.length) {
    coverEl.classList.remove("hidden");
    coverEl.innerHTML = `<div class="card-head"><span>自动封面预览</span><span class="mini-tag">CoverImage</span></div>
      <div class="cover-gallery-grid">${covers
        .map(
          (c) =>
            `<a class="cover-thumb" href="${esc(U(c.url))}" target="_blank" rel="noopener"><img src="${esc(U(c.url))}" alt="${esc(c.label || c.id)}" loading="lazy" onerror="this.closest('.cover-thumb').style.display='none'" /><span>${esc(c.label || c.id)}</span></a>`,
        )
        .join("")}</div>`;
  } else {
    coverEl.classList.add("hidden");
    coverEl.innerHTML = "";
  }
}

export function renderQaCard(job) {
  const card = $("#qaCard");
  if (!card) return;
  const hasVideo = job && job.status === "done" && job.finalVideo;
  if (!hasVideo) {
    card.classList.add("hidden");
    card.innerHTML = "";
    return;
  }
  const qa = job.qa;
  if (!qa) {
    card.classList.remove("hidden");
    card.innerHTML = `<div class="qa-head"><span class="muted small">尚未生成 QA 报告</span><button class="btn tiny ghost" id="rerunQaBtn" type="button">运行质检</button></div>`;
    return;
  }
  const labelMap = { pass: "质检通过", warn: "存在提示", fail: "质检告警" };
  const checksHtml = (qa.checks || [])
    .map((c) => {
      const cls = c.status === "pass" ? "ok" : c.status === "warn" ? "warn" : "";
      return `<span class="px-chip ${cls}" title="${esc(c.detail || "")}">${esc(c.name)}：${esc(c.detail || c.status)}</span>`;
    })
    .join("");
  const sheetUrl = qa.contactSheet ? jobMediaUrl(job, qa.contactSheet) : "";
  const sceneSheetUrl = qa.sceneContactSheet ? jobMediaUrl(job, qa.sceneContactSheet) : "";
  const sheetHtml = (sheetUrl || sceneSheetUrl)
    ? `<div class="qa-sheet-row">${
        sheetUrl
          ? `<a class="qa-sheet" href="${sheetUrl}" target="_blank" rel="noopener"><img src="${sheetUrl}" alt="关键帧拼图" loading="lazy" /></a>`
          : ""
      }${
        sceneSheetUrl
          ? `<a class="qa-sheet" href="${sceneSheetUrl}" target="_blank" rel="noopener" title="每幕首帧拼图"><img src="${sceneSheetUrl}" alt="每幕首帧拼图" loading="lazy" /></a>`
          : ""
      }</div>`
    : "";
  const hints = Array.isArray(qa.repairHints) ? qa.repairHints : [];
  const repairHtml = hints.length
    ? `<div class="qa-repair-box">
        <div class="qa-repair-head">
          <span>QA 修复建议（${hints.length} 条）</span>
          ${state.activeEpisodeId ? `<button class="btn tiny primary" id="qaAutoRepairBtn" type="button">一键自愈重跑</button>` : ""}
        </div>
        <div class="qa-repair-list">${hints
          .slice(0, 6)
          .map(
            (h) =>
              `<div class="qa-repair-item"><span class="px-chip ${h.severity === "blocker" ? "" : "warn"}">${esc(h.stage || "qa")}${h.sceneId ? ` · ${esc(h.sceneId)}` : ""}</span><span>${esc(h.reason || "")}</span></div>`,
          )
          .join("")}</div>
      </div>`
    : "";
  card.classList.remove("hidden");
  card.innerHTML = `
    <div class="qa-head">
      <div><span class="qa-badge ${esc(qa.status || "warn")}">${esc(labelMap[qa.status] || "已质检")}</span> <span class="muted small">${esc(qa.summary || "")}</span></div>
      <button class="btn tiny ghost" id="rerunQaBtn" type="button">重新质检</button>
    </div>
    <div class="qa-checks">${checksHtml}</div>
    ${repairHtml}
    ${sheetHtml}
  `;
}

export function renderRunMeta() {
  const job = state.job;
  $("#runProvider").textContent = providerLabel(job?.provider);
  $("#runStyle").textContent = job?.styleId ? styleName(job.styleId) : "—";
  $("#runDuration").textContent = fmtDur(job?.duration);
  $("#runSize").textContent = fmtSize(job?.size);
}

export function resetRunUI() {
  $("#runTitle").textContent = "尚未开始";
  $("#runNote").textContent = "在文案、配音、画面配置好后开始生成。";
  $("#runStatus").textContent = "空闲";
  $("#runBar").style.width = "0%";
  $("#runPct").textContent = "0%";
  $("#railBar").style.width = "0%";
  $("#railStatus").textContent = "空闲";
  $("#railStage").textContent = "等待开始";
  renderStageGrid(null);
  renderRunMeta();
  const video = $("#resultVideo");
  if (!video.paused) video.pause();
  video.removeAttribute("src");
  video.load();
  video.classList.add("hidden");
  $("#resultEmpty").classList.remove("hidden");
  $("#downloadVideo").classList.add("hidden");
  $("#resultTag").textContent = "—";
  $("#resultMeta").textContent = "";
  $("#resultMasters")?.classList.add("hidden");
  $("#coverGallery")?.classList.add("hidden");
  renderQaCard(null);
  $("#logDownload").removeAttribute("href");
  $("#openFolder").disabled = true;
}

export function levelOf(line) {
  if (/(error|错误|失败|traceback|exception|cannot|not found)/i.test(line)) return "error";
  if (/(warn|警告|deprecated|clipping)/i.test(line)) return "warn";
  return "info";
}

export function logMatches(entry) {
  if (state.logFilter !== "all" && entry.level !== state.logFilter) return false;
  if (state.logSearch && !entry.line.toLowerCase().includes(state.logSearch)) return false;
  return true;
}

export function logNode(entry) {
  const span = document.createElement("span");
  span.className = `ln ${entry.level}`;
  const ts = document.createElement("span");
  ts.className = "ts";
  ts.textContent = entry.time ?? fmtClock(entry.t);
  const st = document.createElement("span");
  st.className = "st";
  st.textContent = entry.stageName || "系统";
  span.appendChild(ts);
  span.appendChild(st);
  span.appendChild(document.createTextNode(entry.line));
  return span;
}

export function renderLogs() {
  const view = $("#logView");
  if (state.logSource !== "entries") return;
  view.innerHTML = "";
  const list = state.logs.filter(logMatches);
  if (!list.length) {
    view.innerHTML = `<span class="log-empty">${state.logs.length ? "没有匹配的日志。" : "等待任务开始……"}</span>`;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const entry of list) frag.appendChild(logNode(entry));
  view.appendChild(frag);
  if ($("#autoScroll").checked) view.scrollTop = view.scrollHeight;
}

export function appendLog(entry) {
  state.logs.push(entry);
  if (state.logs.length > 3000) state.logs.splice(0, state.logs.length - 3000);
  const simple = state.logFilter === "all" && !state.logSearch;
  const view = $("#logView");
  if (!simple) {
    renderLogs();
    return;
  }
  const empty = view.querySelector(".log-empty");
  if (empty) empty.remove();
  view.appendChild(logNode(entry));
  if ($("#autoScroll").checked) view.scrollTop = view.scrollHeight;
}

export function appendLogs(entries) {
  for (const entry of entries) {
    state.logs.push(entry);
  }
  if (state.logs.length > 3000) state.logs.splice(0, state.logs.length - 3000);
  renderLogs();
}

export function renderRawLog(text) {
  state.logSource = "raw";
  const view = $("#logView");
  view.innerHTML = "";
  const lines = String(text || "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) {
    view.innerHTML = `<span class="log-empty">该任务没有日志。</span>`;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const line of lines) {
    const span = document.createElement("span");
    span.className = `ln ${levelOf(line)}`;
    span.textContent = line;
    frag.appendChild(span);
  }
  view.appendChild(frag);
  view.scrollTop = view.scrollHeight;
}

export function connectEvents() {
  const es = new EventSource(U("/api/events"));
  const live = $("#liveDot");

  es.addEventListener("open", () => live.classList.add("on"));
  es.addEventListener("error", () => live.classList.remove("on"));

  es.addEventListener("snapshot", (event) => {
    const data = JSON.parse(event.data);
    state.runActive = Boolean(data.running);
    if (data.runtime) {
      state.runtime = data.runtime;
      uiHooks.renderRuntimeMode();
    }
    if (data.queue) {
      state.queue = data.queue;
      uiHooks.renderQueueCard();
    }
    if (data.prep) uiHooks.applyPrepState(data.prep);
    if (state.follow) {
      if (data.job) {
        state.logs = [];
        state.logsRunId = data.job.id;
        state.logSource = "entries";
        applyJob(data.job);
        appendLogs(data.logs || []);
      } else {
        state.job = null;
        resetRunUI();
      }
    } else {
      updateRunButtons();
    }
  });

  es.addEventListener("state", (event) => {
    const job = JSON.parse(event.data);
    state.runActive = job?.status === "running";
    if (job?.episodeId && job.status === "running" && state.activeEpisodeId !== job.episodeId) {
      void uiHooks.selectEpisode(job.episodeId);
    }
    const stage1Done = Array.isArray(job?.stages) && job.stages.some((st) => st.id === 1 && st.status === "done");
    if (stage1Done && job?.id && state._storyboardSyncedRunId !== job.id) {
      state._storyboardSyncedRunId = job.id;
      void uiHooks.refreshStoryboardMeta();
    }
    if (state.follow && job) {
      if (state.logsRunId !== job.id) {
        state.logs = [];
        state.logsRunId = job.id;
        state.logSource = "entries";
        renderLogs();
      }
      applyJob(job);
    } else {
      updateRunButtons();
    }
  });

  es.addEventListener("log", (event) => {
    const entry = JSON.parse(event.data);
    entry.stageName = STAGE_NAMES[entry.stage] || "系统";
    if (!state.follow) return;
    if (state.logSource !== "entries") {
      state.logSource = "entries";
      state.logs = [];
    }
    appendLog(entry);
  });

  es.addEventListener("prep", (event) => {
    const data = JSON.parse(event.data);
    uiHooks.applyPrepState(data);
  });

  es.addEventListener("queue", (event) => {
    state.queue = JSON.parse(event.data);
    uiHooks.renderQueueCard();
  });

  es.addEventListener("runtime", (event) => {
    state.runtime = JSON.parse(event.data);
    uiHooks.renderRuntimeMode();
  });

  es.addEventListener("episode", (event) => {
    const ep = JSON.parse(event.data);
    if (!ep?.id) return;
    const idx = (state.episodes || []).findIndex((item) => item.id === ep.id);
    if (idx >= 0) state.episodes[idx] = { ...state.episodes[idx], ...ep };
    else state.episodes.unshift(ep);
    uiHooks.renderWorkspaceBar();
    uiHooks.renderEpisodeArchive();
    if (state.activeEpisodeId === ep.id) {
      void uiHooks.refreshActiveEpisodeDetail(ep.id);
      void uiHooks.refreshStoryboardMeta();
    }
  });
}

export async function loadHistory() {
  const box = $("#historyList");
  if (!state.online) {
    box.innerHTML = `<div class="history-empty">本地控制台服务未连接，历史记录不可用。</div>`;
    return;
  }
  box.innerHTML = `<div class="history-empty">加载中……</div>`;
  try {
    const { runs } = await api("/api/runs");
    if (!runs.length) {
      box.innerHTML = `<div class="history-empty">还没有运行记录。完成一次生成后会出现在这里。</div>`;
      return;
    }
    box.innerHTML = runs
      .map((run) => {
        const status = run.status || "done";
        const hasVideo = status === "done" && run.size;
        return `<div class="history-card ${status}" data-id="${esc(run.id)}">
          <span class="accent-bar"></span>
          <div class="history-main">
            <div class="history-title">
              <b>${esc(run.id)}</b>
              <span class="status ${status}">${esc(STATUS_TEXT[status] || status)}</span>
              <span class="mini-tag">${esc(providerLabel(run.provider))}</span>
              <span class="mini-tag">${esc(styleName(run.styleId))}</span>
            </div>
            <div class="history-sub">${esc(run.scriptPreview || run.error || "（无文案预览）")}</div>
            <div class="history-meta">
              <span>${fmtDate(run.startedAt)}</span>
              <span>${fmtDur(run.duration)}</span>
              <span>${fmtSize(run.size)}</span>
            </div>
          </div>
          <div class="history-actions">
            ${hasVideo ? `<button class="btn tiny" data-act="play" type="button">播放</button>` : ""}
            <button class="btn tiny ghost" data-act="apply" type="button">载入配置</button>
            <button class="btn tiny ghost" data-act="reveal" type="button">文件夹</button>
            ${hasVideo ? `<a class="btn tiny ghost" href="${U(`/media/run/${esc(run.id)}/final.mp4?download=1`)}" download="${esc(run.id)}.mp4">下载</a>` : ""}
            <button class="btn tiny danger" data-act="del" type="button">删除</button>
          </div>
        </div>`;
      })
      .join("");
  } catch (err) {
    box.innerHTML = `<div class="history-error">${esc(err.message)}</div>`;
  }
}

export async function openRun(id) {
  try {
    const data = await api(`/api/runs/${id}`);
    state.follow = false;
    applyJob(data.job);
    switchTab("run");
    $("#logDownload").setAttribute("href", U(`/api/runs/${id}/log`));
    $("#logDownload").setAttribute("download", `${id}.log`);
    try {
      const res = await fetch(U(`/api/runs/${id}/log`));
      renderRawLog(res.ok ? await res.text() : "");
    } catch {
      renderRawLog("");
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function applyRunConfig(id) {
  try {
    const data = await api(`/api/runs/${id}`);
    const tts = data.config?.tts || {};
    const ui = data.config?.ui || {};
    if (tts.provider) state.config.provider = tts.provider;
    for (const key of ["kaggle", "cosyvoice", "indextts", "edge"]) {
      if (tts[key]) state.config[key] = { ...state.config[key], ...tts[key] };
    }
    state.config.ui = { ...currentUi(), ...ui };
    if (typeof data.script === "string" && data.script.trim()) state.script = data.script.trimEnd();
    renderAll();
    markDirty();
    switchTab("script");
    toast("已载入该次运行的配置，记得保存", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function deleteRun(id) {
  if (!window.confirm(`删除运行 ${id}？该目录下的成片与日志会被永久移除。`)) return;
  try {
    await api(`/api/runs/${id}`, { method: "DELETE" });
    if (state.job?.id === id) {
      state.job = null;
      resetRunUI();
      updateRunButtons();
    }
    toast("已删除", "ok");
    loadHistory();
  } catch (err) {
    toast(err.message, "error");
  }
}

