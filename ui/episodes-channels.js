import {
  $,
  $$,
  STATUS_TEXT,
  U,
  api,
  currentUi,
  esc,
  fmtDur,
  fmtSize,
  markDirty,
  state,
  switchTab,
  toast,
  uiDigitalHuman,
  uiHooks,
} from "./state.js";

export const EPISODE_STATUS_LABEL = {
  draft: "草稿",
  planned: "已分镜",
  queued: "排队中",
  running: "运行中",
  qa_review: "待审片",
  ready: "已就绪",
  published: "已发布",
  error: "失败",
};

export const CONTRACT_LABELS = [
  ["scriptReview", "CP1 口播预检"],
  ["plan", "CP2 导演分镜"],
  ["motion", "CP3 逐幕动效"],
  ["mediaReview", "CP4 选图复核"],
  ["publish", "CP5 三平台文案"],
  ["qaAction", "CP6 QA修补"],
];

export function renderRuntimeMode() {
  const isAgent = state.runtime?.mode === "agent";
  document.body.classList.toggle("mode-agent", isAgent);
  const btn = $("#runtimeModeBtn");
  if (btn) {
    btn.classList.toggle("agent", isAgent);
    btn.textContent = isAgent ? "Agent 驱动模式" : "独立模式";
    btn.title = state.runtime?.lockedByEnv
      ? "由环境变量 OD_RUNTIME_MODE 锁定，点击可查看"
      : "点击切换运行模式（独立模式 / Agent 驱动模式）";
  }
  const standaloneBody = $("#aiStandaloneBody");
  const agentPanel = $("#aiAgentPanel");
  if (standaloneBody) standaloneBody.classList.toggle("hidden", isAgent);
  if (agentPanel) agentPanel.classList.toggle("hidden", !isAgent);
  const chipsEl = $("#agentContractsChips");
  if (chipsEl) {
    const summary = state.activeEpisode?.contractSummary || {};
    chipsEl.innerHTML = CONTRACT_LABELS.map(([key, label]) => {
      const hit = summary[key];
      return `<span class="contract-chip ${hit ? "ok" : ""}">${esc(label)}${hit ? " · 已就绪" : " · 待写入"}</span>`;
    }).join("");
  }
}

export function renderWorkspaceBar() {
  const chSelect = $("#channelSelect");
  if (chSelect) {
    const list = state.channels?.length ? state.channels : [{ id: "default", name: "默认口播频道" }];
    chSelect.innerHTML = list
      .map((ch) =>
        ch.id === "default"
          ? `<option value="${esc(ch.id)}">${esc(ch.name)}（跟随当前界面）</option>`
          : `<option value="${esc(ch.id)}">${esc(ch.name)} (${esc(ch.aspectRatio || "9:16")})</option>`,
      )
      .join("");
    chSelect.value = state.activeChannelId || "default";
  }
  const epSelect = $("#episodeSelect");
  if (epSelect) {
    const eps = (state.episodes || []).filter((ep) => !state.activeChannelId || ep.channelId === state.activeChannelId);
    epSelect.innerHTML =
      `<option value="">全局工作区（兼容）</option>` +
      eps
        .map(
          (ep) =>
            `<option value="${esc(ep.id)}">[${esc(EPISODE_STATUS_LABEL[ep.status] || ep.status)}] ${esc(ep.title || ep.id)}</option>`,
        )
        .join("");
    epSelect.value = state.activeEpisodeId || "";
  }
}

