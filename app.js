const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const LOCAL_API = "http://127.0.0.1:4310";
let API_BASE = "";
const U = (path) => (API_BASE ? API_BASE + path : path);

const LAYOUT_MODES = { none: "纯文案", image: "动画+头像", video: "动画+数字人" };
const AVATAR_SHAPES = ["rounded", "circle", "ellipse", "square", "diamond", "hexagon"];
const AVATAR_CLIP = {
  diamond: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  hexagon: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
};
const DEFAULT_DIGITAL_HUMAN = {
  enabled: false,
  reference: "",
  variant: "closeup",
  maxSide: 1440,
  timeoutMin: 120,
  cropPct: "",
};

const DEFAULT_LAYOUT = {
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

const clampNumber = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function shapeAspect(shape, naturalAspect = 0.75) {
  if (shape === "ellipse") return 1 / 1.22;
  if (shape === "hexagon") return 1 / 0.92;
  if (shape === "rounded") return clampNumber(naturalAspect, 0.2, 3, 0.75);
  return 1;
}

const AVATAR_IMAGE_RE = /\.(png|jpe?g|webp)(\?|$)/i;
const AVATAR_VIDEO_RE = /\.(mp4|webm|mov|mkv|m4v|avi)(\?|$)/i;
const isAvatarImageSrc = (src) => AVATAR_IMAGE_RE.test(String(src || "").trim());
const isAvatarVideoSrc = (src) => AVATAR_VIDEO_RE.test(String(src || "").trim());
const avatarKindOf = (item) =>
  item?.kind === "video" || item?.kind === "image"
    ? item.kind
    : isAvatarVideoSrc(item?.src || item?.name)
      ? "video"
      : "image";
const avatarsForMode = (mode) =>
  (state.avatars || []).filter((item) => avatarKindOf(item) === (mode === "video" ? "video" : "image"));

function normalizeDigitalHuman(raw) {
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

function normalizeLayout(raw) {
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
function computeSafeBox(layout, canvasW, canvasH) {
  const cm = previewCanvasMetrics(canvasW, canvasH);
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

const avatarUrl = (src) => {
  if (!src) return "";
  if (/^https?:/i.test(src)) return src;
  if (src.startsWith("/")) return U(src);
  return U(`/${src.replace(/^\.?\//, "")}`);
};

const STAGES = [
  { id: 1, name: "生成分镜", sub: "解析文案结构" },
  { id: 2, name: "合成配音", sub: "逐句语音合成" },
  { id: 3, name: "生成数字人", sub: "Kaggle 对口型" },
  { id: 4, name: "时间轴与字幕", sub: "对齐与字幕" },
  { id: 5, name: "渲染画面", sub: "Remotion 合成" },
  { id: 6, name: "合成成片", sub: "封装 H.264" },
  { id: 7, name: "自动质检", sub: "音画与响度" },
];

const STAGE_NAMES = Object.fromEntries(STAGES.map((s) => [s.id, s.name]));

const PROVIDERS = {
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

const SANS_FONT = "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', sans-serif";
const GROTESK_FONT = "'Helvetica Neue', Arial, 'Microsoft YaHei', 'PingFang SC', sans-serif";
const HEAVY_FONT = "'Arial Black', Impact, 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
const MONO_FONT = "'Cascadia Mono', Consolas, 'Courier New', 'Microsoft YaHei', monospace";
const ROUNDED_FONT = "'Segoe UI Variable', 'Microsoft YaHei UI', 'PingFang SC', sans-serif";

const STYLES = {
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

const MOTION_NOTES = {
  light: "只保留淡入与轻微上移，克制、干净。",
  standard: "位移与弹性适中，适合大多数口播。",
  strong: "更长的位移、更明显的弹性，适合节奏快的短片。",
};

const STATUS_TEXT = {
  running: "运行中",
  queued: "排队中",
  done: "已完成",
  error: "失败",
  canceled: "已取消",
};

const DEFAULT_SCRIPT = [
  "今天用一组真实数据，复盘终端运维自动化到底能省下多少成本。",
  "一家600台电脑的办公网络，IT团队平均每天要处理300次重复请求。",
  "其中软件安装和补丁更新，占掉了60%以上的日常工作量。",
  "引入统一部署和自动化之后，全网软件分发成功率从82%升到99.5%。",
  "补丁和版本更新导致的蓝屏故障率，下降了70%。",
  "按工时折算，团队每周节省40个小时，相当于多出半个人力。",
  "自动化的核心不是裁人，而是把工程师从重复劳动里解放出来，去做更有价值的架构优化。",
  "这组数据说明，终端运维自动化的投入，通常能在半年内回本。",
].join("\n");

const state = {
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

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function api(path, opts = {}) {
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

function toast(message, kind = "") {
  const box = document.createElement("div");
  box.className = "toast" + (kind ? ` ${kind}` : "");
  box.textContent = message;
  $("#toasts").appendChild(box);
  setTimeout(() => box.remove(), 3600);
}

function setDirty(dirty) {
  state.dirty = dirty;
  const el = $("#saveState");
  el.textContent = dirty ? "未保存" : "已保存";
  el.classList.toggle("dirty", dirty);
}

function fmtDur(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
  const s = Number(seconds);
  if (s >= 60) {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  }
  return `${s.toFixed(1)}s`;
}

function fmtSize(bytes) {
  if (!bytes) return "—";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fmtClock(ts) {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtDate(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function basename(file) {
  return String(file || "").split(/[\\/]/).pop();
}

function providerLabel(id) {
  return PROVIDERS[id]?.label || id || "—";
}

function styleEntryFromPack(pack) {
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

function allStyles() {
  const merged = { ...STYLES };
  for (const pack of state.stylePacks || []) {
    const entry = styleEntryFromPack(pack);
    if (entry && !merged[entry.id]) merged[entry.id] = entry;
  }
  return merged;
}

function styleName(id) {
  return allStyles()[id]?.name || id || "—";
}

function previewTextUnits(text) {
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

function previewFitSize(text, maxWidth, maxSize, minSize) {
  const chars = Array.from(String(text || "")).length;
  if (!chars) return maxSize;
  const units = previewTextUnits(text);
  const size = Math.floor((maxWidth - chars) / (units * 1.03));
  return Math.max(minSize, Math.min(maxSize, size));
}

function previewSplitTitle(chars) {
  if (typeof window === "undefined" || !window.OdTitleBreak) {
    return Math.ceil(chars.length / 2);
  }
  return window.OdTitleBreak.splitTitleIndex(chars.join(""));
}

function previewTitleLines(text, usable, maxSize, minSize, opts = {}) {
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

function normalizeScriptCmp(text) {
  return String(text || "").replace(/^\uFEFF/, "").replace(/\s+/g, "");
}

function scriptBigramSimilarity(a, b) {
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

function clearSeriesFields({ silent = false } = {}) {
  state.series = { title: "", tagline: "", autoTitle: true, autoTagline: true };
  state.seriesScriptText = state.script;
  const titleEl = $("#seriesTitle");
  const taglineEl = $("#seriesTagline");
  if (titleEl && titleEl.value) titleEl.value = "";
  if (taglineEl && taglineEl.value) taglineEl.value = "";
  updateSeriesCounters();
  if (!silent) scheduleSeriesPreview();
}

function handleScriptChanged(nextScript, { forceClearSeries = false } = {}) {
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

function previewSeriesCopy() {
  const meta = state.motion?.meta || {};
  const story = storyboardData();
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

function updateSeriesCounters() {
  const title = $("#seriesTitleCount");
  if (title) title.textContent = `${Array.from(String(state.series?.title || "")).length}/40`;
  const tagline = $("#seriesTaglineCount");
  if (tagline) tagline.textContent = `${Array.from(String(state.series?.tagline || "")).length}/80`;
}

let seriesPreviewTimer = 0;
function scheduleSeriesPreview() {
  updateSeriesCounters();
  window.clearTimeout(seriesPreviewTimer);
  seriesPreviewTimer = window.setTimeout(() => {
    renderStyleGrid();
    schedulePreviewRefresh();
  }, 220);
}

function currentUi() {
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

function uiLayout() {
  if (!state.config.ui.layout || typeof state.config.ui.layout !== "object" || !state.config.ui.layout.body) {
    state.config.ui.layout = normalizeLayout(state.config.ui.layout);
  }
  return state.config.ui.layout;
}

function uiDigitalHuman() {
  state.config.ui.digitalHuman = normalizeDigitalHuman(state.config.ui.digitalHuman);
  return state.config.ui.digitalHuman;
}

function setAvatarMode(mode, { silent = false } = {}) {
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
      if (fallbackImg) void probeAvatarAspect(fallbackImg);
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
      void probeAvatarAspect(layout.avatar.src);
    } else {
      dh.reference = "";
    }
  }

  renderLayoutPanel();
  if (!silent) markDirty();
}

function markDirty() {
  setDirty(true);
}

function switchTab(name) {
  const previous = document.querySelector(".panel.active")?.id?.replace(/^panel-/, "");
  $$(".panel").forEach((panel) => panel.classList.toggle("active", panel.id === `panel-${name}`));
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.tab === name));
  if (name === "history") loadHistory();
  if (name === "run") renderRunMeta();
  if (name === "style") window.requestAnimationFrame(fitMaterialPreview);
  if (previous === "script" && name !== "script" && state.dirty && state.online && !state.runActive) {
    saveAll(true);
  }
}

function renderEnv() {
  const box = $("#envPills");
  if (!state.env.length) {
    box.innerHTML = `<span class="pill bad"><i></i>服务未连接</span>`;
    return;
  }
  box.innerHTML = state.env
    .map((item) => `<span class="pill ${item.ok ? "ok" : "bad"}" title="${esc(item.label)}"><i></i>${esc(item.label)} <b>${esc(item.text)}</b></span>`)
    .join("");
}

function providerVoiceFile(provider) {
  const c = state.config;
  if (provider === "cosyvoice") return basename(c.cosyvoice?.refWav);
  if (provider === "voicestudio") return basename(c.voicestudio?.refWav);
  if (provider === "local3") return basename(c.local3?.refWav);
  if (provider === "indextts") return basename(c.indextts?.promptWav);
  if (provider === "kaggle") return basename(c.kaggle?.promptWav);
  return "";
}

function renderProviders() {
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

function renderAdvanced() {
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

function updateVoiceMeta(name) {
  const meta = state.voices.find((v) => v.name === name);
  $("#voiceMeta").textContent = meta
    ? `${meta.name} · ${Math.max(1, Math.round(meta.size / 1024))} KB · 参考音色`
    : "参考音色目录";
}

function syncVoiceControls() {
  const edge = state.config.provider === "edge";
  $("#playVoice").disabled = edge || !$("#voiceSelect").value;
  $("#uploadVoice").disabled = edge || state.runActive;
  $("#inputVoiceUploadBtn").disabled = edge || state.runActive;
  $("#trimPreview").disabled = state.runActive;
  $("#trimSave").disabled = state.runActive;
}

function renderVoiceOptions() {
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

async function refreshVoiceStudio() {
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

async function startVoiceStudio() {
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

function fmtSeconds(seconds) {
  return `${(Number(seconds) || 0).toFixed(1)}s`;
}

function openTrim(name, total) {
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

function updateTrimUI() {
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

function previewTrim() {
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

async function discardTrim(quiet = true) {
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

async function uploadVoice(file, { fromInput = false } = {}) {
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

async function saveTrim() {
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

function setRangeLabels() {
  const ui = currentUi();
  $("#gapInput").value = ui.gap;
  $("#gapValue").textContent = `${Number(ui.gap).toFixed(2)}s`;
  $("#leadInput").value = ui.leadIn;
  $("#leadValue").textContent = `${Number(ui.leadIn).toFixed(2)}s`;
  $("#tightenInput").checked = ui.tighten !== false;
}

function renderLayoutPanel() {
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

function renderDigitalHumanControls() {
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

function renderAvatarOptions() {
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
  renderInputOverview();
}

function renderLayoutPresets() {
  const current = currentUi().presetId || "";
  $("#presetSelect").innerHTML =
    `<option value="">选择预设</option>` +
    (state.layoutPresets || [])
      .map((item) => `<option value="${esc(item.id)}" ${item.id === current ? "selected" : ""}>${esc(item.name)}</option>`)
      .join("");
}

function syncLayoutControls() {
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

function renderPreviewAvatar() {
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

async function probeAvatarAspect(src) {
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

async function uploadAvatar(file, expectedKind = "") {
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

async function saveLayoutPreset() {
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

function renderStyleGrid() {
  const ui = currentUi();
  const copy = previewSeriesCopy();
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

function motionConfig() {
  return state.motion?.config || { recipes: {}, assignments: {} };
}

function motionScenes() {
  return state.motion?.scenes || [];
}

function activeMotionScene() {
  const scenes = motionScenes();
  if (!scenes.length) return 0;
  return Math.min(scenes.length - 1, Math.max(0, Number(state.motionSceneIndex) || 0));
}

function currentMotionRecipe() {
  const cfg = motionConfig();
  const id =
    state.motionScope === "all"
      ? cfg.assignments?.default
      : cfg.assignments?.[String(activeMotionScene())] ?? cfg.assignments?.default;
  if (!id || id === "none") return null;
  return cfg.recipes?.[id] || null;
}

const MOTION_LABELS = {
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

const MOTION_DIFF_LABELS = { enter: "换入场", photo: "换图片", title: "换标题", accent: "换强调" };

function renderMotionLab() {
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

function renderMotionPlan() {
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

async function regenerateScene() {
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
    renderMaterials();
  } catch (err) {
    $("#motionHint").textContent = err?.message || "重排失败，可改用预设或稍后再试。";
    toast(err.message || "重排失败", "error");
  } finally {
    state.motionBusy = false;
    renderMotionLab();
  }
}

async function applyMotion(id, scope = state.motionScope) {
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
    renderMaterials();
    toast(scope === "scene" ? "只替换了当前幕，其他幕保持不变" : "动效已应用，生成成片时生效");
  } catch (err) {
    if (err?.message) $("#motionHint").textContent = err.message;
    toast(err.message || "应用失败", "error");
  }
}

async function resetMotion() {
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
    renderMaterials();
    toast("已撤销动效");
  } catch (err) {
    toast(err.message || "撤销失败", "error");
  }
}

async function autoMotionAll() {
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
    renderMaterials();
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

async function toggleMotionLock(index, locked) {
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

async function previewMotionFrames() {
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

function scriptStats() {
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

function renderScriptStats() {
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

function materialBaseName(name) {
  const value = String(name || "");
  const dot = value.lastIndexOf(".");
  return dot > 0 ? value.slice(0, dot) : value;
}

function currentInputMaterial() {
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

function stepInputMaterial(delta) {
  const items = state.materials?.items || [];
  if (items.length < 2) return;
  const current = currentInputMaterial();
  const index = ((current?.index || 0) + delta + items.length) % items.length;
  state.inputMaterialId = items[index].id;
  renderInputOverview();
}

function renderInputOverview() {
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

async function refreshRenderSummary() {
  try {
    const data = await api("/api/bootstrap");
    if (data.render) {
      state.render = data.render;
      renderScriptStats();
      renderAiConfig();
    }
  } catch {
    /* 离线时忽略 */
  }
}

async function refreshMotionPanel() {
  try {
    const epQuery = state.activeEpisodeId ? `?episode=${encodeURIComponent(state.activeEpisodeId)}` : "";
    const motion = await api(`/api/motion${epQuery}`);
    if (!motion) return;
    state.motion = motion;
    const max = Math.max(0, (motion.scenes?.length || 1) - 1);
    state.motionSceneIndex = Math.min(max, Number(state.motionSceneIndex) || 0);
    renderMotionLab();
    renderStoryboardStatus();
    renderMaterials();
  } catch {
    /* 离线时忽略 */
  }
}

const PROMPT_RULE_LIMITS = { global: 2400, storyboard: 1600, motion: 1600 };
const PROMPT_RULE_HINTS = {
  global: "追加到所有内置 AI 与外部导演请求末尾",
  storyboard: "仅作用于 AI 分镜切幕、版式与外部导演 Prompt",
  motion: "仅作用于 AI 全片动效与单幕重排",
};
const PROMPT_RULE_PRESETS = [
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

function renderPromptRulesCard() {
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

async function loadPromptRules() {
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

async function savePromptRules(quiet = false) {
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

async function ensurePromptRulesSaved() {
  if (!state.online || !state.promptRulesDirty) return true;
  return savePromptRules(true);
}

function appendPromptRulePreset(index) {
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

const promptUi = { open: false, tab: "storyboard", scene: 0, bundle: null, loading: false };

function promptTabData() {
  const bundle = promptUi.bundle;
  if (!bundle) return null;
  return bundle[promptUi.tab] || null;
}

function promptText() {
  const data = promptTabData();
  if (!data) return "";
  if (promptUi.tab === "director") return data.system || "";
  return `=== 系统规则 ===\n${data.system || ""}\n\n=== 请求内容 ===\n${data.user || ""}`;
}

function renderPromptDrawer() {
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

async function loadPromptDebug(sceneIndex = promptUi.scene) {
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

async function openPromptDrawer() {
  promptUi.open = true;
  promptUi.scene = Math.max(0, Number(state.motionSceneIndex) || 0);
  $("#promptDrawer").classList.remove("hidden");
  $("#promptDrawer").setAttribute("aria-hidden", "false");
  document.body.classList.add("px-open");
  await ensurePromptRulesSaved();
  await loadPromptDebug();
}

function closePromptDrawer() {
  promptUi.open = false;
  $("#promptDrawer").classList.add("hidden");
  $("#promptDrawer").setAttribute("aria-hidden", "true");
  document.body.classList.remove("px-open");
}

async function copyPromptText() {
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

function downloadPromptText() {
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

function storyboardData() {
  return state.prep?.storyboard || state.motion?.storyboard || {};
}

const ROLE_LABELS = {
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

const ROLE_VARIANTS = {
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

const TRANSITION_LABELS = {
  cut: "硬切 cut",
  fade: "淡入 fade",
  push: "推入 push",
  blur: "虚焦 blur",
  wipe: "擦除 wipe",
  scale: "缩放 scale",
  flash: "闪白 flash",
};

const FOCAL_LABELS = {
  title: "标题 title",
  number: "数字 number",
  quote: "引语 quote",
  keyword: "关键词 keyword",
  photo: "画面 photo",
};

const PACE_LABELS = {
  fast: "快 fast",
  steady: "稳 steady",
  calm: "缓 calm",
};

function renderDirectorBar(scene) {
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

async function updateSceneDirectorField(sceneId, field, value) {
  if (!sceneId || !field) return;
  try {
    state.stillPreview = null;
    const data = await api("/api/scene/director", {
      method: "POST",
      body: JSON.stringify({ sceneId, [field]: value }),
    });
    if (data.motion) state.motion = data.motion;
    else if (state.motion && Array.isArray(data.scenes)) state.motion.scenes = data.scenes;
    renderMaterials();
    refreshPlanState();
    toast("已更新本幕导演参数", "ok");
  } catch (err) {
    toast(err.message || "更新导演参数失败", "error");
    renderMaterials();
  }
}

async function renderRealSceneStill(scene) {
  if (!scene) return;
  if (state.stillPreview?.sceneId === scene.id && state.stillPreview.url) {
    state.stillPreview = null;
    renderMaterials();
    return;
  }
  state.stillPreview = { sceneId: scene.id, url: "", loading: true, error: "" };
  renderMaterials();
  try {
    const data = await api("/api/scene/still", {
      method: "POST",
      body: JSON.stringify({ sceneIndex: scene.index }),
    });
    state.stillPreview = { sceneId: scene.id, url: data.url || "", loading: false, error: "" };
    renderMaterials();
    toast(`已渲染真实帧（第 ${data.frame} 帧）`, "ok");
  } catch (err) {
    state.stillPreview = null;
    renderMaterials();
    toast(err.message || "真实帧渲染失败", "error");
  }
}

function renderPlanState() {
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

async function refreshPlanState() {
  try {
    state.plan = await api("/api/plan");
  } catch {
    state.plan = null;
  }
  renderPlanState();
}

async function copyPlanPrompt() {
  try {
    await ensurePromptRulesSaved();
    const data = await api("/api/plan/export");
    await navigator.clipboard.writeText(data.prompt || "");
    toast("已复制导演 Prompt（已附加自定义规则），粘贴给高级模型即可", "ok");
  } catch (err) {
    toast(err.message || "导出 Prompt 失败", "error");
  }
}

async function downloadPlanPrompt() {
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

async function importPlanFile(file) {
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

async function clearExternalPlan() {
  try {
    await api("/api/plan", { method: "DELETE" });
    state.plan = { exists: false };
    renderPlanState();
    toast("已清除外部方案，下次更新分镜会恢复自动分镜", "ok");
  } catch (err) {
    toast(err.message || "清除失败", "error");
  }
}

function renderStoryboardStatus() {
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

async function refreshStoryboardMeta() {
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
        renderInputOverview();
        renderStyleGrid();
        schedulePreviewRefresh();
      }
    }
    if (data.materials) {
      state.materials = data.materials;
      renderMaterials();
    } else {
      const scenes = state.motion?.scenes || [];
      if (state.previewSceneId && !scenes.some((scene) => scene.id === state.previewSceneId)) {
        state.previewSceneId = null;
      }
      renderMaterials();
    }
    renderStoryboardStatus();
    renderMotionLab();
  } catch {
    /* 离线时忽略 */
  }
}

async function requestStoryboardPrep({ force = true, reason = "", autoMotion = true } = {}) {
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

function applyPrepState(data) {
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

function syncResetModalConfirm() {
  const btn = $("#resetConfirm");
  const regen = $("#resetRegenerate");
  if (!btn) return;
  btn.textContent = regen?.checked ? "确认清空并重跑" : "确认清空";
}

function closeResetModal() {
  const modal = $("#resetModal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
}

async function openResetModal() {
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

async function confirmStoryboardReset() {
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
    const ok = await saveAll(true, false);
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
        renderInputOverview();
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
    if (clearMatchingRuns) await loadHistory();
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

function materialChapterNames() {
  const names = [];
  for (const name of state.materials?.chapterOptions || []) names.push(name);
  for (const scene of state.motion?.scenes || []) if (scene.chapter) names.push(scene.chapter);
  for (const chapter of state.materials?.chapters || []) names.push(chapter.name);
  return [...new Set(names.filter((name) => name && name !== "未分章"))];
}

function materialChapterOptions(selected) {
  const names = materialChapterNames();
  if (selected && selected !== "未分章" && !names.includes(selected)) names.push(selected);
  return [
    ...names.map((name) => `<option value="${esc(name)}"${name === selected ? " selected" : ""}>${esc(name)}</option>`),
    `<option value="未分章"${selected === "未分章" ? " selected" : ""}>未分章</option>`,
    `<option value="__new">＋ 新建章节…</option>`,
  ].join("");
}

const ASPECT_PRESETS = {
  "9:16": { id: "9:16", label: "9:16 竖屏", width: 1080, height: 1920, orientation: "portrait" },
  "3:4": { id: "3:4", label: "3:4 竖屏", width: 1080, height: 1440, orientation: "portrait" },
  "16:9": { id: "16:9", label: "16:9 横屏", width: 1920, height: 1080, orientation: "landscape" },
  "4:3": { id: "4:3", label: "4:3 横屏", width: 1440, height: 1080, orientation: "landscape" },
  "1:1": { id: "1:1", label: "1:1 方形", width: 1080, height: 1080, orientation: "square" },
};

function previewCanvasSpec() {
  const key = currentUi()?.aspectRatio;
  return ASPECT_PRESETS[key] || ASPECT_PRESETS["9:16"];
}

function effectivePhotoOrientation(photoOrientation = "match", aspectRatio = "9:16") {
  if (photoOrientation === "portrait" || photoOrientation === "landscape" || photoOrientation === "any") {
    return photoOrientation;
  }
  const spec = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS["9:16"];
  if (spec.orientation === "portrait") return "portrait";
  if (spec.orientation === "landscape") return "landscape";
  return "any";
}

function previewCanvasMetrics(width = 1080, height = 1920) {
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
const PREVIEW_PALETTES = {
  amber: { bg: "#0E1116", bgSoft: "#161B23", ink: "#F5F1EA", inkDim: "rgba(245, 241, 234, 0.62)", inkFaint: "rgba(245, 241, 234, 0.34)", accent: "#E8A33D", accentSoft: "rgba(232, 163, 61, 0.16)", line: "rgba(245, 241, 234, 0.16)" },
  tech: { bg: "#06121B", bgSoft: "#0B1D29", ink: "#E9F7FF", inkDim: "rgba(233, 247, 255, 0.64)", inkFaint: "rgba(233, 247, 255, 0.36)", accent: "#38D6E6", accentSoft: "rgba(56, 214, 230, 0.14)", line: "rgba(233, 247, 255, 0.14)" },
  paper: { bg: "#F2EDE3", bgSoft: "#E9E1D4", ink: "#1C1916", inkDim: "rgba(28, 25, 22, 0.66)", inkFaint: "rgba(28, 25, 22, 0.38)", accent: "#B8452F", accentSoft: "rgba(184, 69, 47, 0.14)", line: "rgba(28, 25, 22, 0.16)" },
  mono: { bg: "#050505", bgSoft: "#0D0D0D", ink: "#FFFFFF", inkDim: "rgba(255, 255, 255, 0.64)", inkFaint: "rgba(255, 255, 255, 0.34)", accent: "#FFFFFF", accentSoft: "rgba(255, 255, 255, 0.10)", line: "rgba(255, 255, 255, 0.16)" },
  swiss: { bg: "#F5F5F2", bgSoft: "#E7E7E1", ink: "#101010", inkDim: "rgba(16, 16, 16, 0.62)", inkFaint: "rgba(16, 16, 16, 0.36)", accent: "#E12D24", accentSoft: "rgba(225, 45, 36, 0.12)", line: "rgba(16, 16, 16, 0.16)" },
  poster: { bg: "#101C4A", bgSoft: "#1B2C6B", ink: "#FFF6E4", inkDim: "rgba(255, 246, 228, 0.68)", inkFaint: "rgba(255, 246, 228, 0.38)", accent: "#FFC93C", accentSoft: "rgba(255, 201, 60, 0.16)", line: "rgba(255, 246, 228, 0.18)" },
  terminal: { bg: "#03100B", bgSoft: "#071C12", ink: "#D6FFE6", inkDim: "rgba(214, 255, 230, 0.62)", inkFaint: "rgba(214, 255, 230, 0.34)", accent: "#35F59B", accentSoft: "rgba(53, 245, 155, 0.12)", line: "rgba(214, 255, 230, 0.16)" },
  glass: { bg: "#101528", bgSoft: "#18203A", ink: "#F3F6FF", inkDim: "rgba(243, 246, 255, 0.64)", inkFaint: "rgba(243, 246, 255, 0.34)", accent: "#8FB3FF", accentSoft: "rgba(143, 179, 255, 0.16)", line: "rgba(243, 246, 255, 0.14)" },
};

function renderReuseControls() {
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

function previewPalette() {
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

function previewLook() {
  const s = allStyles()[currentUi().styleId] || STYLES.amber;
  return s.look || STYLES.amber.look;
}

function previewMarker(look, color, top) {
  const kind = look?.marker || "bar";
  const base = "flex:none;background:" + color + (top ? ";margin-top:" + top + "px" : "");
  if (kind === "square") return '<div style="' + base + ";width:15px;height:15px\"></div>";
  if (kind === "diamond") return '<div style="' + base + ';width:13px;height:13px;transform:rotate(45deg)"></div>';
  if (kind === "dot") return '<div style="' + base + ';width:13px;height:13px;border-radius:50%"></div>';
  if (kind === "bracket") return '<div style="flex:none;font-size:30px;line-height:1;font-weight:700;color:' + color + (top ? ";margin-top:" + top + "px" : "") + '">[</div>';
  return '<div style="' + base + ';width:30px;height:4px;border-radius:' + (look?.radius > 0 ? 2 : 0) + 'px"></div>';
}

function previewNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function previewPhotoUrl(scene) {
  const name = basename(scene?.photo);
  if (!name) return "";
  const base = `/media/photos/${encodeURIComponent(name)}`;
  return state.photoCacheEpoch ? `${base}?v=${state.photoCacheEpoch}` : base;
}

function previewAvatarUrl(src) {
  if (!src) return "";
  if (/^https?:/i.test(src)) return src;
  const name = basename(src);
  return name ? `/media/avatar/${encodeURIComponent(name)}` : "";
}

function previewShapeAspect(shape, aspect) {
  if (shape === "ellipse") return 1 / 1.22;
  if (shape === "hexagon") return 1 / 0.92;
  if (shape === "rounded") return previewNum(aspect, 0.2, 3, 0.75);
  return 1;
}

function previewSafeBox(layout, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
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

function previewAvatar(layout, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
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

function previewSubtitle(layout, scene, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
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

function previewMasthead(pal, { hideTagline = false, layout = uiLayout(), cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height) } = {}) {
  const cw = cm.width;
  const copy = previewSeriesCopy();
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

function previewTitleBar(scene, pal, hasPhoto = true, { layout = uiLayout(), boxW = 948, boxLeft = 66, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height) } = {}) {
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

const previewStrip = (text) => String(text || "").replace(/[“”"]/g, "").replace(/[。！？!?]+$/g, "").trim();

const previewFitTextSize = (text, min, max, availWidth = 900, targetLines = 2, hardMin = 22) => {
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

const previewDensityScale = (items, zoneHeight = 780) => {
  const unitOf = typeof window !== "undefined" && window.OdTitleBreak ? window.OdTitleBreak.textUnits : previewTextUnits;
  const totalUnits = items.reduce((sum, item) => sum + unitOf(previewStrip(item)), 0);
  const hFactor = zoneHeight < 520 ? 0.84 : zoneHeight < 620 ? 0.91 : 1;
  const cFactor = totalUnits > 95 ? 0.84 : totalUnits > 68 ? 0.92 : 1;
  return Math.max(0.78, Math.min(1, hFactor * cFactor));
};

function previewItemsOf(scene) {
  const list = ((scene?.bullets?.length ? scene.bullets : scene?.lines) || []).map(previewStrip).filter(Boolean);
  return list.length ? list : [previewStrip(scene?.title)].filter(Boolean);
}

function previewHighlightHtml(text, scene, pal) {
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

function previewStatRows(scene) {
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

function previewPlotGrid(pal, cm = previewCanvasMetrics(previewCanvasSpec().width, previewCanvasSpec().height)) {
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

const previewIsLightHex = (hex) => {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
};

const previewSoftCardBg = (pal) =>
  previewIsLightHex(pal?.bg) ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.10)";

function previewVariantBody(scene, pal, look, geom = {}) {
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

function resolvePreviewSceneLayout(layout, scene, cm) {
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

function previewSceneHtml(scene, styleOverride) {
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
  const copy = previewSeriesCopy();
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

function previewScene() {
  const scenes = state.motion?.scenes || [];
  if (!scenes.length) return null;
  const found = scenes.find((scene) => scene.id === state.previewSceneId);
  if (found) return found;
  const fallback = scenes.find((scene) => scene.photoSource === "material" && scene.layout !== "closing") || scenes[0];
  state.previewSceneId = fallback.id;
  return fallback;
}

function previewSceneSource(scene) {
  if (!scene) return "";
  if (scene.layout === "closing") return "收尾";
  if (scene.photoSource === "material") {
    const chapter = scene.chapter && scene.chapter !== "未分章" ? scene.chapter : "";
    return chapter ? `素材 · ${chapter}` : "素材图";
  }
  return scene.photoKey ? `网络图 · ${scene.photoKey}` : "内置版式";
}

function safeZoneOverlayHtml() {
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

function previewCanvasMarkup(scene, styleOverride) {
  const spec = previewCanvasSpec();
  return `<div class="mp-canvas" style="width:${spec.width}px;height:${spec.height}px">${previewSceneHtml(scene, styleOverride)}</div>${safeZoneOverlayHtml()}`;
}

function fitMaterialPreview() {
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

function refreshPreviewCanvas() {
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
function schedulePreviewRefresh() {
  state.stillPreview = null;
  if (previewRefreshQueued) return;
  previewRefreshQueued = true;
  window.requestAnimationFrame(() => {
    previewRefreshQueued = false;
    refreshPreviewCanvas();
  });
}

function rememberPreviewScene(id) {
  state.previewSceneId = id;
  try {
    localStorage.setItem("od-preview-scene", id);
  } catch {}
}

function renderNetworkPicker(picker) {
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
              return `<button type="button" class="network-candidate" data-network-candidate="${index}" title="${esc(item.title || "")}">
                ${tagHtml}
                <img src="${esc(item.thumb || "")}" alt="" loading="lazy" referrerpolicy="no-referrer" />
                <span>${esc(String(item.title || "").replace(/^File:/i, ""))}</span>
              </button>`;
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

function openNetworkPicker(sceneId) {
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

async function searchSceneNetwork(sceneId, query, source = "auto", orientation = "") {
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

async function applySceneNetwork(sceneId, candidate) {
  const picker = state.networkPicker;
  try {
    const data = await api("/api/scene/network/apply", {
      method: "POST",
      body: JSON.stringify({ sceneId, candidate, query: picker?.query || "" }),
    });
    if (data.motion) state.motion = data.motion;
    state.networkPicker = null;
    renderMaterials();
    renderMotionLab();
    toast("已更换网络配图", "ok");
    await refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "换图失败", "error");
  }
}

async function reassignSceneNetworkImage(sceneId) {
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
    renderMotionLab();
    const title = String(data.candidate?.title || "")
      .replace(/^File:/i, "")
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ");
    toast(title ? `已重配本幕：${title}` : "已重配本幕网络图", "ok");
    await refreshStoryboardMeta();
  } catch (err) {
    state.networkBusy = "";
    renderMaterials();
    toast(err.message || "重配失败", "error");
  }
}

function renderMaterials() {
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
          ${renderDirectorBar(current)}
          ${picker}
        </div>`;
      window.requestAnimationFrame(fitMaterialPreview);
    }
  }
  renderInputOverview();
  renderSceneLayoutEditor();
}

const SCENE_LAYOUT_DEFAULT_STYLE = {
  full: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 75, contentAlign: "left" },
  top: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
  left: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
};

function normalizeSceneLayoutClient(raw, preset) {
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

function currentLayoutStyleFromEditor() {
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

function sceneLayoutRange(field, label, min, max, value, suffix = "") {
  return `<label class="sle-field">
    <span>${label}<output data-layout-output="${field}">${value}${suffix}</output></span>
    <input type="range" min="${min}" max="${max}" step="1" value="${value}" data-layout-field="${field}" />
  </label>`;
}

function renderSceneLayoutEditor() {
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

async function saveSceneLayout(scene) {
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

async function previewSceneLayout(scene) {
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

async function uploadMaterials(files) {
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
      await requestStoryboardPrep({ force: true, reason: "素材更新" });
    } else {
      await refreshStoryboardMeta();
    }
  } catch (err) {
    toast(err.message || "素材上传失败", "error");
  } finally {
    state.materialBusy = false;
    $("#materialFiles").value = "";
  }
}

async function renameMaterial(id, name) {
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
    if (state.autoPrep) await requestStoryboardPrep({ force: true, reason: "素材重命名" });
    else await refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "重命名失败", "error");
    renderInputOverview();
  } finally {
    state.materialBusy = false;
  }
}

async function updateMaterialChapter(id, chapter) {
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
    if (state.autoPrep) await requestStoryboardPrep({ force: true, reason: "素材章节调整" });
    else await refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "修改章节失败", "error");
    renderMaterials();
  }
}

function clearMaterialDropHighlight() {
  document.querySelectorAll("[data-material-drop].drop-target").forEach((group) => group.classList.remove("drop-target"));
}

function materialDragStart(event) {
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

function materialDragOver(event) {
  const group = event.target.closest("[data-material-drop]");
  if (!group) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  if (!group.classList.contains("drop-target")) {
    clearMaterialDropHighlight();
    group.classList.add("drop-target");
  }
}

function materialDragLeave(event) {
  const group = event.target.closest("[data-material-drop]");
  if (!group || group.contains(event.relatedTarget)) return;
  group.classList.remove("drop-target");
}

function materialDrop(event) {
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

async function restoreSceneNetwork(sceneId, source = "network") {
  try {
    const data = await api("/api/scene/photo", {
      method: "POST",
      body: JSON.stringify({ sceneId, source }),
    });
    if (data.motion) state.motion = data.motion;
    renderMaterials();
    renderMotionLab();
    toast(source === "network" ? "已换回网络配图" : "已用回素材图", "ok");
    await refreshStoryboardMeta();
  } catch (err) {
    toast(err.message || "切换配图失败", "error");
  }
}

async function deleteMaterial(id) {
  if (!window.confirm("删除这张素材？已生成的成片不会受影响。")) return;
  try {
    const data = await api("/api/materials/delete", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    state.materials = data;
    renderMaterials();
    if (state.autoPrep) await requestStoryboardPrep({ force: true, reason: "素材删除" });
    else await refreshStoryboardMeta();
    toast("已删除素材", "ok");
  } catch (err) {
    toast(err.message || "删除失败", "error");
  }
}

function renderAiConfig() {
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
  const sb = storyboardData();
  const fallbackReason = sb?.aiFallbackReason || "";
  $("#aiState").textContent = ai.enabled
    ? sb?.planner === "heuristic" && fallbackReason
      ? `已启用 · ${ai.model || "默认模型"}（上次已回退：${fallbackReason}）`
      : `已启用 · ${ai.model || "默认模型"}`
    : planner.startsWith("ai:")
      ? `上次由 ${planner.slice(3)} 生成`
      : "未启用（走规则版）";
}

function renderAll() {
  $("#scriptInput").value = state.script;
  renderEnv();
  renderProviders();
  setRangeLabels();
  renderStyleGrid();
  renderAiConfig();
  renderScriptStats();
  renderInputOverview();
  renderMaterials();
  renderStoryboardStatus();
  renderMotionLab();
  renderM1Panels();
}

function payload() {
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

async function saveAll(quiet = false, autoPrepare = true) {
  if (!state.online) {
    toast("服务未连接，无法保存", "error");
    return false;
  }
  const previousScript = state.savedScript;
  try {
    await ensurePromptRulesSaved();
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
    renderScriptStats();
    const scriptChanged = previousScript !== state.script;
    state.savedScript = state.script;
    if (scriptChanged && autoPrepare) {
      if (state.autoPrep && !state.runActive) {
        await requestStoryboardPrep({ force: true, reason: "文案更新" });
      } else {
        await refreshStoryboardMeta();
      }
    }
    return true;
  } catch (err) {
    toast(err.message, "error");
    return false;
  }
}

async function startRun(options = {}) {
  if (!state.online) {
    toast("服务未连接，先运行 node server.mjs", "error");
    return;
  }
  if (!state.runActive && state.prep?.state === "running") {
    toast("分镜正在编排，完成后再开始生成", "error");
    return;
  }
  try {
    await ensurePromptRulesSaved();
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
      void refreshQueue();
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
    refreshStoryboardMeta();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function cancelRun() {
  if (!state.runActive) return;
  try {
    await api("/api/run/cancel", { method: "POST" });
    toast("已请求取消", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
}

function stageStateText(stage, job) {
  if (stage.status === "done") return stage.reused ? "复用上次结果" : "完成";
  if (stage.status === "running") return job?.note || "执行中";
  if (stage.status === "error") return "中断";
  if (stage.status === "canceled") return "已取消";
  return "等待";
}

function buildStageGrid() {
  $("#stageGrid").innerHTML = STAGES.map(
    (s) => `<div class="stage" data-stage="${s.id}">
      <div class="stage-num">STAGE 0${s.id}</div>
      <div class="stage-name">${esc(s.name)}</div>
      <div class="stage-sub">${esc(s.sub)}</div>
    </div>`
  ).join("");
}

function renderStageGrid(job) {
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

function updateRunButtons() {
  $("#runBtn").disabled = state.runActive;
  $("#cancelBtn").classList.toggle("hidden", !state.runActive);
  syncVoiceControls();
  const dot = $("#railDot");
  const status = state.job?.status;
  dot.className = `status-dot ${state.runActive ? "running" : status === "done" ? "done" : status === "error" ? "error" : ""}`;
  $("#railStatus").textContent = state.runActive ? "运行中" : status ? STATUS_TEXT[status] || "空闲" : "空闲";
  const stage = state.job?.stages?.find((s) => s.status === "running");
  $("#railStage").textContent = state.runActive ? (stage ? stage.name : state.job?.note || "准备中") : status === "done" ? "成片已就绪" : status === "error" ? "任务失败" : "等待开始";
  renderStoryboardStatus();
}

function jobMediaUrl(job, filename) {
  const name = encodeURIComponent(String(filename || ""));
  if (job?.episodeId) {
    const ch = encodeURIComponent(String(job.channelId || "default"));
    const ep = encodeURIComponent(String(job.episodeId));
    return U(`/media/episode/${ch}/${ep}/${name}`);
  }
  return U(`/media/run/${encodeURIComponent(String(job?.id || ""))}/${name}`);
}

function syncResultVideoFrame(video, source = null) {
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

function applyJob(job) {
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
    refreshRenderSummary();
    refreshMotionPanel();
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

function renderResultMastersAndCovers(source) {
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

function renderQaCard(job) {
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
  const sheetHtml = sheetUrl
    ? `<a class="qa-sheet" href="${sheetUrl}" target="_blank" rel="noopener"><img src="${sheetUrl}" alt="关键帧拼图" loading="lazy" /></a>`
    : "";
  card.classList.remove("hidden");
  card.innerHTML = `
    <div class="qa-head">
      <div><span class="qa-badge ${esc(qa.status || "warn")}">${esc(labelMap[qa.status] || "已质检")}</span> <span class="muted small">${esc(qa.summary || "")}</span></div>
      <button class="btn tiny ghost" id="rerunQaBtn" type="button">重新质检</button>
    </div>
    <div class="qa-checks">${checksHtml}</div>
    ${sheetHtml}
  `;
}

function renderRunMeta() {
  const job = state.job;
  $("#runProvider").textContent = providerLabel(job?.provider);
  $("#runStyle").textContent = job?.styleId ? styleName(job.styleId) : "—";
  $("#runDuration").textContent = fmtDur(job?.duration);
  $("#runSize").textContent = fmtSize(job?.size);
}

function resetRunUI() {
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

function levelOf(line) {
  if (/(error|错误|失败|traceback|exception|cannot|not found)/i.test(line)) return "error";
  if (/(warn|警告|deprecated|clipping)/i.test(line)) return "warn";
  return "info";
}

function logMatches(entry) {
  if (state.logFilter !== "all" && entry.level !== state.logFilter) return false;
  if (state.logSearch && !entry.line.toLowerCase().includes(state.logSearch)) return false;
  return true;
}

function logNode(entry) {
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

function renderLogs() {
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

function appendLog(entry) {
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

function appendLogs(entries) {
  for (const entry of entries) {
    state.logs.push(entry);
  }
  if (state.logs.length > 3000) state.logs.splice(0, state.logs.length - 3000);
  renderLogs();
}

function renderRawLog(text) {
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

function connectEvents() {
  const es = new EventSource(U("/api/events"));
  const live = $("#liveDot");

  es.addEventListener("open", () => live.classList.add("on"));
  es.addEventListener("error", () => live.classList.remove("on"));

  es.addEventListener("snapshot", (event) => {
    const data = JSON.parse(event.data);
    state.runActive = Boolean(data.running);
    if (data.runtime) {
      state.runtime = data.runtime;
      renderRuntimeMode();
    }
    if (data.queue) {
      state.queue = data.queue;
      renderQueueCard();
    }
    if (data.prep) applyPrepState(data.prep);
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
      void selectEpisode(job.episodeId);
    }
    const stage1Done = Array.isArray(job?.stages) && job.stages.some((st) => st.id === 1 && st.status === "done");
    if (stage1Done && job?.id && state._storyboardSyncedRunId !== job.id) {
      state._storyboardSyncedRunId = job.id;
      void refreshStoryboardMeta();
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
    applyPrepState(data);
  });

  es.addEventListener("queue", (event) => {
    state.queue = JSON.parse(event.data);
    renderQueueCard();
  });

  es.addEventListener("runtime", (event) => {
    state.runtime = JSON.parse(event.data);
    renderRuntimeMode();
  });

  es.addEventListener("episode", (event) => {
    const ep = JSON.parse(event.data);
    if (!ep?.id) return;
    const idx = (state.episodes || []).findIndex((item) => item.id === ep.id);
    if (idx >= 0) state.episodes[idx] = { ...state.episodes[idx], ...ep };
    else state.episodes.unshift(ep);
    renderWorkspaceBar();
    renderEpisodeArchive();
    if (state.activeEpisodeId === ep.id) {
      void refreshActiveEpisodeDetail(ep.id);
      void refreshStoryboardMeta();
    }
  });
}

async function loadHistory() {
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

async function openRun(id) {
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

async function applyRunConfig(id) {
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

async function deleteRun(id) {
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

const RANGE_FMT = {
  speed: (v) => v.toFixed(2) + "×",
  speakRate: (v) => v.toFixed(2) + "×",
  targetCps: (v) => v.toFixed(2) + " 字/秒",
  maxChars: (v) => Math.round(v) + " 字",
  chunkChars: (v) => Math.round(v) + " 字",
  pagePauseSeconds: (v) => v.toFixed(2) + " 秒",
  masterGainDb: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + " dB",
};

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

const EPISODE_STATUS_LABEL = {
  draft: "草稿",
  planned: "已分镜",
  queued: "排队中",
  running: "运行中",
  qa_review: "待审片",
  ready: "已就绪",
  published: "已发布",
  error: "失败",
};

const CONTRACT_LABELS = [
  ["scriptReview", "CP1 口播预检"],
  ["plan", "CP2 导演分镜"],
  ["motion", "CP3 逐幕动效"],
  ["mediaReview", "CP4 选图复核"],
  ["publish", "CP5 三平台文案"],
  ["qaAction", "CP6 QA修补"],
];

function renderRuntimeMode() {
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

function renderWorkspaceBar() {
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

function renderQueueCard() {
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

function renderReviewAndPublish() {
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

function renderEpisodeArchive() {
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

function renderM1Panels() {
  renderRuntimeMode();
  renderWorkspaceBar();
  renderQueueCard();
  renderReviewAndPublish();
  renderEpisodeArchive();
}

async function refreshActiveEpisodeDetail(episodeId) {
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

async function refreshQueue() {
  try {
    state.queue = await api("/api/queue");
    renderQueueCard();
  } catch {}
}

async function toggleRuntimeMode() {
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

function applyChannelConfigToForm(channel) {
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
  renderAll();
  markDirty();
  toast(`已将频道「${channel.name}」模板参数套用到当前界面`, "ok");
}

function openChannelModal() {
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

function closeChannelModal() {
  $("#channelModal").classList.add("hidden");
  $("#channelModal").setAttribute("aria-hidden", "true");
}

async function saveChannelFromModal() {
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

async function deleteChannelFromModal() {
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

async function selectEpisode(episodeId) {
  state.activeEpisodeId = episodeId || "";
  renderWorkspaceBar();
  renderEpisodeArchive();
  if (!episodeId) {
    state.activeEpisode = null;
    renderRuntimeMode();
    renderReviewAndPublish();
    await refreshStoryboardMeta();
    return;
  }
  try {
    const detail = await api(`/api/episodes/${encodeURIComponent(episodeId)}`);
    state.activeEpisode = detail;
    if (detail.script) {
      state.script = detail.script;
      state.savedScript = detail.script;
      $("#scriptInput").value = detail.script;
      renderScriptStats();
    }
    if (detail.series) {
      state.series = {
        title: detail.series.title || "",
        tagline: detail.series.tagline || "",
        autoTitle: detail.series.autoTitle !== false,
        autoTagline: detail.series.autoTagline !== false,
      };
      renderInputOverview();
    }
    renderRuntimeMode();
    renderReviewAndPublish();
    await refreshStoryboardMeta();
    if (detail.episode?.hasFinalVideo) {
      const video = $("#resultVideo");
      const src = U(`/media/episode/${encodeURIComponent(detail.episode.channelId)}/${encodeURIComponent(detail.episode.id)}/final.mp4`);
      if (video.getAttribute("src") !== src) {
        video.setAttribute("src", src);
        syncResultVideoFrame(video, detail.episode);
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
        renderQaCard({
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
            renderResultMastersAndCovers({ ...qaData, episode: detail.episode });
          }
        })
        .catch(() => renderResultMastersAndCovers(detail));
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

async function createEpisodeFromCurrent() {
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

async function enqueueCurrentToQueue() {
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

async function submitBatchEnqueue() {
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

async function submitEpisodeReview(decision) {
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

function bindM1() {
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
    refreshPreviewCanvas();
  });
  $("#sentenceList")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-tts-preview]");
    if (!btn || !state.online) return;
    const idx = Number(btn.dataset.ttsPreview);
    const { lines } = scriptStats();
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
      syncResultVideoFrame(video, { aspectRatio: ar });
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
      API_BASE = LOCAL_API;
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
