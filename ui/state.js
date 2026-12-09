// Core frontend state, constants, layout normalization, and shared utilities
export const uiHooks = {};
export function registerUiHooks(hooks) { Object.assign(uiHooks, hooks); }

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export const LOCAL_API = "http://127.0.0.1:4310";
export let API_BASE = "";
export function setApiBase(next) { API_BASE = String(next || ""); }
export const U = (path) => (API_BASE ? API_BASE + path : path);

export const LAYOUT_MODES = { none: "纯文案", image: "动画+头像", video: "动画+数字人" };
export const AVATAR_SHAPES = ["rounded", "circle", "ellipse", "square", "diamond", "hexagon"];
export const AVATAR_CLIP = {
  diamond: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  hexagon: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
};
export const DEFAULT_DIGITAL_HUMAN = {
  enabled: false,
  reference: "",
  variant: "closeup",
  maxSide: 1440,
  timeoutMin: 120,
  cropPct: "",
};

export const DEFAULT_LAYOUT = {
  mode: "none",
  avatar: {
    src: "",
    width: 0.34,
    x: 0.5,
    y: 0.76,
    aspect: 0.75,
    shape: "rounded",
    fit: "contain",
    frame: true,
    motion: "float",
    borderWidth: 4,
    borderColor: "#e8a33d",
  },
  avoid: true,
  gap: 24,
  masthead: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  titleBar: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  body: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    width: 100,
  },
  subtitle: {
    placement: "auto",
    align: "center",
    offsetX: 0,
    offsetY: 0,
    fontSize: 54,
  },
};

export const clampNumber = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function shapeAspect(shape, naturalAspect = 0.75) {
  if (shape === "ellipse") return 1 / 1.22;
  if (shape === "hexagon") return 1 / 0.92;
  if (shape === "rounded") return clampNumber(naturalAspect, 0.2, 3, 0.75);
  return 1;
}

export const AVATAR_IMAGE_RE = /\.(png|jpe?g|webp)(\?|$)/i;
export const AVATAR_VIDEO_RE = /\.(mp4|webm|mov|mkv|m4v|avi)(\?|$)/i;
export const isAvatarImageSrc = (src) => AVATAR_IMAGE_RE.test(String(src || "").trim());
export const isAvatarVideoSrc = (src) => AVATAR_VIDEO_RE.test(String(src || "").trim());
export const avatarKindOf = (item) =>
  item?.kind === "video" || item?.kind === "image"
    ? item.kind
    : isAvatarVideoSrc(item?.src || item?.name)
      ? "video"
      : "image";
export const avatarsForMode = (mode) =>
  (state.avatars || []).filter((item) => avatarKindOf(item) === (mode === "video" ? "video" : "image"));

export function normalizeDigitalHuman(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  const rawRef = typeof value.reference === "string" ? value.reference.trim() : "";
  return {
    ...DEFAULT_DIGITAL_HUMAN,
    ...value,
    enabled: value.enabled === true,
    reference: isAvatarVideoSrc(rawRef) ? rawRef.slice(0, 400) : "",
    variant: ["closeup", "fullbody", "auto"].includes(value.variant) ? value.variant : "closeup",
    maxSide: Math.round(clampNumber(value.maxSide, 480, 2160, 1440)),
    timeoutMin: Math.round(clampNumber(value.timeoutMin, 10, 360, 120)),
    cropPct: /^\d{1,3}:\d{1,3}:\d{1,3}:\d{1,3}$/.test(String(value.cropPct || "")) ? String(value.cropPct) : "",
  };
}

export function normalizeLayout(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const a = src.avatar && typeof src.avatar === "object" ? src.avatar : {};
  const m = src.masthead && typeof src.masthead === "object" ? src.masthead : {};
  const t = src.titleBar && typeof src.titleBar === "object" ? src.titleBar : {};
  const b = src.body && typeof src.body === "object" ? src.body : {};
  const s = src.subtitle && typeof src.subtitle === "object" ? src.subtitle : {};
  const mode = LAYOUT_MODES[src.mode] ? src.mode : "none";
  return {
    mode,
    avatar: {
      src: typeof a.src === "string" ? a.src : "",
      width: clampNumber(a.width, 0.1, 1, 0.34),
      x: clampNumber(a.x, 0, 1, 0.5),
      y: clampNumber(a.y, 0, 1, 0.76),
      aspect: clampNumber(a.aspect, 0.2, 3, 0.75),
      shape: AVATAR_SHAPES.includes(a.shape) ? a.shape : "rounded",
      fit: a.fit === "cover" ? "cover" : "contain",
      frame: a.frame !== false,
      motion: ["none", "float", "breathe"].includes(a.motion) ? a.motion : "float",
      borderWidth: Math.round(clampNumber(a.borderWidth, 0, 32, 4)),
      borderColor: /^#[0-9a-fA-F]{6}$/.test(a.borderColor) ? a.borderColor : "#e8a33d",
    },
    avoid: src.avoid !== false,
    gap: clampNumber(src.gap, 0, 160, 24),
    masthead: {
      scale: Math.round(clampNumber(m.scale, 0.5, 1.8, 1) * 100) / 100,
      offsetX: Math.round(clampNumber(m.offsetX, -320, 320, 0)),
      offsetY: Math.round(clampNumber(m.offsetY, -120, 480, 0)),
    },
    titleBar: {
      scale: Math.round(clampNumber(t.scale, 0.5, 1.8, 1) * 100) / 100,
      offsetX: Math.round(clampNumber(t.offsetX, -320, 320, 0)),
      offsetY: Math.round(clampNumber(t.offsetY, -280, 360, 0)),
    },
    body: {
      scale: Math.round(clampNumber(b.scale, 0.5, 2, 1) * 100) / 100,
      offsetX: Math.round(clampNumber(b.offsetX, -540, 540, 0)),
      offsetY: Math.round(clampNumber(b.offsetY, -960, 960, 0)),
      width: Math.round(clampNumber(b.width, 40, 120, 100)),
    },
    subtitle: {
      placement: ["auto", "top", "middle", "bottom"].includes(s.placement) ? s.placement : "auto",
      align: ["left", "center", "right"].includes(s.align) ? s.align : "center",
      offsetX: Math.round(clampNumber(s.offsetX, -300, 300, 0)),
      offsetY: Math.round(clampNumber(s.offsetY, -360, 360, 0)),
      fontSize: Math.round(clampNumber(s.fontSize, 34, 80, 54)),
    },
  };
}

