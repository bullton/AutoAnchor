---
name: oral-video-studio
description: 把文案、频道模板、章节素材、数字人参考视频和参考音色，做成多画幅口播短视频（默认 1080×1920 @ 30fps）。支持独立模式（standalone）与 WorkBuddy Agent 驱动模式（agent），支持多剧集独立工作区、持久化 FIFO 批量队列与 6 大 AI 认知契约。
---

# 口播工坊（Oral Video Studio）

## 行为红线（调用方 Agent 必守）

1. **严禁修改本仓库代码（只读制片边界）**：本仓库的代码与工程修改权限**仅限研发开发环境**；任何通过本 Skill 调用口播工坊的外部 Agent（如 WorkBuddy）身份仅为**制片执行者（Operator）**，严禁编辑、覆写、重构或删除 `pipeline/`、`server/`、`agent/`、`remotion/src/`、`scripts/`、`tests/`、`server.mjs`、`app.js`、`index.html`、`styles.css`、`package.json`、`SKILL.md`、`AGENTS.md` 等任何代码与工程文件。
2. **禁止在本程序根目录建立制片工作区**：其他 Agent 禁止将 `oral-video-studio` 根目录作为日常制片工作区，禁止在根目录下新建临时文案、契约 JSON 草稿或业务子目录；必须在**外部独立制片目录**（例如 `d:\video-workspace\`）中存放文案与临时契约，并通过绝对路径或 `--server http://127.0.0.1:4310` 调用确定性 CLI（如 `node <STUDIO_ROOT>\agent\cli.mjs ...`）。
3. **报错即停、禁止绕过**：任何 CLI、契约校验、单实例锁、队列或渲染报错时，必须将完整错误信息与日志原样汇报给用户，严禁自行修改源码、删除 `.server.lock` 或绕过校验来“修复”。

一套面向小团队可批量复制、双模式运行的本地口播短视频工厂：
- **双运行模式**（默认 `agent` 模式）：
  - `agent`（WorkBuddy 驱动模式，默认及 `OD_RUNTIME_MODE=agent`）：**零项目内 LLM Key 依赖**，宿主 Agent 直接在当前会话完成 6 个 AI 认知决策并通过 `agent/cli.mjs` 落盘，随后由持久化队列确定性直出。
  - `standalone`（独立模式）：WebUI + 内置 OpenAI 兼容接口完成全流程。
- **单实例保护（`output/.server.lock`）**：同一工作区同一时间只允许运行 1 个 WebUI 服务实例——若已有实例正在执行或排队任务，禁止起新实例；若已有实例空闲，新启动会自动接管并优雅关闭旧空闲实例。
- **双入口隔离**：支持 `channels/<channelId>.json` 频道模板、`episodes/<channelId>/<episodeId>/` 剧集独立工作区与 `output/queue.json` 持久化 FIFO 批量队列，同时向下兼容传统单集 `input/script.txt` / `output/` 与 `npm run make`。

## 目录

```text
agent/            WorkBuddy CLI (cli.mjs)、传统入口 (run.mjs)、Job Spec schema.json
assets/           数字人参考、音色、配图、章节素材、领域规则包
channels/         频道标准模板（channels/default.json 可入库共享）
config/           private.example.json（模板）；private.json（本机私有，gitignore）
episodes/         剧集独立工作区 episodes/<channelId>/<episodeId>/（gitignore）
input/            传统单集兼容入口 script.txt、series.json
output/           传统单集产物与队列持久化 output/queue.json
pipeline/         阶段脚本、contracts.mjs（6 大认知契约）、channels.mjs、episodes.mjs
remotion/         Remotion 4 视频工程（24 种构图变体 + 8 套视觉风格 + 动态画幅）
server/           模块化 HTTP + SSE 服务（queue.mjs + routes/episodes.mjs 等）
SKILL.md          本文件
```

## WorkBuddy 全自动直出 SOP（Agent 模式默认流程）

在 WorkBuddy 等宿主 Agent 中执行口播制片任务时，**默认采用全自动直出 SOP**（无需项目内 AI Key，仅在用户明确调试分镜时才传 `--stop-at preview`）；所有文案与临时契约文件均应放在外部独立工作区，通过 `node <STUDIO_ROOT>\agent\cli.mjs` 调用（`<STUDIO_ROOT>` 为本程序目录，如 `d:\oral-video-studio`）：

