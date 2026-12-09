import {
  $,
  $$,
  FOCAL_LABELS,
  PACE_LABELS,
  ROLE_LABELS,
  ROLE_VARIANTS,
  TRANSITION_LABELS,
  U,
  api,
  esc,
  normalizeScriptCmp,
  renderReuseControls,
  state,
  toast,
  uiHooks,
} from "./state.js";

export function motionConfig() {
  return state.motion?.config || { recipes: {}, assignments: {} };
}

export function motionScenes() {
  return state.motion?.scenes || [];
}

export function activeMotionScene() {
  const scenes = motionScenes();
  if (!scenes.length) return 0;
  return Math.min(scenes.length - 1, Math.max(0, Number(state.motionSceneIndex) || 0));
}

export function currentMotionRecipe() {
  const cfg = motionConfig();
  const id =
    state.motionScope === "all"
      ? cfg.assignments?.default
      : cfg.assignments?.[String(activeMotionScene())] ?? cfg.assignments?.default;
  if (!id || id === "none") return null;
  return cfg.recipes?.[id] || null;
}

export const MOTION_LABELS = {
  rise: "上浮",
  wipe: "擦除",
  zoom: "推近",
  blur: "模糊",
  slide: "横移",
  fade: "淡入",
  none: "无",
  kenburns: "缓推",
  pan: "平移",
  parallax: "视差",
  mask: "遮罩",
  typewriter: "打字机",
  pop: "弹入",
  stagger: "错峰",
  cascade: "瀑布",
  sweep: "光扫",
  bar: "进度线",
  pulse: "脉冲",
  calm: "舒缓",
  normal: "标准",
  fast: "快",
};

export const MOTION_DIFF_LABELS = { enter: "换入场", photo: "换图片", title: "换标题", accent: "换强调" };

export function renderMotionLab() {
  const host = $("#motionCandidates");
  if (!host) return;
  const scenes = motionScenes();
  const story = state.motion?.storyboard || {};
  const blocked = Boolean(story.stale);
  const planStale = Boolean(state.motion?.planStale);
  const frozen = blocked || planStale;
  const staleEl = $("#motionStale");
  if (staleEl) {
    let message = "";
    if (blocked) {
      const oldFirst = scenes[0]
        ? `${scenes[0].kicker || ""} ${scenes[0].barTitle || scenes[0].title || ""}`.trim()
        : "";
      message = story.empty
        ? "还没有分镜。先运行一次生成流程，再回来编排动效。"
        : `编辑区文案已经更新，但当前分镜还是旧的${
            oldFirst ? `（旧分镜第一幕：${oldFirst}）` : ""
          }。请先重新生成分镜，动效才会和当前文案对齐。`;
    } else if (planStale) {
      message = "分镜已经更新，当前动效方案基于旧文案。建议点「AI 自动编排全片」重新生成。";
    }
    staleEl.textContent = message;
    staleEl.classList.toggle("hidden", !message);
  }
  const sceneSel = $("#motionScene");
  sceneSel.innerHTML = scenes.length
    ? scenes
        .map(
          (scene) =>
            `<option value="${scene.index}">${esc(scene.kicker || String(scene.index + 1))} · ${esc(
              scene.barTitle || scene.title || scene.layout,
            )}${scene.motion ? ` · ${esc(scene.motion.name)}` : ""}${scene.locked ? " · 已锁" : ""}</option>`,
        )
        .join("")
    : `<option value="0">暂无分镜，先运行一次生成</option>`;
  sceneSel.value = String(activeMotionScene());
  sceneSel.disabled = scenes.length === 0;

  const regen = $("#motionRegenerate");
  if (regen) {
    const scene = scenes[activeMotionScene()];
    const locked = Boolean(scene?.locked);
    regen.disabled = !scenes.length || locked || frozen || state.motionBusy;
    regen.textContent = blocked ? "先更新分镜" : locked ? "本幕已锁定" : planStale ? "先重新编排" : "AI 重排本幕";
    regen.title = blocked
      ? "文案与分镜不一致，先重新生成分镜"
      : planStale
        ? "分镜已更新，先重新自动编排"
        : locked
          ? "先在逐幕清单里解锁本幕"
          : "只替换当前幕，其他幕保持不变";
  }
  const autoBtn = $("#motionAuto");
  if (autoBtn) autoBtn.disabled = blocked || state.motionBusy;
  const previewBtn = $("#motionPreview");
  if (previewBtn) previewBtn.disabled = !scenes.length || frozen || state.motionBusy;

  const auto = motionConfig().auto;
  const themeEl = $("#motionTheme");
  if (themeEl) {
    themeEl.textContent = auto?.theme
      ? `主题 · ${auto.theme}${auto.fallback ? " · 本地兜底" : ""}`
      : "AI 会先判断主题，再逐幕分配动效";
    themeEl.classList.toggle("on", Boolean(auto?.theme));
  }

  $$("#motionScope button").forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.scope === state.motionScope),
  );

  const presets = state.motion?.presets || [];
  $("#motionChips").innerHTML = presets
    .map(
      (preset) =>
        `<button type="button" data-preset="${esc(preset.id)}" title="直接套用「${esc(
          preset.name,
        )}」"${blocked ? " disabled" : ""}>${esc(preset.name)}</button>`,
    )
    .join("");

  const recipe = currentMotionRecipe();
  const target =
    state.motionScope === "all" ? "全部幕" : `第 ${activeMotionScene() + 1} 幕`;
  $("#motionLabState").textContent = blocked
    ? "分镜待更新"
    : planStale
      ? "方案基于旧文案"
      : recipe
        ? `已应用 · ${recipe.name}`
        : auto?.theme
          ? `已编排 · ${auto.theme}`
          : "手动描述或选择预设";
  $("#motionCurrent").innerHTML = recipe
    ? `${esc(target)} · <b>${esc(recipe.name)}</b><br />进入 ${esc(
        MOTION_LABELS[recipe.enter] || recipe.enter,
      )} · 图片 ${esc(MOTION_LABELS[recipe.photo] || recipe.photo)} · 标题 ${esc(
        MOTION_LABELS[recipe.title] || recipe.title,
      )} · 强调 ${esc(MOTION_LABELS[recipe.accent] || recipe.accent)}`
    : `${esc(target)} · 当前未应用动效`;

  const candidates = state.motionCandidates || [];
  const cfg = motionConfig();
  const sceneBaseId = cfg.assignments?.[String(activeMotionScene())];
  const sceneBase = sceneBaseId ? cfg.recipes?.[sceneBaseId] : null;
  const note =
    candidates.length && state.motionCandidateMode === "scene" && state.motionCandidateScene !== null
      ? `<div class="motion-cand-note">本幕候选 · 应用只替换第 ${
          Number(state.motionCandidateScene) + 1
        } 幕，其他幕保持不变</div>`
      : "";
  host.innerHTML = note + (candidates.length
    ? candidates
        .map((item) => {
          const applied = recipe && recipe.id === item.id;
          const diffKeys = sceneBase
            ? ["enter", "photo", "title", "accent"].filter((key) => sceneBase[key] !== item[key])
            : [];
          const diffText =
            state.motionCandidateMode === "scene" && sceneBase
              ? diffKeys.length
                ? `较当前：${diffKeys.map((key) => MOTION_DIFF_LABELS[key]).join("、")}`
                : "与当前相近"
              : "";
          return `<button type="button" class="motion-cand${applied ? " applied" : ""}" data-recipe="${esc(
            item.id,
          )}"${frozen ? " disabled" : ""}>
            <b>${esc(item.name)}</b>
            <span class="motion-tags">
              <span>${esc(MOTION_LABELS[item.enter] || item.enter)}</span>
              <span>${esc(MOTION_LABELS[item.photo] || item.photo)}</span>
              <span>${esc(MOTION_LABELS[item.title] || item.title)}</span>
              <span>${esc(MOTION_LABELS[item.accent] || item.accent)}</span>
            </span>
            <small>力度 ${Number(item.intensity).toFixed(2)} · ${esc(
              MOTION_LABELS[item.pace] || item.pace,
            )}${item.source === "preset" ? " · 本地兜底" : ""}</small>
            ${diffText ? `<small class="motion-diff">${esc(diffText)}</small>` : ""}
          </button>`;
        })
        .join("")
    : `<div class="muted small">还没有候选。点「AI 重排本幕」只替换当前幕，或直接点上方预设。</div>`);

  renderMotionPlan();
}