/** 与 Remotion useSafeBox 保持一致的安全区计算（预览用） */
export function computeSafeBox(layout, canvasW, canvasH) {
  const cm = uiHooks.previewCanvasMetrics(canvasW, canvasH);
  const avatar = layout.avatar;
  const hasAvatar = layout.mode !== "none" && Boolean(avatar.src);
  const width = Math.max(0, Math.min(canvasW, avatar.width * canvasW));
  const height = width / shapeAspect(avatar.shape, avatar.aspect);
  const cx = Math.min(canvasW, Math.max(0, avatar.x * canvasW));
  const cy = Math.min(canvasH, Math.max(0, avatar.y * canvasH));
  const rect = { left: cx - width / 2, top: cy - height / 2, width, height };
  const box = { left: cm.side, right: cm.side, top: 0, bottom: cm.safeBottom };
  if (hasAvatar && layout.avoid !== false) {
    const gap = layout.gap || 0;
    const offCenter = cx <= canvasW * 0.46 || cx >= canvasW * 0.54;
    const overlapsTextBand = rect.top < canvasH * 0.62 && rect.top + height > canvasH * 0.18;
    const sideBySide = width < canvasW * 0.56 && offCenter && overlapsTextBand;
    if (sideBySide) {
      if (cx <= canvasW * 0.46) box.left = Math.max(box.left, rect.left + width + gap);
      else box.right = Math.max(box.right, canvasW - rect.left + gap);
    } else {
      if (cy <= canvasH * 0.5) box.top = Math.max(box.top, rect.top + height + gap);
      else box.bottom = Math.max(box.bottom, canvasH - rect.top + gap);
    }
    const maxInset = canvasW * 0.42;
    box.left = Math.min(box.left, maxInset);
    box.right = Math.min(box.right, maxInset);
  }
  return { ...box, rect };
}

export const avatarUrl = (src) => {
  if (!src) return "";
  if (/^https?:/i.test(src)) return src;
  if (src.startsWith("/")) return U(src);
  return U(`/${src.replace(/^\.?\//, "")}`);
};

export const STAGES = [
  { id: 1, name: "生成分镜", sub: "解析文案结构" },
  { id: 2, name: "合成配音", sub: "逐句语音合成" },
  { id: 3, name: "生成数字人", sub: "Kaggle 对口型" },
  { id: 4, name: "时间轴与字幕", sub: "对齐与字幕" },
  { id: 5, name: "渲染画面", sub: "Remotion 合成" },
  { id: 6, name: "合成成片", sub: "封装 H.264" },
  { id: 7, name: "自动质检", sub: "音画与响度" },
];

export const STAGE_NAMES = Object.fromEntries(STAGES.map((s) => [s.id, s.name]));

