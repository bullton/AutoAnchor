# 口播工坊（Oral Video Studio）优化进度与能力台账

> **统计快照日期**：`2026-12-10`  
> **Git 基线**：`master`（P0–P3 已合入 `e1b9e70`；M1 已合入 `0696c78` / `803b8d0` / `28ec6ff`；M2–M3 已合入 `073bb4e`；M4 随本轮干净基线提交）  
> **最新校验基线**：`npm run check`（Node 102/102、Remotion `tsc`、Python 8/8 全通过）、`node --check app.js` 通过、`npm test`（29 个测试文件 / 126 条用例全通过）

---

## 一、总览仪表盘

| 阶段 | 范围 | 完成度 | 当前状态 | 说明 |
| :--- | :--- | :---: | :---: | :--- |
| **P0 · 立即收口** | 跨机路径/契约对齐、SSRF 防护、自动化检查脚本 | **3 / 3** | ✅ 已完成 | 所有安全、二进制路径与基础单测门禁已落地 |
| **P1 · 导演能力闭环** | 共享 Props、Remotion 渲染接入、`plan` 详尽校验、控制台单幕微调 | **4 / 4** | ✅ 已完成 | `P1.1`–`P1.4` 全部打通并经过单测验证 |
| **P2 · 架构模块化与去硬编码** | 拆分单体 `server.mjs`、抽离业务/人名精选词典 | **2 / 2** | ✅ 已完成 | `server/`（11 模块）与 `assets/curated/` + `pipeline/curated.mjs` 已落地 |
| **P3 · 成片专业度与闭环 QA** | `loudnorm`/字体/ASR 对齐、风格包系统、`06_qa.mjs` | **3 / 3** | ✅ 已完成 | 响度规范、跨平台字体、可选 ASR 对齐、风格包闭环与自动 QA 已全部交付 |
| **计划外高价值交付** | 配音防截断、标题断行、搜图优化、多画幅、AI 分镜修复、文字图过滤等 | **8 项** | ✅ 已完成 | 均已融入主流水线与控制台，并补齐专项单测 |
| **M1 · 双模式底座 + 多集队列** | `standalone`/`agent` 模式、`Channel Kit`、剧集工作区、6 认知契约、持久化队列与 CLI/Skill | **M1.1–M1.6** | ✅ 已完成 | 详见 [M1_SPEC.md](file:///d:/oral-video-studio/docs/M1_SPEC.md)（`0696c78` / `28ec6ff`） |
| **M2 · 一稿三发 + 成品包** | 三平台安全区、自动封面、双母版（9:16 + 3:4）、成品打包、句级 TTS 缓存与 BGM 闪避 | **M2.0–M2.5** | ✅ 已完成 | 详见 [M2_SPEC.md](file:///d:/oral-video-studio/docs/M2_SPEC.md)（`073bb4e`） |
| **M3 · AutoDL + 动态数字人** | 样片传输调研、`autodl-pro`（HeyGem）队列租约、按需切片与单 `<Video>` 分镜级动态出镜 | **M3.0–M3.4** | ✅ 已完成 | 详见 [M3_SPEC.md](file:///d:/oral-video-studio/docs/M3_SPEC.md)（`073bb4e`） |
| **M4 · QA 自愈 + 团队收口** | `repairHints[]` / CP6 自愈、存储运维清理、图源拉黑库、黄金文案回归、`app.js` 拆分为 `ui/*.js` | **M4.1–M4.5** | ✅ 已完成 | 详见 [M4_SPEC.md](file:///d:/oral-video-studio/docs/M4_SPEC.md)（本轮基线提交） |
| **M5 · 远期演进** | AutoDL 尾部 RVM/BiRefNet 实时透明抠像、景深穿插与动态 B-roll、下一代引擎扩充 | **按需立项** | 🗓️ 规划中 | 详见 [PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) |

---

## 二、原 P0–P3 优化路线逐项盘点

### P0 · 立即收口（✅ 3 / 3 已完成）

| 编号 | 优化项 | 状态 | 落地文件与核心实现 | 验证依据 |
| :--- | :--- | :---: | :--- | :--- |
| **P0.1** | 补齐跨机二进制与契约漂移 | ✅ | • `pipeline/props-shared.mjs` + `01b_preview_props.mjs` + `03_timeline.mjs` 统一注入 `paths.ffprobe` 替代裸 `"ffprobe"`<br>• `agent/schema.json` 补齐 8 套 `styleId`（含 `swiss`/`poster`/`terminal`/`glass`）并支持 `plan` / `planFile`<br>• 清理 `pipeline/photos.mjs` 重复空缓冲判断 | `tests/contracts.test.mjs`<br>`npm run check` |
| **P0.2** | 收紧图片代理 SSRF 边界 | ✅ | • 新增 [pipeline/net-guard.mjs](file:///d:/oral-video-studio/pipeline/net-guard.mjs)（210 行），拦截私网/回环/链路本地/IPv4-mapped IPv6 地址，手工校验重定向目标并限制响应体积上限<br>• 接入 `server.mjs` 的 `proxyImage`（`/api/scene/network/thumb`） | `tests/net-guard.test.mjs` |
| **P0.3** | 补齐基础自动化校验脚本 | ✅ | • 新增 [scripts/check.mjs](file:///d:/oral-video-studio/scripts/check.mjs)（`npm run check`：全量 Node 语法 + Remotion `tsc --noEmit` + Python `py_compile`）<br>• `package.json` 新增 `npm test`（零外部依赖 `node --test tests/*.test.mjs`），目前已扩展至 11 文件 / 52 用例 | `npm run check`<br>`npm test` |

---

### P1 · 导演能力闭环（✅ 4 / 4 已完成）

| 编号 | 优化项 | 状态 | 落地文件与核心实现 | 验证依据 |
| :--- | :--- | :---: | :--- | :--- |
| **P1.1** | 共享底座收敛与时间轴对齐 | ✅ | • 新建 [pipeline/props-shared.mjs](file:///d:/oral-video-studio/pipeline/props-shared.mjs)（210 行），抽取 `resolvePhoto`、`photoAspectOf`、`resolveAvatar`、`resolveSeriesTitle` 与 `alignEmphasisCues`<br>• `01b_preview_props.mjs` 与 `03_timeline.mjs` 共用上述实现，保证预览稿与成片 `props.json` 同构；`03_timeline.mjs` 合并 `<0.8s` 短幕时同步合并去重 `emphasis`/`emphasisCues`<br>• `server.mjs` 的 `normalizeLayoutConfig` 直接委托 `pipeline/config.mjs` 的 `normalizeLayout` | `tests/props-shared.test.mjs` |
| **P1.2** | 打通 `pace` / `focal` / `emphasisCues` 到 Remotion 渲染层 | ✅ | • `remotion/src/types.ts` 新增 `EmphasisCue` 接口及 `SceneData.emphasisCues`<br>• `remotion/src/narrated/sceneMotion.tsx` 提供 `motionSpeed()`（回退读取 `scene.pace`：`fast=0.72` / `steady=1` / `calm=1.28`）与 `focalProfile()`（`title`/`number`/`quote`/`keyword`/`photo`）<br>• `NarratedVideo.tsx` + `SceneShell.tsx` 新增 `isFirst` 标记，防止首幕触发刺眼跨幕转场<br>• `parts.tsx` 新增 `<HighlightedText>` 克制卡点高亮；`variants.tsx` 接入 `dur()` 与 `focalProfile` | `tsc --noEmit` 通过 |
| **P1.3** | 强化导演规划引擎与协议防漂移 | ✅ | • `pipeline/plan.mjs` 新增 `normalizePlanDetailed()`，精确返回中文 `errors`（漏句/重句/越界定位到幕与句号）与 `warnings`（跨角色回退/重复轮换/首尾修正/角色多样性），并保持 `normalizePlan()` 向后兼容<br>• `pipeline/01_storyboard.mjs` 规则分镜按 `role` 自动推导差异化 `focal`/`transition`/`pace`/`emphasis`<br>• `server.mjs` 的 `importPlan` 与 `startAgentJob` 透传精准错误与 `warnings` | `tests/plan.test.mjs`<br>`tests/contracts.test.mjs` |
| **P1.4** | 控制台单幕导演微调闭环 | ✅ | • `server.mjs` 新增 `POST /api/scene/director`（`updateSceneDirector`），校验后同步写回 `output/plan.json`、`slides.json` 与 `props.json`（不触发配音与渲染）<br>• `app.js` + `styles.css` 在单幕预览区增加 `.director-bar` 联动下拉与强调词时间点徽章，并在 `#planNote` 展示导入 `warnings` | `npm test` |

---

### P2 · 架构模块化与去领域硬编码（✅ 2 / 2 已完成）

| 编号 | 优化项 | 状态 | 落地文件与核心实现 | 验证依据 |
| :--- | :--- | :---: | :--- | :--- |
| **P2.1** | 拆分单体 `server.mjs`（保持零第三方依赖） | ✅ | • `server.mjs` 收敛为约 45 行启动入口并导出 `createAppServer`<br>• 拆出 [server/context.mjs](file:///d:/oral-video-studio/server/context.mjs)（路径、枚举、`state`、基础工具）、[server/app.mjs](file:///d:/oral-video-studio/server/app.mjs)（HTTP 装配与路由分发）<br>• 按领域拆出 `server/services/{config-env,media,plan-motion,runner}.mjs` 与 `server/routes/{setup-admin,media,plan,run,static}.mjs`<br>• 同步将 `voices/clip` 裸 `"ffmpeg"` 升级为 `privatePaths().ffmpeg \|\| "ffmpeg"` | `tests/server-modular.test.mjs`<br>`tests/contracts.test.mjs` |
| **P2.2** | 清理业务硬编码，改为可扩展素材/规则包 | ✅ | • 新增 [assets/curated/domain-rules.json](file:///d:/oral-video-studio/assets/curated/domain-rules.json) 与 [assets/curated/curated-people.json](file:///d:/oral-video-studio/assets/curated/curated-people.json)<br>• 新增 [pipeline/curated.mjs](file:///d:/oral-video-studio/pipeline/curated.mjs)（容错加载主包 + `*.custom.json` 扩展包、安全正则编译与空目录兜底）<br>• [pipeline/01_storyboard.mjs](file:///d:/oral-video-studio/pipeline/01_storyboard.mjs) 与 [pipeline/photos.mjs](file:///d:/oral-video-studio/pipeline/photos.mjs) 全面改为调用 `curated.mjs` | `tests/curated.test.mjs`<br>`npm run check` |

---

### P3 · 成片专业度与闭环 QA（✅ 3 / 3 已完成）

| 编号 | 优化项 | 状态 | 落地文件与核心实现 | 验证依据 |
| :--- | :--- | :---: | :--- | :--- |
| **P3.1** | 成片音画质量升级（响度规范 / 跨平台字体 / ASR 对齐） | ✅ | • 新增 [pipeline/audio-post.mjs](file:///d:/oral-video-studio/pipeline/audio-post.mjs)，并在 [pipeline/05_compose.mjs](file:///d:/oral-video-studio/pipeline/05_compose.mjs) 接入 FFmpeg 两遍线性 `loudnorm`（`-16 LUFS` / `TP -1.5 dB`），支持 `--no-loudnorm` 回退<br>• 新增 [pipeline/fonts.mjs](file:///d:/oral-video-studio/pipeline/fonts.mjs)，在 [pipeline/03_timeline.mjs](file:///d:/oral-video-studio/pipeline/03_timeline.mjs) 按 Windows / macOS / Linux(`fc-list`) 自动探测 CJK 字幕字体并支持 `subtitle.font` 覆盖<br>• 新增 [pipeline/asr_align.py](file:///d:/oral-video-studio/pipeline/asr_align.py) 与 [pipeline/asr.mjs](file:///d:/oral-video-studio/pipeline/asr.mjs)，支持可选 `faster-whisper`/`whisper`/`funasr` 词级时间轴对齐并接入 `alignEmphasisCues`（`source: "asr"`）与字幕切分边界微调 | `tests/audio-font-asr.test.mjs` |
| **P3.2** | 风格包系统闭环 | ✅ | • 新增 [styles/packs/editorial-jade.json](file:///d:/oral-video-studio/styles/packs/editorial-jade.json)、[styles/packs/crimson-brief.json](file:///d:/oral-video-studio/styles/packs/crimson-brief.json) 与 [pipeline/style-packs.mjs](file:///d:/oral-video-studio/pipeline/style-packs.mjs)（`normalizeStylePack`、`resolvePropsStyle`）<br>• 打通 Remotion `StyleContext.tsx` / `types.ts` 动态渲染自定义风格包，打通 `01b_preview_props.mjs` / `03_timeline.mjs` / `renderSceneStill` / `agent/schema.json`（`stylePack`）<br>• 服务端新增 `/api/style-packs`、`/api/style-packs/import`、`DELETE /api/style-packs/:id`；控制台风格选择器支持「复制风格提取 Prompt」「导入风格包 JSON」与删除 | `tests/style-packs.test.mjs`<br>`tsc --noEmit` 通过 |
| **P3.3** | 成片自动 QA 阶段（`pipeline/06_qa.mjs`） | ✅ | • 新增 [pipeline/qa-checks.mjs](file:///d:/oral-video-studio/pipeline/qa-checks.mjs) 与 [pipeline/06_qa.mjs](file:///d:/oral-video-studio/pipeline/06_qa.mjs)（`npm run qa`）：核查音画流与分辨率、音画时长差、`blackdetect` 首尾/片中黑帧、成片 LUFS 响度并生成 3×3 关键帧拼图 `qa-contact-sheet.jpg`<br>• 接入 `pipeline/run.mjs`、服务端 Stage 7（`STAGE_DEFS.qa`）及 `/api/runs/:id/qa`，控制台运行台成片区展示 QA 徽章、分项状态与关键帧拼图缩略图 | `tests/qa.test.mjs` |

---

## 三、本轮计划外已交付的高价值能力（✅ 8 项全部完成）

| 序号 | 能力名称 | 解决的问题 | 关键改动文件 | 验证/测试 |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **CosyVoice3 尾句截断防护与整段无切片合成** | 修复长尾句被提前截断问题，提供 `cosyvoice_nosplit` 支持与合成后尾部静音/截断防护 | `pipeline/scripts/cosyvoice_nosplit.py`<br>`pipeline/02_tts.py`<br>`pipeline/tts/config.json` | `tests/tts-guard.test.mjs` |
| **2** | **中文标题语义断行引擎（三端同源）** | 消除长标题拆碎语义词/孤字成行问题，确保控制台预览与 Remotion 渲染断行完全一致 | `pipeline/title-break.mjs`<br>`title-break.js`<br>`remotion/src/narrated/titleBreak.ts` | `tests/title-break.test.mjs` |
| **3** | **中文优先搜图词抽取 + 预览/成片素材同步修复** | 首幕紧扣大标题、收尾紧扣主题、中段按正文实词检索且避免“观众”等引导词跑偏；修复分镜已见图但预览/生成丢失的同步 Bug | `pipeline/photo-query.mjs`<br>`pipeline/photos.mjs`<br>`pipeline/01_storyboard.mjs`<br>`server.mjs` | `tests/photo-query.test.mjs` |
| **4** | **多画幅比例与横竖屏素材切换** | 支持 `9:16` / `3:4` / `16:9` / `1:1` 常见画幅（含 Remotion 动态分辨率、`tokens`/`Masthead`/字幕安全区自适应）及 `auto`/`portrait`/`landscape`/`any` 素材朝向开关 | `pipeline/config.mjs`、`pipeline/photos.mjs`、`pipeline/03_timeline.mjs`、`pipeline/05_compose.mjs`、`remotion/src/`、`server.mjs`、`index.html`、`app.js`、`agent/schema.json` | `tests/aspect-orientation.test.mjs`<br>`tests/contracts.test.mjs` |
| **5** | **流水线稳定性、Kaggle 下载退避重试与内置 AI 分镜统一** | 修复 `03_timeline.mjs`/`05_compose.mjs` `video` 未定义崩溃；Kaggle 结果下载增加 4 次指数退避重试；内置 AI 统一采用 `director.input.v1` + `storyboard.plan.v1`、`maxTokens` 自动升至 `6144` 防推理模型 `<think>` 截断，并透传 `aiFallbackReason` | `pipeline/03_timeline.mjs`、`pipeline/05_compose.mjs`、`pipeline/digital_human/run.py`、`pipeline/ai.mjs`、`server.mjs`、`app.js` | `tests/ai-planner.test.mjs`<br>`tests/contracts.test.mjs` |
| **6** | **幕间音频无缝底噪过渡** | 消除分镜停顿处的数字零 `-140 dB` 掐断感：用实际录音低电平底噪合成 Hann OLA 自然底噪床 + `35ms` 等功率交叉淡化（实测 `43 → 0` 个零静音帧） | `pipeline/02_tts.py` | `tests/tts-guard.test.mjs` |
| **7** | **三层文字占比图片过滤（避开带文字图片）** | 防止 PPT/截图/海报混入素材：元数据关键词罚分 + `RapidOCR` 文本框检测（带 `PIL+SciPy` 启发式兜底）+ 图源候选动态替补；控制台与 Job Spec 默认启用 `avoidTextPhotos: true` | `pipeline/photo_text_score.py`<br>`pipeline/photos.mjs`<br>`pipeline/config.mjs`<br>`server.mjs`、`index.html`、`app.js`、`agent/schema.json` | `tests/photo-text-filter.test.mjs`<br>实测 6 张图批量约 4.6s |
| **8** | **Kaggle 数字人 Notebook 契约单测** | 保护 T4×2 LatentSync 1.5 Notebook 与驱动脚本参数契约不被破坏 | `pipeline/digital_human/latentsync_kaggle_t4x2.ipynb`<br>`pipeline/digital_human/run.py` | `tests/digital-human-notebook.test.mjs` |

---

## 四、阶段收口与后续演进建议

1. **P0–P3 与 M1–M4 已全面收口并锁定基线**：包括原规划的 M4 前端 `app.js` 拆分为 `ui/*.js`（6 个原生 ESM 面板模块）、QA 自愈闭环、磁盘清理、图源拉黑库与 29 文件 / 126 条零外部依赖单元测试均已全绿合入。
2. **真机全流程端到端出片验收**：使用真实文案与音色跑通双母版 + AutoDL HeyGem 数字人 + 成品打包，结合 `qa-scene-sheet.jpg` 与自愈流程验证实际投放成片质感。
3. **按需立项 M5 远期演进**：按业务需求适时启动 AutoDL 尾部 RVM/BiRefNet 透明抠像、动态 B-roll 与 BGM 情绪曲库扩充。