export function renderMotionPlan() {
  const host = $("#motionPlan");
  if (!host) return;
  const cfg = motionConfig();
  const auto = cfg.auto;
  const scenes = motionScenes();
  const frozen = Boolean(state.motion?.storyboard?.stale || state.motion?.planStale);
  if (!auto || !scenes.length) {
    host.innerHTML = "";
    host.classList.add("hidden");
    return;
  }
  const rows = scenes
    .map((scene) => {
      const recipe = scene.motion ? cfg.recipes?.[scene.motion.id] : null;
      const tags = recipe
        ? [MOTION_LABELS[recipe.enter], MOTION_LABELS[recipe.photo], MOTION_LABELS[recipe.accent]]
            .filter(Boolean)
            .join(" · ")
        : "未编排";
      return `<div class="motion-plan-row${scene.locked ? " locked" : ""}">
        <span class="motion-plan-kicker">${esc(scene.kicker || String(scene.index + 1))}</span>
        <span class="motion-plan-name">${esc(recipe ? recipe.name : "—")}</span>
        <span class="motion-plan-tags">${esc(tags)}</span>
        <button type="button" class="motion-lock" data-lock="${scene.index}" data-locked="${
          scene.locked ? 1 : 0
        }"${frozen ? " disabled" : ""}>${scene.locked ? "已锁定" : "锁定"}</button>
      </div>`;
    })
    .join("");
  host.innerHTML = `<div class="motion-plan-head"><b>${esc(auto.theme || "AI 编排")}</b><span>${esc(
    auto.summary || "已按文案逐幕分配动效。",
  )}${auto.fallback ? " · 本地规则兜底" : ""}</span></div><div class="motion-plan-list">${rows}</div>`;
  host.classList.remove("hidden");
}

export async function regenerateScene() {
  if (state.motionBusy) return;
  const scenes = motionScenes();
  const index = activeMotionScene();
  const scene = scenes[index];
  if (!scene) {
    toast("还没有分镜，先运行一次生成流程", "error");
    return;
  }
  if (scene.locked) {
    toast("本幕已锁定，先在逐幕清单里解锁", "error");
    return;
  }
  state.motionBusy = true;
  const btn = $("#motionRegenerate");
  btn.disabled = true;
  btn.textContent = "重排中…";
  $("#motionHint").textContent = `正在为第 ${index + 1} 幕生成候选，其他幕不会被改动…`;
  try {
    await ensurePromptRulesSaved();
    const prompt = $("#motionPrompt").value.trim();
    const data = await api("/api/motion/scene", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: index, prompt }),
    });
    state.motionCandidates = data.recipes || [];
    state.motionCandidateMode = "scene";
    state.motionCandidateScene = index;
    state.motionScope = "scene";
    state.motion = { ...state.motion, ...data };
    $("#motionHint").textContent = data.fallback
      ? `AI 不可用，已为第 ${index + 1} 幕生成 ${state.motionCandidates.length} 个本地候选。`
      : `已为第 ${index + 1} 幕生成 ${state.motionCandidates.length} 个候选，点一张只替换这一幕。`;
    renderMotionLab();
    uiHooks.renderMaterials();
  } catch (err) {
    $("#motionHint").textContent = err?.message || "重排失败，可改用预设或稍后再试。";
    toast(err.message || "重排失败", "error");
  } finally {
    state.motionBusy = false;
    renderMotionLab();
  }
}

export async function applyMotion(id, scope = state.motionScope) {
  try {
    const data = await api("/api/motion/apply", {
      method: "POST",
      body: JSON.stringify({ id, scope, sceneIndex: activeMotionScene() }),
    });
    state.motion = { ...state.motion, ...data };
    state.motionCandidates = [];
    state.motionCandidateMode = null;
    state.motionCandidateScene = null;
    $("#motionHint").textContent =
      scope === "scene"
        ? `已替换第 ${activeMotionScene() + 1} 幕，其他幕保持不变。`
        : "动效已应用到全部幕，生成成片时生效。";
    renderMotionLab();
    uiHooks.renderMaterials();
    toast(scope === "scene" ? "只替换了当前幕，其他幕保持不变" : "动效已应用，生成成片时生效");
  } catch (err) {
    if (err?.message) $("#motionHint").textContent = err.message;
    toast(err.message || "应用失败", "error");
  }
}