export const PROVIDERS = {
  kaggle: {
    label: "Kaggle 云 GPU",
    short: "Kaggle",
    badge: "",
    badgeText: "云",
    desc: "IndexTTS-2.5 跑在 Kaggle T4 上，需要排队和凭据。",
    note: "适合正式批量合成。任务会提交到 Kaggle Notebook 执行，等待时间取决于排队情况，超时和网络波动会影响成功率。",
    envKey: "kaggle",
    fields: (c) => [
      { t: "text", k: "modelRepo", label: "模型仓库", v: c.modelRepo || "IndexTeam/IndexTTS-2.5" },
      {
        t: "select",
        k: "accelerator",
        label: "加速器",
        v: c.accelerator || "NvidiaTeslaT4",
        options: [
          ["NvidiaTeslaT4", "Nvidia Tesla T4"],
          ["NvidiaTeslaP100", "Nvidia Tesla P100"],
          ["NvidiaTeslaV100", "Nvidia Tesla V100"],
        ],
      },
      { t: "range", k: "speakRate", label: "语速", v: c.speakRate ?? 1, min: 0.85, max: 1.15, step: 0.01, fmt: (v) => v.toFixed(2) + "×" },
      { t: "range", k: "durationFactor", label: "时长系数", v: c.durationFactor ?? 1, min: 0.9, max: 1.1, step: 0.01, fmt: (v) => v.toFixed(2) },
    ],
  },
  cosyvoice: {
    label: "CosyVoice2",
    short: "CosyVoice",
    badge: "local",
    badgeText: "本机",
    desc: "本机 4GB 显存可跑，音色克隆自然，无需排队。",
    note: "当前默认方案。cross_lingual 模式只用参考音频、不依赖参考文本；fp16 把显存压到 3.4GB 左右。合成约 15–30 秒一句。",
    envKey: "cosyvoice",
    fields: (c) => [
      {
        t: "select",
        k: "mode",
        label: "克隆模式",
        v: c.mode || "cross_lingual",
        options: [
          ["cross_lingual", "cross_lingual（仅参考音频）"],
          ["zero_shot", "zero_shot（参考音频 + 文本）"],
          ["sft", "sft（内置音色）"],
        ],
      },
      { t: "text", k: "speaker", label: "内置音色（sft 用）", v: c.speaker || "中文女", ph: "中文女" },
      { t: "range", k: "speed", label: "语速", v: c.speed ?? 1, min: 0.85, max: 1.15, step: 0.01, fmt: (v) => v.toFixed(2) + "×" },
      { t: "check", k: "fp16", label: "半精度（fp16）", desc: "显存占用约减半，质量基本无损", v: c.fp16 !== false },
      { t: "check", k: "textFrontend", label: "文本正则化", desc: "开启后对数字、符号做前端归一化", v: Boolean(c.textFrontend) },
    ],
  },
  voicestudio: {
    label: "VoiceStudio 本机",
    short: "VoiceStudio",
    badge: "local",
    badgeText: "本机",
    desc: "后台按需启动的 CosyVoice3 服务，逐段稳速，不用另开它的界面。",
    note: "任务开始时会自动在后台拉起本机 VoiceStudio 服务（无窗口），任务结束后自动关闭；如果服务本来就在运行则直接复用、不关别人的进程。默认整篇一次合成：按句切块、接缝 50ms 交叉淡化，翻页处按设定留出停顿；首次使用会自动用所选参考音频建立音色档案，同一段音频只建一次。",
    envKey: "voicestudio",
    fields: (c) => {
      const single = c.singlePass !== false;
      const fields = [
        { t: "text", k: "apiBase", label: "服务地址", v: c.apiBase || "http://127.0.0.1:3900", ph: "http://127.0.0.1:3900" },
        {
          t: "select",
          k: "model",
          label: "引擎",
          v: c.model || "cosyvoice",
          options: [
            ["cosyvoice", "CosyVoice 3"],
            ["omnivoice", "OmniVoice"],
          ],
        },
        { t: "text", k: "profileId", label: "音色档案 ID（留空自动创建）", v: c.profileId || "", ph: "留空则按参考音频自动创建" },
        { t: "range", k: "speed", label: "基准语速", v: c.speed ?? 1, min: 0.85, max: 1.35, step: 0.01, fmt: (v) => v.toFixed(2) + "×" },
        { t: "check", k: "singlePass", label: "整篇一次合成", desc: "按句切块后连贯成一条，接缝处做交叉淡化，翻页停顿单独控制（推荐）", v: single },
      ];
      if (single) {
        fields.push(
          { t: "range", k: "chunkChars", label: "切块字数", v: Math.min(130, Math.max(60, Number(c.chunkChars) || 100)), min: 60, max: 130, step: 10, fmt: (v) => Math.round(v) + " 字" },
          { t: "range", k: "pagePauseSeconds", label: "翻页停顿", v: c.pagePauseSeconds ?? 0.45, min: 0, max: 1.2, step: 0.05, fmt: (v) => v.toFixed(2) + " 秒" },
        );
      } else {
        fields.push(
          { t: "check", k: "steady", label: "稳速", desc: "按目标语速逐段微调，整片速度更一致", v: c.steady !== false },
          { t: "range", k: "targetCps", label: "目标语速", v: c.targetCps ?? 4.2, min: 3.6, max: 5, step: 0.05, fmt: (v) => v.toFixed(2) + " 字/秒" },
          { t: "range", k: "maxChars", label: "每段最大字数", v: c.maxChars ?? 22, min: 12, max: 32, step: 1, fmt: (v) => Math.round(v) + " 字" },
        );
      }
      fields.push(
        {
          t: "select",
          k: "effectPreset",
          label: "效果链",
          v: c.effectPreset || "broadcast",
          options: [
            ["broadcast", "播报 · 均衡清晰"],
            ["podcast", "播客 · 近场压缩"],
            ["cinematic", "电影感 · 空间混响"],
            ["warm", "温润 · 低频暖"],
            ["bright", "明亮 · 高频通透"],
            ["raw", "不做处理"],
          ],
        },
        { t: "range", k: "masterGainDb", label: "母带增益", v: c.masterGainDb ?? 2.5, min: -6, max: 6, step: 0.5, fmt: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + " dB" },
        { t: "text", k: "seed", label: "固定种子", v: String(c.seed ?? 2026), ph: "2026" },
        {
          t: "select",
          k: "instructPreset",
          label: "风格预设",
          v: c.instructPreset || "",
          options: [
            ["", "不额外指定"],
            ["用平稳、均匀的语速朗读，语气平实自然，减少停顿。", "平稳播报 · 均匀少停顿"],
            ["你是一位新闻主播，用清晰、克制、匀速的语气播报。", "新闻播报 · 清晰克制"],
            ["用理性、沉稳的语气讲解，节奏均匀，不要夸张。", "财经解说 · 沉稳匀速"],
            ["像和朋友聊天一样自然地说，语气放松，不要念稿感。", "轻松口语 · 自然放松"],
            ["用稍快但清晰的语速朗读，保持字字清楚。", "稍快 · 清晰"],
            ["放慢语速，每个字都读清楚，句子之间稍作停顿。", "稍慢 · 字字清楚"],
          ],
        },
        { t: "text", k: "instruct", label: "自定义指令（优先于预设）", v: c.instruct || "", ph: "留空则使用上面的预设" },
      );
      return fields;
    },
  },
  local3: {
    label: "CosyVoice3 直连",
    short: "CosyVoice3",
    badge: "local",
    badgeText: "本机",
    desc: "直接在本机调用 CosyVoice3 权重，不开任何后台服务，音色与 VoiceStudio 一致。",
    note: "任务里直接加载 Fun-CosyVoice3-0.5B 权重，不启动 VoiceStudio 服务、不占 3900 端口；首次加载约 1–2 分钟，之后整片共用同一份模型。逐段稳速与收尾处理与 VoiceStudio 链路一致（高切 + 温和压缩 + 峰值归一到 -2 dBFS）。",
    envKey: "",
    fields: (c) => [
      { t: "text", k: "modelDir", label: "模型目录", v: c.modelDir || "", ph: "留空则使用私有配置里的模型目录" },
      { t: "range", k: "speed", label: "基准语速", v: c.speed ?? 1, min: 0.85, max: 1.35, step: 0.01, fmt: (v) => v.toFixed(2) + "×" },
      { t: "check", k: "steady", label: "稳速", desc: "按目标语速逐段微调，整片速度更一致", v: c.steady !== false },
      { t: "range", k: "targetCps", label: "目标语速", v: c.targetCps ?? 4.2, min: 3.6, max: 5, step: 0.05, fmt: (v) => v.toFixed(2) + " 字/秒" },
      { t: "range", k: "maxChars", label: "每段最大字数", v: c.maxChars ?? 22, min: 12, max: 32, step: 1, fmt: (v) => Math.round(v) + " 字" },
      { t: "text", k: "seed", label: "固定种子", v: String(c.seed ?? 2026), ph: "2026" },
      {
        t: "select",
        k: "instructPreset",
        label: "风格预设",
        v: c.instructPreset || "",
        options: [
          ["", "不额外指定"],
          ["用平稳、均匀的语速朗读，语气平实自然，减少停顿。", "平稳播报 · 均匀少停顿"],
          ["你是一位新闻主播，用清晰、克制、匀速的语气播报。", "新闻播报 · 清晰克制"],
          ["用理性、沉稳的语气讲解，节奏均匀，不要夸张。", "财经解说 · 沉稳匀速"],
          ["像和朋友聊天一样自然地说，语气放松，不要念稿感。", "轻松口语 · 自然放松"],
          ["用稍快但清晰的语速朗读，保持字字清楚。", "稍快 · 清晰"],
          ["放慢语速，每个字都读清楚，句子之间稍作停顿。", "稍慢 · 字字清楚"],
        ],
      },
      { t: "text", k: "instruct", label: "自定义指令（优先于预设）", v: c.instruct || "", ph: "留空则使用上面的预设" },
    ],
  },
  indextts: {
    label: "IndexTTS 本地",
    short: "IndexTTS",
    badge: "alt",
    badgeText: "本地",
    desc: "本机部署的 IndexTTS，独立环境，适合离线。",
    note: "使用私有配置里指定的 IndexTTS 部署与独立虚拟环境。适合已有完整权重、希望完全离线的场景。",
    envKey: "indextts",
    fields: (c) => [
      {
        t: "select",
        k: "lang",
        label: "语言",
        v: c.lang || "ZH",
        options: [
          ["ZH", "中文"],
          ["EN", "英文"],
        ],
      },
      { t: "check", k: "fp32", label: "fp32 精度", desc: "更稳但更慢，显存紧张时保持关闭", v: Boolean(c.fp32) },
      { t: "check", k: "useQwenEmo", label: "Qwen 情感控制", desc: "启用情感向量，速度会变慢", v: Boolean(c.useQwenEmo) },
    ],
  },
  edge: {
    label: "Edge 朗读",
    short: "Edge",
    badge: "alt",
    badgeText: "内置",
    desc: "系统在线音色，最快出片，但不像你的声音。",
    note: "微软 Edge 在线语音，零配置、速度快。适合先看整体节奏和画面，不适合最终交付的真人感口播。",
    envKey: "",
    fields: (c) => [
      { t: "text", k: "voice", label: "音色", v: c.voice || "zh-CN-XiaoxiaoNeural" },
      { t: "text", k: "rate", label: "语速", v: c.rate || "+0%", ph: "+0%" },
    ],
  },
};