export function renderQueueCard() {
  const q = state.queue || { running: false, counts: {}, items: [] };
  const queued = q.counts?.queued || 0;
  const running = q.counts?.running || 0;
  const done = q.counts?.done || 0;
  const error = q.counts?.error || 0;
  const pill = $("#queueStatusPill");
  if (pill) {
    pill.classList.toggle("active", running > 0 || queued > 0);
    pill.textContent = running > 0 ? `队列：运行 1 · 排队 ${queued}` : queued > 0 ? `队列：排队 ${queued}` : `队列：空闲 (${done})`;
  }
  const tag = $("#queueSummaryTag");
  if (tag) {
    tag.textContent = `运行 ${running} · 排队 ${queued} · 完成 ${done}${error ? ` · 失败 ${error}` : ""}`;
  }
  const listEl = $("#queueList");
  if (!listEl) return;
  const items = (q.items || []).slice().reverse().slice(0, 20);
  if (!items.length) {
    listEl.innerHTML = `<span class="muted small">队列暂无任务。可点击「当前文案入队」或「批量入队」连续排产多期视频。</span>`;
    return;
  }
  listEl.innerHTML = items
    .map((item) => {
      const st = item.status || "queued";
      const label = st === "queued" ? `排队 #${item.position || 1}` : STATUS_TEXT[st] || st;
      const canCancel = st === "queued" || st === "running";
      const canRetry = st === "error" || st === "canceled";
      return `<div class="queue-item" data-queue-id="${esc(item.id)}">
        <div class="queue-item-main">
          <div class="queue-item-title">${esc(item.title || item.episodeId || item.id)}${item.stopAt === "preview" ? " · 仅预览" : ""}</div>
          <div class="queue-item-meta">${esc(item.channelId || "global")}${item.episodeId ? ` / ${esc(item.episodeId)}` : ""}${item.error ? ` · ${esc(item.error)}` : ""}</div>
        </div>
        <div class="queue-item-actions">
          <span class="queue-badge ${esc(st)}">${esc(label)}</span>
          ${canCancel ? `<button class="btn tiny danger" data-q-act="cancel" data-q-id="${esc(item.id)}" type="button">取消</button>` : ""}
          ${canRetry ? `<button class="btn tiny ghost" data-q-act="retry" data-q-id="${esc(item.id)}" type="button">重试</button>` : ""}
        </div>
      </div>`;
    })
    .join("");
}

export function renderReviewAndPublish() {
  const card = $("#reviewCard");
  const pubEl = $("#publishPreview");
  const detail = state.activeEpisode;
  if (!card || !pubEl) return;
  if (!detail?.episode) {
    card.classList.add("hidden");
    pubEl.classList.add("hidden");
    pubEl.innerHTML = "";
    return;
  }
  card.classList.remove("hidden");
  const ep = detail.episode;
  $("#reviewStatusTag").textContent = EPISODE_STATUS_LABEL[ep.status] || ep.status;
  const sceneSelect = $("#reviewSceneSelect");
  if (sceneSelect) {
    const scenes = state.motion?.scenes || [];
    sceneSelect.innerHTML =
      `<option value="">整片意见</option>` +
      scenes.map((sc, idx) => `<option value="${esc(sc.id)}">第 ${idx + 1} 幕 (${esc(sc.id)})</option>`).join("");
  }
  const review = detail.review;
  const listEl = $("#reviewList");
  if (listEl) {
    const comments = review?.sceneComments || [];
    if (!comments.length && !review?.summary) {
      listEl.innerHTML = `<span class="muted small">暂无审片意见。</span>`;
    } else {
      listEl.innerHTML =
        (review.summary ? `<div class="review-comment"><b>结论（${esc(review.decision)}）：</b>${esc(review.summary)}</div>` : "") +
        comments
          .map(
            (c) =>
              `<div class="review-comment"><b>${esc(c.sceneId || "整片")}：</b>${esc(c.reason)}</div>`,
          )
          .join("");
    }
  }
  const pub = detail.contracts?.publish?.platforms;
  if (pub) {
    pubEl.classList.remove("hidden");
    pubEl.innerHTML = `
      <div class="card-head"><span>三平台发布文案预览</span><span class="mini-tag">publish.pack.v1</span></div>
      <div class="publish-grid">
        <div class="publish-box"><div class="publish-box-head"><b>小红书</b><button class="btn tiny ghost" data-copy-platform="xiaohongshu" type="button">复制</button></div><div>${esc(pub.xiaohongshu?.title || "—")}</div><div class="muted small">${esc((pub.xiaohongshu?.body || "").slice(0, 120))}</div></div>
        <div class="publish-box"><div class="publish-box-head"><b>视频号</b><button class="btn tiny ghost" data-copy-platform="wechat_channels" type="button">复制</button></div><div>${esc(pub.wechat_channels?.title || "—")}</div><div class="muted small">${esc(pub.wechat_channels?.shortDesc || "")}</div></div>
        <div class="publish-box"><div class="publish-box-head"><b>抖音</b><button class="btn tiny ghost" data-copy-platform="douyin" type="button">复制</button></div><div>${esc(pub.douyin?.title || "—")}</div><div class="muted small">${esc(pub.douyin?.pinnedComment ? `置顶：${pub.douyin.pinnedComment}` : "")}</div></div>
      </div>`;
  } else {
    pubEl.classList.add("hidden");
    pubEl.innerHTML = "";
  }
}

