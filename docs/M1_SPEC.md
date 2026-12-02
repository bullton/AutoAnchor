# M1 实施规格书：双模式底座 + 多集队列 + WorkBuddy 工具链

> **对应总路线**：[PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) · **阶段 M1**  
> **状态**：M1.1–M1.6 已全部完成并验收通过（`2026-12-02`）  
> **前置约束**：遵守 [AGENTS.md](file:///d:/oral-video-studio/AGENTS.md) 全部红线（零根目录 npm 依赖、跨机路径可移植、私有配置脱敏、契约同步）。

---

## 一、目标与非目标（Scope）

### In Scope（M1 必须交付）
1. **双运行模式开关（`standalone` / `agent`）**：支持独立模式与 WorkBuddy Agent 驱动模式切换；Agent 模式下无需配置项目内 LLM Key，WebUI 聚焦配置、实时监控、事后审片与调试。
2. **频道模板（`Channel Kit`）**：团队可 Git 共享的频道生产标准配置（`channels/<channelId>.json`）。
3. **剧集独立工作区（`Episode Workspace`）**：每集独立目录 `episodes/<channelId>/<episodeId>/` 与状态机，彻底消除多期并行覆盖，同时保持对旧版单集 `input/script.txt` / `output/` 与 `npm run make` 的向下兼容。
4. **6 大 AI 认知契约收口（`pipeline/contracts.mjs`）**：统一契约结构、版本号与归一化校验，支持外部 Agent 直接注入动效与发布文案等契约。
5. **持久化 FIFO 批量任务队列**：替代 [server/services/runner.mjs](file:///d:/oral-video-studio/server/services/runner.mjs) 的单任务排他锁，支持多集连续入队、失败隔离、重启恢复与 SSE 实时同步。
6. **WorkBuddy 细粒度 CLI 与文档更新**：新增 `agent/cli.mjs`，默认执行 **全自动直出 SOP**（保留可选 `--stop-at preview` 调试开关），同步更新 [SKILL.md](file:///d:/oral-video-studio/SKILL.md) 与 [agent/schema.json](file:///d:/oral-video-studio/agent/schema.json)。
7. **WebUI 双模式与队列/剧集面板**：改造 [index.html](file:///d:/oral-video-studio/index.html)、[app.js](file:///d:/oral-video-studio/app.js)、[styles.css](file:///d:/oral-video-studio/styles.css)。

### Out of Scope（M1 明确不做，留待 M2–M5）
- 不做双母版并行渲染（`9:16` + `3:4` 方案 B）、Remotion 自动封面、三平台安全区遮罩与 BGM 闪避混音（归属 **M2**）。
- 不做句级 TTS 缓存与频道读音词典（归属 **M2**）。
- 不做 AutoDL 弹性部署（HeyGem）接入、样片传输调研与分镜级动态数字人位置/大小补间（归属 **M3**）。
- 不做群 Webhook 通知与前端 `app.js` 全量拆文件重构（通知移至远期，`app.js` 拆分归属 **M4**）。

---

## 二、核心概念与目录规范

### 1. 频道模板（`channels/<channelId>.json`）
可提交至 Git 供小团队共享复用的标准配置包（严禁包含密钥或本机绝对路径），默认提供 `channels/default.json`：

```json
{
  "version": 1,
  "id": "default",
  "name": "默认口播频道",
  "styleId": "amber",
  "stylePack": "",
  "aspectRatio": "9:16",
  "targets": ["9:16"],
  "photoOrientation": "match",
  "avoidTextPhotos": true,
  "mastheadMode": "first",
  "motion": "standard",
  "voiceProfile": {
    "provider": "voicestudio",
    "voice": "",
    "gapSeconds": 0.26,
    "leadIn": 0.25,
    "tighten": true
  },
  "digitalHuman": {
    "enabled": false,
    "reference": "",
    "variant": "closeup"
  },
  "safeZone": "tri-platform",
  "pronunciationDict": {},
  "promptRules": {
    "global": "",
    "storyboard": "",
    "motion": ""
  }
}
```

> 说明：M1 先保留 `targets` 数组字段供后续 M2 扩展为 `["9:16", "3:4"]`；M1 执行时仍按单画幅 `aspectRatio` 渲染，确保与现行流水线无缝衔接。

### 2. 剧集独立工作区（`episodes/<channelId>/<episodeId>/`）
每期视频拥有自包含目录（由 `OD_EPISODE_DIR` / `OD_OUTPUT_DIR` 驱动）：

```text
episodes/<channelId>/<episodeId>/
  ├── episode.json                # 元信息：id, channelId, title, status, scriptHash, createdAt, updatedAt, activeRunId, error
  ├── script.txt                  # 本期文案（一行一句）
  ├── series.json                 # 本期系列名 / 副标题
  ├── contracts/                  # 6 大 AI 认知契约落盘区
  │     ├── script.review.json    # CP1 口播预检（可选）
  │     ├── plan.json             # CP2 导演分镜（storyboard.plan.v1）
  │     ├── motion.json           # CP3 逐幕动效（motion.plan.v1）
  │     ├── media.review.json     # CP4 视觉选图复核（可选）
  │     ├── publish.json          # CP5 三平台发布文案（可选）
  │     └── qa.action.json        # CP6 QA 诊断修补指令（可选）
  ├── review.json                 # WebUI 事后人工审片意见（逐幕打回原因 / 备注）
  ├── artifacts/                  # 本期流水线产物（对应传统 output/：slides.json, props.json, voice.wav, timeline.json, subtitles.*, slides.mp4, final.mp4, qa-report.json, qa-contact-sheet.jpg）
  └── deliverables/               # 最终交付区（M1 放 final.mp4 + subtitles.srt + qa-report.json；M2 扩展双母版与封面）
```

### 3. 新旧兼容边界（Legacy Compatibility Bridge）
为保证零破坏性迁移，M1 明确「全局桌」与「独立房」的隔离规则：
1. **后台队列永远运行在剧集独立目录**：队列执行器启动子进程时注入 `OD_OUTPUT_DIR=<episodeDir>/artifacts` 与 `OD_EPISODE_DIR=<episodeDir>`，绝不写入全局 `input/script.txt` 或全局 `output/`。
2. **WebUI 预览态与运行态隔离**：WebUI 顶部选择某一个 `activeEpisode` 进行调试、预览或事后审片时，单幕接口优先读写该剧集的 `contracts/` 与 `artifacts/`；后台队列正在跑第 2、3 期时互不覆盖。
3. **向下兼容旧命令与现有单测**：
   - 未指定 `--episode` 时，现有 `npm run make` / `npm run storyboard` / `npm run tts` 等脚本以及不带 `channelId`/`episodeId` 的传统 `POST /api/run`、`/api/agent/run` 照常读取 `input/script.txt` 与 `output/`（或自动创建一个同步镜像剧集）；
   - 现有 16 个单测文件（`tests/*.test.mjs`）必须 100% 继续通过。

### 4. `.gitignore` 隐私边界补充（实施 M1.1 时写入）
在 [`.gitignore`](file:///d:/oral-video-studio/.gitignore) 中补充：
- `episodes/`
- `deliverables/`
- `output/queue.json`
而 `channels/default.json` 作为团队共享模板允许入库，且校验器必须拒绝写入任何密钥或本机绝对路径。

---

## 三、双运行模式设计（`standalone` vs `agent`）

### 1. 配置与环境变量
在 [pipeline/private.mjs](file:///d:/oral-video-studio/pipeline/private.mjs) 的 `EMPTY` 与 [config/private.example.json](file:///d:/oral-video-studio/config/private.example.json) 新增：
```json
{
  "runtime": {
    "mode": "agent",
    "defaultChannel": "default"
  }
}
```
- 默认运行模式为 `agent`（WorkBuddy 驱动模式）；环境变量 `OD_RUNTIME_MODE=agent`（或 `standalone`）优先级高于 `config/private.json`。
- 同目录单实例保护（`output/.server.lock`）：启动 `server.mjs` 时若检测到已有存活实例正在运行或排队任务（`busy: true`），拒绝启动新实例并保留现有队列；若已有实例完全空闲（`busy: false`），则先优雅关闭旧空闲实例再接管端口。
- `maskedPrivate()` 与 `/api/bootstrap` 返回 `runtime` 状态，供前端与 CLI 感知当前运行模式。

### 2. 模式行为差异矩阵

| 能力点 | `standalone`（独立运行模式） | `agent`（WorkBuddy 驱动模式） |
| :--- | :--- | :--- |
| **首次配置 / 环境校验** | 若开启 AI 分镜则检查 `ai.apiKey` / `keyEnv` | **不要求项目内 AI Key**，缺失 AI Key 不报警告 |
| **AI 分镜 / 动效 / 预检** | 服务端调用 `pipeline/ai.mjs` / `motion.mjs` 请求配置的 OpenAI 兼容接口 | 默认使用宿主 Agent 经 `agent/cli.mjs` 写入的契约；若无外部契约则走本地规则分镜兜底，**不强制触发内置 LLM** |
| **WebUI 界面呈现** | 全功能面板（含内置 AI 接口地址/模型/Key 表单与“AI 自动编排”按钮） | 顶部展示「Agent 驱动模式」徽章；收起/折叠内置 AI Key 表单；AI 卡片显示当前宿主 Agent 写入的契约摘要与时间戳 |
| **WebUI 核心高频职责** | 文案创作、配音、画面预览、运行与历史回放 | **频道配置、批量队列实时监控、成片与 QA 拼图审片、单幕样式/布局调试与审片打回（写入 `review.json`）** |

---

## 四、6 大 AI 认知契约统一规范（`pipeline/contracts.mjs`）

所有契约由 `pipeline/contracts.mjs` 提供统一 `normalize*` / `validate*` 校验函数，无论由内置 AI 还是 WorkBuddy Agent 产出，均通过同一套入口校验并绑定 `scriptHash`：

| 编号 | 契约版本标识 | 文件名 | 核心结构与用途 | 兼容性说明 |
| :---: | :--- | :--- | :--- | :--- |
| **CP1** | `script.review.v1` | `script.review.json` | `{ version, scriptHash, hookScore, risks: [{ lineIndex, type, word, suggestion }], polyphones: [{ word, reading }], cleanedLines: string[] }` | 可选契约；缺省直接放行原文 |
| **CP2** | `storyboard.plan.v1` | `plan.json` | 复用 [pipeline/plan.mjs](file:///d:/oral-video-studio/pipeline/plan.mjs) 的 `PLAN_VERSION`、`normalizePlanDetailed()`、`scenes[]`；预留可选 `bgmMood` 与每幕可选 `avatar` 对象供 M2/M3 使用 | 完全向后兼容现有 `output/plan.json` |
| **CP3** | `motion.plan.v1` | `motion.json` | `{ version, scriptHash, theme, summary, assignments: { [sceneId]: recipeId }, recipes: { [recipeId]: Recipe } }` | 与 [pipeline/motion.mjs](file:///d:/oral-video-studio/pipeline/motion.mjs) 的 `normalizeMotionConfig()` 对齐；存在且 `scriptHash` 匹配时跳过内置 LLM 请求 |
| **CP4** | `media.review.v1` | `media.review.json` | `{ version, scriptHash, overrides: [{ sceneId, action: "keep" \| "replace" \| "reject", newQuery?, localPath?, reason? }] }` | 供 WorkBuddy 多模态看图后写入替换/重搜指令 |
| **CP5** | `publish.pack.v1` | `publish.json` | `{ version, scriptHash, platforms: { xiaohongshu: { title, body, tags }, wechat_channels: { title, shortDesc, tags }, douyin: { title, hashtags, pinnedComment } } }` | M1 负责存储与预览展示，M2 自动随双母版打包至 `deliverables/` |
| **CP6** | `qa.action.v1` | `qa.action.json` | `{ version, runId, diagnosis, actions: [{ sceneId?, stage: "media" \| "motion" \| "layout" \| "storyboard", patch }] }` | 记录 Agent 根据 QA 报告自动发起的定向修复动作 |

---

## 五、持久化批量队列与服务端接口

### 1. 状态机定义

```text
Episode 状态机：
  draft ──▶ planned ──▶ queued ──▶ running ──▶ qa_review ──▶ ready ──▶ published
                          │            │            │
                          └──▶ error ◀─┴────────────┘  (审片打回可退回 draft / planned 重新入队)

Queue Item 状态机：
  queued ──▶ running ──▶ done
                │
                ├──▶ error     (单条失败仅标记本条，自动推进下一条 queued)
                └──▶ canceled
```

### 2. 队列持久化与恢复（`server/services/queue.mjs`）
- 持久化文件：`output/queue.json`（原子写入：`writeFileSync` 临时文件后 `renameSync`，避免并发写坏）。
- **串行调度循环**：移除 `/api/run` 与 `/api/agent/run` 原有的「已有任务运行即返回 409」限制；改为写入队列并立即返回 `202 Accepted`（含 `queueItemId` 与排队位次 `position`）。
- **重启自愈**：服务启动加载 `output/queue.json` 时，若发现上次异常退出遗留的 `status === "running"` 条目，自动标记为 `error`（原因：`服务意外重启中断`），防止队列永久死锁。
- **实时广播**：通过 SSE `/api/events` 新增 `queue` 与 `episode` 事件推送，WebUI 实时刷新队列进度与剧集状态。

### 3. 新增服务端路由（`server/routes/episodes.mjs` + `server/routes/run.mjs`）
- `GET /api/channels` · `POST /api/channels` · `GET/PUT/DELETE /api/channels/:id`
- `GET /api/episodes` · `POST /api/episodes` · `GET/PATCH/DELETE /api/episodes/:id`
- `POST /api/episodes/:id/contracts`（按契约类型校验写入 `contracts/*.json`，若包含 `plan.json` 则联动刷新预览 `props.json`）
- `POST /api/episodes/:id/review`（WebUI 提交审片意见至 `review.json`，支持标记打回幕与状态变更）
- `GET /api/queue` · `POST /api/queue/enqueue`（支持单条或数组批量入队）· `POST /api/queue/:itemId/cancel` · `POST /api/queue/:itemId/retry`

---

## 六、WorkBuddy 细粒度 CLI 与默认全自动 SOP

### 1. `agent/cli.mjs` 子命令集（统一 JSON / NDJSON 输出）
保留 `agent/run.mjs` 向下兼容，同时新增面向宿主 Agent 分步协作的 `agent/cli.mjs`：

| 子命令 | 用途 | 核心参数与输出 |
| :--- | :--- | :--- |
| `inspect-context` | 一次读全环境上下文 | `[--channel <id>] [--episode <id>]` → 输出当前频道模板、可用音色/数字人/风格包列表、队列概览、未处理审片打回列表 |
| `create-episode` | 新建独立剧集工作区 | `--channel <id> --script-file <path> [--title <str>] [--tagline <str>]` → 输出 `{ episodeId, scriptHash, sentences, dir }` |
| `apply-contracts` | 写入 Agent 推理出的契约 | `--episode <id> [--review <file>] [--plan <file>] [--motion <file>] [--media-review <file>] [--publish <file>]` → 校验落盘并生成 `props.json` 预览稿与 `warnings` |
| `inspect-media` | 供多模态复核搜图结果 | `--episode <id>` → 返回每幕当前配图绝对路径、来源、尺寸及候选列表 |
| `enqueue` | 提交确定性出片任务 | `--episode <id> [--wait] [--stop-at preview] [--force-all]` → 入队执行；默认直出，传 `--wait` 时逐行输出 NDJSON 进度直至完成 |
| `queue-status` | 查询队列与任务进度 | `[--episode <id>]` → 返回实时队列与单集状态 |
| `inspect-qa` | 读取成片 QA 结果与拼图 | `--episode <id>` → 返回 `qa-report.json`、`qa-contact-sheet.jpg` 路径及交付文件清单 |

### 2. WorkBuddy 默认全自动直出 SOP（写入新版 `SKILL.md`）
1. **读上下文**：调用 `node agent/cli.mjs inspect-context --channel <id>` 获取该频道标准、音色/数字人状态与风格约束。
2. **创建剧集**：调用 `node agent/cli.mjs create-episode` 生成 `episodeId` 与编号句子列表 `sentences[]`。
3. **宿主 Agent 推理生成契约**：WorkBuddy 使用当前会话模型直接产出 `storyboard.plan.v1`、`motion.plan.v1` 与 `publish.pack.v1`（及可选 `script.review.v1`）。
4. **校验落盘与默认直出**：调用 `apply-contracts` 校验写入（WebUI 同步可见），随即调用 `enqueue --episode <id> --wait` 排队跑完 TTS → 数字人 → 时间轴 → 渲染 → 合成 → QA（仅在显式调试时传 `--stop-at preview` 暂停）。
5. **自动验收交付**：调用 `inspect-qa` 核验结果；若用户事后在 WebUI 提交了 `review.json` 打回意见，下次对话只需 `inspect-context` 读取打回意见并增量修补重入队即可。

---

## 七、分批实施顺序与验收门禁（Batches M1.1 → M1.5）

| 批次 | 实施内容 | 涉及文件 | 批次验收门禁 |
| :---: | :--- | :--- | :--- |
| **M1.1** | 运行模式开关 + Channel Kit + Episode 工作区 + `.gitignore` | `pipeline/private.mjs`, `config/private.example.json`, `pipeline/channels.mjs`, `channels/default.json`, `pipeline/episodes.mjs`, `.gitignore` | 新增 `tests/channels-episodes.test.mjs`，`npm run check` & `npm test` 全绿 |
| **M1.2** | 6 大认知契约归一化 + `motion.mjs` 外部注入支持 | `pipeline/contracts.mjs`, `pipeline/plan.mjs`, `pipeline/motion.mjs`, `pipeline/01_storyboard.mjs`, `pipeline/01b_preview_props.mjs`, `pipeline/03_timeline.mjs` | 扩展 `tests/contracts.test.mjs`，验证 `motion.plan.v1` 注入跳过内置 LLM |
| **M1.3** | 持久化 FIFO 批量队列 + `/api/channels` / `/api/episodes` / `/api/queue` 路由 | `server/services/queue.mjs`, `server/services/runner.mjs`, `server/routes/episodes.mjs`, `server/routes/run.mjs`, `server/app.mjs`, `server/context.mjs` | 新增 `tests/queue.test.mjs`，验证多集排队、单条失败隔离、重启恢复与原有 16 单测零退化 |
| **M1.4** | `agent/cli.mjs` 细粒度工具链 + `agent/schema.json` + 重写 `SKILL.md` | `agent/cli.mjs`, `agent/run.mjs`, `agent/schema.json`, `SKILL.md` | 新增 `tests/dual-mode-cli.test.mjs`，无内部 AI Key 下用 CLI 跑通创建→应用契约→入队→QA 查询 |
| **M1.5** | WebUI 双模式适配 + 频道/剧集/批量队列/审片面板 + 联调收口 | `index.html`, `app.js`, `styles.css` | `npm run check`、`node --check app.js`、`npm test` 全绿；端到端实测连续入队 3 篇文案自动出片且不互相覆盖 |
| **M1.6** | 实战修正与收口补丁（首帧即封面、审图前置与缓存失效、审片自动消警、版式与红线对齐） | `remotion/src/narrated/{sceneMotion,SceneShell,parts,variants,Masthead,NarratedVideo}.tsx`, `pipeline/{01_storyboard,qa-checks,06_qa}.mjs`, `agent/cli.mjs`, `server/routes/episodes.mjs`, `SKILL.md` | 新增首帧非黑/缓存穿透/审片消警单测；自定义频道连续入队 3 集实测通过，成片第 0 帧可用作封面 |

---

## 八、M1.6 实战修正与收口补丁（进入 M2 前必做）

基于 M1.1–M1.5 交付后的真实成片目视检查（`qa-contact-sheet.jpg`）与 Agent 实跑复盘，在启动 M2 之前先完成以下 5 项轻量收口修正：

### M1.6.1 首帧即封面（修复第 0 帧全黑无画面，作为 M2 独立封面功能前的过渡替代）
- **现状根因**：第 0 帧仅有 `<SceneShell>` 之外的 `<Masthead>` 文字、画面几乎全黑，由 3 处入场透明叠加导致：
  1. [SceneShell.tsx](file:///d:/oral-video-studio/remotion/src/narrated/SceneShell.tsx)：`isFirst={true}` 时仅绕过了 `transition`，未绕过 `inO = interpolate(frame, [0, enterFrames], [0, 1])` 导致的 `enterStyle.opacity = 0`（或 `clipPath: inset(0 0 100% 0)`）；
  2. [parts.tsx](file:///d:/oral-video-studio/remotion/src/narrated/parts.tsx)：`PhotoLayer`（`appear = interpolate(frame, [start, start + 18], [0, 1])`）与 `PlotGrid` 在第 0 帧同样从 `opacity: 0` 淡入；
  3. [variants.tsx](file:///d:/oral-video-studio/remotion/src/narrated/variants.tsx) / [parts.tsx](file:///d:/oral-video-studio/remotion/src/narrated/parts.tsx)：首幕 `HeroBackdropLayout` / `HeroSplitLayout` / `HeroMaskLayout` 及 `TitleBar` 的标题与主体卡片在第 0 帧也从 `fadeIn(frame, ...)` 淡入。
- **实施要求**：
  1. 在 `remotion/src/narrated/sceneMotion.tsx` 的 `MotionProvider` 增加 `isFirst?: boolean` 上下文与 `useIsFirstScene()` Hook，并由 [NarratedVideo.tsx](file:///d:/oral-video-studio/remotion/src/narrated/NarratedVideo.tsx) 传入 `isFirst={sceneIndex === 0}`；
  2. `SceneShell.tsx` 当 `isFirst === true` 时首帧直接全显（跳过 `opacity: 0` / `clipPath: 100%` 入场遮罩）；
  3. `PhotoLayer` 与 `PlotGrid` 在 `useIsFirstScene() && start === 0` 时首帧 `appear = 1`（保留 Ken Burns / pan / parallax 镜头微动）；
  4. 首幕 Hook 变体（`hero-backdrop` / `hero-split` / `hero-mask`）与 `TitleBar` 在 `useIsFirstScene()` 为 `true` 时第 0 帧主图、主标题与核心装饰完整呈现，**直接具备封面构图可用性**；
  5. 在 [pipeline/qa-checks.mjs](file:///d:/oral-video-studio/pipeline/qa-checks.mjs) / [pipeline/06_qa.mjs](file:///d:/oral-video-studio/pipeline/06_qa.mjs) 增加**首帧可用性校验**（检测第 0 帧非全黑/有有效画面亮度，并顺手导出 `cover-frame0.jpg` 供快速目视或直接作临时封面）。

### M1.6.2 审图前置 + 修复 `media.review.json` 换图与缓存失效
- 调整 [SKILL.md](file:///d:/oral-video-studio/SKILL.md) 全自动 SOP 顺序：`apply-contracts` 后立即执行 `inspect-media`（多模态审图核查跑题/错人/撞图），修补完再 `enqueue` 渲染，避免成片跑完才返工；
- 修复 [pipeline/01_storyboard.mjs](file:///d:/oral-video-studio/pipeline/01_storyboard.mjs) 对 `media.review.json` 的处理：同时支持 `action: "replace"` 与 `action: "reject"`；当 `replace` 修改了 `newQuery` 但未换 `photoKey` 时，自动失效旧缓存或派生新 `photoKey`，确保强制重新抓图而非命中旧图缓存。

### M1.6.3 审片打回（`review.json`）自动消警闭环
- 当 Agent 修复被拒剧集并重新成功完成入队渲染（或通过新增 `agent/cli.mjs resolve-review --episode <id>`）后，自动将旧 `review.json` 标记 `resolved: true`，避免已修剧集永久滞留在 `pendingReviews`。

### M1.6.4 首幕版式瑕疵修复与文档红线对齐
- 修复 `terminal` 风格顶部 Masthead 长标题导致的右侧孤立 `]` 括号错位，以及 `pin-title` 模式下顶部主标与第 1 幕标题语义双重复问题；
- 补全 [SKILL.md](file:///d:/oral-video-studio/SKILL.md#L73-L74) 缺失的 `<STUDIO_ROOT>\` 前缀，并标明 6 大契约当前生效状态（`plan` / `motion` / `mediaReview` / `publish` 生效，`scriptReview` / `qaAction` 预留至后续阶段消费）。

### M1.6.5 M1 最终收口验收
- 补齐上述修正的专项单元测试（含首帧非黑校验、`media.review` 缓存穿透、`review` 消警）；
- 真机使用**自定义频道（非 `default`）**连续入队 3 篇文案跑通全自动出片，并人工抽取 3 条成片第 0 帧确认可直接作为封面。