export async function resetMotion() {
  try {
    const data = await api("/api/motion/reset", {
      method: "POST",
      body: JSON.stringify({ scope: state.motionScope, sceneIndex: activeMotionScene() }),
    });
    state.motion = { ...state.motion, ...data };
    state.motionCandidates = [];
    state.motionCandidateMode = null;
    state.motionCandidateScene = null;
    renderMotionLab();
    uiHooks.renderMaterials();
    toast("已撤销动效");
  } catch (err) {
    toast(err.message || "撤销失败", "error");
  }
}

export async function autoMotionAll() {
  if (state.motionBusy) return;
  state.motionBusy = true;
  const btn = $("#motionAuto");
  btn.disabled = true;
  btn.textContent = "AI 编排中…";
  $("#motionHint").textContent = "AI 正在读文案、判断主题并逐幕分配动效…";
  try {
    await ensurePromptRulesSaved();
    const prompt = $("#motionPrompt").value.trim();
    const data = await api("/api/motion/auto", {
      method: "POST",
      body: JSON.stringify({ prompt }),
    });
    state.motion = { ...state.motion, ...data };
    state.motionCandidates = [];
    state.motionCandidateMode = null;
    state.motionCandidateScene = null;
    state.motionScope = "scene";
    $("#motionHint").textContent = data.fallback
      ? `AI 不可用，已按「${data.theme}」用本地规则逐幕编排。`
      : `已按「${data.theme}」编排全片，可逐幕预览或锁定。`;
    renderMotionLab();
    uiHooks.renderMaterials();
    toast("全片动效已编排，生成成片时生效");
  } catch (err) {
    $("#motionHint").textContent = err?.message || "自动编排失败，可改用单幕方案或预设。";
    toast(err.message || "自动编排失败", "error");
  } finally {
    state.motionBusy = false;
    btn.textContent = "AI 自动编排全片";
    renderMotionLab();
  }
}

export async function toggleMotionLock(index, locked) {
  try {
    const data = await api("/api/motion/lock", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: index, locked }),
    });
    state.motion = { ...state.motion, ...data };
    renderMotionLab();
    toast(locked ? "已锁定，重新编排时保留这一幕" : "已解锁");
  } catch (err) {
    toast(err.message || "操作失败", "error");
  }
}

export async function previewMotionFrames() {
  const btn = $("#motionPreview");
  if (state.motionBusy) return;
  state.motionBusy = true;
  btn.disabled = true;
  btn.textContent = "渲染 3 帧…";
  $("#motionFrames").classList.add("hidden");
  try {
    const data = await api("/api/motion/preview", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: activeMotionScene() }),
    });
    const stamp = Date.now();
    const labels = ["入场", "中段", "收尾"];
    $("#motionFrames").innerHTML = (data.urls || [])
      .map(
        (url, i) =>
          `<figure><img src="${url}?t=${stamp}" alt="预览帧" /><figcaption>${labels[i] || i + 1} · 第 ${
            activeMotionScene() + 1
          } 幕</figcaption></figure>`,
      )
      .join("");
    $("#motionFrames").classList.remove("hidden");
  } catch (err) {
    toast(err.message || "预览渲染失败", "error");
  } finally {
    state.motionBusy = false;
    btn.disabled = Boolean(state.motion?.storyboard?.stale || state.motion?.planStale);
    btn.textContent = "渲染真实预览（3 帧）";
  }
}


export async function refreshRenderSummary() {
  try {
    const data = await api("/api/bootstrap");
    if (data.render) {
      state.render = data.render;
      uiHooks.renderScriptStats();
      uiHooks.renderAiConfig();
    }
  } catch {
    /* 离线时忽略 */
  }
}

export async function refreshMotionPanel() {
  try {
    const epQuery = state.activeEpisodeId ? `?episode=${encodeURIComponent(state.activeEpisodeId)}` : "";
    const motion = await api(`/api/motion${epQuery}`);
    if (!motion) return;
    state.motion = motion;
    const max = Math.max(0, (motion.scenes?.length || 1) - 1);
    state.motionSceneIndex = Math.min(max, Number(state.motionSceneIndex) || 0);
    renderMotionLab();
    renderStoryboardStatus();
    uiHooks.renderMaterials();
  } catch {
    /* 离线时忽略 */
  }
}

export const PROMPT_RULE_LIMITS = { global: 2400, storyboard: 1600, motion: 1600 };
export const PROMPT_RULE_HINTS = {
  global: "追加到所有内置 AI 与外部导演请求末尾",
  storyboard: "仅作用于 AI 分镜切幕、版式与外部导演 Prompt",
  motion: "仅作用于 AI 全片动效与单幕重排",
};
export const PROMPT_RULE_PRESETS = [
  {
    label: "竖屏纵向优先",
    text: "严格适配 9:16 竖屏：优先使用纵向排列版式，避免多条要点横排挤压；时间轴/步骤保持上下推进。",
  },
  {
    label: "字数精简防溢出",
    text: "title 控制在 14 字以内；bullets 控制在 2-3 条、每条 6-15 个字，不写整段长句，避免换行过多。",
  },
  {
    label: "人物配图优先华人",
    text: "涉及人物或团队的泛指场景，配图检索词优先中国人/华人；若文案点名具体名人或公司则直接用真实姓名。",
  },
  {
    label: "风格克制不夸张",
    text: "语气专业克制，不使用感叹号和夸张标题党词汇，重点突出现实依据与关键信息。",
  },
  {
    label: "数据幕聚焦核心数字",
    text: "遇到数据或对比时优先拆成单核心数字或上下对照（compare-stack），不要在一个页面堆砌过多文字。",
  },
];

