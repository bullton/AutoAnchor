# 口播工坊（Oral Video Studio）架构导览与冷启动手册

> 本文档面向**新开的开发对话或新接手协作者**，目标是让你在不通读上千行大文件的情况下，**30 秒内精确定位要修改的文件、函数锚点与数据契约**。  
> 优化路线图与进度见 [OPTIMIZATION_PROGRESS.md](file:///d:/oral-video-studio/docs/OPTIMIZATION_PROGRESS.md)；产品规划总路线见 [PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md)；阶段实施规格书见 [M1_SPEC.md](file:///d:/oral-video-studio/docs/M1_SPEC.md) · [M2_SPEC.md](file:///d:/oral-video-studio/docs/M2_SPEC.md) · [M3_SPEC.md](file:///d:/oral-video-studio/docs/M3_SPEC.md) · [M4_SPEC.md](file:///d:/oral-video-studio/docs/M4_SPEC.md)；全局硬性规范见 [AGENTS.md](file:///d:/oral-video-studio/AGENTS.md)。

---

## 一、新对话冷启动须知（省上下文指南）

1. **先看全局地图，不盲读源码**：每次新开对话，`AGENTS.md`（及命中路径的 `.agents/rules/*.md`）会自动注入；按需再读本手册第 3、4 节，直接 `grep` / 读取目标区间。
2. **严禁一上来整文件读取以下 3 个大文件**（原单体 `server.mjs` 已拆分至 `server/` 各子模块；原单体 `app.js` 已按面板拆分至 `ui/*.js` 6 个原生 ESM 模块，详见第 4 节），请务必先用行号锚点或符号名检索：
   - `remotion/src/narrated/variants.tsx`（1,839 行）→ 直接按变体名（如 `HeroBackdropLayout`）检索
   - `pipeline/02_tts.py`（1,762 行）→ 直接按 TTS 引擎名或音频后处理函数检索
   - `pipeline/photos.mjs`（1,050+ 行）→ 直接按图源或评分函数检索
   - 前端面板已按领域拆分至 `ui/{state,script-voice,preview-layout,motion-plan,run-queue,episodes-channels}.js`（`app.js` 仅为 ESM 入口装配）。
   - 服务端接口已按职责拆分至 `server/context.mjs`、`server/app.mjs`、`server/services/{config-env,media,plan-motion,runner}.mjs` 与 `server/routes/{setup-admin,media,plan,run,static}.mjs`（`server.mjs` 仅为启动入口）。
3. **跨端同源模块注意同步**：标题断行（3 端）和协议枚举（5 端）不能只改一处（详见第 5 节）。

---

## 二、端到端数据流与执行阶段

```text
input/script.txt + input/series.json + assets/materials/* + assets/avatar/* + assets/voice-ref/*
  │
  ├─▶ [01] pipeline/01_storyboard.mjs
  │        ├─ 优先级：外部 plan.json ─▶ 内置 AI (pipeline/ai.mjs) ─▶ 本地启发式分镜
  │        ├─ 词法/规则：pipeline/plan.mjs + prompts.mjs + photo-query.mjs + title-break.mjs
  │        └─ 产出：output/slides.json + output/plan.json
  │
  ├─▶ [01b] pipeline/01b_preview_props.mjs
  │        ├─ 估算每幕时长 + alignEmphasisCues + 自动补图 + 朝向/避字过滤 (props-shared.mjs + photos.mjs)
  │        └─ 产出：output/props.json（供控制台零配音即时预览 & 静帧调试）
  │
  ├─▶ [02] pipeline/02_tts.mjs ──▶ pipeline/02_tts.py（Python 推理 + 幕间自然底噪衔接）
  │        ├─ 支持引擎：VoiceStudio / CosyVoice3 (含 nosplit 整段防截断) / IndexTTS / Kaggle 回退
  │        └─ 产出：output/voice.wav + output/timeline.json（逐句/逐幕时间戳）
  │
  ├─▶ [DH, 可选] pipeline/digital_human.mjs ──▶ pipeline/digital_human/run.py
  │        ├─ Kaggle T4×2 LatentSync 1.5（指纹复用 + 排队取消重试 + 下载 4 次退避重试）
  │        └─ 产出：output/avatar.mp4 + output/digital-human.json
  │
  ├─▶ [03] pipeline/03_timeline.mjs
  │        ├─ 对齐语音真时长(30fps) + 合并<0.8s短幕 + emphasisCues锚定 + 补图 + 响应式字幕/安全区避让
  │        └─ 产出：output/props.json + output/subtitles.ass + output/subtitles.srt
  │
  ├─▶ [04] pipeline/04_render.mjs ──▶ Remotion 4 (`remotion/src/Root.tsx` → `OralVideo` / `NarratedVideo`)
  │        └─ 产出：output/slides.mp4 (H.264 CRF 18)
  │
  ├─▶ [05] pipeline/05_compose.mjs ──▶ FFmpeg
  │        └─ 两遍 `loudnorm` (-16 LUFS) 混音 + libass 烧录字幕 + 可选外叠数字人 ──▶ output/final.mp4
  │
  └─▶ [06] pipeline/06_qa.mjs ──▶ FFprobe / FFmpeg (`pipeline/qa-checks.mjs`)
           └─ 音画时长差 / 首尾黑帧 / 响度复检 + 3×3 关键帧拼图 ──▶ output/qa-report.json + qa-contact-sheet.jpg
```

- **单次运行隔离目录**：每次完整任务在 `output/runs/<runId>/` 下保存独立中间产物与成片，并在成功/预览时同步回全局 `output/`。
- **双入口共用同一条流水线**：Web 控制台（`server.mjs`）与 Agent CLI（`agent/run.mjs` → `POST /api/agent/run`）共用上述脚本与 `output/` 目录。

---

## 三、按任务定位文件（Task → File 速查表）

| 你想改什么 | 直接去看这些文件 | 先跳过哪些文件 |
| :--- | :--- | :--- |
| **改分镜结构、10 角色 × 24 变体、转场/焦点/节奏枚举** | `pipeline/plan.mjs`, `pipeline/prompts/director.v1.md`, `remotion/src/types.ts`, `agent/schema.json` | `server.mjs`, `02_tts.py` |
| **改内置 AI 分镜 / 模型截断 / 动效编排 / Prompt 规则** | `pipeline/ai.mjs`, `pipeline/motion.mjs`, `pipeline/prompts.mjs`, `pipeline/prompts.json`, `admin.*` | `remotion/`, `photos.mjs` |
| **改本地规则分镜（无 AI Key 时的启发式分组）** | `pipeline/01_storyboard.mjs`, `pipeline/plan.mjs`, `pipeline/curated.mjs`, `assets/curated/domain-rules.json` | `ai.mjs`, `02_tts.py` |
| **改搜图关键词提取、图源筛选、横竖屏得分、避开带字图片或图源拉黑库** | `pipeline/photo-query.mjs`, `pipeline/photos.mjs`, `pipeline/photo-blacklist.mjs`, `pipeline/curated.mjs`, `assets/curated/curated-people.json`, `pipeline/photo_text_score.py`, `pipeline/net-guard.mjs` | `remotion/`, `02_tts.py` |
| **改中文标题断行规则（必须三端同步）** | `pipeline/title-break.mjs`, `title-break.js`, `remotion/src/narrated/titleBreak.ts` | 其余渲染组件 |
| **改 TTS 配音、CosyVoice 防截断或幕间底噪过渡** | `pipeline/02_tts.mjs`, `pipeline/02_tts.py`, `pipeline/scripts/cosyvoice_nosplit.py`, `pipeline/scripts/cosyvoice3_worker.py`, `pipeline/tts/config.json` | `remotion/`, `photos.mjs` |
| **改数字人算力调度（AutoDL 弹性部署 HeyGem / Kaggle 兜底）与动态出镜编排** | `pipeline/digital_human.mjs`, `pipeline/digital_human/providers/{base,autodl-pro,kaggle-latentsync}.mjs`, `pipeline/digital_human/autodl_heygem_worker.py`, `pipeline/avatar-staging.mjs`, `remotion/src/narrated/{avatarStaging.ts,AvatarLayer.tsx,NarratedVideo.tsx}` | `photos.mjs`, `variants.tsx` |
| **改字幕样式/位置、安全区避让、跨平台字体、ASR 对齐、BGM 闪避混音与 QA 自愈** | `pipeline/safe-zones.mjs`, `pipeline/bgm.mjs`, `pipeline/props-shared.mjs`, `pipeline/fonts.mjs`, `pipeline/asr.mjs`, `pipeline/asr_align.py`, `pipeline/audio-post.mjs`, `pipeline/03_timeline.mjs`, `pipeline/05_compose.mjs`, `pipeline/04b_cover.mjs`, `pipeline/05b_publish_pack.mjs`, `pipeline/qa-checks.mjs`, `pipeline/06_qa.mjs`, `pipeline/qa-repair.mjs` | `01_storyboard.mjs`, `02_tts.py` |
| **改存储运维清理、多集归档与剧集契约** | `pipeline/maintenance.mjs`, `pipeline/episodes.mjs`, `pipeline/contracts.mjs`, `pipeline/channels.mjs` | `remotion/`, `02_tts.py` |
| **改多画幅比例、安全区布局、路径解析与私有配置脱敏** | `pipeline/config.mjs`, `pipeline/private.mjs`, `config/private.example.json` | `02_tts.py`, `photos.mjs` |
| **改画面视觉主题、风格包系统、24 变体排版、卡点高亮或转场动效** | `remotion/src/theme.ts`, `StyleContext.tsx`, `pipeline/style-packs.mjs`, `styles/packs/*.json`, `narrated/{tokens,layoutBox,sceneMotion,SceneShell,NarratedVideo,Masthead,parts,layouts,variants}.tsx` | `pipeline/02_tts.py` |
| **改 Agent 无头运行协议与 Job Spec 校验** | `agent/run.mjs`, `agent/schema.json`, `server/services/runner.mjs`, `server/routes/run.mjs` | `app.js`, `remotion/` |
| **改安装引导、环境体检与跨机迁移检测** | `scripts/preflight.mjs`, `scripts/bootstrap.mjs`, `scripts/install-kaggle-cli.mjs`, `doctor.mjs`, `setup.*` | `remotion/` |

---

## 四、大文件速查锚点（避免通读全文）

### 1. `server/` 模块化结构（原 `server.mjs` 4,929 行已按层拆分，保持零第三方依赖）

| 模块路径 | 职责分区 | 关键导出 / 路由 |
| :--- | :--- | :--- |
| `server.mjs` & `server/app.mjs` | 启动入口 & HTTP 装配器 | `createAppServer`、CORS/OPTIONS、`/` → `/setup` 重定向、路由链分发 |
| `server/context.mjs` | 共享常量、路径、状态与工具（Layer 0） | `STYLE_IDS`、`ASPECT_RATIO_IDS`、`state`、脚本/系列读写、`readBody`/`sendJson`/`serveFile`、`probeDuration` |
| `server/services/config-env.mjs` | 配置持久化、环境体检与 VoiceStudio 管理 | `currentConfigs`、`saveConfig`、`probeVoiceStudio`、`envStatus`、`setupDetect`、`saveSetup`、`workbuddyPublic` |
| `server/services/media.mjs` | 素材管理、网络搜图、版式模板与防 SSRF 代理 | `listMaterials`、`searchSceneNetwork`、`setSceneNetworkPhoto`、`setSceneLayout`、`proxyImage` |
| `server/services/plan-motion.mjs` | 分镜状态、外部方案导入、单幕导演微调与动效预览 | `storyboardStatus`、`runStoryboardPrep`、`importPlan`、`updateSceneDirector`、`autoMotionAction`、`renderSceneStill` |
| `server/services/runner.mjs` | 流水线任务调度、断点复用与控制台 `bootstrap` | `startJob`、`startAgentJob`、`executeJob`、`prepareJobReuse`、`computeRunPlan`、`bootstrap` |
| `server/routes/setup-admin.mjs` | 系统引导、全局配置、AI 与 Prompt 调试接口 | `/api/bootstrap`, `/api/setup*`, `/api/config`, `/api/ai`, `/api/prompts*`, `/api/voicestudio/*`, `/api/script`, `/api/series`, `/api/layout-presets*` |
| `server/routes/episodes.mjs` | 频道/剧集/队列、QA 报告与自愈、单句试听、AutoDL 状态与存储清理接口 | `/api/channels*`, `/api/episodes*`, `/api/episodes/:id/qa*`, `/api/queue*`, `/api/tts/preview-sentence`, `/api/digital-human/autodl/*`, `/api/maintenance/*` |
| `server/routes/media.mjs` | 音色/头像/素材上传、单幕配图/布局与图源黑名单接口 | `/api/voices/*`, `/api/avatars*`, `/api/materials/*`, `/api/scene/photo`, `/api/scene/network/*`, `/api/photos/blacklist*`, `/api/layout/templates*`, `/api/scene/layout` |
| `server/routes/plan.mjs` | 分镜准备、外部方案导入导出、单幕导演微调与动效预览 | `/api/storyboard*`, `/api/plan*`, `/api/scene/director`, `/api/motion*`, `/api/scene/still` |
| `server/routes/run.mjs` | 流水线运行、Agent 入口、历史任务与 SSE 事件流 | `/api/run*`, `/api/agent/run`, `/api/runs*`, `/api/events` |
| `server/routes/static.mjs` | 运行媒体流与控制台原生 ESM 静态资源 | `/media/*`, `/assets/avatar/*`, `/ui/*.js`, `/favicon.ico`, `index.html`/`setup.html`/`admin.html` |

### 2. 前端原生 ESM 面板模块地图（`app.js` + `ui/*.js`，零构建步骤）

| 模块路径 | 职责分区 | 关键函数与导出 |
| :--- | :--- | :--- |
| `ui/state.js` | 共享状态、核心常量、布局归一化与 `uiHooks` 注册器 | `state`、`uiHooks`、`registerUiHooks`、`normalizeLayout`、`computeSafeBox`、`ASPECT_PRESETS`、`switchTab`、`api`、`toast` |
| `ui/script-voice.js` | Step 01 创作、系列名、逐句预览与 Step 02 配音控制 | `handleScriptChanged`、`previewSeriesCopy`、`renderProviders`、`renderAdvanced`、`saveTrim`、`renderAiConfig` |
| `ui/preview-layout.js` | Step 03 画面预览画布、安全区叠加、布局编辑、素材与网络选图拉黑 | `previewCanvasMetrics`、`previewSceneHtml`、`safeZoneOverlayHtml`、`renderLayoutPanel`、`renderStyleGrid`、`renderMaterials`、`blacklistNetworkCandidate` |
| `ui/motion-plan.js` | 动效工坊、Prompt 规则卡片与抽屉、外部导演与风格包交互 | `renderMotionLab`、`applyMotion`、`renderPromptRulesCard`、`loadPromptDebug`、`importPlanFile`、`confirmStoryboardReset` |
| `ui/run-queue.js` | Step 04 运行台、双母版/封面切换、QA 拼图/修复建议与 Step 05 运行历史 | `payload`、`saveAll`、`startRun`、`renderResultMastersAndCovers`、`renderQaCard`（含 `qaAutoRepairBtn`）、`connectEvents`、`loadHistory` |
| `ui/episodes-channels.js` | 频道模板、剧集管理、批量队列、人工审片打回、发布文案复制与存储清理 | `selectEpisode`、`openChannelModal`、`submitBatchEnqueue`、`submitEpisodeReview`、`refreshStorageStats`、`runMaintenanceCleanup`、`bindM1` |
| `app.js` | 精简 ESM 入口，装配 `uiHooks`、全局事件与初始化 | `registerUiHooks(...)`、`bind()`、`init()` |

### 3. 其他中等体量核心文件索引

- `remotion/src/narrated/variants.tsx`（1,839 行）：24 种变体渲染组件按 `VariantId` 一一对应（`hero-backdrop` → `HeroBackdropLayout` 等），共享原子组件全部在 `remotion/src/narrated/parts.tsx`（906 行，`TitleBar`、`Headline`、`<HighlightedText>`、`PhotoLayer` 等）。
- `pipeline/02_tts.py`（1,762 行）：前半段为多引擎 TTS 推理封装，后半段包含 `_synthesize_room_tone_bed`、`_equal_power_join`、`_insert_page_pauses`、`pad_append` 等音频后处理与自然底噪衔接逻辑。
- `pipeline/photos.mjs`（1,085 行）：包含 `classifyOrientation`、`orientationScore`、百度 / Openverse / Wikimedia Commons / Wikipedia `pageimages` 四源检索、`textMetaPenalty` / `scoreCandidateBuffers` / `rankCandidatesWithTextScores` 避字评分及 `assets/photos/manifest.json` 版权登记。

---

## 五、核心数据契约与不变量（改代码必守）

1. **`scriptHash` 防错配机制**：取文案去除全部空白后的 SHA-1 前 16 位；`output/slides.json`、`output/plan.json`、`output/props.json`、`pipeline/photo-overrides.json`、`pipeline/scene-layouts.json` 与 `input/series.json`（自动系列）均绑定同一 `scriptHash`，任一环节改文案或导入方案必须保持一致。
2. **协议唯一事实源与同步链路**：
   - 分镜协议核心枚举唯一事实源在 [pipeline/plan.mjs](file:///d:/oral-video-studio/pipeline/plan.mjs)：`10` 种幕角色（`ROLES`）× `24` 种变体（`VARIANT_LAYOUT`）× `7` 种转场（`TRANSITIONS`）× `5` 种焦点（`FOCALS`）× `3` 种节奏（`PACES`）。
   - 修改上述枚举或 `StyleId`（`8` 套风格）/ Job Spec 字段时，必须同步更新：`pipeline/prompts/director.v1.md`、`remotion/src/types.ts`、`remotion/src/narrated/variants.tsx`（或 `SceneShell.tsx` / `theme.ts`）、`agent/schema.json`，并运行 `npm test` 通过 `tests/contracts.test.mjs`。
3. **标题断行三端同源**：`pipeline/title-break.mjs`、`title-break.js`、`remotion/src/narrated/titleBreak.ts` 保持等价断点算法，受 `tests/title-break.test.mjs` 约束；修改断行规则须三处同改。
4. **多画幅比例与素材朝向**：
   - `ASPECT_PRESETS`（`pipeline/config.mjs`）：`9:16`（1080×1920）、`3:4`（1080×1440）、`16:9`（1920×1080）、`1:1`（1080×1080）；Remotion `Root.tsx` 通过 `calculateMetadata` 动态设置画布宽高，`tokens.ts` 的 `canvasMetrics()` 自适应字体与边距，默认全屏铺底素材按画布主轴切换。
   - `PHOTO_ORIENTATIONS`：`auto`（随画幅自动匹配横/竖/均衡） / `portrait` / `landscape` / `any`。
   - `avoidTextPhotos`：布尔开关（默认 `true`），通过元数据降权 + `pipeline/photo_text_score.py`（RapidOCR + 启发式兜底）过滤高文字占比候选图。
5. **零根目录 npm 依赖 & 跨机路径**：根目录 `package.json` 严禁添加第三方 `dependencies`（Remotion 依赖严格隔离在 `remotion/`）；二进制路径统一经 `pipeline/config.mjs` 的 `paths` 与 `pipeline/private.mjs` 读取，Python 子进程注入 `PYTHONUTF8=1` 与 `PYTHONIOENCODING=utf-8`。
6. **隐私边界**：`config/private.json`、`.env`、`config/.kaggle/`、个人运行态 `pipeline/*.json` 及 `assets/*` 绝不入库；服务端对外吐出配置必须经过 `maskedPrivate()` 脱敏（详见 [.agents/rules/privacy-and-git-hygiene.md](file:///d:/oral-video-studio/.agents/rules/privacy-and-git-hygiene.md)）。

---

## 六、目录与测试矩阵

### 1. 测试覆盖矩阵（`tests/*.test.mjs`，零外部依赖 `node --test`）

| 测试文件 | 覆盖范围 |
| :--- | :--- |
| `tests/plan.test.mjs` | `plan.mjs` 角色×变体校验、`normalizePlanDetailed` 纠错与 `warnings`、时间轴结构转换 |
| `tests/contracts.test.mjs` | `plan.mjs` ↔ `prompts/director.v1.md` ↔ `remotion/src/types.ts` ↔ `agent/schema.json` ↔ `props` 脚本契约一致性 |
| `tests/props-shared.test.mjs` | `props-shared.mjs` 的 `alignEmphasisCues` 三档时间轴锚定与 `resolveSeriesTitle` |
| `tests/ai-planner.test.mjs` | `ai.mjs` 统一导演输入格式、`extractJsonObject()` `<think>`/Markdown 容错、截断重试与 `maxTokens` 升级 |
| `tests/photo-query.test.mjs` | `photo-query.mjs` 中文优先词抽取、首尾幕主题贴合、引导词过滤 |
| `tests/photo-text-filter.test.mjs` | `photo_text_score.py` + `photos.mjs` 元数据/OCR/启发式三层避字过滤与软兜底 |
| `tests/aspect-orientation.test.mjs` | `ASPECT_PRESETS`、`PHOTO_ORIENTATIONS`、`classifyOrientation` 与 `orientationScore` |
| `tests/net-guard.test.mjs` | `net-guard.mjs` 私有 IP / 回环 / IPv6 映射拦截与重定向 SSRF 防护 |
| `tests/title-break.test.mjs` | 中文标题三端同源语义断行 |
| `tests/tts-guard.test.mjs` | CosyVoice3 尾句截断保护、无切片参数与幕间底噪合成过渡 |
| `tests/digital-human-notebook.test.mjs` | Kaggle LatentSync 1.5 Notebook 参数与驱动脚本契约 |
| `tests/curated.test.mjs` | `assets/curated/` 领域规则与精选人物包加载、匹配及异常兜底 |
| `tests/server-modular.test.mjs` | `server/` 模块化结构及 HTTP 路由分发、脱敏与 SSRF 防护集成验证 |
| `tests/audio-font-asr.test.mjs` | 两遍 `loudnorm` 测量与滤波、跨平台字幕字体探测及 ASR 词级时间轴对齐 |
| `tests/style-packs.test.mjs` | `styles/packs/*.json` 风格包校验、`resolvePropsStyle` 与 `/api/style-packs*` 闭环 |
| `tests/qa.test.mjs` | `06_qa.mjs` / `qa-checks.mjs` 黑帧/音画差/响度/缺图/单幕静止/安全区碰撞/每幕首帧拼图与 `repairHints` |
| `tests/qa-repair.test.mjs` | `auditScenePacing`、`auditSafeZoneCollisions`、`generateSceneContactSheet`、`applyQaActionToEpisode` 全阶段自愈与 CLI/HTTP 闭环 |
| `tests/archive-blacklist.test.mjs` | `maintenance.mjs` 过期中间文件清理、`photo-blacklist.mjs` 图源过滤 API 及 `/ui/*.js` 静态路由防护 |
| `tests/golden-regression.test.mjs` | 2 条黄金文案全离线端到端回归（`01_storyboard → 01b → 03_timeline 双母版 → 封面规格 → 发布包 → QA 自愈`） |

### 2. 标准校验命令（每次改动后必跑）

```powershell
# 1. Node 全量语法 + Remotion TypeScript 类型 + Python 字节码检查
npm run check

# 2. 前端原生控制台 JS 语法检查
node --check app.js

# 3. 运行全部单元测试（29 文件 / 126 用例）
npm test

# 4. 单独运行黄金文案离线回归门禁
npm run test:golden
```
