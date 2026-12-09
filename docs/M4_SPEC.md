# M4 实施规格书：全自动 QA 自愈闭环 + 团队复制收口

> **阶段定位**：对照 [PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) M4 阶段目标，完成生产级 QA 门禁、结构化 `repairHints[]` 与 CP6 `qa.action.v1` 自愈闭环、磁盘存储自动清理、网络搜图拉黑库、前端原生 ESM 面板模块化及黄金文案离线回归门禁。  
> **状态**：已完成并验收通过（2026-12-03）

### 验收实测结果
- `npm run check`：Node 100/100 + Remotion TypeScript + Python 8/8 通过
- `node --check app.js`：通过
- `npm test`：126/126 通过（含 `tests/qa-repair.test.mjs`、`tests/archive-blacklist.test.mjs`、`tests/golden-regression.test.mjs`）

---

## 1. 工作包拆解与验收标准

### M4.1 生产级 QA 门禁 + `repairHints[]` + CP6 `qa.action.v1` 自愈闭环
- **QA 门禁扩展**（[pipeline/qa-checks.mjs](file:///d:/oral-video-studio/pipeline/qa-checks.mjs) & [pipeline/06_qa.mjs](file:///d:/oral-video-studio/pipeline/06_qa.mjs)）：
  - **缺图检测**：在 `auditStoryboardPhotos(props)` 中精确记录 `missingPhotoScenes`（需要配图的布局幕中无 `photo` 字段）。
  - **单幕静止时长检测**（`auditScenePacing(props, { warnSeconds: 10, failSeconds: 18 })`）：校验包含帧数信息的每幕时长；`> 10s` 报 `warn`，`> 18s` 报 `fail`。
  - **三平台安全区碰撞检测**（`auditSafeZoneCollisions(props)`）：依据 `props.meta.subtitlePlacement` 与每幕生效数字人/头像矩形（借助 `avatar-staging` 与 `avatarRect`），对比 `resolveSafeZone` 遮挡框检测字幕底距越界、右侧按钮区冲突及头像遮挡面积过高。
  - **每幕首帧抽帧拼图**（`generateSceneContactSheet`）：按 `props.scenes` 累计时间轴提取每幕第 0 帧，输出 `qa-scene-sheet.jpg`（多母版为 `qa-scene-sheet.<tag>.jpg`）。
  - **结构化修复建议**（`buildRepairHints(...)`）：写入 `qa-report.json` 的 `repairHints[]` 字段，覆盖 `media` / `motion` / `layout` / `storyboard` 四个修复舞台（`stage`）。
- **CP6 自愈执行引擎**（[pipeline/qa-repair.mjs](file:///d:/oral-video-studio/pipeline/qa-repair.mjs)）：
  - `buildQaActionFromReport(qaReport, { runId })`：将 `repairHints[]` 转为标准 `qa.action.v1` 契约。
  - `applyQaActionToEpisode(episodeId, rawAction, ...)`：校验落盘 `contracts/qa.action.json`，依次自动修补 `contracts/media.review.json`、`contracts/motion.json`、`artifacts/layout-override.json`、`contracts/plan.json`（及可选拉黑规则），重置状态为 `planned` 并解除 `reject` 审片锁。
- **接口与 CLI**：
  - `GET /api/episodes/:id/qa` 增加返回 `sceneContactSheetUrl`、`sceneContactSheetPath`、`repairHints`。
  - `POST /api/episodes/:id/qa/apply-action` 支持传入 `{ qaAction }` 或 `{ fromReport: true }` 并支持 `{ enqueue: true }` 一键自愈重跑。
  - `agent/cli.mjs apply-qa-action --episode <id> [--file <file>] [--from-report] [--enqueue] [--wait]`。

### M4.2 存储运维自动清理 + 网络图源拉黑库
- **存储运维清理**（[pipeline/maintenance.mjs](file:///d:/oral-video-studio/pipeline/maintenance.mjs)）：
  - `inspectStorageStats` / `cleanupEpisodeIntermediates` / `cleanupOldEpisodes`：仅清理超期且处于 `ready`/`published` 剧集的大体积中间产物（`slides.mp4`、`slides.*.mp4`、`*.raw.wav`、`*.tmp.*`、`digital-human/`、`avatar-segments/`，可选 `tts-cache/`），严格保留 `deliverables/`、`final.mp4`、`video_*.mp4`、`contracts/`、`qa-*`、`cover*`、`props*`、`subtitles*`、`voice.wav`。
  - `pipeline/private.mjs` 与 `config/private.example.json` 同步 `maintenance: { autoCleanup: true, retentionDays: 7 }`；`server/services/runner.mjs` 完工进入 `ready` 后静默执行清理。
  - HTTP 接口：`GET /api/maintenance/storage`、`POST /api/maintenance/cleanup`；CLI：`maintenance-cleanup`。
- **网络图源拉黑库**（[pipeline/photo-blacklist.mjs](file:///d:/oral-video-studio/pipeline/photo-blacklist.mjs)）：
  - 持久化存储于 `assets/photos/blacklist.json`（纳入 `.gitignore`），支持 URL、域名（含子域名匹配）、标准标题与 hash 匹配。
  - 集成进 `pipeline/photos.mjs`（`searchPhotoCandidates` 与 `fetchMissingPhotos`），并暴露 `GET/POST/DELETE /api/photos/blacklist` 与前端选图器「拉黑」按钮。

### M4.3 黄金文案端到端离线回归集
- 固化 2 条标准黄金测试文案至 `tests/fixtures/golden-scripts/`（数据/科技口播与叙事/清单口播）。
- 新增 `tests/golden-regression.test.mjs` 与 `npm run test:golden`，在全离线无 Key 模式下端到端验证 `01_storyboard → 01b_preview_props → 03_timeline (9:16 + 3:4) → buildCoverSpecs → buildPublishPack → evaluateQaReport → applyQaActionToEpisode`。

### M4.4 前端 `app.js` 按面板拆分为原生 ESM 模块
- 保持零构建工具与零根目录依赖，通过 `server/routes/static.mjs` 暴露 `/ui/<name>.js`，`index.html` 使用 `<script type="module" src="app.js"></script>`。
- 按领域/面板拆分为 6 个模块 + 精简入口：
  - `ui/state.js`（共享状态、常量、工具函数、跨模块 hooks）
  - `ui/script-voice.js`（创作、系列名、音色管理与单句试听）
  - `ui/preview-layout.js`（画布预览、数字人布局、视觉风格、单幕布局、素材与搜图拉黑）
  - `ui/motion-plan.js`（动效工坊、Prompt 规则、外部导演方案、风格包）
  - `ui/run-queue.js`（运行台、双母版/封面、QA 拼图与自愈重跑、运行历史）
  - `ui/episodes-channels.js`（频道模板、剧集管理、批量队列、审片打回、存储清理）
  - `app.js`（ESM 入口组装与初始化）
- 更新 `scripts/check.mjs` 与前端契约测试，确保静态语法与既有红线全部延续覆盖。

### M4.5 专项测试与全量门禁
- `tests/qa-repair.test.mjs`
- `tests/archive-blacklist.test.mjs`
- `tests/golden-regression.test.mjs`
- 全绿门禁：`npm run check`、`node --check app.js`、`npm test`。