export function renderPromptRulesCard() {
  const editor = $("#prEditor");
  if (!editor) return;
  const tab = PROMPT_RULE_LIMITS[state.promptRuleTab] ? state.promptRuleTab : "global";
  state.promptRuleTab = tab;
  const rules = state.promptRules || { global: "", storyboard: "", motion: "" };
  const val = String(rules[tab] || "");
  const limit = PROMPT_RULE_LIMITS[tab];
  if (editor.value !== val) editor.value = val;

  $$("#prTabs button[data-pr-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.prTab === tab);
  });

  const gLen = String(rules.global || "").trim().length;
  const sLen = String(rules.storyboard || "").trim().length;
  const mLen = String(rules.motion || "").trim().length;
  const totalLen = gLen + sLen + mLen;
  if ($("#prBadgeGlobal")) $("#prBadgeGlobal").textContent = String(gLen);
  if ($("#prBadgeStoryboard")) $("#prBadgeStoryboard").textContent = String(sLen);
  if ($("#prBadgeMotion")) $("#prBadgeMotion").textContent = String(mLen);
  if ($("#prSummaryTag")) {
    $("#prSummaryTag").textContent = totalLen ? `已设 ${totalLen} 字` : "未设置";
  }
  if ($("#prHint")) $("#prHint").textContent = PROMPT_RULE_HINTS[tab] || "";
  if ($("#prCount")) $("#prCount").textContent = `${val.length} / ${limit} 字`;
  const saveEl = $("#prSaveState");
  if (saveEl) {
    saveEl.textContent = state.promptRulesDirty ? "未保存" : "已保存";
    saveEl.classList.toggle("dirty", Boolean(state.promptRulesDirty));
  }

  const presetsEl = $("#prPresets");
  if (presetsEl && !presetsEl.children.length) {
    presetsEl.innerHTML = PROMPT_RULE_PRESETS.map(
      (item, idx) => `<button type="button" class="pr-chip" data-pr-preset="${idx}">+ ${esc(item.label)}</button>`,
    ).join("");
  }
}

export async function loadPromptRules() {
  if (!state.online) return;
  try {
    const data = await api("/api/prompts/rules");
    state.promptRules = {
      global: String(data?.global || ""),
      storyboard: String(data?.storyboard || ""),
      motion: String(data?.motion || ""),
      updatedAt: Number(data?.updatedAt) || 0,
    };
    state.promptRulesDirty = false;
    renderPromptRulesCard();
  } catch {
    /* 离线或接口暂不可用时忽略 */
  }
}

export async function savePromptRules(quiet = false) {
  if (!state.online) {
    if (!quiet) toast("服务未连接，无法保存规则", "error");
    return false;
  }
  const rules = state.promptRules || {};
  const payload = {
    global: String(rules.global || "").slice(0, PROMPT_RULE_LIMITS.global),
    storyboard: String(rules.storyboard || "").slice(0, PROMPT_RULE_LIMITS.storyboard),
    motion: String(rules.motion || "").slice(0, PROMPT_RULE_LIMITS.motion),
  };
  const btn = $("#prSaveBtn");
  if (btn) btn.disabled = true;
  try {
    const saved = await api("/api/prompts/rules", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    state.promptRules = {
      global: String(saved?.global || ""),
      storyboard: String(saved?.storyboard || ""),
      motion: String(saved?.motion || ""),
      updatedAt: Number(saved?.updatedAt) || Date.now(),
    };
    state.promptRulesDirty = false;
    renderPromptRulesCard();
    if (!quiet) toast("自定义 Prompt 规则已保存并生效", "ok");
    if (promptUi.open) void loadPromptDebug(promptUi.scene);
    return true;
  } catch (err) {
    if (!quiet) toast(err.message || "保存规则失败", "error");
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}

export async function ensurePromptRulesSaved() {
  if (!state.online || !state.promptRulesDirty) return true;
  return savePromptRules(true);
}

export function appendPromptRulePreset(index) {
  const preset = PROMPT_RULE_PRESETS[index];
  if (!preset) return;
  const tab = PROMPT_RULE_LIMITS[state.promptRuleTab] ? state.promptRuleTab : "global";
  const current = String(state.promptRules?.[tab] || "").trim();
  if (current.includes(preset.text)) {
    toast("该规则已包含在当前条目中", "ok");
    return;
  }
  const limit = PROMPT_RULE_LIMITS[tab];
  const next = (current ? `${current}\n${preset.text}` : preset.text).slice(0, limit);
  state.promptRules = { ...(state.promptRules || {}), [tab]: next };
  state.promptRulesDirty = true;
  renderPromptRulesCard();
}

export const promptUi = { open: false, tab: "storyboard", scene: 0, bundle: null, loading: false };

export function promptTabData() {
  const bundle = promptUi.bundle;
  if (!bundle) return null;
  return bundle[promptUi.tab] || null;
}

export function promptText() {
  const data = promptTabData();
  if (!data) return "";
  if (promptUi.tab === "director") return data.system || "";
  return `=== 系统规则 ===\n${data.system || ""}\n\n=== 请求内容 ===\n${data.user || ""}`;
}

export function renderPromptDrawer() {
  const drawer = $("#promptDrawer");
  if (!drawer || drawer.classList.contains("hidden")) return;
  const bundle = promptUi.bundle;
  const data = promptTabData();

  $$("#pxTabs button[data-px]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.px === promptUi.tab);
  });
  $("#pxSceneRow").classList.toggle("hidden", promptUi.tab !== "scene");

  const meta = $("#pxMeta");
  if (bundle) {
    const ctx = bundle.context || {};
    const ai = bundle.ai || {};
    const chips = [
      `<span class="px-chip">模型 <b>${esc(ai.model || "—")}</b></span>`,
      `<span class="px-chip ${ai.enabled ? (ai.hasKey ? "ok" : "warn") : ""}">${
        ai.enabled ? (ai.hasKey ? "已启用 · 有 Key" : "已启用 · 缺 Key") : "未启用 · 走本地回退"
      }</span>`,
      `<span class="px-chip">文案 ${ctx.sentences || 0} 句</span>`,
      `<span class="px-chip">分镜 ${ctx.scenes || 0} 幕</span>`,
      `<span class="px-chip">素材 ${ctx.materials || 0} 张</span>`,
      ctx.storyboard?.stale
        ? `<span class="px-chip warn">分镜待更新</span>`
        : `<span class="px-chip ok">分镜已同步</span>`,
    ];
    meta.innerHTML = chips.join("");
  } else {
    meta.innerHTML = "";
  }

  const sceneRow = $("#pxSceneRow");
  const select = $("#pxScene");
  const sceneList = bundle?.context?.sceneMaterials || [];
  if (select && sceneList.length) {
    const signature = sceneList.map((item) => `${item.index}:${item.title}:${item.material}`).join("|");
    if (select.dataset.signature !== signature) {
      select.dataset.signature = signature;
      select.innerHTML = sceneList
        .map(
          (item) =>
            `<option value="${item.index}">${String(item.index + 1).padStart(2, "0")} · ${esc(
              item.title || "未命名",
            )}${item.material ? `（${esc(item.material)}）` : ""}</option>`,
        )
        .join("");
    }
    select.value = String(promptUi.scene);
    sceneRow.classList.toggle("hidden", promptUi.tab !== "scene");
  } else if (sceneRow) {
    sceneRow.classList.add("hidden");
  }

  const note = $("#pxNote");
  if (!data || !data.available) {
    note.classList.remove("hidden");
    note.textContent = data?.note || "暂时没有可展示的内容";
  } else {
    note.classList.add("hidden");
    note.textContent = "";
  }

  const params = $("#pxParams");
  if (data && data.params) {
    const p = data.params;
    params.innerHTML = [
      ["模型", p.model],
      ["温度", p.temperature],
      ["max tokens", p.maxTokens],
      ["超时", p.timeoutMs ? `${p.timeoutMs} ms` : "—"],
    ]
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `<span class="px-param"><i>${esc(key)}</i><b>${esc(value)}</b></span>`)
      .join("");
  } else {
    params.innerHTML = "";
  }

  const isDirector = promptUi.tab === "director";
  const systemLabelEl = $("#pxSystemLabel");
  if (systemLabelEl) systemLabelEl.textContent = isDirector ? "完整外部导演 Prompt（已含自定义规则）" : "系统规则";
  const userBlockEl = $("#pxUserBlock");
  if (userBlockEl) userBlockEl.classList.toggle("hidden", isDirector);

  const system = data?.system || "";
  const user = data?.user || "";
  $("#pxSystem").textContent = system;
  $("#pxUser").textContent = user;
  $("#pxSystemCount").textContent = system ? `${system.length} 字` : "";
  $("#pxUserCount").textContent = user ? `${user.length} 字` : "";

  const rules = bundle?.rules || {};
  const ruleChars = ["global", "storyboard", "motion"]
    .map((key) => String(rules[key] || "").length)
    .reduce((sum, n) => sum + n, 0);
  const stamp = bundle?.generatedAt ? new Date(bundle.generatedAt).toLocaleTimeString("zh-CN", { hour12: false }) : "";
  $("#pxFootNote").textContent = `按当前文案与素材现场生成${stamp ? ` · ${stamp}` : ""}${
    ruleChars ? ` · 公共规则共 ${ruleChars} 字` : " · 未设置公共规则"
  }`;
}