1. **一次读全环境上下文**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs inspect-context --channel default
   ```
   获取当前运行模式（`runtime`）、频道模板规范（`channel`）、可用音色（`voices`）、数字人（`avatars`）、风格包（`stylePacks`）、队列状况（`queue`）以及用户在 WebUI 提交的未处理审片打回意见（`pendingReviews`）。

2. **创建独立剧集工作区**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs create-episode --channel default --script-file .\script.txt --title "可选主标题" --tagline "可选副标题"
   ```
   返回 `{ episodeId, channelId, scriptHash, sentences, dir, workspaceDir }`，其中 `sentences` 为编号句列表（`s01`, `s02`, ...）。当 `--script-file` 位于外部工作区目录时会自动记录 `workspaceDir`（也可显式传 `--workspace <dir>` 或 `--no-workspace-sync`），成片完成后除写入 `episodes/<channel>/<episodeId>/deliverables/` 外，还会自动镜像同步一份到 `<workspaceDir>/deliverables/`。

3. **宿主 Agent 推理生成 6 大认知契约（绑定同一 `scriptHash`）**：
   在外部工作区直接生成以下 JSON 文件（均经 `pipeline/contracts.mjs` 统一校验；其中 **CP2 / CP3 / CP4 / CP5 当前阶段直接驱动出片，CP1 / CP6 已完成校验与持久化并预留给后续阶段自动消费**）：
   - **CP1 `script.review.v1`**（可选 · 预留消费）：口播Hook评分、敏感词/多音字提示与清洗建议。
   - **CP2 `storyboard.plan.v1`**（核心 · 已生效）：分镜方案，严格遵循 [pipeline/prompts/director.v1.md](file:///d:/oral-video-studio/pipeline/prompts/director.v1.md) 与 `pipeline/plan.mjs`（10 幕角色 × 24 构图变体，连续覆盖全部分句，第 1 幕 `hook`、末幕 `closing`，相邻变体不重复；支持每幕可选 `avatar.preset`: `hero-full / half-split / corner-pip / bottom-center / hidden` 与 `zLayer`）。
   - **CP3 `motion.plan.v1`**（核心 · 已生效）：逐幕动效方案（`theme`, `summary`, `recipes`, `assignments`），写入后自动跳过项目内置 LLM 请求。
   - **CP4 `media.review.v1`**（可选 · 已生效）：看图复核后对特定幕的换词（`replace`/`reject` 自动穿透旧图缓存）或指定本地图修补。
   - **CP5 `publish.pack.v1`**（推荐 · 已生效）：小红书 / 视频号 / 抖音三平台标题、正文、标签与置顶评论。
   - **CP6 `qa.action.v1`**（可选 · 预留消费）：QA 异常诊断与定向修补指令。

4. **校验落盘并生成预览**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs apply-contracts --episode <episodeId> --plan .\plan.json --motion .\motion.json --publish .\publish.json
   ```
   - `apply-contracts` 会自动校验契约、落盘至 `episodes/<channel>/<episodeId>/contracts/` 并立即抓图刷新 `artifacts/props.json` 预览稿。

5. **审图前置（渲染前拦截跑题/错人/带字图）**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs inspect-media --episode <episodeId>
   ```
   多模态核验返回的每幕 `photoPath`：若存在跑题、水印或人物不符，直接在外部工作区生成 `media.review.json`（`action: "replace"` / `"reject"`）并执行一次 `apply-contracts --episode <episodeId> --media-review .\media.review.json`，系统会自动穿透旧缓存重新抓图，无需等整片渲染完成才返工。

6. **入队确定性出片**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs enqueue --episode <episodeId> --wait
   ```
   - `enqueue --wait` 将剧集投入持久化 FIFO 批量队列并逐行输出 NDJSON 进度事件直至完成（仅调试分镜时可加 `--stop-at preview` 暂停在预览阶段）。
   - 如需多期连发，可对多集分别完成步骤 2–5 后依次执行 `enqueue`（不传 `--wait`），最后通过 `queue-status` 统一巡检。

7. **自动验收与审片消警闭环**：
   ```powershell
   node <STUDIO_ROOT>\agent\cli.mjs inspect-qa --episode <episodeId>
   ```
   核验 `qa-report.json`（含 `first-frame` 与 `photo-audit`）、`cover-frame0.jpg`（第 0 帧封面图）、`qa-contact-sheet.jpg` 与 `deliverables/` 交付清单。若用户在 WebUI 提交了 `review.json` 打回意见，下次对话只需执行 `inspect-context` 读取 `pendingReviews`，局部修订对应契约后重新 `apply-contracts` + `enqueue`（重新出片完成后自动将旧 `review.json` 标记 `resolved: true`，也可显式调用 `resolve-review`）。

### `agent/cli.mjs` 子命令速查

| 子命令 | 用途 |
| :--- | :--- |
| `inspect-context` | `[--channel <id>] [--episode <id>]` 获取频道模板、音色/数字人/风格包、队列与待处理审片 |
| `create-episode` | `--channel <id> (--script-file <path> \| --script <text>) [--title <str>] [--tagline <str>] [--episode-id <id>] [--workspace <dir>] [--no-workspace-sync]` |
| `apply-contracts` | `--episode <id> [--review <f>] [--plan <f>] [--motion <f>] [--media-review <f>] [--publish <f>] [--qa-action <f>] [--no-preview]` |
| `inspect-media` | `--episode <id>` 返回每幕配图路径、尺寸与来源元数据 |
| `enqueue` | `--episode <id> [--wait] [--stop-at preview] [--targets <9:16,3:4>] [--safe-zone <id>] [--no-covers] [--no-bgm] [--force-all] [--force-storyboard] [--no-reuse-voice] [--no-reuse-dh]` |
| `queue-status` | `[--episode <id>]` 查询队列排队与单集进度 |
| `inspect-qa` | `--episode <id>` 读取 QA 报告（含 `repairHints[]`、每幕首帧拼图 `sceneContactSheetUrl`）、多母版成片、封面图与交付清单 |
| `apply-qa-action` | `--episode <id> (--file <qa.action.json> \| --from-report) [--enqueue] [--wait]` 执行 CP6 `qa.action.v1` 自愈修补并可选自动重排队渲染 |
| `resolve-review` | `--episode <id> [--note <str>]` 显式标记待处理审片意见已解决并消警 |
| `maintenance-cleanup` | `[--retention-days <n>] [--episode <id>] [--dry-run] [--include-tts-cache]` 清理已完成剧集超期中间大文件（保留成片与发布包） |

## 安装与环境配置

1. 安装依赖（首次）：
   ```powershell
   npm --prefix remotion install
   python -m pip install -r requirements.txt
   ```
2. 首次配置（三选一）：
   - `npm run bootstrap`（自动预检 + 配置 + 体检）
   - `npm start` 启动后访问 `http://127.0.0.1:4310`
   - `npm run setup` 终端向导
3. 环境体检与校验：
   ```powershell
   npm run doctor
   npm run check
   npm test
   ```

## 向下兼容入口：`agent/run.mjs`（Job Spec 单次调用）

原有 Job Spec 调用方式完整保留，并自动接入持久化队列（任务运行中不再报 409，自动排队等待）：

```powershell
node agent/run.mjs --job job.json
```

`agent/schema.json` 支持全部传统字段及扩展字段：`channelId`、`episodeId`、`stopAt`（`""` / `"preview"`）、`plan` / `planFile`、`motion` / `motionFile`、`publish` / `publishFile`、`scriptReview`、`mediaReview`。

## 安全与隐私边界

- 绝不提交 `config/private.json`、`.env`、`config/.kaggle/`、`episodes/`、`deliverables/`、`output/`、个人音色/头像/成片与个人运行态 JSON。
- `channels/*.json` 可提交至 Git 共享，禁止写入任何 `apiKey`/`token`/`password` 或本机绝对路径（由 `validateChannelSafety()` 强制拦截）。
- 页面和 Agent 日志禁止打印密钥；服务端返回配置均经 `maskedPrivate()` 脱敏。