export const SANS_FONT = "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', sans-serif";
export const GROTESK_FONT = "'Helvetica Neue', Arial, 'Microsoft YaHei', 'PingFang SC', sans-serif";
export const HEAVY_FONT = "'Arial Black', Impact, 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
export const MONO_FONT = "'Cascadia Mono', Consolas, 'Courier New', 'Microsoft YaHei', monospace";
export const ROUNDED_FONT = "'Segoe UI Variable', 'Microsoft YaHei UI', 'PingFang SC', sans-serif";

export const STYLES = {
  amber: {
    name: "暗金纪事",
    code: "AMBER",
    bg: "#0E1116",
    ink: "#F5F1EA",
    dim: "rgba(245, 241, 234, 0.62)",
    accent: "#E8A33D",
    font: SANS_FONT,
    look: { display: SANS_FONT, weight: 800, track: 1, upper: false, marker: "bar", pattern: "lines", radius: 2, align: "left" },
  },
  tech: {
    name: "深蓝仪表",
    code: "TECH",
    bg: "#06121B",
    ink: "#E9F7FF",
    dim: "rgba(233, 247, 255, 0.64)",
    accent: "#38D6E6",
    font: SANS_FONT,
    look: { display: GROTESK_FONT, weight: 700, track: 2, upper: false, marker: "bracket", pattern: "grid", radius: 0, align: "left" },
  },
  paper: {
    name: "纸本报告",
    code: "PAPER",
    bg: "#F2EDE3",
    ink: "#1C1916",
    dim: "rgba(28, 25, 22, 0.66)",
    accent: "#B8452F",
    font: "'Source Han Serif SC', 'Songti SC', 'STSong', 'SimSun', serif",
    look: { display: "'Source Han Serif SC', 'Songti SC', 'STSong', 'SimSun', serif", weight: 600, track: 0.5, upper: false, marker: "dot", pattern: "none", radius: 0, align: "left" },
  },
  mono: {
    name: "黑白极简",
    code: "MONO",
    bg: "#050505",
    ink: "#FFFFFF",
    dim: "rgba(255, 255, 255, 0.64)",
    accent: "#FFFFFF",
    font: SANS_FONT,
    look: { display: SANS_FONT, weight: 800, track: 0, upper: false, marker: "bar", pattern: "none", radius: 0, align: "left" },
  },
  swiss: {
    name: "瑞士网格",
    code: "SWISS",
    bg: "#F5F5F2",
    ink: "#101010",
    dim: "rgba(16, 16, 16, 0.62)",
    accent: "#E12D24",
    font: GROTESK_FONT,
    look: { display: GROTESK_FONT, weight: 700, track: -0.5, upper: true, marker: "square", pattern: "grid", radius: 0, align: "left" },
  },
  poster: {
    name: "巨幅海报",
    code: "POSTER",
    bg: "#101C4A",
    ink: "#FFF6E4",
    dim: "rgba(255, 246, 228, 0.68)",
    accent: "#FFC93C",
    font: HEAVY_FONT,
    look: { display: HEAVY_FONT, weight: 900, track: -1.5, upper: true, marker: "diamond", pattern: "none", radius: 0, align: "center" },
  },
  terminal: {
    name: "终端矩阵",
    code: "TERMINAL",
    bg: "#03100B",
    ink: "#D6FFE6",
    dim: "rgba(214, 255, 230, 0.62)",
    accent: "#35F59B",
    font: MONO_FONT,
    look: { display: MONO_FONT, weight: 700, track: 1, upper: true, marker: "bracket", pattern: "scan", radius: 0, align: "left" },
  },
  glass: {
    name: "柔光玻璃",
    code: "GLASS",
    bg: "#101528",
    ink: "#F3F6FF",
    dim: "rgba(243, 246, 255, 0.64)",
    accent: "#8FB3FF",
    font: ROUNDED_FONT,
    look: { display: ROUNDED_FONT, weight: 700, track: 0.5, upper: false, marker: "dot", pattern: "glow", radius: 28, align: "center" },
  },
};