export async function loadPromptDebug(sceneIndex = promptUi.scene) {
  if (promptUi.loading) return;
  promptUi.loading = true;
  $("#pxRefresh").disabled = true;
  try {
    const data = await api(`/api/prompts?scene=${encodeURIComponent(Math.max(0, Number(sceneIndex) || 0))}`);
    promptUi.bundle = data;
    promptUi.scene = Math.max(0, Number(data?.scene?.index) || 0);
    renderPromptDrawer();
  } catch (err) {
    promptUi.bundle = null;
    renderPromptDrawer();
    const note = $("#pxNote");
    note.classList.remove("hidden");
    note.textContent = `读取失败：${err.message || err}`;
  } finally {
    promptUi.loading = false;
    $("#pxRefresh").disabled = false;
  }
}

export async function openPromptDrawer() {
  promptUi.open = true;
  promptUi.scene = Math.max(0, Number(state.motionSceneIndex) || 0);
  $("#promptDrawer").classList.remove("hidden");
  $("#promptDrawer").setAttribute("aria-hidden", "false");
  document.body.classList.add("px-open");
  await ensurePromptRulesSaved();
  await loadPromptDebug();
}

export function closePromptDrawer() {
  promptUi.open = false;
  $("#promptDrawer").classList.add("hidden");
  $("#promptDrawer").setAttribute("aria-hidden", "true");
  document.body.classList.remove("px-open");
}

export async function copyPromptText() {
  const text = promptText();
  if (!text.trim()) {
    toast("当前没有可复制的 prompt", "error");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制 prompt", "ok");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    toast("已复制 prompt", "ok");
  }
}

