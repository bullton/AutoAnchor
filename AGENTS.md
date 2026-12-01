# AGENTS.md — Oral Video Studio (`oral-video-studio`)

口播工坊：本机运行的口播短视频制作系统（默认 1080×1920 @ 30fps，支持 `9:16` / `3:4` / `16:9` / `1:1` 多画幅），同时提供 **Web 控制台**（`server.mjs`）与 **Agent 命令行入口**（`agent/run.mjs`），共用同一条流水线与 `output/` 目录。

> **新对话冷启动建议**：修改代码前先看 [docs/ARCHITECTURE.md](file:///d:/oral-video-studio/docs/ARCHITECTURE.md)（按任务速查文件与大文件行号锚点，避免通读 `server.mjs` / `app.js` 全文）；前序优化进度见 [docs/OPTIMIZATION_PROGRESS.md](file:///d:/oral-video-studio/docs/OPTIMIZATION_PROGRESS.md)；产品规划与 M1 实施规格见 [docs/PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) 与 [docs/M1_SPEC.md](file:///d:/oral-video-studio/docs/M1_SPEC.md)。

## 1. 架构总览

### 数据流与执行阶段
```text
input/script.txt + input/series.json + assets/materials/
  │
  ├─▶ [01] pipeline/01_storyboard.mjs   ── 规则 / 内置 AI / 外部导演方案 (output/plan.json)
  │        └─ 依赖 pipeline/plan.mjs (role × variant) + pipeline/ai.mjs + pipeline/prompts.mjs
  │        └─ 产出 output/slides.json + output/plan.json
  ├─▶ [01b] pipeline/01b_preview_props.mjs ── 估算时长 + 自动补图 → output/props.json（供控制台即时预览）
  ├─▶ [02] pipeline/02_tts.mjs → 02_tts.py ── 本地/Kaggle TTS 合成 → output/voice.wav + output/timeline.json
  ├─▶ [DH, 可选] pipeline/digital_human.mjs → digital_human/run.py ── Kaggle T4×2 LatentSync 1.5 → output/avatar.mp4 + digital-human.json
  ├─▶ [03] pipeline/03_timeline.mjs     ── 语音对齐幕帧数 + 补图 + 布局避让 + 字幕 → output/props.json + subtitles.{ass,srt}
  ├─▶ [04] pipeline/04_render.mjs       ── Remotion 4 渲染 OralVideo → output/slides.mp4 (H.264 CRF 18)
  ├─▶ [05] pipeline/05_compose.mjs      ── FFmpeg 两遍 loudnorm 混音 + libass 烧录字幕 → output/final.mp4
  └─▶ [06] pipeline/06_qa.mjs           ── 音画同步/黑帧/响度检查 + 3×3 关键帧拼图 → qa-report.json
```

### 核心模块地图
| 路径 | 职责 |
| :--- | :--- |
| `pipeline/plan.mjs` | **内容驱动分镜协议唯一事实源**：`director.input.v1` → `storyboard.plan.v1`、10 幕角色（`ROLES`）× 24 构图变体（`VARIANT_LAYOUT`）、`normalizeScene`/`normalizePlan`/`planToScenes`、外部导演与风格提取 Prompt 生成器。 |
| `pipeline/prompts/` | 版本化 Prompt 模板文档：`director.v1.md`（外部导演方案）与 `style-extract.v1.md`（参考风格提取，字段对齐风格包）。 |
| `pipeline/prompts.mjs` & `prompts.json` | 运行时 Prompt 规则注入器（`global` / `storyboard` / `motion`），经 `/admin` 页面维护并通过 `applyPromptRules()` 注入 `ai.mjs` 与 `motion.mjs`。 |
| `pipeline/01_storyboard.mjs` & `ai.mjs` & `motion.mjs` | 分镜规划（优先级：外部 `plan.json` → AI 分镜 → 启发式 DP 分组）与逐幕动效编排；AI 异常时自动回退本地规则并记录 `aiFallbackReason` 不阻塞出片。 |
| `pipeline/props-shared.mjs` | `01b_preview_props.mjs` 与 `03_timeline.mjs` 共享媒体解析与 `alignEmphasisCues` 强调词时间轴锚定引擎（支持计划/ASR/对齐/均分四档）。 |
| `pipeline/audio-post.mjs` & `fonts.mjs` & `asr.mjs` / `asr_align.py` | FFmpeg 两遍 `loudnorm`（`-16 LUFS`）、Windows/macOS/Linux 跨平台字幕字体探测与可选词级 ASR 对齐。 |
| `pipeline/style-packs.mjs` & `styles/packs/` | `styles/packs/*.json` 动态风格包解析、校验、导入/删除与 `resolvePropsStyle` 渲染注入。 |
| `pipeline/qa-checks.mjs` & `06_qa.mjs` | 成片自动 QA（音画流/时长差/`blackdetect`/响度/3×3 关键帧拼图）。 |
| `pipeline/photos.mjs` & `photo-query.mjs` & `photo_text_score.py` | 中文优先搜图词抽取、百度/Openverse/Wikimedia/Wikipedia 四源配图、横竖屏朝向评分、RapidOCR+启发式三层文字占比过滤与版权登记。 |
| `pipeline/net-guard.mjs` | 图片代理防 SSRF 校验（拦截私网/回环/IPv6 映射地址、手工重定向校验与响应体上限控制）。 |
| `pipeline/title-break.mjs` | 中文标题语义断行引擎（与根目录 `title-break.js`、`remotion/src/narrated/titleBreak.ts` 保持三端同源）。 |
| `pipeline/curated.mjs` & `assets/curated/` | 可选领域分镜规则与精选人物图片包加载器（`domain-rules.json` / `curated-people.json` 及自定义扩展包），将行业/地名/人物词典从核心代码解耦。 |
| `pipeline/digital_human.mjs` & `pipeline/digital_human/` | Kaggle LatentSync 1.5（T4×2）数字人唇形同步封装，含数据集内容指纹复用、排队超时自动取消重试（`queueTimeoutMin`/`queueRetries`）与 `closeup`/`fullbody` 输出。 |
| `pipeline/config.mjs` & `pipeline/private.mjs` | 多画幅规格（`ASPECT_PRESETS`）、素材朝向、布局归一化（`normalizeLayout`/`avatarRect`）、本机私有配置读写与脱敏（`config/private.json` → `privatePaths`/`mergeTtsConfig`/`maskedPrivate`）。 |
| `agent/run.mjs` & `agent/schema.json` | Agent 无头调用入口：校验 Job Spec、自动拉起/复用 `server.mjs`、调用 `POST /api/agent/run`、轮询输出逐行 NDJSON 事件。 |
| `remotion/src/` | Remotion 4 + React 18 视频工程：`Root.tsx`（动态画幅）、`NarratedVideo.tsx`、`SceneShell.tsx`（7 种转场 + 动效配方）、`narrated/variants.tsx`（24 种变体渲染器）、`narrated/parts.tsx`（`<HighlightedText>` 卡点高亮）、`theme.ts`（8 套视觉风格 `StyleId`）、`types.ts`。 |
| `server.mjs` & `server/` | 零第三方依赖的本地 HTTP 服务（默认 `127.0.0.1:4310`）：按 `context.mjs`、`app.mjs`、`services/{config-env,media,plan-motion,runner}.mjs` 与 `routes/{setup-admin,media,plan,run,static}.mjs` 分层拆分，承载控制台静态资源、全流程调度、外部方案导入导出、单幕导演微调、网络搜图与白名单缩略图代理。 |
| `index.html`, `app.js`, `styles.css`, `setup.*`, `admin.*`, `title-break.js` | 原生前端控制台（文案/配音/画面/运行台/历史五步）、首次配置页与 Prompt 调试后台。 |
| `tests/` & `scripts/` & `doctor.mjs` & `setup.mjs` | 零依赖 `node --test` 单元测试集（16 文件）、静态语法/TS/Python 门禁（`scripts/check.mjs`）、跨机迁移预检（`preflight.mjs`）、一键引导（`bootstrap.mjs`）与环境体检（`doctor.mjs`）。 |

## 2. 常用命令与验证

```powershell
# 启动控制台（默认 http://127.0.0.1:4310）
npm start

# 环境预检 / 引导 / 体检
npm run preflight
npm run bootstrap
npm run doctor

# 命令行流水线（单步或全流程）
npm run make -- --provider voicestudio
npm run storyboard
npm run tts
npm run digital -- --reference assets/avatar/ref.mp4 --variant closeup
npm run timeline
npm run render
npm run compose
npm run qa

# Agent Job Spec 调用
npm run agent -- --job job.json

# 修改代码后的快速校验（Node 语法 + Remotion TypeScript + Python 字节码 + 前端 + 单元测试）
npm run check
node --check app.js
npm test
```

## 3. 全局开发红线

1. **零根目录依赖原则**：根目录 `package.json` 保持纯 Node.js（`>=20`, ESM `"type": "module"`）无外部 npm 依赖；Remotion 依赖严格隔离在 `remotion/` 下。
2. **契约同步**：新增或修改 `role` / `variant` / `transition` / `focal` / `StyleId` / Job Spec 字段时，必须同步更新 `pipeline/plan.mjs`、`pipeline/prompts/*.md`、`remotion/src/types.ts`、`remotion/src/narrated/variants.tsx`（或 `SceneShell.tsx` / `theme.ts`）与 `agent/schema.json`。
3. **跨机路径可移植性**：禁止硬编码本机绝对路径或直接调用裸命令名；统一通过 `pipeline/config.mjs` 的 `paths`（`paths.python`、`paths.ffmpeg`、`paths.ffprobe` 等）和 `pipeline/private.mjs` 的 `privatePaths()` 解析，Python 子进程统一注入 `PYTHONUTF8=1` 和 `PYTHONIOENCODING=utf-8`。
4. **哈希一致性**：`slides.json`、`plan.json`、`props.json`、`photo-overrides.json`、`scene-layouts.json` 均通过 `scriptHash`（去空白 SHA-1 前 16 位）防错配；修改文案或导入外部方案后必须保持 `scriptHash` 一致。
5. **隐私与安全**：严禁提交 `config/private.json`、`.env`、Kaggle 凭据、用户音色/头像/成片与个人运行态 JSON；服务端返回配置必须经 `maskedPrivate()` 脱敏；网络图片代理必须保持 HTTPS + 主机白名单校验。
6. **研发权限与工作区隔离边界**：本仓库代码修改权限仅限本研发环境；WorkBuddy 等外部制片 Agent 禁止在本项目根目录建立工作区或改动任何源码，必须从外部独立工作区按 `SKILL.md` 行为红线通过 `agent/cli.mjs` 只读调用。

## 4. 细分领域规则（`.agents/rules/`）

按改动范围参考对应规则文件：
- `.agents/rules/storyboard-and-prompts.md` — `plan.mjs`、分镜规划、`prompts/` 与 AI 动效编排
- `.agents/rules/remotion-rendering.md` — Remotion 24 变体渲染、转场、几何避让与 FFmpeg 合成
- `.agents/rules/digital-human-and-tts.md` — Kaggle LatentSync 数字人与多引擎 TTS 约束
- `.agents/rules/agent-and-server-api.md` — `agent/` NDJSON 协议、`server.mjs` 接口安全与网络图源代理
- `.agents/rules/privacy-and-git-hygiene.md` — 私有配置脱敏、`.gitignore` 边界与提交卫生