export const MOTION_NOTES = {
  light: "只保留淡入与轻微上移，克制、干净。",
  standard: "位移与弹性适中，适合大多数口播。",
  strong: "更长的位移、更明显的弹性，适合节奏快的短片。",
};

export const STATUS_TEXT = {
  running: "运行中",
  queued: "排队中",
  done: "已完成",
  error: "失败",
  canceled: "已取消",
};

export const DEFAULT_SCRIPT = [
  "今天用一组真实数据，复盘终端运维自动化到底能省下多少成本。",
  "一家600台电脑的办公网络，IT团队平均每天要处理300次重复请求。",
  "其中软件安装和补丁更新，占掉了60%以上的日常工作量。",
  "引入统一部署和自动化之后，全网软件分发成功率从82%升到99.5%。",
  "补丁和版本更新导致的蓝屏故障率，下降了70%。",
  "按工时折算，团队每周节省40个小时，相当于多出半个人力。",
  "自动化的核心不是裁人，而是把工程师从重复劳动里解放出来，去做更有价值的架构优化。",
  "这组数据说明，终端运维自动化的投入，通常能在半年内回本。",
].join("\n");

export const state = {
  online: false,
  config: {
    provider: "cosyvoice",
    kaggle: {},
    cosyvoice: {},
    voicestudio: {},
    local3: {},
    indextts: {},
    edge: {},
    ui: {
      styleId: "amber",
      mastheadMode: "first",
      motion: "standard",
      aspectRatio: "9:16",
      photoOrientation: "match",
      avoidTextPhotos: true,
      layout: { ...DEFAULT_LAYOUT, avatar: { ...DEFAULT_LAYOUT.avatar } },
      digitalHuman: { ...DEFAULT_DIGITAL_HUMAN },
      gap: 0.26,
      leadIn: 0.25,
      tighten: true,
    },
    ai: { enabled: false, baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", keyEnv: "OPENAI_API_KEY", apiKey: "", temperature: 0.4 },
  },
  script: DEFAULT_SCRIPT,
  series: { title: "", tagline: "" },
  voices: [],
  avatars: [],
  lastAvatarImage: "",
  lastAvatarVideo: "",
  materials: { items: [], chapters: [], hash: "" },
  inputMaterialId: "",
  layoutPresets: [],
  stylePacks: [],
  safeZones: [],
  safeZoneOverlay: "none",
  activeMasterTag: "",
  sentenceAudio: null,
  avatarBusy: false,
  materialBusy: false,
  voiceUploadFromInput: false,
  prep: { state: "idle", stage: "", logs: [] },
  lastPrepDoneAt: 0,
  plan: null,
  runPlan: null,
  savedScript: "",
  seriesScriptText: "",
  autoPrep: (() => {
    try {
      return localStorage.getItem("od-auto-prep") !== "off";
    } catch {
      return true;
    }
  })(),
  motion: { config: { recipes: {}, assignments: {} }, scenes: [], presets: [] },
  motionCandidates: [],
  motionCandidateMode: null,
  motionCandidateScene: null,
  motionBusy: false,
  motionScope: "scene",
  motionSceneIndex: 0,
  promptRules: { global: "", storyboard: "", motion: "", updatedAt: 0 },
  promptRuleTab: "global",
  promptRulesDirty: false,
  layoutSceneId: "",
  previewSceneId: (() => {
    try {
      return localStorage.getItem("od-preview-scene") || "";
    } catch {
      return "";
    }
  })(),
  previewDraft: null,
  stillPreview: null,
  photoCacheEpoch: 0,
  networkPicker: null,
  networkBusy: "",
  env: [],
  job: null,
  render: null,
  logs: [],
  logsRunId: null,
  runActive: false,
  follow: true,
  dirty: false,
  logFilter: "all",
  logSearch: "",
  logSource: "entries",
  trim: null,
  vs: { ok: false, text: "未启动" },
  runtime: { mode: "agent", defaultChannel: "default", lockedByEnv: false },
  channels: [],
  activeChannelId: "default",
  episodes: [],
  activeEpisodeId: "",
  activeEpisode: null,
  queue: { running: false, activeItemId: null, counts: { queued: 0, running: 0, done: 0, error: 0, canceled: 0 }, items: [] },
};

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

export function api(path, opts = {}) {
  const init = { ...opts };
  if (init.body && typeof init.body === "string") {
    init.headers = { "Content-Type": "application/json", ...(init.headers || {}) };
  }
  return fetch(U(path), init).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data;
  });
}