export function downloadPromptText() {
  const text = promptText();
  if (!text.trim()) {
    toast("当前没有可下载的 prompt", "error");
    return;
  }
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `prompt-${promptUi.tab}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function storyboardData() {
  return state.prep?.storyboard || state.motion?.storyboard || {};
}


export function renderDirectorBar(scene) {
  if (!scene) return "";
  const role = ROLE_VARIANTS[scene.role] ? scene.role : "claim";
  const variants = ROLE_VARIANTS[role] || ["statement"];
  const variant = variants.includes(scene.variant) ? scene.variant : variants[0];
  const transition = TRANSITION_LABELS[scene.transition] ? scene.transition : "fade";
  const focal = FOCAL_LABELS[scene.focal] ? scene.focal : "title";
  const pace = PACE_LABELS[scene.pace] ? scene.pace : "steady";
  const opt = (entries, current) =>
    entries
      .map(([val, label]) => `<option value="${esc(val)}"${val === current ? " selected" : ""}>${esc(label)}</option>`)
      .join("");
  const cues = Array.isArray(scene.emphasisCues) && scene.emphasisCues.length
    ? scene.emphasisCues
    : (Array.isArray(scene.emphasis) ? scene.emphasis : []).map((text) => ({ text }));
  const chips = cues.length
    ? `<div class="director-chips">${cues
        .map((c) => {
          const atText = Number.isFinite(Number(c?.at)) ? ` · ${Number(c.at).toFixed(1)}s` : "";
          return `<span class="director-chip">${esc(c?.text || "")}${esc(atText)}</span>`;
        })
        .join("")}</div>`
    : "";
  return `<div class="director-title-edit" data-director-scene="${esc(scene.id)}">
    <textarea data-director-title rows="2" maxlength="48" placeholder="本幕副标题（可回车手动换行）">${esc(scene.title || "")}</textarea>
    <button type="button" class="btn tiny" data-director-title-save>改标题</button>
  </div>
  <div class="director-bar" data-director-scene="${esc(scene.id)}">
    <label class="director-field"><span>角色</span><select data-director-field="role">${opt(Object.entries(ROLE_LABELS), role)}</select></label>
    <label class="director-field"><span>变体</span><select data-director-field="variant">${opt(variants.map((v) => [v, v]), variant)}</select></label>
    <label class="director-field"><span>转场</span><select data-director-field="transition">${opt(Object.entries(TRANSITION_LABELS), transition)}</select></label>
    <label class="director-field"><span>焦点</span><select data-director-field="focal">${opt(Object.entries(FOCAL_LABELS), focal)}</select></label>
    <label class="director-field"><span>节奏</span><select data-director-field="pace">${opt(Object.entries(PACE_LABELS), pace)}</select></label>
  </div>${chips}`;
}

export async function updateSceneDirectorField(sceneId, field, value) {
  if (!sceneId || !field) return;
  try {
    state.stillPreview = null;
    const data = await api("/api/scene/director", {
      method: "POST",
      body: JSON.stringify({ sceneId, [field]: value }),
    });
    if (data.motion) state.motion = data.motion;
    else if (state.motion && Array.isArray(data.scenes)) state.motion.scenes = data.scenes;
    uiHooks.renderMaterials();
    refreshPlanState();
    toast("已更新本幕导演参数", "ok");
  } catch (err) {
    toast(err.message || "更新导演参数失败", "error");
    uiHooks.renderMaterials();
  }
}

export async function renderRealSceneStill(scene) {
  if (!scene) return;
  if (state.stillPreview?.sceneId === scene.id && state.stillPreview.url) {
    state.stillPreview = null;
    uiHooks.renderMaterials();
    return;
  }
  state.stillPreview = { sceneId: scene.id, url: "", loading: true, error: "" };
  uiHooks.renderMaterials();
  try {
    const data = await api("/api/scene/still", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: scene.index }),
    });
    state.stillPreview = { sceneId: scene.id, url: data.url || "", loading: false, error: "" };
    uiHooks.renderMaterials();
    toast(`已渲染真实帧（第 ${data.frame} 帧）`, "ok");
  } catch (err) {
    state.stillPreview = null;
    uiHooks.renderMaterials();
    toast(err.message || "真实帧渲染失败", "error");
  }
}

export function renderPlanState() {
  const tag = $("#planState");
  const note = $("#planNote");
  const plan = state.plan;
  const active = Boolean(plan?.exists && plan?.external);
  const warnings = Array.isArray(plan?.warnings) ? plan.warnings : [];
  if (tag) {
    tag.textContent = active
      ? plan.stale
        ? "外部方案已过期"
        : `外部方案 ${plan.count || 0} 幕`
      : "未导入";
  }
  if (note) {
    if (!active) {
      note.textContent = "导入后会立即重生成预览稿，不触发配音与渲染。";
    } else if (plan.stale) {
      note.textContent = "文案已变化，重新导出并导入方案后才会生效。";
    } else if (warnings.length) {
      note.textContent = `已锁定 ${plan.count || 0} 幕外部方案（自动修正 ${warnings.length} 项：${warnings[0]}）。`;
    } else {
      note.textContent = `已锁定 ${plan.count || 0} 幕外部方案；清除后恢复 AI / 规则版分镜。`;
    }
  }
}

export async function refreshPlanState() {
  try {
    state.plan = await api("/api/plan");
  } catch {
    state.plan = null;
  }
  renderPlanState();
}

export async function copyPlanPrompt() {
  try {
    await ensurePromptRulesSaved();
    const data = await api("/api/plan/export");
    await navigator.clipboard.writeText(data.prompt || "");
    toast("已复制导演 Prompt（已附加自定义规则），粘贴给高级模型即可", "ok");
  } catch (err) {
    toast(err.message || "导出 Prompt 失败", "error");
  }
}

export async function downloadPlanPrompt() {
  try {
    await ensurePromptRulesSaved();
    const res = await fetch(U("/api/plan/export?format=markdown"), { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `director-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (err) {
    toast(err.message || "下载 Prompt 失败", "error");
  }
}

export async function importPlanFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const data = await api("/api/plan/import", {
      method: "POST",
      body: JSON.stringify({ plan: parsed, apply: true, model: "external" }),
    });
    state.plan = {
      exists: true,
      external: true,
      count: data.count,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      meta: { source: "external" },
    };
    renderPlanState();
    const warnSuffix = data.warnings?.length ? `（已自动修正 ${data.warnings.length} 项）` : "";
    toast(`已导入 ${data.count} 幕外部方案${warnSuffix}，正在重生成预览…`, "ok");
    setTimeout(() => refreshStoryboardMeta(), 1200);
    setTimeout(() => refreshStoryboardMeta(), 5000);
  } catch (err) {
    toast(err.message || "导入方案失败", "error");
  }
}

export async function clearExternalPlan() {
  try {
    await api("/api/plan", { method: "DELETE" });
    state.plan = { exists: false };
    renderPlanState();
    toast("已清除外部方案，下次更新分镜会恢复自动分镜", "ok");
  } catch (err) {
    toast(err.message || "清除失败", "error");
  }
}