export function renderEpisodeArchive() {
  const listEl = $("#episodeArchiveList");
  const countEl = $("#episodeArchiveCount");
  if (!listEl) return;
  const eps = state.episodes || [];
  if (countEl) countEl.textContent = `${eps.length} 集`;
  if (!eps.length) {
    listEl.innerHTML = `<span class="muted small">还没有独立剧集。可在顶部点击「存为新剧集」或使用批量入队创建。</span>`;
    return;
  }
  listEl.innerHTML = eps
    .slice(0, 30)
    .map((ep) => {
      const active = ep.id === state.activeEpisodeId;
      const videoUrl = ep.hasFinalVideo
        ? U(`/media/episode/${encodeURIComponent(ep.channelId)}/${encodeURIComponent(ep.id)}/final.mp4`)
        : "";
      return `<div class="episode-row ${active ? "active" : ""}" data-ep-id="${esc(ep.id)}">
        <div class="queue-item-main">
          <div class="queue-item-title">${esc(ep.title || ep.id)}</div>
          <div class="queue-item-meta">${esc(ep.channelId)} / ${esc(ep.id)} · ${esc(EPISODE_STATUS_LABEL[ep.status] || ep.status)} · ${ep.sentenceCount || 0} 句</div>
        </div>
        <div class="queue-item-actions">
          <button class="btn tiny ghost" data-ep-act="select" data-ep-id="${esc(ep.id)}" type="button">${active ? "当前选中" : "载入"}</button>
          <button class="btn tiny ghost" data-ep-act="enqueue" data-ep-id="${esc(ep.id)}" type="button">入队</button>
          ${videoUrl ? `<a class="btn tiny" href="${videoUrl}?download=1" download="${esc(ep.id)}.mp4">成片</a>` : ""}
        </div>
      </div>`;
    })
    .join("");
}

export function renderM1Panels() {
  renderRuntimeMode();
  renderWorkspaceBar();
  renderQueueCard();
  renderReviewAndPublish();
  renderEpisodeArchive();
}

export async function refreshActiveEpisodeDetail(episodeId) {
  if (!episodeId) {
    state.activeEpisode = null;
    renderRuntimeMode();
    renderReviewAndPublish();
    return;
  }
  try {
    const detail = await api(`/api/episodes/${encodeURIComponent(episodeId)}`);
    state.activeEpisode = detail;
    renderRuntimeMode();
    renderReviewAndPublish();
  } catch {}
}

export async function refreshQueue() {
  try {
    state.queue = await api("/api/queue");
    renderQueueCard();
  } catch {}
}

