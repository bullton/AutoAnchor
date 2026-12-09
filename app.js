import {
  $,
  $$,
  ASPECT_PRESETS,
  DEFAULT_SCRIPT,
  LOCAL_API,
  RANGE_FMT,
  SCENE_LAYOUT_DEFAULT_STYLE,
  STAGE_NAMES,
  U,
  api,
  clampNumber,
  currentUi,
  fmtDur,
  isAvatarImageSrc,
  isAvatarVideoSrc,
  markDirty,
  materialBaseName,
  normalizeDigitalHuman,
  normalizeLayout,
  registerUiHooks,
  setApiBase,
  setAvatarMode,
  setDirty,
  state,
  styleName,
  switchTab,
  toast,
  uiDigitalHuman,
  uiLayout,
} from "./ui/state.js";
import {
  currentInputMaterial,
  discardTrim,
  handleScriptChanged,
  previewSeriesCopy,
  previewTrim,
  refreshVoiceStudio,
  renderAdvanced,
  renderAiConfig,
  renderInputOverview,
  renderProviders,
  renderScriptStats,
  saveTrim,
  scheduleSeriesPreview,
  scriptStats,
  stepInputMaterial,
  syncVoiceControls,
  updateTrimUI,
  updateVoiceMeta,
  uploadVoice,
} from "./ui/script-voice.js";
import {
  applySceneNetwork,
  blacklistNetworkCandidate,
  clearMaterialDropHighlight,
  currentLayoutStyleFromEditor,
  deleteMaterial,
  fitMaterialPreview,
  materialDragLeave,
  materialDragOver,
  materialDragStart,
  materialDrop,
  openNetworkPicker,
  previewCanvasMetrics,
  previewSceneLayout,
  probeAvatarAspect,
  reassignSceneNetworkImage,
  refreshPreviewCanvas,
  rememberPreviewScene,
  renameMaterial,
  renderLayoutPanel,
  renderLayoutPresets,
  renderMaterials,
  renderSceneLayoutEditor,
  renderStyleGrid,
  restoreSceneNetwork,
  saveLayoutPreset,
  saveSceneLayout,
  schedulePreviewRefresh,
  searchSceneNetwork,
  syncLayoutControls,
  updateMaterialChapter,
  uploadAvatar,
  uploadMaterials,
} from "./ui/preview-layout.js";
import {
  PROMPT_RULE_LIMITS,
  appendPromptRulePreset,
  applyMotion,
  applyPrepState,
  autoMotionAll,
  clearExternalPlan,
  closePromptDrawer,
  closeResetModal,
  confirmStoryboardReset,
  copyPlanPrompt,
  copyPromptText,
  downloadPlanPrompt,
  downloadPromptText,
  ensurePromptRulesSaved,
  importPlanFile,
  loadPromptDebug,
  loadPromptRules,
  openPromptDrawer,
  openResetModal,
  previewMotionFrames,
  promptUi,
  refreshMotionPanel,
  refreshPlanState,
  refreshRenderSummary,
  refreshStoryboardMeta,
  regenerateScene,
  renderDirectorBar,
  renderMotionLab,
  renderPromptDrawer,
  renderPromptRulesCard,
  renderRealSceneStill,
  renderStoryboardStatus,
  requestStoryboardPrep,
  resetMotion,
  savePromptRules,
  storyboardData,
  syncResetModalConfirm,
  toggleMotionLock,
  updateSceneDirectorField,
} from "./ui/motion-plan.js";
import {
  applyJob,
  applyRunConfig,
  buildStageGrid,
  cancelRun,
  connectEvents,
  deleteRun,
  loadHistory,
  openRun,
  renderAll,
  renderLogs,
  renderQaCard,
  renderResultMastersAndCovers,
  renderRunMeta,
  resetRunUI,
  saveAll,
  startRun,
  syncResultVideoFrame,
  updateRunButtons,
} from "./ui/run-queue.js";
import {
  bindM1,
  refreshActiveEpisodeDetail,
  refreshQueue,
  refreshStorageStats,
  renderEpisodeArchive,
  renderM1Panels,
  renderQueueCard,
  renderRuntimeMode,
  renderWorkspaceBar,
  selectEpisode,
} from "./ui/episodes-channels.js";

registerUiHooks({
  appendPromptRulePreset,
  applyJob,
  applyMotion,
  applyPrepState,
  applyRunConfig,
  applySceneNetwork,
  bindM1,
  buildStageGrid,
  clearMaterialDropHighlight,
  closePromptDrawer,
  closeResetModal,
  connectEvents,
  currentInputMaterial,
  currentLayoutStyleFromEditor,
  deleteMaterial,
  deleteRun,
  discardTrim,
  ensurePromptRulesSaved,
  fitMaterialPreview,
  handleScriptChanged,
  importPlanFile,
  init,
  loadHistory,
  loadPromptDebug,
  loadPromptRules,
  openNetworkPicker,
  openRun,
  previewCanvasMetrics,
  previewSceneLayout,
  previewSeriesCopy,
  probeAvatarAspect,
  reassignSceneNetworkImage,
  refreshActiveEpisodeDetail,
  refreshMotionPanel,
  refreshPlanState,
  refreshPreviewCanvas,
  refreshQueue,
  refreshRenderSummary,
  refreshStorageStats,
  refreshStoryboardMeta,
  refreshVoiceStudio,
  rememberPreviewScene,
  renameMaterial,
  renderAdvanced,
  renderAiConfig,
  renderAll,
  renderDirectorBar,
  renderEpisodeArchive,
  renderInputOverview,
  renderLayoutPanel,
  renderLayoutPresets,
  renderLogs,
  renderM1Panels,
  renderMaterials,
  renderMotionLab,
  renderPromptDrawer,
  renderPromptRulesCard,
  renderProviders,
  renderQaCard,
  renderQueueCard,
  renderRealSceneStill,
  renderResultMastersAndCovers,
  renderRunMeta,
  renderRuntimeMode,
  renderSceneLayoutEditor,
  renderScriptStats,
  renderStoryboardStatus,
  renderStyleGrid,
  renderWorkspaceBar,
  requestStoryboardPrep,
  resetRunUI,
  restoreSceneNetwork,
  saveAll,
  savePromptRules,
  saveSceneLayout,
  schedulePreviewRefresh,
  scheduleSeriesPreview,
  scriptStats,
  searchSceneNetwork,
  selectEpisode,
  startRun,
  stepInputMaterial,
  storyboardData,
  syncLayoutControls,
  syncResultVideoFrame,
  syncVoiceControls,
  toggleMotionLock,
  updateMaterialChapter,
  updateRunButtons,
  updateSceneDirectorField,
  updateVoiceMeta,
  uploadAvatar,
  uploadMaterials,
  uploadVoice,
});