export function renderStoryboardStatus() {
  const status = storyboardData();
  const prep = state.prep || {};
  const running = prep.state === "running";
  const failed = prep.state === "error";
  const stale = Boolean(status.stale);
  const planStale = Boolean(status.planStale || state.motion?.planStale);
  const scenes = state.motion?.scenes?.length || 0;
  const dot = $("#storyboardDot");
  const label = $("#storyboardState");
  const detail = $("#storyboardDetail");
  const retry = $("#storyboardRetry");
  const refresh = $("#storyboardRefresh");
  const resetBtn = $("#storyboardReset");
  const pregen = $("#scriptPregenBtn");
  if (pregen) {
    pregen.disabled = running || Boolean(state.runActive);
    pregen.textContent = running ? "生成中…" : "预生成";
  }
  const progress = $("#prepProgress");
  if (!dot || !label || !detail) return;

  let dotClass = "ok";
  let text = "分镜就绪";
  let note = scenes ? `${scenes} 幕 · 基于当前文案与素材` : "尚未生成分镜";
  if (running) {
    dotClass = "running";
    text = prep.stage?.includes("动效") ? "正在编排动效…" : "正在生成分镜…";
    note = prep.pending ? "有新改动已排队，当前完成后会自动继续" : "可以先看别的页面，完成后会自动刷新";
    if (prep.stage && !prep.stage.includes("动效")) note = `${prep.stage} · ${note}`;
  } else if (failed) {
    dotClass = "error";
    text = "编排失败";
    note = prep.error || "可以重试，已生成的成片不会受影响";
  } else if (stale) {
    dotClass = "warn";
    text = "分镜待更新";
    note =
      status.reason === "materials-changed"
        ? "素材或章节已变化，更新后才会套用到成片"
        : status.reason === "no-storyboard"
          ? "还没有分镜，先更新一次分镜"
          : "文案已改，当前分镜仍是旧的；保存后会自动预生成";
  } else if (planStale) {
    dotClass = "warn";
    text = "分镜已更新 · 动效待编排";
    note = prep.motionError ? `自动编排没完成：${prep.motionError}` : "分隔幕可单独重排，或直接生成时沿用现有方案";
  } else {
    if (state.config.ai?.enabled && status.planner === "heuristic" && status.aiFallbackReason) {
      dotClass = "warn";
      text = "AI 分镜已回退规则版";
      note = `AI 调用失败（${status.aiFallbackReason}），已自动回退规则版；可点「更新分镜」重试`;
    } else {
      dotClass = "ok";
      text = "分镜已同步";
      const plan = state.runPlan;
      const reuseParts = [];
      if (plan?.storyboard) reuseParts.push("分镜");
      if (plan?.voice) reuseParts.push("配音");
      if (plan?.digitalHuman) reuseParts.push("数字人");
      note = scenes
        ? `${scenes} 幕 · ${reuseParts.length ? `生成时会复用${reuseParts.join("、")}` : "生成时按当前方案执行"}`
        : "还没有分镜";
    }
  }
  renderReuseControls();
  dot.className = `ss-dot ${dotClass}`;
  label.textContent = text;
  detail.textContent = note;
  if (refresh) {
    refresh.disabled = running || state.runActive;
    refresh.textContent = running ? "生成中…" : "更新分镜";
  }
  if (resetBtn) {
    resetBtn.disabled = running || Boolean(state.runActive);
  }
  if (retry) retry.classList.toggle("hidden", !failed);
  if (progress) {
    progress.classList.toggle("hidden", !running);
    const stage = $("#prepStage");
    const hint = $("#prepHint");
    if (stage) stage.textContent = prep.stage ? `${prep.stage}…` : "正在生成分镜…";
    if (hint) hint.textContent = prep.pending ? "有新的改动排队中" : "完成后自动刷新";
    const log = $("#prepLog");
    if (log) {
      log.textContent = (prep.logs || [])
        .slice(-4)
        .map((entry) => (typeof entry === "string" ? entry : entry.line))
        .filter(Boolean)
        .join("\n");
    }
  }
  const runBtn = $("#runBtn");
  if (runBtn && !state.runActive) {
    runBtn.disabled = running;
    runBtn.innerHTML = running
      ? `<span class="btn-dot"></span>分镜编排中…`
      : `<span class="btn-dot"></span>${stale ? "生成（含分镜）" : "继续生成"}`;
  }
}

export async function refreshStoryboardMeta() {
  try {
    const epQuery = state.activeEpisodeId ? `?episode=${encodeURIComponent(state.activeEpisodeId)}` : "";
    const [data, motion] = await Promise.all([api(`/api/storyboard${epQuery}`), api(`/api/motion${epQuery}`)]);
    state.prep = data.prep || state.prep;
    state.runPlan = data.runPlan || null;
    if (motion) {
      state.motion = motion;
    } else {
      state.motion = {
        ...state.motion,
        storyboard: data,
        scenes: Array.isArray(data.scenes) ? data.scenes : state.motion.scenes,
      };
    }
    const scriptMatchesSaved = normalizeScriptCmp(state.script) === normalizeScriptCmp(state.savedScript);
    if (scriptMatchesSaved && !data.stale) {
      const genTitle = String(data.series?.title || data.meta?.seriesTitle || motion?.meta?.seriesTitle || "");
      const genTagline = String(data.series?.tagline || data.meta?.seriesTagline || motion?.meta?.seriesTagline || "");
      let seriesUpdated = false;
      const curSeries = state.series || { title: "", tagline: "", autoTitle: true, autoTagline: true };
      const nextSeries = {
        title: String(curSeries.title || ""),
        tagline: String(curSeries.tagline || ""),
        autoTitle: curSeries.autoTitle !== undefined ? Boolean(curSeries.autoTitle) : !String(curSeries.title || "").trim(),
        autoTagline: curSeries.autoTagline !== undefined ? Boolean(curSeries.autoTagline) : !String(curSeries.tagline || "").trim(),
      };
      const titleEl = $("#seriesTitle");
      const taglineEl = $("#seriesTagline");
      if ((!nextSeries.title.trim() || nextSeries.autoTitle) && genTitle && document.activeElement !== titleEl) {
        if (nextSeries.title !== genTitle) seriesUpdated = true;
        nextSeries.title = genTitle;
        nextSeries.autoTitle = data.series?.autoTitle !== undefined ? Boolean(data.series.autoTitle) : true;
      }
      if ((!nextSeries.tagline.trim() || nextSeries.autoTagline) && genTagline && document.activeElement !== taglineEl) {
        if (nextSeries.tagline !== genTagline) seriesUpdated = true;
        nextSeries.tagline = genTagline;
        nextSeries.autoTagline = data.series?.autoTagline !== undefined ? Boolean(data.series.autoTagline) : true;
      }
      state.series = nextSeries;
      state.seriesScriptText = state.script;
      if (seriesUpdated) {
        uiHooks.renderInputOverview();
        uiHooks.renderStyleGrid();
        uiHooks.schedulePreviewRefresh();
      }
    }
    if (data.materials) {
      state.materials = data.materials;
      uiHooks.renderMaterials();
    } else {
      const scenes = state.motion?.scenes || [];
      if (state.previewSceneId && !scenes.some((scene) => scene.id === state.previewSceneId)) {
        state.previewSceneId = null;
      }
      uiHooks.renderMaterials();
    }
    renderStoryboardStatus();
    renderMotionLab();
  } catch {
    /* 离线时忽略 */
  }
}