export async function toggleRuntimeMode() {
  if (!state.online) return;
  if (state.runtime?.lockedByEnv) {
    toast("当前运行模式由环境变量 OD_RUNTIME_MODE 锁定", "error");
    return;
  }
  const nextMode = state.runtime?.mode === "agent" ? "standalone" : "agent";
  try {
    state.runtime = await api("/api/runtime", {
      method: "POST",
      body: JSON.stringify({ mode: nextMode }),
    });
    renderRuntimeMode();
    toast(`已切换至${nextMode === "agent" ? "Agent 驱动模式" : "独立模式"}`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export function applyChannelConfigToForm(channel) {
  if (!channel) return;
  const vp = channel.voiceProfile || {};
  if (vp.provider) state.config.provider = vp.provider;
  state.config.ui = {
    ...currentUi(),
    styleId: channel.stylePack || channel.styleId || "amber",
    aspectRatio: channel.aspectRatio || "9:16",
    photoOrientation: channel.photoOrientation || "match",
    avoidTextPhotos: channel.avoidTextPhotos !== false,
    mastheadMode: channel.mastheadMode || "first",
    motion: channel.motion || "standard",
    gap: Number(vp.gapSeconds ?? 0.26),
    leadIn: Number(vp.leadIn ?? 0.25),
    tighten: vp.tighten !== false,
    digitalHuman: {
      ...uiDigitalHuman(),
      enabled: channel.digitalHuman?.enabled === true,
      variant: channel.digitalHuman?.variant || "closeup",
      ...(channel.digitalHuman?.reference ? { reference: channel.digitalHuman.reference } : {}),
    },
  };
  uiHooks.renderAll();
  markDirty();
  toast(`已将频道「${channel.name}」模板参数套用到当前界面`, "ok");
}

export function openChannelModal() {
  const ch = (state.channels || []).find((c) => c.id === state.activeChannelId) || state.channels?.[0];
  if (ch) {
    $("#chId").value = ch.id || "";
    $("#chName").value = ch.name || "";
    $("#chStyle").value = ch.styleId || "amber";
    $("#chAspect").value = ch.aspectRatio || "9:16";
    $("#chMotion").value = ch.motion || "standard";
    $("#chProvider").value = ch.voiceProfile?.provider || "voicestudio";
    $("#chVoice").value = ch.voiceProfile?.voice || "";
    $("#chDhEnabled").value = ch.digitalHuman?.enabled ? "true" : "false";
    if ($("#chDhProvider")) $("#chDhProvider").value = ch.digitalHuman?.provider || "auto";
    if ($("#chDhSegmentMode")) $("#chDhSegmentMode").value = ch.digitalHuman?.segmentMode || "full";
    if ($("#chDhVariant")) $("#chDhVariant").value = ch.digitalHuman?.variant || "closeup";
    if ($("#chDhReference")) $("#chDhReference").value = ch.digitalHuman?.reference || "";
    const targets = Array.isArray(ch.targets) && ch.targets.length ? ch.targets : [ch.aspectRatio || "9:16"];
    if ($("#chTarget916")) $("#chTarget916").checked = targets.includes("9:16");
    if ($("#chTarget34")) $("#chTarget34").checked = targets.includes("3:4");
    if ($("#chSafeZone")) $("#chSafeZone").value = ch.safeZone || "tri-platform";
    if ($("#chBgmEnabled")) $("#chBgmEnabled").value = ch.bgm?.enabled === false ? "false" : "true";
    if ($("#chBgmMood")) $("#chBgmMood").value = ch.bgm?.mood || "auto";
    if ($("#chPronDict")) {
      const dict = ch.pronunciationDict && typeof ch.pronunciationDict === "object" ? ch.pronunciationDict : {};
      $("#chPronDict").value = Object.entries(dict)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n");
    }
    $("#chPromptStoryboard").value = ch.promptRules?.storyboard || "";
    $("#channelDeleteBtn").disabled = ch.id === "default";
  }
  $("#channelModal").classList.remove("hidden");
  $("#channelModal").setAttribute("aria-hidden", "false");
}

export function closeChannelModal() {
  $("#channelModal").classList.add("hidden");
  $("#channelModal").setAttribute("aria-hidden", "true");
}

export async function saveChannelFromModal() {
  const id = $("#chId").value.trim().toLowerCase();
  if (!id) {
    toast("请填写频道 ID", "error");
    return;
  }
  const targets = [];
  if ($("#chTarget916")?.checked) targets.push("9:16");
  if ($("#chTarget34")?.checked) targets.push("3:4");
  const primaryAspect = $("#chAspect").value;
  if (!targets.length) targets.push(primaryAspect);
  const pronunciationDict = {};
  for (const line of String($("#chPronDict")?.value || "").split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const eq = clean.indexOf("=");
    if (eq <= 0) continue;
    const k = clean.slice(0, eq).trim();
    const v = clean.slice(eq + 1).trim();
    if (k && v) pronunciationDict[k] = v;
  }
  try {
    const res = await api("/api/channels", {
      method: "POST",
      body: JSON.stringify({
        id,
        name: $("#chName").value.trim() || id,
        styleId: $("#chStyle").value,
        aspectRatio: primaryAspect,
        targets,
        motion: $("#chMotion").value,
        safeZone: $("#chSafeZone")?.value || "tri-platform",
        bgm: {
          enabled: $("#chBgmEnabled")?.value !== "false",
          mood: $("#chBgmMood")?.value || "auto",
          volumeDb: -16,
          duckDb: 16,
        },
        pronunciationDict,
        voiceProfile: {
          provider: $("#chProvider").value,
          voice: $("#chVoice").value.trim(),
        },
        digitalHuman: {
          enabled: $("#chDhEnabled").value === "true",
          provider: $("#chDhProvider")?.value || "auto",
          segmentMode: $("#chDhSegmentMode")?.value || "full",
          variant: $("#chDhVariant")?.value || "closeup",
          reference: ($("#chDhReference")?.value || "").trim(),
        },
        promptRules: {
          storyboard: $("#chPromptStoryboard").value.trim(),
        },
      }),
    });
    state.channels = res.channels || state.channels;
    state.activeChannelId = res.channel?.id || id;
    renderWorkspaceBar();
    closeChannelModal();
    toast(`已保存频道模板「${res.channel?.name || id}」`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function deleteChannelFromModal() {
  const id = $("#chId").value.trim().toLowerCase();
  if (!id || id === "default") return;
  try {
    const res = await api(`/api/channels/${encodeURIComponent(id)}`, { method: "DELETE" });
    state.channels = res.channels || [];
    state.activeChannelId = "default";
    renderWorkspaceBar();
    closeChannelModal();
    toast(`已删除频道「${id}」`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function selectEpisode(episodeId) {
  state.activeEpisodeId = episodeId || "";
  renderWorkspaceBar();
  renderEpisodeArchive();
  if (!episodeId) {
    state.activeEpisode = null;
    renderRuntimeMode();
    renderReviewAndPublish();
    await uiHooks.refreshStoryboardMeta();
    return;
  }
  try {
    const detail = await api(`/api/episodes/${encodeURIComponent(episodeId)}`);
    state.activeEpisode = detail;
    if (detail.script) {
      state.script = detail.script;
      state.savedScript = detail.script;
      $("#scriptInput").value = detail.script;
      uiHooks.renderScriptStats();
    }
    if (detail.series) {
      state.series = {
        title: detail.series.title || "",
        tagline: detail.series.tagline || "",
        autoTitle: detail.series.autoTitle !== false,
        autoTagline: detail.series.autoTagline !== false,
      };
      uiHooks.renderInputOverview();
    }
    renderRuntimeMode();
    renderReviewAndPublish();
    await uiHooks.refreshStoryboardMeta();
    if (detail.episode?.hasFinalVideo) {
      const video = $("#resultVideo");
      const src = U(`/media/episode/${encodeURIComponent(detail.episode.channelId)}/${encodeURIComponent(detail.episode.id)}/final.mp4`);
      if (video.getAttribute("src") !== src) {
        video.setAttribute("src", src);
        uiHooks.syncResultVideoFrame(video, detail.episode);
        video.load();
      }
      video.classList.remove("hidden");
      $("#resultEmpty").classList.add("hidden");
      $("#downloadVideo").classList.remove("hidden");
      $("#downloadVideo").setAttribute("href", `${src}?download=1`);
      $("#downloadVideo").setAttribute("download", `${detail.episode.id}.mp4`);
      const m = detail.qaReport?.metrics;
      if (m?.duration) $("#resultTag").textContent = fmtDur(m.duration);
      if (m?.duration || m?.sizeBytes) {
        $("#resultMeta").textContent = `时长 ${fmtDur(m.duration)} · 大小 ${fmtSize(m.sizeBytes)} · ${m.width || 1080}×${m.height || 1920} · ${m.fps || 30}fps`;
      }
      $("#openFolder").disabled = false;
      if (detail.qaReport) {
        uiHooks.renderQaCard({
          id: detail.episode.id,
          episodeId: detail.episode.id,
          channelId: detail.episode.channelId,
          status: "done",
          finalVideo: src,
          qa: detail.qaReport,
        });
      }
      api(`/api/episodes/${encodeURIComponent(detail.episode.id)}/qa`)
        .then((qaData) => {
          if (state.activeEpisode?.episode?.id === detail.episode.id) {
            uiHooks.renderResultMastersAndCovers({ ...qaData, episode: detail.episode });
          }
        })
        .catch(() => uiHooks.renderResultMastersAndCovers(detail));
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function createEpisodeFromCurrent() {
  if (!state.script.trim()) {
    toast("文案不能为空", "error");
    return;
  }
  try {
    const res = await api("/api/episodes", {
      method: "POST",
      body: JSON.stringify({
        channelId: state.activeChannelId || "default",
        script: state.script,
        title: state.series?.autoTitle ? "" : state.series?.title || "",
        tagline: state.series?.autoTagline ? "" : state.series?.tagline || "",
      }),
    });
    state.episodes.unshift(res.episode);
    await selectEpisode(res.episodeId);
    toast(`已创建剧集 ${res.episodeId}`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function enqueueCurrentToQueue() {
  if (!state.online) return;
  try {
    let episodeId = state.activeEpisodeId;
    if (!episodeId) {
      const created = await api("/api/episodes", {
        method: "POST",
        body: JSON.stringify({
          channelId: state.activeChannelId || "default",
          script: state.script,
          title: state.series?.autoTitle ? "" : state.series?.title || "",
          tagline: state.series?.autoTagline ? "" : state.series?.tagline || "",
        }),
      });
      episodeId = created.episodeId;
      state.episodes.unshift(created.episode);
      state.activeEpisodeId = episodeId;
    }
    const res = await api("/api/queue/enqueue", {
      method: "POST",
      body: JSON.stringify({ episodeId, channelId: state.activeChannelId || "default" }),
    });
    state.queue = res.queue || state.queue;
    renderM1Panels();
    toast(`已加入批量队列（第 ${res.position || 1} 位）`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function submitBatchEnqueue() {
  const raw = String($("#batchScriptsInput")?.value || "").trim();
  const blocks = raw.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean);
  if (!blocks.length) {
    toast("请输入至少一篇文案（多篇用 --- 分隔）", "error");
    return;
  }
  try {
    const items = [];
    for (const block of blocks) {
      const created = await api("/api/episodes", {
        method: "POST",
        body: JSON.stringify({ channelId: state.activeChannelId || "default", script: block }),
      });
      state.episodes.unshift(created.episode);
      items.push({ episodeId: created.episodeId, channelId: created.channelId });
    }
    const res = await api("/api/queue/enqueue", {
      method: "POST",
      body: JSON.stringify({ items }),
    });
    state.queue = res.queue || state.queue;
    $("#batchModal").classList.add("hidden");
    $("#batchScriptsInput").value = "";
    renderM1Panels();
    toast(`已批量创建并入队 ${items.length} 期剧集`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function submitEpisodeReview(decision) {
  if (!state.activeEpisodeId) return;
  const reason = String($("#reviewCommentInput")?.value || "").trim();
  const sceneId = $("#reviewSceneSelect")?.value || "";
  if (decision === "reject" && !reason) {
    toast("打回修改请填写具体原因", "error");
    return;
  }
  try {
    const res = await api(`/api/episodes/${encodeURIComponent(state.activeEpisodeId)}/review`, {
      method: "POST",
      body: JSON.stringify({
        decision,
        summary: reason || (decision === "approve" ? "审片通过" : ""),
        sceneComments: reason ? [{ sceneId, reason, severity: decision === "reject" ? "blocker" : "note" }] : [],
      }),
    });
    $("#reviewCommentInput").value = "";
    await refreshActiveEpisodeDetail(state.activeEpisodeId);
    toast(decision === "approve" ? "已标记为就绪" : "已打回并记录修改意见", "ok");
    if (res.episode) {
      const idx = state.episodes.findIndex((item) => item.id === res.episode.id);
      if (idx >= 0) state.episodes[idx] = { ...state.episodes[idx], ...res.episode };
      renderWorkspaceBar();
      renderEpisodeArchive();
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

export async function refreshStorageStats() {
  const badge = $("#storageStatsBadge");
  if (!badge || !state.online) return;
  try {
    const data = await api("/api/maintenance/storage");
    const total = fmtSize(data.totalBytes || 0);
    const reclaim = fmtSize(data.reclaimableBytes || 0);
    badge.textContent = data.eligibleEpisodes
      ? `总计 ${total} · 可清理 ${reclaim}（${data.eligibleEpisodes} 集）`
      : `总计 ${total} · 无需清理`;
  } catch {}
}

export async function runMaintenanceCleanup() {
  if (!state.online) return;
  const btn = $("#maintenanceCleanupBtn");
  if (btn) btn.disabled = true;
  try {
    const res = await api("/api/maintenance/cleanup", {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (res.cleanedCount > 0) {
      toast(`已清理 ${res.cleanedCount} 集过期中间产物，释放 ${fmtSize(res.freedBytes)}`, "ok");
    } else {
      toast(`暂无超期（>${res.retentionDays ?? 7} 天）可清理的中间大文件`, "ok");
    }
    await refreshStorageStats();
  } catch (err) {
    toast(err.message || "清理失败", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function bindM1() {
  $("#maintenanceCleanupBtn")?.addEventListener("click", runMaintenanceCleanup);
  $("#runtimeModeBtn")?.addEventListener("click", toggleRuntimeMode);
  $("#channelSelect")?.addEventListener("change", (event) => {
    state.activeChannelId = event.target.value || "default";
    renderWorkspaceBar();
  });
  $("#episodeApplyChannelBtn")?.addEventListener("click", () => {
    const ch = (state.channels || []).find((c) => c.id === state.activeChannelId);
    applyChannelConfigToForm(ch);
  });
  $("#episodeSelect")?.addEventListener("change", (event) => void selectEpisode(event.target.value));
  $("#episodeCreateBtn")?.addEventListener("click", createEpisodeFromCurrent);
  $("#channelManageBtn")?.addEventListener("click", openChannelModal);
  $("#channelClose")?.addEventListener("click", closeChannelModal);
  $("#channelCancelBtn")?.addEventListener("click", closeChannelModal);
  $("#channelBackdrop")?.addEventListener("click", closeChannelModal);
  $("#channelSaveBtn")?.addEventListener("click", saveChannelFromModal);
  $("#channelDeleteBtn")?.addEventListener("click", deleteChannelFromModal);

  $("#enqueueCurrentBtn")?.addEventListener("click", enqueueCurrentToQueue);
  $("#queueRefreshBtn")?.addEventListener("click", refreshQueue);
  $("#batchEnqueueBtn")?.addEventListener("click", () => {
    $("#batchModal").classList.remove("hidden");
    $("#batchModal").setAttribute("aria-hidden", "false");
  });
  $("#batchClose")?.addEventListener("click", () => $("#batchModal").classList.add("hidden"));
  $("#batchCancelBtn")?.addEventListener("click", () => $("#batchModal").classList.add("hidden"));
  $("#batchBackdrop")?.addEventListener("click", () => $("#batchModal").classList.add("hidden"));
  $("#batchSubmitBtn")?.addEventListener("click", submitBatchEnqueue);

  $("#queueList")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-q-act]");
    if (!btn) return;
    const id = btn.dataset.qId;
    const act = btn.dataset.qAct;
    try {
      if (act === "cancel") {
        const res = await api(`/api/queue/${encodeURIComponent(id)}/cancel`, { method: "POST" });
        state.queue = res.queue || state.queue;
      } else if (act === "retry") {
        const res = await api(`/api/queue/${encodeURIComponent(id)}/retry`, { method: "POST" });
        state.queue = res.queue || state.queue;
      }
      renderQueueCard();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("#episodeArchiveList")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-ep-act]");
    if (!btn) return;
    const id = btn.dataset.epId;
    if (btn.dataset.epAct === "select") {
      await selectEpisode(id);
      switchTab("script");
    } else if (btn.dataset.epAct === "enqueue") {
      try {
        const res = await api("/api/queue/enqueue", { method: "POST", body: JSON.stringify({ episodeId: id }) });
        state.queue = res.queue || state.queue;
        renderQueueCard();
        toast(`剧集 ${id} 已入队（第 ${res.position || 1} 位）`, "ok");
      } catch (err) {
        toast(err.message, "error");
      }
    }
  });

  $("#reviewApproveBtn")?.addEventListener("click", () => submitEpisodeReview("approve"));
  $("#reviewRejectBtn")?.addEventListener("click", () => submitEpisodeReview("reject"));
  $("#safeZoneOverlay")?.addEventListener("change", (event) => {
    state.safeZoneOverlay = event.target.value || "none";
    uiHooks.refreshPreviewCanvas();
  });
  $("#sentenceList")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-tts-preview]");
    if (!btn || !state.online) return;
    const idx = Number(btn.dataset.ttsPreview);
    const { lines } = uiHooks.scriptStats();
    const text = lines[idx];
    if (!text) return;
    const prevLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = "配音中…";
    try {
      const res = await api("/api/tts/preview-sentence", {
        method: "POST",
        body: JSON.stringify({
          text,
          channelId: state.activeChannelId || "default",
          episodeId: state.activeEpisodeId || "",
          provider: state.config.provider,
          force: event.shiftKey,
        }),
      });
      if (state.sentenceAudio) {
        state.sentenceAudio.pause();
      }
      state.sentenceAudio = new Audio(U(res.audioUrl));
      void state.sentenceAudio.play();
      toast(`${res.cached ? "命中句级缓存" : "单句新合成"}（${Number(res.duration || 0).toFixed(2)}s）`, "ok");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = prevLabel;
    }
  });
  $("#resultMasters")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-master-tag]");
    if (!btn) return;
    const tag = btn.dataset.masterTag;
    const url = btn.dataset.masterUrl;
    const ar = btn.dataset.masterAr;
    state.activeMasterTag = tag;
    $("#resultMasters")
      ?.querySelectorAll(".master-pill")
      .forEach((el) => el.classList.toggle("active", el.dataset.masterTag === tag));
    const video = $("#resultVideo");
    if (video && url) {
      video.setAttribute("src", url);
      uiHooks.syncResultVideoFrame(video, { aspectRatio: ar });
      video.load();
      void video.play().catch(() => {});
    }
    const dl = $("#downloadVideo");
    if (dl && url) {
      dl.setAttribute("href", `${url}?download=1`);
      dl.setAttribute("download", `video_${tag}.mp4`);
    }
  });
  $("#publishPreview")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-copy-platform]");
    if (!btn) return;
    const key = btn.dataset.copyPlatform;
    const pub = state.activeEpisode?.contracts?.publish?.platforms;
    const item = pub?.[key];
    if (!item) return;
    const tags = (item.tags || item.hashtags || []).map((t) => `#${String(t).replace(/^#+/, "")}`).join(" ");
    const text =
      key === "xiaohongshu"
        ? `${item.title || ""}\n\n${item.body || ""}\n\n${tags}`.trim()
        : key === "wechat_channels"
          ? `${item.title || ""}\n\n${item.shortDesc || ""}\n\n${tags}`.trim()
          : `${item.title || ""}\n\n${tags}${item.pinnedComment ? `\n\n置顶评论：${item.pinnedComment}` : ""}`.trim();
    try {
      await navigator.clipboard.writeText(text);
      toast("已复制平台发布文案到剪贴板", "ok");
    } catch {
      toast("复制失败，请手动选中复制", "error");
    }
  });
}