function bind() {
  $("#nav").addEventListener("click", (event) => {
    const btn = event.target.closest(".nav-item");
    if (btn) switchTab(btn.dataset.tab);
  });
  $$("[data-tab]").forEach((el) => {
    if (el.classList.contains("nav-item")) return;
    el.addEventListener("click", () => switchTab(el.dataset.tab));
  });

  $("#scriptInput").addEventListener("input", (event) => {
    handleScriptChanged(event.target.value);
  });

  $("#importScript").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const next = String(reader.result || "").trimEnd();
      $("#scriptInput").value = next;
      handleScriptChanged(next, { forceClearSeries: true });
      toast(`已导入 ${file.name}`, "ok");
    };
    reader.readAsText(file, "utf-8");
    event.target.value = "";
  });

  $("#templateBtn").addEventListener("click", () => {
    $("#scriptInput").value = DEFAULT_SCRIPT;
    handleScriptChanged(DEFAULT_SCRIPT, { forceClearSeries: true });
  });

  $("#scriptSaveBtn").addEventListener("click", () => saveAll());

  $("#scriptPregenBtn").addEventListener("click", async () => {
    if (state.runActive) {
      toast("视频正在生成，结束后再预生成", "error");
      return;
    }
    if (!state.script.trim()) {
      toast("先写点文案再预生成", "error");
      return;
    }
    if (state.prep?.state === "running") {
      switchTab("style");
      return;
    }
    const ok = await saveAll(true, false);
    if (!ok) return;
    switchTab("style");
    await requestStoryboardPrep({ force: true, autoMotion: true, reason: "预生成" });
  });

  $("#seriesTitle").addEventListener("input", (event) => {
    state.series = {
      ...(state.series || {}),
      title: event.target.value,
      autoTitle: !event.target.value.trim(),
    };
    state.seriesScriptText = state.script;
    scheduleSeriesPreview();
    markDirty();
  });
  $("#seriesTagline").addEventListener("input", (event) => {
    state.series = {
      ...(state.series || {}),
      tagline: event.target.value,
      autoTagline: !event.target.value.trim(),
    };
    state.seriesScriptText = state.script;
    scheduleSeriesPreview();
    markDirty();
  });

  $("#inputAvatarModeSeg")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-mode]");
    if (!btn) return;
    setAvatarMode(btn.dataset.mode);
  });

  $("#inputAvatarSelect").addEventListener("change", async (event) => {
    const src = event.target.value;
    const layout = uiLayout();
    const dh = uiDigitalHuman();
    if (!src) {
      layout.avatar.src = "";
      if (layout.mode === "video") dh.reference = "";
    } else if (layout.mode === "image") {
      if (!isAvatarImageSrc(src)) {
        toast("头像模式只能选择图片", "error");
        renderLayoutPanel();
        return;
      }
      state.lastAvatarImage = src;
      layout.avatar.src = src;
      await probeAvatarAspect(src);
    } else if (layout.mode === "video") {
      if (!isAvatarVideoSrc(src)) {
        toast("数字人模式只能选择视频", "error");
        renderLayoutPanel();
        return;
      }
      state.lastAvatarVideo = src;
      layout.avatar.src = src;
      dh.reference = src;
      await probeAvatarAspect(src);
    }
    renderLayoutPanel();
    markDirty();
  });

  $("#inputAvatarUpload").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const mode = uiLayout().mode;
    if (file) uploadAvatar(file, mode === "video" ? "video" : "image");
  });

  const inputMaterialUpload = $("#inputMaterialUpload");
  inputMaterialUpload.addEventListener("change", (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length) uploadMaterials(files);
  });

  const materialName = $("#inputMaterialName");
  materialName.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    $("#inputMaterialRename").click();
  });

  $("#inputMaterialRename").addEventListener("click", () => {
    const current = currentInputMaterial();
    if (!current) return;
    const name = materialBaseName(materialName.value.trim()).trim();
    if (!name) {
      toast("请输入素材名称", "error");
      return;
    }
    if (name === materialBaseName(current.item.name)) return;
    void renameMaterial(current.item.id, name);
  });

  $("#inputMaterialPrev").addEventListener("click", () => stepInputMaterial(-1));
  $("#inputMaterialNext").addEventListener("click", () => stepInputMaterial(1));
  $("#inputMaterialDelete").addEventListener("click", () => {
    const current = currentInputMaterial();
    if (current?.item) void deleteMaterial(current.item.id);
  });

  $("#inputVoiceSelect").addEventListener("change", (event) => {
    const name = event.target.value;
    const provider = state.config.provider;
    if (!name || provider === "edge") return;
    const key = provider === "kaggle" || provider === "indextts" ? "promptWav" : "refWav";
    state.config[provider] = { ...(state.config[provider] || {}), [key]: name };
    $("#voiceSelect").value = name;
    updateVoiceMeta(name);
    markDirty();
  });

  $("#saveBtn").addEventListener("click", () => saveAll());
  $("#runBtn").addEventListener("click", () => startRun());
  $("#cancelBtn").addEventListener("click", cancelRun);

  $("#providerGrid").addEventListener("click", (event) => {
    const card = event.target.closest(".provider-card");
    if (!card) return;
    state.config.provider = card.dataset.provider;
    if (state.config.provider === "edge" && state.trim) discardTrim();
    renderProviders();
    renderScriptStats();
    markDirty();
  });

  $("#advancedFields").addEventListener("input", (event) => {
    const el = event.target.closest("[data-k]");
    if (!el) return;
    const config = state.config[state.config.provider];
    const key = el.dataset.k;
    if (el.dataset.t === "check") config[key] = el.checked;
    else if (el.dataset.t === "range") {
      config[key] = Number(el.value);
      const out = el.closest(".range-field")?.querySelector("[data-out]");
      const fmt = RANGE_FMT[key] || ((v) => v.toFixed(2));
      if (out) out.textContent = fmt(Number(el.value));
    } else config[key] = el.value;
    markDirty();
  });

  $("#advancedFields").addEventListener("change", (event) => {
    const el = event.target.closest("[data-k]");
    if (!el) return;
    const config = state.config[state.config.provider];
    if (el.dataset.t === "select") config[el.dataset.k] = el.value;
    if (el.dataset.t === "check") config[el.dataset.k] = el.checked;
    if (el.dataset.k === "singlePass") renderAdvanced();
    markDirty();
  });

  $("#voiceSelect").addEventListener("change", (event) => {
    if (state.trim) discardTrim();
    updateVoiceMeta(event.target.value);
    syncVoiceControls();
    markDirty();
  });

  $("#playVoice").addEventListener("click", () => {
    const name = $("#voiceSelect").value;
    if (!name) return;
    const audio = $("#voiceAudio");
    audio.dataset.mode = "full";
    audio.src = U(`/media/voice/${encodeURIComponent(name)}`);
    audio.currentTime = 0;
    audio.play().catch(() => toast("无法播放该音频", "error"));
  });

  $("#uploadVoice").addEventListener("click", () => {
    if (state.runActive) {
      toast("任务运行中，暂不能替换音色", "error");
      return;
    }
    state.voiceUploadFromInput = false;
    $("#voiceFile").click();
  });

  $("#inputVoiceUploadBtn").addEventListener("click", () => {
    if (state.runActive) {
      toast("任务运行中，暂不能替换音色", "error");
      return;
    }
    state.voiceUploadFromInput = true;
    $("#voiceFile").click();
  });

  $("#voiceFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    const fromInput = state.voiceUploadFromInput;
    state.voiceUploadFromInput = false;
    event.target.value = "";
    if (file) uploadVoice(file, { fromInput });
  });

  $("#trimStart").addEventListener("input", updateTrimUI);
  $("#trimLength").addEventListener("input", updateTrimUI);
  $("#trimPreview").addEventListener("click", previewTrim);
  $("#trimSave").addEventListener("click", saveTrim);
  $("#trimCancel").addEventListener("click", () => discardTrim(false));

  $("#voiceAudio").addEventListener("timeupdate", () => {
    const trim = state.trim;
    const audio = $("#voiceAudio");
    if (!trim || audio.dataset.mode !== "trim") return;
    if (audio.currentTime >= trim.start + trim.length - 0.03) {
      audio.pause();
      audio.dataset.mode = "";
    }
  });

  const gapInput = $("#gapInput");
  gapInput.addEventListener("input", () => {
    currentUi().gap = Number(gapInput.value);
    $("#gapValue").textContent = `${Number(gapInput.value).toFixed(2)}s`;
    renderScriptStats();
    markDirty();
  });

  const leadInput = $("#leadInput");
  leadInput.addEventListener("input", () => {
    currentUi().leadIn = Number(leadInput.value);
    $("#leadValue").textContent = `${Number(leadInput.value).toFixed(2)}s`;
    markDirty();
  });

  $("#tightenInput").addEventListener("change", (event) => {
    currentUi().tighten = event.target.checked;
    markDirty();
  });

  $("#styleGrid").addEventListener("click", async (event) => {
    const delBtn = event.target.closest("[data-delete-style-pack]");
    if (delBtn) {
      event.stopPropagation();
      const id = delBtn.dataset.deleteStylePack;
      if (!window.confirm(`删除自定义风格包「${styleName(id)}」？`)) return;
      try {
        const res = await api(`/api/style-packs/${encodeURIComponent(id)}`, { method: "DELETE" });
        state.stylePacks = res.packs || [];
        if (currentUi().styleId === id) currentUi().styleId = "amber";
        renderStyleGrid();
        markDirty();
        toast("风格包已删除", "ok");
      } catch (err) {
        toast(err.message || "删除风格包失败", "error");
      }
      return;
    }
    if (event.target.closest("#copyStylePromptBtn")) {
      try {
        const tpl = await api("/api/prompts/templates");
        await navigator.clipboard.writeText(tpl.styleExtract || "");
        toast("已复制风格提取 Prompt（发给视觉模型即可生成风格包 JSON）", "ok");
      } catch (err) {
        toast(err.message || "复制失败", "error");
      }
      return;
    }
    const card = event.target.closest("[data-style]");
    if (!card) return;
    currentUi().styleId = card.dataset.style;
    renderStyleGrid();
    markDirty();
  });

  $("#styleGrid").addEventListener("change", async (event) => {
    const input = event.target.closest("#stylePackFile");
    const file = input?.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await api("/api/style-packs/import", {
        method: "POST",
        body: JSON.stringify({ json: text }),
      });
      state.stylePacks = res.packs || [];
      if (res.pack?.id) currentUi().styleId = res.pack.id;
      renderStyleGrid();
      markDirty();
      toast(`已导入风格包：${res.pack?.name || res.pack?.id}`, "ok");
    } catch (err) {
      toast(err.message || "风格包导入失败", "error");
    } finally {
      input.value = "";
    }
  });

  $("#motionSeg").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-motion]");
    if (!btn) return;
    currentUi().motion = btn.dataset.motion;
    renderStyleGrid();
    markDirty();
  });

  $("#aspectRatioSeg")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-aspect]");
    if (!btn || !ASPECT_PRESETS[btn.dataset.aspect]) return;
    currentUi().aspectRatio = btn.dataset.aspect;
    state.stillPreview = null;
    renderStyleGrid();
    markDirty();
  });

  $("#photoOrientationSeg")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-orientation]");
    if (!btn || !["match", "portrait", "landscape", "any"].includes(btn.dataset.orientation)) return;
    currentUi().photoOrientation = btn.dataset.orientation;
    renderStyleGrid();
    markDirty();
  });

  $("#avoidTextPhotos")?.addEventListener("change", (event) => {
    currentUi().avoidTextPhotos = event.target.checked;
    markDirty();
  });

  $("#modeSeg").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-mode]");
    if (!btn) return;
    setAvatarMode(btn.dataset.mode);
  });

  $("#dhEnabled").addEventListener("change", (event) => {
    const dh = uiDigitalHuman();
    const layout = uiLayout();
    dh.enabled = event.target.checked;
    if (dh.enabled) {
      if (layout.mode !== "video") setAvatarMode("video", { silent: true });
      const ref = isAvatarVideoSrc(dh.reference)
        ? dh.reference
        : isAvatarVideoSrc(layout.avatar.src)
          ? layout.avatar.src
          : "";
      if (!ref) toast("请先上传或选择数字人视频", "error");
      else dh.reference = ref;
    }
    renderLayoutPanel();
    markDirty();
  });
  $("#dhVariant").addEventListener("change", (event) => {
    uiDigitalHuman().variant = event.target.value;
    markDirty();
  });
  $("#dhTimeout").addEventListener("change", (event) => {
    uiDigitalHuman().timeoutMin = Math.round(clampNumber(event.target.value, 10, 360, 120));
    markDirty();
  });

  $("#motionAuto").addEventListener("click", autoMotionAll);
  $("#motionRegenerate").addEventListener("click", regenerateScene);
  $("#motionReset").addEventListener("click", resetMotion);
  $("#motionPreview").addEventListener("click", previewMotionFrames);
  $("#motionPlan").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-lock]");
    if (!btn) return;
    toggleMotionLock(Number(btn.dataset.lock) || 0, btn.dataset.locked !== "1");
  });
  $("#motionScope").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-scope]");
    if (!btn) return;
    state.motionScope = btn.dataset.scope;
    renderMotionLab();
    renderMaterials();
  });
  $("#motionScene").addEventListener("change", (event) => {
    state.motionSceneIndex = Math.max(0, Number(event.target.value) || 0);
    state.motionCandidates = [];
    state.motionCandidateMode = null;
    state.motionCandidateScene = null;
    renderMotionLab();
    renderMaterials();
  });
  $("#motionChips").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-preset]");
    if (!btn) return;
    applyMotion(btn.dataset.preset);
  });
  $("#motionCandidates").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-recipe]");
    if (!btn) return;
    applyMotion(btn.dataset.recipe, state.motionCandidateMode === "scene" ? "scene" : state.motionScope);
  });

  $("#promptDebug").addEventListener("click", openPromptDrawer);
  $("#prTabs")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-pr-tab]");
    if (!btn) return;
    state.promptRuleTab = btn.dataset.prTab;
    renderPromptRulesCard();
  });
  $("#prEditor")?.addEventListener("input", (event) => {
    const tab = PROMPT_RULE_LIMITS[state.promptRuleTab] ? state.promptRuleTab : "global";
    const limit = PROMPT_RULE_LIMITS[tab];
    state.promptRules = {
      ...(state.promptRules || {}),
      [tab]: String(event.target.value || "").slice(0, limit),
    };
    state.promptRulesDirty = true;
    renderPromptRulesCard();
  });
  $("#prPresets")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-pr-preset]");
    if (!btn) return;
    appendPromptRulePreset(Number(btn.dataset.prPreset));
  });
  $("#prSaveBtn")?.addEventListener("click", () => savePromptRules(false));
  $("#prClearBtn")?.addEventListener("click", () => {
    const tab = PROMPT_RULE_LIMITS[state.promptRuleTab] ? state.promptRuleTab : "global";
    state.promptRules = { ...(state.promptRules || {}), [tab]: "" };
    state.promptRulesDirty = true;
    renderPromptRulesCard();
  });
  $("#prInspectBtn")?.addEventListener("click", openPromptDrawer);
  $("#pxClose").addEventListener("click", closePromptDrawer);
  $("#pxBackdrop").addEventListener("click", closePromptDrawer);
  $("#pxRefresh").addEventListener("click", async () => {
    await ensurePromptRulesSaved();
    await loadPromptDebug();
  });
  $("#pxTabs").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-px]");
    if (!btn) return;
    promptUi.tab = btn.dataset.px;
    renderPromptDrawer();
  });
  $("#pxScene").addEventListener("change", (event) => {
    promptUi.scene = Math.max(0, Number(event.target.value) || 0);
    loadPromptDebug(promptUi.scene);
  });
  $("#pxCopy").addEventListener("click", copyPromptText);
  $("#pxDownload").addEventListener("click", downloadPromptText);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && promptUi.open) closePromptDrawer();
    if (event.key === "Escape" && !$("#resetModal")?.classList.contains("hidden")) closeResetModal();
  });

  const setAvatarNumber = (key, value, scale = 100) => {
    uiLayout().avatar[key] = clampNumber(value / scale, 0, 1, uiLayout().avatar[key]);
    syncLayoutControls();
    markDirty();
  };

  $("#avatarWidth").addEventListener("input", (event) => setAvatarNumber("width", Number(event.target.value)));
  $("#avatarX").addEventListener("input", (event) => setAvatarNumber("x", Number(event.target.value)));
  $("#avatarY").addEventListener("input", (event) => setAvatarNumber("y", Number(event.target.value)));
  $("#avatarGap").addEventListener("input", (event) => {
    uiLayout().gap = clampNumber(event.target.value, 0, 160, 24);
    syncLayoutControls();
    markDirty();
  });
  $("#avatarShape").addEventListener("change", (event) => {
    uiLayout().avatar.shape = event.target.value;
    syncLayoutControls();
    markDirty();
  });
  $("#avatarMotion").addEventListener("change", (event) => {
    uiLayout().avatar.motion = event.target.value;
    markDirty();
  });
  $("#borderWidth").addEventListener("input", (event) => {
    uiLayout().avatar.borderWidth = Math.round(clampNumber(event.target.value, 0, 32, 4));
    syncLayoutControls();
    markDirty();
  });
  $("#borderColor").addEventListener("input", (event) => {
    uiLayout().avatar.borderColor = event.target.value;
    syncLayoutControls();
    markDirty();
  });
  $("#frameInput").addEventListener("change", (event) => {
    uiLayout().avatar.frame = event.target.checked;
    syncLayoutControls();
    markDirty();
  });
  $("#layoutTabs")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-layout-tab]");
    if (!btn) return;
    const tab = btn.dataset.layoutTab;
    $$("#layoutTabs button").forEach((el) => el.classList.toggle("active", el.dataset.layoutTab === tab));
    $$(".layout-pane").forEach((el) => el.classList.toggle("active", el.dataset.layoutPane === tab));
  });
  $("#mastheadScale")?.addEventListener("input", (event) => {
    uiLayout().masthead.scale = Math.round(clampNumber(event.target.value, 50, 180, 100)) / 100;
    syncLayoutControls();
    markDirty();
  });
  $("#mastheadOffsetX")?.addEventListener("input", (event) => {
    uiLayout().masthead.offsetX = Math.round(clampNumber(event.target.value, -320, 320, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#mastheadOffsetY")?.addEventListener("input", (event) => {
    uiLayout().masthead.offsetY = Math.round(clampNumber(event.target.value, -120, 480, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#titleBarScale")?.addEventListener("input", (event) => {
    uiLayout().titleBar.scale = Math.round(clampNumber(event.target.value, 50, 180, 100)) / 100;
    syncLayoutControls();
    markDirty();
  });
  $("#titleBarOffsetX")?.addEventListener("input", (event) => {
    uiLayout().titleBar.offsetX = Math.round(clampNumber(event.target.value, -320, 320, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#titleBarOffsetY")?.addEventListener("input", (event) => {
    uiLayout().titleBar.offsetY = Math.round(clampNumber(event.target.value, -280, 360, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#resetMasthead")?.addEventListener("click", () => {
    uiLayout().masthead = { scale: 1, offsetX: 0, offsetY: 0 };
    syncLayoutControls();
    markDirty();
  });
  $("#resetTitleBar")?.addEventListener("click", () => {
    uiLayout().titleBar = { scale: 1, offsetX: 0, offsetY: 0 };
    syncLayoutControls();
    markDirty();
  });
  $("#resetBody")?.addEventListener("click", () => {
    uiLayout().body = { scale: 1, offsetX: 0, offsetY: 0, width: 100 };
    syncLayoutControls();
    markDirty();
  });
  $("#resetSubtitle")?.addEventListener("click", () => {
    uiLayout().subtitle = { placement: "auto", align: "center", offsetX: 0, offsetY: 0, fontSize: 54 };
    syncLayoutControls();
    markDirty();
  });
  $(".layout-card")?.addEventListener("dblclick", (event) => {
    const badge = event.target.closest("[data-reset-target]");
    if (!badge) return;
    const id = badge.dataset.resetTarget;
    const L = uiLayout();
    const map = {
      mastheadScale: () => { L.masthead.scale = 1; },
      mastheadOffsetX: () => { L.masthead.offsetX = 0; },
      mastheadOffsetY: () => { L.masthead.offsetY = 0; },
      titleBarScale: () => { L.titleBar.scale = 1; },
      titleBarOffsetX: () => { L.titleBar.offsetX = 0; },
      titleBarOffsetY: () => { L.titleBar.offsetY = 0; },
      bodyScale: () => { L.body.scale = 1; },
      bodyOffsetX: () => { L.body.offsetX = 0; },
      bodyOffsetY: () => { L.body.offsetY = 0; },
      bodyWidth: () => { L.body.width = 100; },
      subtitleFontSize: () => { L.subtitle.fontSize = 54; },
      subtitleOffsetX: () => { L.subtitle.offsetX = 0; },
      subtitleOffsetY: () => { L.subtitle.offsetY = 0; },
      avatarWidth: () => { L.avatar.width = 0.34; },
      avatarGap: () => { L.gap = 24; },
      avatarX: () => { L.avatar.x = 0.5; },
      avatarY: () => { L.avatar.y = 0.76; },
      borderWidth: () => { L.avatar.borderWidth = 4; },
    };
    if (map[id]) {
      map[id]();
      syncLayoutControls();
      markDirty();
    }
  });
  $("#avoidInput").addEventListener("change", (event) => {
    uiLayout().avoid = event.target.checked;
    syncLayoutControls();
    markDirty();
  });
  $("#mastheadMode")?.addEventListener("change", (event) => {
    currentUi().mastheadMode = ["first", "pin-title", "pin-all"].includes(event.target.value)
      ? event.target.value
      : "first";
    syncLayoutControls();
    markDirty();
  });
  $("#bodyScale").addEventListener("input", (event) => {
    uiLayout().body.scale = Math.round(clampNumber(event.target.value, 50, 200, 100)) / 100;
    syncLayoutControls();
    markDirty();
  });
  $("#bodyOffsetY").addEventListener("input", (event) => {
    uiLayout().body.offsetY = Math.round(clampNumber(event.target.value, -960, 960, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#bodyOffsetX").addEventListener("input", (event) => {
    uiLayout().body.offsetX = Math.round(clampNumber(event.target.value, -540, 540, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#bodyWidth").addEventListener("input", (event) => {
    uiLayout().body.width = Math.round(clampNumber(event.target.value, 40, 120, 100));
    syncLayoutControls();
    markDirty();
  });
  $("#subtitlePlacement").addEventListener("change", (event) => {
    uiLayout().subtitle.placement = ["auto", "bottom", "middle", "top"].includes(event.target.value)
      ? event.target.value
      : "auto";
    syncLayoutControls();
    markDirty();
  });
  $("#subtitleAlign").addEventListener("change", (event) => {
    uiLayout().subtitle.align = ["left", "center", "right"].includes(event.target.value)
      ? event.target.value
      : "center";
    syncLayoutControls();
    markDirty();
  });
  $("#subtitleOffsetX").addEventListener("input", (event) => {
    uiLayout().subtitle.offsetX = Math.round(clampNumber(event.target.value, -300, 300, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#subtitleOffsetY").addEventListener("input", (event) => {
    uiLayout().subtitle.offsetY = Math.round(clampNumber(event.target.value, -360, 360, 0));
    syncLayoutControls();
    markDirty();
  });
  $("#subtitleFontSize").addEventListener("input", (event) => {
    uiLayout().subtitle.fontSize = Math.round(clampNumber(event.target.value, 34, 80, 54));
    syncLayoutControls();
    markDirty();
  });

  $("#anchorGrid").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-x]");
    if (!btn) return;
    uiLayout().avatar.x = Number(btn.dataset.x);
    uiLayout().avatar.y = Number(btn.dataset.y);
    syncLayoutControls();
    markDirty();
  });

  $("#avatarSelect").addEventListener("change", async (event) => {
    const src = event.target.value;
    const layout = uiLayout();
    const dh = uiDigitalHuman();
    if (!src) {
      layout.avatar.src = "";
      if (layout.mode === "video") dh.reference = "";
      renderLayoutPanel();
      markDirty();
      return;
    }
    if (layout.mode === "image" && !isAvatarImageSrc(src)) {
      toast("头像模式只能选择图片", "error");
      renderLayoutPanel();
      return;
    }
    if (layout.mode === "video" && !isAvatarVideoSrc(src)) {
      toast("数字人模式只能选择视频", "error");
      renderLayoutPanel();
      return;
    }
    layout.avatar.src = src;
    if (layout.mode === "video") {
      state.lastAvatarVideo = src;
      dh.reference = src;
    } else if (layout.mode === "image") {
      state.lastAvatarImage = src;
    }
    await probeAvatarAspect(src);
    renderLayoutPanel();
    markDirty();
  });

  $("#avatarFile").addEventListener("change", (event) => {
    const mode = uiLayout().mode;
    uploadAvatar(event.target.files?.[0], mode === "video" ? "video" : "image");
  });

  $("#autoPrep").addEventListener("change", (event) => {
    state.autoPrep = event.target.checked;
    try {
      localStorage.setItem("od-auto-prep", state.autoPrep ? "on" : "off");
    } catch {}
    renderStoryboardStatus();
  });

  $("#storyboardRefresh").addEventListener("click", async () => {
    if (state.prep?.state === "running") return;
    const ok = await saveAll(true, false);
    if (!ok) return;
    await requestStoryboardPrep({ force: true, reason: "手动更新" });
  });

  $("#storyboardReset")?.addEventListener("click", openResetModal);
  $("#resetClose")?.addEventListener("click", closeResetModal);
  $("#resetCancel")?.addEventListener("click", closeResetModal);
  $("#resetBackdrop")?.addEventListener("click", closeResetModal);
  $("#resetRegenerate")?.addEventListener("change", syncResetModalConfirm);
  $("#resetConfirm")?.addEventListener("click", confirmStoryboardReset);

  $("#planExport").addEventListener("click", copyPlanPrompt);
  $("#planDownload").addEventListener("click", downloadPlanPrompt);
  $("#planImport").addEventListener("click", () => $("#planFile").click());
  $("#planFile").addEventListener("change", (event) => {
    const file = (event.target.files || [])[0];
    event.target.value = "";
    if (file) importPlanFile(file);
  });
  $("#planClear").addEventListener("click", clearExternalPlan);
  refreshPlanState();

  $("#storyboardRetry").addEventListener("click", async () => {
    const ok = await saveAll(true, false);
    if (!ok) return;
    await requestStoryboardPrep({ force: true, reason: "重试" });
  });

  $("#materialFiles").addEventListener("change", (event) => uploadMaterials(Array.from(event.target.files || [])));

  $("#materialRedetect").addEventListener("click", async () => {
    try {
      const data = await api("/api/materials/redetect", { method: "POST", body: JSON.stringify({}) });
      state.materials = data;
      renderMaterials();
      if (state.autoPrep) await requestStoryboardPrep({ force: true, reason: "重新分章" });
      else await refreshStoryboardMeta();
      toast("已按文件名重新分章", "ok");
    } catch (err) {
      toast(err.message || "重新分章失败", "error");
    }
  });

  $("#materialChapters").addEventListener("change", async (event) => {
    const select = event.target.closest("[data-material-chapter]");
    if (!select) return;
    let chapter = select.value;
    if (chapter === "__new") {
      const input = window.prompt("新章节名称，例如：冷气篇");
      chapter = String(input || "").trim();
      if (!chapter) {
        renderMaterials();
        return;
      }
    }
    await updateMaterialChapter(select.dataset.materialChapter, chapter);
  });

  $("#materialChapters").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-material-delete]");
    if (!btn) return;
    deleteMaterial(btn.dataset.materialDelete);
  });

  const onScenePreviewClick = (event) => {
    const rerollBtn = event.target.closest("[data-network-reassign]");
    if (rerollBtn) {
      void reassignSceneNetworkImage(rerollBtn.dataset.networkReassign);
      return;
    }
    const pickBtn = event.target.closest("[data-network-pick]");
    if (pickBtn) {
      openNetworkPicker(pickBtn.dataset.networkPick);
      return;
    }
    const closePick = event.target.closest("[data-network-close]");
    if (closePick) {
      state.networkPicker = null;
      renderMaterials();
      return;
    }
    const banBtn = event.target.closest("[data-network-blacklist]");
    if (banBtn) {
      event.stopPropagation();
      void blacklistNetworkCandidate(Number(banBtn.dataset.networkBlacklist));
      return;
    }
    const candidateBtn = event.target.closest("[data-network-candidate]");
    if (candidateBtn) {
      const picker = state.networkPicker;
      const candidate = picker?.candidates?.[Number(candidateBtn.dataset.networkCandidate)];
      if (picker && candidate) void applySceneNetwork(picker.sceneId, candidate);
      return;
    }
    const selectBtn = event.target.closest("[data-scene-select]");
    if (selectBtn) {
      const nextId = selectBtn.dataset.sceneSelect;
      const editorOpen = Boolean(state.layoutSceneId);
      state.previewDraft = null;
      state.stillPreview = null;
      state.networkPicker = null;
      rememberPreviewScene(nextId);
      if (editorOpen) {
        const next = (state.motion?.scenes || []).find((scene) => scene.id === nextId);
        const canLayout = Boolean(next && next.photoSource === "material" && next.layout !== "closing");
        state.layoutSceneId = canLayout ? nextId : "";
      }
      renderMaterials();
      return;
    }
    const layoutBtn = event.target.closest("[data-scene-layout]");
    if (layoutBtn) {
      state.layoutSceneId = state.layoutSceneId === layoutBtn.dataset.sceneLayout ? "" : layoutBtn.dataset.sceneLayout;
      state.previewDraft = null;
      if (state.layoutSceneId) rememberPreviewScene(state.layoutSceneId);
      renderMaterials();
      if (state.layoutSceneId) {
        window.setTimeout(() => $("#sceneLayoutEditor")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
      }
      return;
    }
    const stillBtn = event.target.closest("[data-scene-still]");
    if (stillBtn) {
      const target = (state.motion?.scenes || []).find((s) => s.id === stillBtn.dataset.sceneStill);
      if (target) void renderRealSceneStill(target);
      return;
    }
    const btn = event.target.closest("[data-scene-photo]");
    if (!btn) return;
    restoreSceneNetwork(btn.dataset.scenePhoto, btn.dataset.photoSource || "network");
  };
  $("#materialSceneMap").addEventListener("click", (event) => {
    const saveTitleBtn = event.target.closest("[data-director-title-save]");
    if (saveTitleBtn) {
      const box = saveTitleBtn.closest("[data-director-scene]");
      const sceneId = box?.dataset.directorScene;
      const textarea = box?.querySelector("[data-director-title]");
      if (sceneId && textarea) {
        void updateSceneDirectorField(sceneId, "title", textarea.value);
        return;
      }
    }
    onScenePreviewClick(event);
  });
  $("#sceneList").addEventListener("click", onScenePreviewClick);

  $("#materialSceneMap").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    const textarea = event.target.closest("[data-director-title]");
    if (!textarea) return;
    event.preventDefault();
    const box = textarea.closest("[data-director-scene]");
    const sceneId = box?.dataset.directorScene;
    if (sceneId) void updateSceneDirectorField(sceneId, "title", textarea.value);
  });

  $("#materialSceneMap").addEventListener("change", (event) => {
    const select = event.target.closest("[data-director-field]");
    if (!select) return;
    const bar = select.closest("[data-director-scene]");
    const sceneId = bar?.dataset.directorScene;
    if (sceneId) void updateSceneDirectorField(sceneId, select.dataset.directorField, select.value);
  });

  $("#materialSceneMap").addEventListener("submit", (event) => {
    const form = event.target.closest("[data-network-form]");
    if (!form) return;
    event.preventDefault();
    const query = form.querySelector("[data-network-query]")?.value || "";
    const source = form.querySelector("[data-network-source]")?.value || "auto";
    const orientation = form.querySelector("[data-network-orientation]")?.value || currentUi().photoOrientation || "match";
    void searchSceneNetwork(form.dataset.networkForm, query, source, orientation);
  });

  const layoutEditor = $("#sceneLayoutEditor");
  layoutEditor.addEventListener("input", (event) => {
    const input = event.target.closest("[data-layout-field]");
    if (!input) return;
    const out = layoutEditor.querySelector(`[data-layout-output="${input.dataset.layoutField}"]`);
    if (out) out.textContent = `${input.value}${input.dataset.layoutField === "photoScale" ? "%" : ""}`;
    const scene = (state.motion?.scenes || []).find((item) => item.id === state.layoutSceneId);
    if (scene) {
      state.previewDraft = { sceneId: scene.id, style: currentLayoutStyleFromEditor() };
      if (state.previewSceneId !== scene.id) rememberPreviewScene(scene.id);
      refreshPreviewCanvas();
    }
  });
  layoutEditor.addEventListener("change", (event) => {
    const input = event.target.closest("[data-layout-field]");
    if (!input) return;
    const scene = (state.motion?.scenes || []).find((item) => item.id === state.layoutSceneId);
    if (scene) void saveSceneLayout(scene);
  });
  layoutEditor.addEventListener("click", async (event) => {
    const scene = (state.motion?.scenes || []).find((item) => item.id === state.layoutSceneId);
    if (event.target.closest("[data-layout-close]")) {
      state.layoutSceneId = "";
      renderMaterials();
      return;
    }
    const presetBtn = event.target.closest("[data-layout-preset]");
    if (presetBtn && scene) {
      layoutEditor.querySelectorAll("[data-layout-preset]").forEach((btn) => {
        btn.classList.toggle("active", btn === presetBtn);
      });
      const preset = presetBtn.dataset.layoutPreset || "full";
      const nextY = SCENE_LAYOUT_DEFAULT_STYLE[preset]?.contentY ?? 0;
      const yInput = layoutEditor.querySelector('[data-layout-field="contentY"]');
      const yOut = layoutEditor.querySelector('[data-layout-output="contentY"]');
      if (yInput) yInput.value = String(nextY);
      if (yOut) yOut.textContent = String(nextY);
      await saveSceneLayout(scene);
      return;
    }
    const alignBtn = event.target.closest("[data-layout-align]");
    if (alignBtn && scene) {
      layoutEditor.querySelectorAll("[data-layout-align]").forEach((btn) => {
        btn.classList.toggle("active", btn === alignBtn);
      });
      await saveSceneLayout(scene);
      return;
    }
    if (event.target.closest("[data-layout-reset]") && scene) {
      scene.layoutStyle = null;
      renderSceneLayoutEditor();
      await saveSceneLayout(scene);
      return;
    }
    if (event.target.closest("[data-layout-preview]") && scene) {
      await previewSceneLayout(scene);
    }
  });

  $("#materialChapters").addEventListener("dragstart", materialDragStart);
  $("#materialChapters").addEventListener("dragend", () => {
    document.querySelectorAll(".material-item.dragging").forEach((item) => item.classList.remove("dragging"));
    clearMaterialDropHighlight();
  });
  $("#materialChapters").addEventListener("dragover", materialDragOver);
  $("#materialChapters").addEventListener("dragleave", materialDragLeave);
  $("#materialChapters").addEventListener("drop", materialDrop);

  $("#rerenderAnimBtn").addEventListener("click", () => startRun({ animationOnly: true }));
  $("#restartBtn").addEventListener("click", () => startRun({ fromScratch: true }));

  $("#presetSave").addEventListener("click", saveLayoutPreset);
  $("#presetApply").addEventListener("click", () => {
    const id = $("#presetSelect").value;
    const preset = (state.layoutPresets || []).find((item) => item.id === id);
    if (!preset) {
      toast("请先选择预设", "error");
      return;
    }
    state.config.ui.layout = normalizeLayout(preset.config);
    currentUi().presetId = preset.id;
    renderLayoutPanel();
    markDirty();
    toast(`已套用「${preset.name}」`, "ok");
  });
  $("#presetDelete").addEventListener("click", async () => {
    const id = $("#presetSelect").value;
    if (!id) {
      toast("请先选择预设", "error");
      return;
    }
    try {
      const data = await api(`/api/layout-presets/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.layoutPresets = data.presets || [];
      if (currentUi().presetId === id) currentUi().presetId = "";
      renderLayoutPresets();
      markDirty();
      toast("预设已删除", "ok");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  window.addEventListener("resize", fitMaterialPreview);

  const setAi = (patch) => {
    state.config.ai = { ...(state.config.ai || {}), ...patch };
    renderAiConfig();
    markDirty();
  };
  $("#aiEnabled").addEventListener("change", (event) => setAi({ enabled: event.target.checked }));
  $("#aiBaseUrl").addEventListener("input", (event) => setAi({ baseUrl: event.target.value.trim() }));
  $("#aiModel").addEventListener("input", (event) => setAi({ model: event.target.value.trim() }));
  $("#aiApiKey").addEventListener("input", (event) => setAi({ apiKey: event.target.value.trim() }));
  $("#aiKeyEnv").addEventListener("input", (event) => setAi({ keyEnv: event.target.value.trim() }));
  $("#aiTemperature").addEventListener("input", (event) => setAi({ temperature: Number(event.target.value) }));

  $("#refreshHistory").addEventListener("click", loadHistory);

  $("#historyList").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-act]");
    const card = event.target.closest(".history-card");
    if (!card) return;
    const id = card.dataset.id;
    if (!btn) {
      if (card.querySelector(".history-actions").dataset.act === "play") openRun(id);
      return;
    }
    const act = btn.dataset.act;
    if (act === "play") openRun(id);
    else if (act === "apply") applyRunConfig(id);
    else if (act === "del") deleteRun(id);
    else if (act === "reveal") {
      api(`/api/runs/${id}/reveal`, { method: "POST" }).catch((err) => toast(err.message, "error"));
    }
  });

  $("#openFolder").addEventListener("click", () => {
    const id = state.job?.id || state.activeEpisode?.episode?.id;
    if (!id) return;
    api(`/api/runs/${id}/reveal`, { method: "POST" }).catch((err) => toast(err.message, "error"));
  });

  $("#resultVideo")?.addEventListener("loadedmetadata", (event) => {
    syncResultVideoFrame(event.currentTarget, state.job || state.activeEpisode?.episode);
  });

  $("#qaCard")?.addEventListener("click", async (event) => {
    const repairBtn = event.target.closest("#qaAutoRepairBtn");
    if (repairBtn && state.activeEpisodeId) {
      repairBtn.disabled = true;
      repairBtn.textContent = "自愈入队中…";
      try {
        const res = await api(`/api/episodes/${encodeURIComponent(state.activeEpisodeId)}/qa/apply-action`, {
          method: "POST",
          body: JSON.stringify({ fromReport: true, enqueue: true }),
        });
        toast(`已应用 ${res.appliedCount || 0} 条修复并重新入队`, "ok");
        await refreshQueue();
        await refreshActiveEpisodeDetail(state.activeEpisodeId);
      } catch (err) {
        toast(err.message || "自愈执行失败", "error");
      } finally {
        repairBtn.disabled = false;
        repairBtn.textContent = "一键自愈重跑";
      }
      return;
    }
    const btn = event.target.closest("#rerunQaBtn");
    if (!btn || !state.job?.id) return;
    btn.disabled = true;
    btn.textContent = "质检中…";
    try {
      const report = await api(`/api/runs/${state.job.id}/qa`, { method: "POST" });
      state.job.qa = report;
      renderQaCard(state.job);
      toast(`质检完成：${report.summary || report.status}`, "ok");
    } catch (err) {
      toast(err.message || "质检失败", "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("#logFilter").addEventListener("change", (event) => {
    state.logFilter = event.target.value;
    renderLogs();
  });

  $("#logSearch").addEventListener("input", (event) => {
    state.logSearch = event.target.value.trim().toLowerCase();
    renderLogs();
  });

  $("#clearLog").addEventListener("click", () => {
    if (state.logSource === "raw") {
      $("#logView").innerHTML = `<span class="log-empty">已清屏。</span>`;
      return;
    }
    state.logs = [];
    renderLogs();
  });

  $("#autoScroll").addEventListener("change", () => {
    const view = $("#logView");
    if ($("#autoScroll").checked) view.scrollTop = view.scrollHeight;
  });

  bindM1();
}


async function init() {
  buildStageGrid();
  bind();
  resetRunUI();
  setDirty(false);

  try {
    let data;
    try {
      data = await api("/api/bootstrap");
    } catch (err) {
      setApiBase(LOCAL_API);
      data = await api("/api/bootstrap");
    }
    state.online = true;
    state.runtime = data.runtime || state.runtime;
    state.channels = data.channels || [];
    state.activeChannelId = data.runtime?.defaultChannel || state.channels[0]?.id || "default";
    state.episodes = data.episodes || [];
    state.queue = data.queue || state.queue;
    state.env = data.env || [];
    state.voices = data.voices || [];
    state.avatars = data.avatars || [];
    state.materials = data.materials || state.materials;
    state.prep = data.prep || state.prep;
    state.runPlan = data.runPlan || null;
    state.layoutPresets = data.layoutPresets || [];
    state.stylePacks = data.stylePacks || [];
    state.safeZones = data.safeZones || [];
    state.motion = data.motion || state.motion;
    if (data.promptRules) {
      state.promptRules = {
        global: String(data.promptRules.global || ""),
        storyboard: String(data.promptRules.storyboard || ""),
        motion: String(data.promptRules.motion || ""),
        updatedAt: Number(data.promptRules.updatedAt) || 0,
      };
      state.promptRulesDirty = false;
    } else {
      void loadPromptRules();
    }
    state.render = data.render || null;
    state.script = data.script || DEFAULT_SCRIPT;
    const initSeries = data.series || {};
    state.series = {
      title: initSeries.title || "",
      tagline: initSeries.tagline || "",
      autoTitle: initSeries.autoTitle !== undefined ? Boolean(initSeries.autoTitle) : !String(initSeries.title || "").trim(),
      autoTagline: initSeries.autoTagline !== undefined ? Boolean(initSeries.autoTagline) : !String(initSeries.tagline || "").trim(),
    };
    state.savedScript = state.script;
    state.seriesScriptText = state.script;
    $("#autoPrep").checked = state.autoPrep;
    if (data.config) {
      const { ui, ...tts } = data.config;
      state.config = {
        ...state.config,
        ...tts,
        kaggle: { ...state.config.kaggle, ...(tts.kaggle || {}) },
        cosyvoice: { ...state.config.cosyvoice, ...(tts.cosyvoice || {}) },
        voicestudio: { ...state.config.voicestudio, ...(tts.voicestudio || {}) },
        local3: { ...state.config.local3, ...(tts.local3 || {}) },
        indextts: { ...state.config.indextts, ...(tts.indextts || {}) },
        edge: { ...state.config.edge, ...(tts.edge || {}) },
        ui: {
          ...state.config.ui,
          ...(ui || {}),
          layout: normalizeLayout(ui?.layout ?? state.config.ui.layout),
          digitalHuman: normalizeDigitalHuman(ui?.digitalHuman ?? state.config.ui.digitalHuman),
        },
      };
    }
    {
      const initLayout = uiLayout();
      const initDh = uiDigitalHuman();
      if (isAvatarImageSrc(initLayout.avatar.src)) state.lastAvatarImage = initLayout.avatar.src;
      if (isAvatarVideoSrc(initLayout.avatar.src)) state.lastAvatarVideo = initLayout.avatar.src;
      if (isAvatarVideoSrc(initDh.reference)) state.lastAvatarVideo = initDh.reference;
      if (initLayout.mode === "image" || initLayout.mode === "video") {
        setAvatarMode(initLayout.mode, { silent: true });
      } else if (initDh.enabled) {
        initDh.enabled = false;
      }
    }
    $("#offlineBanner").classList.add("hidden");
    renderAll();
    renderPromptRulesCard();
    refreshVoiceStudio();
    void refreshStorageStats();
    setDirty(false);
    const startupTab = new URLSearchParams(location.search).get("tab");
    if (startupTab && $(`#panel-${startupTab}`)) switchTab(startupTab);

    const latest = data.active || data.latest;
    state.runActive = Boolean(data.active?.running);
    if (latest) {
      applyJob(latest);
      if (latest.status === "done" && latest.finalVideo) $("#resultTag").textContent = fmtDur(latest.duration);
      if (latest.logs?.length) {
        state.logs = latest.logs.map((entry) => ({ ...entry, stageName: STAGE_NAMES[entry.stage] || "系统" }));
        state.logsRunId = latest.id;
        state.logSource = "entries";
        renderLogs();
      }
    } else {
      resetRunUI();
    }
    updateRunButtons();
    if (data.active?.running && data.active?.episodeId) {
      void selectEpisode(data.active.episodeId);
    }
    if (!new URLSearchParams(location.search).has("noevents")) connectEvents();
  } catch (err) {
    state.online = false;
    $("#offlineBanner").classList.remove("hidden");
    renderAll();
    resetRunUI();
    updateRunButtons();
    console.warn(err);
  }
}

init();