export async function requestStoryboardPrep({ force = true, reason = "", autoMotion = true } = {}) {
  if (!state.online) {
    toast("服务未连接，无法生成分镜", "error");
    return;
  }
  if (state.runActive) {
    toast("视频正在生成，等结束后再更新分镜", "error");
    return;
  }
  if (state.prep?.state === "running") {
    toast("分镜正在编排，新的改动会在完成后自动继续", "ok");
    return;
  }
  state.prep = { ...(state.prep || {}), state: "running", stage: "生成分镜", logs: [], pending: false, error: "" };
  renderStoryboardStatus();
  try {
    await ensurePromptRulesSaved();
    const data = await api("/api/storyboard/generate", {
      method: "POST",
      body: JSON.stringify({ force, autoMotion, reason }),
    });
    applyPrepState(data);
  } catch (err) {
    state.prep = { ...state.prep, state: "error", error: err.message };
    renderStoryboardStatus();
    toast(err.message || "分镜生成失败", "error");
  }
}

export function applyPrepState(data) {
  if (!data) return;
  const wasRunning = state.prep?.state === "running";
  state.prep = { ...(state.prep || {}), ...data };
  if (data.storyboard) state.motion = { ...state.motion, storyboard: data.storyboard };
  renderStoryboardStatus();
  const finishedAt = Number(data.finishedAt) || 0;
  if (data.state === "done" && finishedAt && finishedAt !== state.lastPrepDoneAt) {
    state.lastPrepDoneAt = finishedAt;
    state.photoCacheEpoch = Date.now();
    if (wasRunning) {
      toast(data.motionError ? "分镜已更新，动效需要手动重排" : "分镜与动效已更新", data.motionError ? "" : "ok");
    }
    refreshStoryboardMeta();
  }
  if (wasRunning && data.state === "error") {
    toast(data.error || "分镜生成失败", "error");
  }
}

export function syncResetModalConfirm() {
  const btn = $("#resetConfirm");
  const regen = $("#resetRegenerate");
  if (!btn) return;
  btn.textContent = regen?.checked ? "确认清空并重跑" : "确认清空";
}

export function closeResetModal() {
  const modal = $("#resetModal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
}

export async function openResetModal() {
  if (!state.online) {
    toast("服务未连接，无法清空产物", "error");
    return;
  }
  if (state.runActive) {
    toast("视频正在生成，等结束后再清空", "error");
    return;
  }
  if (state.prep?.state === "running") {
    toast("分镜正在生成，请稍候", "error");
    return;
  }
  if (!state.plan) await refreshPlanState();
  const modal = $("#resetModal");
  if (!modal) return;
  const hasExt = Boolean(state.plan?.exists && state.plan?.external && !state.plan?.stale);
  const keepPlanEl = $("#resetKeepPlan");
  const keepWrap = $("#resetKeepPlanWrap");
  const planHint = $("#resetPlanHint");
  if (keepPlanEl) {
    keepPlanEl.checked = hasExt;
    keepPlanEl.disabled = !hasExt;
  }
  if (keepWrap) keepWrap.classList.toggle("disabled", !hasExt);
  if (planHint) {
    planHint.textContent = hasExt
      ? `当前已导入外部导演方案（${state.plan?.count || 0} 幕），保留后将按原方案重新生成分镜与配图。`
      : state.plan?.exists && state.plan?.external && state.plan?.stale
        ? "当前外部导演方案与现文案不一致（已过期），将随清空一起移除。"
        : "当前未导入外部导演方案，清空后将由 AI / 规则重新分镜。";
  }
  if ($("#resetClearPhotos")) $("#resetClearPhotos").checked = true;
  if ($("#resetClearRuns")) $("#resetClearRuns").checked = false;
  if ($("#resetRegenerate")) $("#resetRegenerate").checked = true;
  syncResetModalConfirm();
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
}

export async function confirmStoryboardReset() {
  const btn = $("#resetConfirm");
  const keepExternalPlan = Boolean($("#resetKeepPlan")?.checked && !$("#resetKeepPlan")?.disabled);
  const clearPhotoCache = Boolean($("#resetClearPhotos")?.checked);
  const clearMatchingRuns = Boolean($("#resetClearRuns")?.checked);
  const regenerate = Boolean($("#resetRegenerate")?.checked);
  if (btn) {
    btn.disabled = true;
    btn.textContent = "清空中…";
  }
  try {
    const ok = await uiHooks.saveAll(true, false);
    if (!ok) return;
    const data = await api("/api/storyboard/reset", {
      method: "POST",
      body: JSON.stringify({
        keepExternalPlan,
        clearPhotoCache,
        clearMatchingRuns,
        regenerate,
      }),
    });
    closeResetModal();
    state.photoCacheEpoch = Date.now();
    if (data.plan) state.plan = data.plan;
    else if (!keepExternalPlan) state.plan = { exists: false };
    renderPlanState();
    if (data.motion) state.motion = data.motion;
    if (data.regenerated && data.prep) {
      applyPrepState(data.prep);
      renderStoryboardStatus();
    } else {
      state.previewSceneId = null;
      if (!keepExternalPlan && state.series) {
        if (state.series.autoTitle !== false) state.series.title = "";
        if (state.series.autoTagline !== false) state.series.tagline = "";
        uiHooks.renderInputOverview();
      }
      state.prep = {
        state: "idle",
        stage: "",
        logs: [],
        error: "",
        storyboard: data.storyboard || state.prep?.storyboard,
      };
      await refreshStoryboardMeta();
      renderStoryboardStatus();
    }
    if (clearMatchingRuns) await uiHooks.loadHistory();
    const parts = [];
    if (data.removedPhotos) parts.push(`清缓存图 ${data.removedPhotos} 张`);
    if (data.keptExternalPlan) parts.push("已保留外部导演方案");
    if (data.removedRuns?.length) parts.push(`清历史 ${data.removedRuns.length} 条`);
    const summary = parts.length ? `（${parts.join("，")}）` : "";
    toast(
      data.regenerated ? `已清空并开始重生成分镜${summary}` : `已清空本集产物，仅保留文案${summary}`,
      "ok",
    );
  } catch (err) {
    toast(err.message || "清空失败", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      syncResetModalConfirm();
    }
  }
}