export function toast(message, kind = "") {
  const box = document.createElement("div");
  box.className = "toast" + (kind ? ` ${kind}` : "");
  box.textContent = message;
  $("#toasts").appendChild(box);
  setTimeout(() => box.remove(), 3600);
}

export function setDirty(dirty) {
  state.dirty = dirty;
  const el = $("#saveState");
  el.textContent = dirty ? "未保存" : "已保存";
  el.classList.toggle("dirty", dirty);
}

export function fmtDur(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
  const s = Number(seconds);
  if (s >= 60) {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  }
  return `${s.toFixed(1)}s`;
}

export function fmtSize(bytes) {
  if (!bytes) return "—";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function fmtClock(ts) {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function fmtDate(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function basename(file) {
  return String(file || "").split(/[\\/]/).pop();
}

export function providerLabel(id) {
  return PROVIDERS[id]?.label || id || "—";
}

export function styleEntryFromPack(pack) {
  if (!pack || !pack.id) return null;
  const p = pack.palette || {};
  const l = pack.look || {};
  const font = p.font || l.displayFont || SANS_FONT;
  return {
    id: pack.id,
    name: pack.name || pack.id,
    code: String(pack.id).toUpperCase().replace(/^PACK-/, "").slice(0, 12),
    bg: p.bg || "#0E1116",
    bgSoft: p.bgSoft || "#161B23",
    ink: p.ink || "#F5F1EA",
    dim: p.inkDim || "rgba(245, 241, 234, 0.62)",
    inkFaint: p.inkFaint || "rgba(245, 241, 234, 0.34)",
    accent: p.accent || "#E8A33D",
    accentSoft: p.accentSoft || "rgba(232, 163, 61, 0.16)",
    line: p.line || "rgba(245, 241, 234, 0.16)",
    font,
    custom: true,
    look: {
      display: l.displayFont || font,
      weight: Number(l.titleWeight) || 800,
      track: Number(l.titleTracking) || 0,
      upper: l.titleTransform === "uppercase",
      marker: l.marker || "bar",
      pattern: l.pattern || "none",
      radius: Number(l.radius) || 0,
      align: l.titleAlign || "left",
    },
  };
}

export function allStyles() {
  const merged = { ...STYLES };
  for (const pack of state.stylePacks || []) {
    const entry = styleEntryFromPack(pack);
    if (entry && !merged[entry.id]) merged[entry.id] = entry;
  }
  return merged;
}

export function styleName(id) {
  return allStyles()[id]?.name || id || "—";
}


export function previewTextUnits(text) {
  let units = 0;
  for (const ch of Array.from(String(text || ""))) {
    const code = ch.codePointAt(0);
    if (code >= 0x2e80) units += 1;
    else if (/[A-Za-z0-9]/.test(ch)) units += 0.56;
    else if (ch === " ") units += 0.32;
    else units += 0.5;
  }
  return units || 1;
}

export function previewFitSize(text, maxWidth, maxSize, minSize) {
  const chars = Array.from(String(text || "")).length;
  if (!chars) return maxSize;
  const units = previewTextUnits(text);
  const size = Math.floor((maxWidth - chars) / (units * 1.03));
  return Math.max(minSize, Math.min(maxSize, size));
}

export function previewSplitTitle(chars) {
  if (typeof window === "undefined" || !window.OdTitleBreak) {
    return Math.ceil(chars.length / 2);
  }
  return window.OdTitleBreak.splitTitleIndex(chars.join(""));
}

export function previewTitleLines(text, usable, maxSize, minSize, opts = {}) {
  const clean = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return null;
  if (typeof window !== "undefined" && window.OdTitleBreak?.fitTitleBlock) {
    return window.OdTitleBreak.fitTitleBlock(clean, {
      width: usable,
      maxSize,
      minSize,
      hardMinSize: opts.hardMinSize ?? Math.max(16, Math.round(minSize * 0.75)),
      maxHeight: opts.maxHeight ?? 0,
      lineHeight: opts.lineHeight ?? 1.2,
      letterSpacing: opts.letterSpacing ?? 0,
      maxLines: opts.maxLines ?? 3,
      preferSingleMaxUnits: opts.preferSingleMaxUnits ?? 10,
      maxUnitsPerLine: opts.maxUnitsPerLine ?? 14,
    });
  }
  const lines = clean.split("\n").map((s) => s.trim()).filter(Boolean);
  const unitOf = typeof window !== "undefined" && window.OdTitleBreak ? window.OdTitleBreak.textUnits : previewTextUnits;
  const maxUnits = Math.max(1, ...lines.map((line) => unitOf(line)));
  const size = Math.max(18, Math.min(maxSize, Math.floor(usable / (maxUnits * 1.08))));
  return { lines, size };
}

export function normalizeScriptCmp(text) {
  return String(text || "").replace(/^\uFEFF/, "").replace(/\s+/g, "");
}

export function scriptBigramSimilarity(a, b) {
  if (!a || !b) return a === b ? 1 : 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const gramsA = new Set();
  for (let i = 0; i < a.length - 1; i += 1) gramsA.add(a.slice(i, i + 2));
  const gramsB = new Set();
  for (let i = 0; i < b.length - 1; i += 1) gramsB.add(b.slice(i, i + 2));
  let inter = 0;
  for (const g of gramsA) {
    if (gramsB.has(g)) inter += 1;
  }
  const union = gramsA.size + gramsB.size - inter;
  return union ? inter / union : 0;
}


export function currentUi() {
  if (!["first", "pin-title", "pin-all"].includes(state.config.ui?.mastheadMode)) {
    state.config.ui.mastheadMode = "first";
  }
  if (!ASPECT_PRESETS[state.config.ui?.aspectRatio]) {
    state.config.ui.aspectRatio = "9:16";
  }
  if (!["match", "portrait", "landscape", "any"].includes(state.config.ui?.photoOrientation)) {
    state.config.ui.photoOrientation = "match";
  }
  state.config.ui.avoidTextPhotos = state.config.ui?.avoidTextPhotos !== false;
  return state.config.ui;
}

export function uiLayout() {
  if (!state.config.ui.layout || typeof state.config.ui.layout !== "object" || !state.config.ui.layout.body) {
    state.config.ui.layout = normalizeLayout(state.config.ui.layout);
  }
  return state.config.ui.layout;
}

export function uiDigitalHuman() {
  state.config.ui.digitalHuman = normalizeDigitalHuman(state.config.ui.digitalHuman);
  return state.config.ui.digitalHuman;
}

export function setAvatarMode(mode, { silent = false } = {}) {
  const nextMode = ["none", "image", "video"].includes(mode) ? mode : "none";
  const layout = uiLayout();
  const dh = uiDigitalHuman();
  if (isAvatarImageSrc(layout.avatar.src)) state.lastAvatarImage = layout.avatar.src;
  if (isAvatarVideoSrc(layout.avatar.src)) state.lastAvatarVideo = layout.avatar.src;
  if (isAvatarVideoSrc(dh.reference)) state.lastAvatarVideo = dh.reference;

  layout.mode = nextMode;
  if (nextMode === "none") {
    if (dh.enabled) {
      dh.enabled = false;
      if (!silent) toast("已关闭 Kaggle 数字人：当前不使用头像与数字人", "warn");
    }
  } else if (nextMode === "image") {
    if (dh.enabled) {
      dh.enabled = false;
      if (!silent) toast("已关闭 Kaggle 数字人：头像模式仅使用图片", "warn");
    }
    if (!isAvatarImageSrc(layout.avatar.src)) {
      const imgs = avatarsForMode("image");
      const fallbackImg = imgs.find((item) => item.src === state.lastAvatarImage)?.src || imgs[0]?.src || "";
      layout.avatar.src = fallbackImg;
      if (fallbackImg) void uiHooks.probeAvatarAspect(fallbackImg);
    }
  } else if (nextMode === "video") {
    if (!isAvatarVideoSrc(layout.avatar.src)) {
      const vids = avatarsForMode("video");
      const fallbackVid =
        vids.find((item) => item.src === dh.reference)?.src ||
        vids.find((item) => item.src === state.lastAvatarVideo)?.src ||
        vids[0]?.src ||
        "";
      layout.avatar.src = fallbackVid;
    }
    if (isAvatarVideoSrc(layout.avatar.src)) {
      dh.reference = layout.avatar.src;
      void uiHooks.probeAvatarAspect(layout.avatar.src);
    } else {
      dh.reference = "";
    }
  }

  uiHooks.renderLayoutPanel();
  if (!silent) markDirty();
}

export function markDirty() {
  setDirty(true);
}

export function switchTab(name) {
  const previous = document.querySelector(".panel.active")?.id?.replace(/^panel-/, "");
  $$(".panel").forEach((panel) => panel.classList.toggle("active", panel.id === `panel-${name}`));
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.tab === name));
  if (name === "history") {
    uiHooks.loadHistory();
    uiHooks.refreshStorageStats?.();
  }
  if (name === "run") uiHooks.renderRunMeta();
  if (name === "style") window.requestAnimationFrame(() => uiHooks.fitMaterialPreview());
  if (previous === "script" && name !== "script" && state.dirty && state.online && !state.runActive) {
    uiHooks.saveAll(true);
  }
}

export function renderEnv() {
  const box = $("#envPills");
  if (!state.env.length) {
    box.innerHTML = `<span class="pill bad"><i></i>服务未连接</span>`;
    return;
  }
  box.innerHTML = state.env
    .map((item) => `<span class="pill ${item.ok ? "ok" : "bad"}" title="${esc(item.label)}"><i></i>${esc(item.label)} <b>${esc(item.text)}</b></span>`)
    .join("");
}


export function setRangeLabels() {
  const ui = currentUi();
  $("#gapInput").value = ui.gap;
  $("#gapValue").textContent = `${Number(ui.gap).toFixed(2)}s`;
  $("#leadInput").value = ui.leadIn;
  $("#leadValue").textContent = `${Number(ui.leadIn).toFixed(2)}s`;
  $("#tightenInput").checked = ui.tighten !== false;
}


export function materialBaseName(name) {
  const value = String(name || "");
  const dot = value.lastIndexOf(".");
  return dot > 0 ? value.slice(0, dot) : value;
}


export const ROLE_LABELS = {
  hook: "钩子",
  claim: "主张",
  data: "数据",
  compare: "对比",
  list: "清单",
  quote: "引语",
  process: "流程",
  place: "地点",
  reveal: "揭晓",
  closing: "收尾",
};

export const ROLE_VARIANTS = {
  hook: ["hero-backdrop", "hero-split", "hero-mask"],
  claim: ["statement", "statement-side"],
  data: ["stat-hero", "stat-row", "bars", "progress"],
  compare: ["compare-split", "compare-stack"],
  list: ["list-stack", "list-cards", "list-chips"],
  quote: ["quote-card", "quote-mask"],
  process: ["steps", "timeline"],
  place: ["location-card", "location-full"],
  reveal: ["reveal-stack", "reveal-split"],
  closing: ["closing-cta", "closing-minimal"],
};

export const TRANSITION_LABELS = {
  cut: "硬切 cut",
  fade: "淡入 fade",
  push: "推入 push",
  blur: "虚焦 blur",
  wipe: "擦除 wipe",
  scale: "缩放 scale",
  flash: "闪白 flash",
};

export const FOCAL_LABELS = {
  title: "标题 title",
  number: "数字 number",
  quote: "引语 quote",
  keyword: "关键词 keyword",
  photo: "画面 photo",
};

export const PACE_LABELS = {
  fast: "快 fast",
  steady: "稳 steady",
  calm: "缓 calm",
};


export const ASPECT_PRESETS = {
  "9:16": { id: "9:16", label: "9:16 竖屏", width: 1080, height: 1920, orientation: "portrait" },
  "3:4": { id: "3:4", label: "3:4 竖屏", width: 1080, height: 1440, orientation: "portrait" },
  "16:9": { id: "16:9", label: "16:9 横屏", width: 1920, height: 1080, orientation: "landscape" },
  "4:3": { id: "4:3", label: "4:3 横屏", width: 1440, height: 1080, orientation: "landscape" },
  "1:1": { id: "1:1", label: "1:1 方形", width: 1080, height: 1080, orientation: "square" },
};

export function previewCanvasSpec() {
  const key = currentUi()?.aspectRatio;
  return ASPECT_PRESETS[key] || ASPECT_PRESETS["9:16"];
}

export function effectivePhotoOrientation(photoOrientation = "match", aspectRatio = "9:16") {
  if (photoOrientation === "portrait" || photoOrientation === "landscape" || photoOrientation === "any") {
    return photoOrientation;
  }
  const spec = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS["9:16"];
  if (spec.orientation === "portrait") return "portrait";
  if (spec.orientation === "landscape") return "landscape";
  return "any";
}


export function renderReuseControls() {
  const voiceHint = $("#reuseVoiceHint");
  const dhHint = $("#reuseDhHint");
  const dhCheck = $("#reuseDhCheck");
  const animBtn = $("#rerenderAnimBtn");
  const plan = state.runPlan;
  const dhOn = Boolean(uiDigitalHuman()?.enabled);
  if (voiceHint) {
    voiceHint.textContent = plan?.voice
      ? `文案未变，可复用配音（${plan.voiceFrom || "历史"}）`
      : "文案不变时复用已有配音";
  }
  if (dhHint) {
    dhHint.textContent = !dhOn
      ? "数字人未开启（仅复用配音）"
      : plan?.digitalHuman
        ? `已匹配数字人（${plan.digitalHumanFrom || "历史"}，直接复用不重跑 Kaggle）`
        : "复用已有数字人（本次需重新生成或参考已变）";
  }
  if (dhCheck) dhCheck.disabled = !dhOn;
  if (animBtn) {
    const canAnim = Boolean(plan?.voice && (!dhOn || plan?.digitalHuman));
    animBtn.disabled = Boolean(state.runActive || !plan?.voice);
    animBtn.title = canAnim
      ? "跳过配音与数字人合成，仅重跑时间轴与 Remotion 画面渲染"
      : "需要先有可复用的配音/数字人历史记录";
  }
}


export const SCENE_LAYOUT_DEFAULT_STYLE = {
  full: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 75, contentAlign: "left" },
  top: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
  left: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
};


export const RANGE_FMT = {
  speed: (v) => v.toFixed(2) + "×",
  speakRate: (v) => v.toFixed(2) + "×",
  targetCps: (v) => v.toFixed(2) + " 字/秒",
  maxChars: (v) => Math.round(v) + " 字",
  chunkChars: (v) => Math.round(v) + " 字",
  pagePauseSeconds: (v) => v.toFixed(2) + " 秒",
  masterGainDb: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + " dB",
};

