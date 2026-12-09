# 口播工坊（Oral Video Studio）持续交付视频工厂 · 产品规划路线图

> **文档状态**：M1–M4 已全部交付并验收通过（`2026-12-10`），当前进入 M5 按需演进期  
> **前序能力台账**：[OPTIMIZATION_PROGRESS.md](file:///d:/oral-video-studio/docs/OPTIMIZATION_PROGRESS.md)（P0–P3 与 M1–M4 已全部交付并合入基线）  
> **各阶段实施规格**：[M1_SPEC.md](file:///d:/oral-video-studio/docs/M1_SPEC.md) · [M2_SPEC.md](file:///d:/oral-video-studio/docs/M2_SPEC.md) · [M3_SPIKE_SAMPLE_TRANSFER.md](file:///d:/oral-video-studio/docs/M3_SPIKE_SAMPLE_TRANSFER.md) · [M3_SPEC.md](file:///d:/oral-video-studio/docs/M3_SPEC.md) · [M4_SPEC.md](file:///d:/oral-video-studio/docs/M4_SPEC.md)  
> **项目定位**：面向小团队的 **可批量复制、全自动、双模式口播视频工厂**——以 **数字人 + Remotion 动画** 稳定量产为核心，主攻 **小红书 / 视频号 / 抖音** 一稿三发。

---

## 一、已锁定的产品决策基线

以下 8 项核心边界已与产品负责人最终对齐锁定，M1–M5 阶段设计与开发严格按此执行：

| 序号 | 决策维度 | 最终锁定方案 |
| :---: | :--- | :--- |
| **1** | **核心交付目标** | 面向小团队的可批量复制、全自动口播视频工厂；核心形态为「数字人 + Remotion 动画」稳定输出。 |
| **2** | **主发平台与画幅策略（方案 B）** | 主攻 **小红书、视频号、抖音**。采用 **方案 B（双母版原生输出）**：分镜、TTS、数字人每集仅跑 1 次，复用上游资产分别渲染 **`9:16`（1080×1920，抖音/视频号）** 与 **`3:4`（1080×1440，小红书原生）** 两版成片母版，同时产出 `3:4` / `9:16` 多规格封面与三平台发布文案包。 |
| **3** | **双运行模式合一** | 同时支持 **独立运行模式（`standalone`）** 与 **Agent 驱动模式（`agent`，嵌入 WorkBuddy 等宿主 Agent）**。<br>• `standalone`：WebUI + 项目内置 OpenAI 兼容 API 完成全流程。<br>• `agent`：**默认全自动直出**；全部 6 个 AI 认知环节交由宿主 Agent 通过细粒度 CLI + JSON 契约完成（零项目内 LLM Key 依赖），WebUI 聚焦配置、实时队列监控、事后审片打回与平时单幕调试（仅调试时支持可选 `--stop-at preview`）。 |
| **4** | **多集隔离与批量队列** | 从全局单集覆盖升级为 **频道模板（`Channel Kit`）+ 剧集独立工作区（`episodes/<channel>/<episodeId>/`）+ 持久化 FIFO 批量队列**，消除多期并行踩踏与单任务锁，并向下兼容现有 `input/script.txt` / `output/` 与 `npm run make`。 |
| **5** | **AutoDL 数字人算力路线（仅路径 B）** | 基于前期调研 [bullton/autodl_control](https://github.com/bullton/autodl_control)，**仅接入路径 B（AutoDL 弹性部署 Pro，`api.autodl.com` + `AUTODL_DEV_TOKEN`）**，通过 `wallet` 余额校验 → `stock` 选卡查库存 → `dep-create` 私有镜像按队列租约拉起 → 队列空闲/完成后自动 `dep-stop` 停费；**不纳入**会过期会话的普通容器实例（`AUTODL_CONSOLE_TOKEN`）。现有 Kaggle LatentSync 1.5 保留为低成本兜底。 |
| **6** | **数字人样片复用与传输** | 当前已在 AutoDL 验证过 **HeyGem**；鉴于数字人参考底片多按频道长期复用、不必每集重复上传，**大文件传输与样片复用方案现阶段不进入开发，单列为 M3 前专项调研（Spike）**。 |
| **7** | **数字人画面融合演进** | **M3** 落地分镜级动态数字人调度（按内容平滑切换全屏/分屏/画中画/隐藏纯动画 + 单 `<Video>` 防唇形漂移 + 重点幕按需推理）；**M5 远期** 演进至 AutoDL 尾部实时抠像（RVM / BiRefNet Alpha 通道）实现无边框景深穿插，并评估 MuseTalk 1.5 / LatentSync 1.5 / EchoMimic V2 等引擎与动态 B-roll。 |
| **8** | **暂缓与边界项** | **群 Webhook 通知（飞书/企微/钉钉）暂不纳入 M1–M4**（列为 M5 可选扩展）；当前暂无 BGM 曲库，M2 仍交付 BGM 轮换与 `sidechaincompress` 人声闪避引擎，无曲库时自动优雅跳过，后续放入 `assets/bgm/` 即插即用。 |

---

## 二、总体架构设计

### 1. 双运行模式与 6 个 AI 认知契约解耦架构

鉴于 WorkBuddy 等宿主 Agent 不会向本地服务暴露会话模型凭证（详见 [SKILL.md](file:///d:/oral-video-studio/SKILL.md)），系统不反向调用宿主 LLM，而是把 **AI 认知层（6 个 JSON 契约）** 与 **确定性执行引擎** 彻底解耦：

```mermaid
flowchart TB
  subgraph Cognitive["AI 认知决策层（6 个标准化 JSON 契约）"]
    CP1["CP1 口播预检: script.review.v1"]
    CP2["CP2 导演分镜: storyboard.plan.v1"]
    CP3["CP3 逐幕动效: motion.plan.v1"]
    CP4["CP4 选图复核: media.review.v1"]
    CP5["CP5 封面与三平台文案: publish.pack.v1"]
    CP6["CP6 QA诊断修补: qa.action.v1"]
  end

  ModeA["独立模式 standalone - 内置 OpenAI 兼容 API 自动填充"] --> Cognitive
  ModeB["Agent 模式 agent - WorkBuddy 推理并通过 agent/cli.mjs 写入"] --> Cognitive

  Cognitive --> WS["Episode 工作区: episodes/channel/episodeId/"]

  WS --> Engine["确定性执行与批量队列引擎: 句级TTS · AutoDL数字人 · 补图 · 双母版渲染 · BGM闪避 · QA"]
  WS <--> WebUI["WebUI 控制台 - 独立模式全功能 / Agent模式专注配置·监控·审片·调试"]
```

### 2. 方案 B 一稿三发（单次上游 + 双母版原生输出）流水线

```mermaid
flowchart LR
  S0["Channel Kit + 文案"] --> S1["01 分镜与动态出镜方案 - 跑 1 次"]
  S1 --> S2["02 句级缓存TTS + 读音词典 - 跑 1 次"]
  S2 --> S3["02b AutoDL Pro HeyGem 数字人 - 跑 1 次"]
  S3 --> Fork{"多画幅复用分叉"}

  Fork --> T1["母版 A: 9:16 1080x1920 抖音/视频号"]
  Fork --> T2["母版 B: 3:4 1080x1440 小红书原生"]
  Fork --> T3["封面 Still: 3:4 小红书/视频号 + 9:16 抖音"]

  T1 --> C1["03时间轴 -> 04渲染 -> 05混音合成 -> 06 QA"]
  T2 --> C2["03时间轴 -> 04渲染 -> 05混音合成 -> 06 QA"]

  C1 --> Pack["deliverables/episodeId/ 双母版 + 封面 + 三平台文案 + 字幕 + QA"]
  C2 --> Pack
  T3 --> Pack
```

---

## 三、M1–M5 分阶段路线图与阶段目标（DoD）

| 里程碑 | 阶段名称 | 当前状态 | 核心阶段目标 | 预计周期 | 阶段验收标准（DoD） |
| :---: | :--- | :---: | :--- | :---: | :--- |
| **M1** | **双模式底座 + 多集队列 + WorkBuddy 工具链** | ✅ 已交付（`0696c78` / `28ec6ff`） | 打破单集覆盖与单任务锁；打通独立模式与 WorkBuddy Agent 全自动闭环 | 1.5–2 周 | • `standalone` / `agent` 模式一键切换，Agent 模式零内部 AI Key 依赖<br>• 支持 `Channel Kit` 频道模板导入导出<br>• 一次入队 5 篇文案自动串行出片，互不覆盖，单条失败不中断整批<br>• WorkBuddy 通过 `agent/cli.mjs` + 新版 `SKILL.md` 全自动直出，WebUI 实时监控与审片 |
| **M2** | **方案 B 一稿三发 + 成品包 + 句级配音** | ✅ 已交付（`073bb4e`） | 单集产出从“裸视频”升级为“三平台直接可上架成品包”，修改返工提速 80% | 1.5–2 周 | • 单次配音复用输出 `video_9x16.mp4` + `video_3x4.mp4` 双母版<br>• 自动渲染 `3:4` 与 `9:16` 封面 + 三平台标题/正文/标签/字幕打包输出<br>• 三平台安全区叠加预览与字幕避让上线<br>• 改 1 句错字仅重配 1 句（`<5s`）；BGM 闪避引擎就绪（无曲库自动跳过） |
| **M3** | **AutoDL 弹性部署（HeyGem）+ 动态数字人融合** | ✅ 已交付（`073bb4e`） | 解除 Kaggle 单点瓶颈；实现数字人随内容动态变化位置、大小、形态与切画面 | 1.5–2 周 | • 先完成样片复用/传输技术调研<br>• 落地 `autodl-pro` Provider（弹性部署 `dep-create` / 队列租约 / 自动 `dep-stop`）<br>• 每幕支持独立 `avatar` 调度与 10–14 帧平滑补间过渡，全程唇形同步不漂移<br>• 支持重点幕按需推理，60s 成片稳定在 5–10 分钟内产出 |
| **M4** | **全自动 QA 自愈闭环 + 团队复制收口** | ✅ 已交付（M4 基线） | 达成无人值守长期运转、QA 自动修补、15 分钟跨机复制与磁盘可控 | 1–1.5 周 | • QA 覆盖缺图、单幕静止超长、安全区碰撞与每幕首帧拼图，输出 `repairHints` 供 Agent 自动修补重跑<br>• WebUI 逐幕审片打回 + 自动清理已完成中间大文件 + 网络图源拉黑库<br>• 按面板拆分 `app.js` 单体，建立黄金文案端到端回归集 |
| **M5** | **远期演进（透明抠像融合 + 下一代引擎）** | 🗓️ 按需立项 | 画面观感跃升至演播室景深融合，支持动态视频素材与高表现力数字人引擎 | 按需演进 | • AutoDL 尾部串接 RVM/BiRefNet 实时抠像输出 Alpha 通道，实现无边框透明数字人 + 大字压身后的景深穿插<br>• 按需接入 MuseTalk 1.5 / LatentSync 1.5（AutoDL） / EchoMimic V2 / LivePortrait<br>• 支持 MP4/MOV 动态 B-roll 素材、BGM 曲库建设与按需群通知/投放复盘 |

---

### 各阶段核心建设内容明细

#### M1 · 双模式底座 + 多集队列 + WorkBuddy 工具链（详细规格见 [M1_SPEC.md](file:///d:/oral-video-studio/docs/M1_SPEC.md)）
- **运行模式切换**：`config/private.json`（及 `OD_RUNTIME_MODE`）支持 `standalone` / `agent`。
- **Channel Kit（`channels/*.json`）**：团队可 Git 共享的账号标准化模板（目标画幅、风格包、音色与数字人映射名、安全区策略、读音词典、Prompt 规范）。
- **Episode Workspace（`episodes/<channel>/<episodeId>/`）**：剧集独立目录与状态机（`draft → planned → queued → running → qa_review → ready → published | error`），彻底解决并发踩踏并保持旧版 `npm run make` 与现有 16 组测试向下兼容。
- **6 大 AI 认知契约**：在 `storyboard.plan.v1` 基础上补齐 `script.review.v1`、`motion.plan.v1`、`media.review.v1`、`publish.pack.v1`、`qa.action.v1`。
- **持久化批量队列**：将 [runner.mjs](file:///d:/oral-video-studio/server/services/runner.mjs) 的单任务锁升级为磁盘持久化 FIFO 队列（`output/queue.json`），支持多条入队、失败隔离与重启状态恢复。
- **WorkBuddy 细粒度 CLI & WebUI 双模式**：新增 `agent/cli.mjs` 并重写 [SKILL.md](file:///d:/oral-video-studio/SKILL.md)；WebUI 补充频道切换、剧集抽屉、队列监控与审片打回面板。

#### M2 · 方案 B 一稿三发 + 成品包 + 句级配音（详细规格见 [M2_SPEC.md](file:///d:/oral-video-studio/docs/M2_SPEC.md)）
- **双母版复用分叉**：改造 [03_timeline.mjs](file:///d:/oral-video-studio/pipeline/03_timeline.mjs)、[04_render.mjs](file:///d:/oral-video-studio/pipeline/04_render.mjs)、[05_compose.mjs](file:///d:/oral-video-studio/pipeline/05_compose.mjs)、[06_qa.mjs](file:///d:/oral-video-studio/pipeline/06_qa.mjs) 支持 `--aspect <9:16|3:4>` 与 `--tag`，复用单次上游产物输出 `video_9x16.mp4` 与 `video_3x4.mp4`。
- **自动封面与三平台发布包**：在 [Root.tsx](file:///d:/oral-video-studio/remotion/src/Root.tsx) 注册 `<Still id="CoverImage" />`，自动生成 `cover_xhs_3x4.png`、`cover_wx_3x4.png`（兼顾视频号转发中心裁剪区）、`cover_dy_9x16.png`；新增 `05b_publish_pack.mjs` 打包平台文案、`.srt` 与图片版权清单至 `deliverables/`。
- **三平台安全区交集**：新增 `pipeline/safe-zones.mjs`，提供抖音 / 视频号 / 小红书及三平台交集遮挡区定义，WebUI 预览叠加安全框，字幕定位自动避开 UI 遮挡区。
- **句级 TTS 缓存与频道读音词典**：改造 [02_tts.py](file:///d:/oral-video-studio/pipeline/02_tts.py) 实现 `tts-cache/<provider>-<voiceHash>-<sentenceHash>.wav` 缓存命中复用 + 多音字/专有名词前置替换 + 单句试听重配。
- **BGM 混音与人声闪避引擎**：升级 [audio-post.mjs](file:///d:/oral-video-studio/pipeline/audio-post.mjs) 与 [05_compose.mjs](file:///d:/oral-video-studio/pipeline/05_compose.mjs)，支持基于 `assets/bgm/` 的情绪匹配、防连期重复轮换与 `sidechaincompress` 自动闪避（`-14` 至 `-18 dB`），输出 `-16 LUFS` 立体声 AAC；曲库为空时自动跳过、零报错。

#### M3 · AutoDL 弹性部署（HeyGem）+ 动态数字人融合（详细规格见 [M3_SPEC.md](file:///d:/oral-video-studio/docs/M3_SPEC.md)）
- **Pre-M3 专项调研（Spike，不动业务代码）**：
  - 针对弹性部署「停机释放容器」特性与「数字人参考底片按频道高频复用」特征，完成 3 种样片托管/传输方案对比并定案：
    1. 频道参考底片随推理依赖固化进 AutoDL 私有镜像；
    2. 云端对象存储（OSS/COS）URL 按需拉取缓存；
    3. 按内容指纹的增量直传与容器内复用缓存。
  - 确定 HeyGem 推理镜像的 HTTP Worker 协议（提交任务 / 轮询进度 / 下载结果）。
- **`DigitalHumanProvider` 抽象层（仅路径 B）**：
  - 拆分 [digital_human.mjs](file:///d:/oral-video-studio/pipeline/digital_human.mjs)，保留 `kaggle-latentsync` 兜底，新增 `autodl-pro`（HeyGem）Provider：
    - 使用 `AUTODL_DEV_TOKEN` 对接 `api.autodl.com`；
    - 执行前校验余额（`wallet`）与跨区 GPU 库存（`stock`）；
    - 按批量队列租约自动 `dep-create` 拉起弹性容器，连续消化队列中全部数字人任务，空闲超时或全部完成后自动 `dep-stop` 止损；
    - 支持 `segmentMode: "active-scenes"`，仅对出镜幕音频切片生成口型，纯动画幕跳过推理以节省 50%+ 算力。
- **分镜级动态数字人导演**：
  - 扩展 `storyboard.plan.v1` 与 [types.ts](file:///d:/oral-video-studio/remotion/src/types.ts)，为每幕增加可选 `avatar` 调度字段：`preset`（`hero-full` / `half-split` / `corner-pip` / `bottom-center` / `hidden`）、`x`、`y`、`width`、`shape`、`zLayer`（预留 `front` / `behind-text`）。
  - 在 [NarratedVideo.tsx](file:///d:/oral-video-studio/remotion/src/narrated/NarratedVideo.tsx) 顶层保持**唯一连续的 `<Video>` 实例**确保全程唇形同步不漂移；[AvatarLayer.tsx](file:///d:/oral-video-studio/remotion/src/narrated/AvatarLayer.tsx) 在幕切换的 10–14 帧内对位置、尺寸、圆角与透明度做平滑补间动画，且每幕内部 `computeSafeBox` 按当前幕生效的数字人矩形动态避让（兼容 `9:16` 与 `3:4`）。

#### M4 · 全自动 QA 自愈闭环 + 团队复制收口（详细规格见 [M4_SPEC.md](file:///d:/oral-video-studio/docs/M4_SPEC.md)）
- **生产级 QA 门禁与自愈闭环**：升级 `pipeline/qa-checks.mjs` 与 [06_qa.mjs](file:///d:/oral-video-studio/pipeline/06_qa.mjs)，新增缺图检测、单幕静止 `>10s` 检测、三平台安全区碰撞检测、按「每幕首帧」抽帧拼图，并输出结构化 `repairHints[]` 供 WorkBuddy Agent 读取并自动修补重渲。
- **审片打回与存储运维**：WebUI 成片区支持逐幕标记问题写入 `review.json`；任务进入 `ready` / `published` 超过保留天数后自动清理 `slides.mp4` 等大体积中间产物；网络搜图增加 `blacklist.json` 拉黑低质/带水印图源。
- **前端模块化与黄金回归集**：参考后端 `P2.1` 拆分模式，将 6,384 行 [app.js](file:///d:/oral-video-studio/app.js) 按面板拆为原生 ESM 模块（保持零构建、零根目录依赖）；固化 2 条黄金测试文案作为发版回归门禁。

#### M5 · 远期演进规划（按需立项）

##### 1. AutoDL 远期数字人引擎选型建议
M3 的 `autodl-pro` Provider 将推理通信收敛为标准 HTTP Worker 协议，未来在 AutoDL 私有镜像内更换或并行扩展新引擎时，口播工坊主干可零改动热切换：

| 引擎 | 核心定位 | 核心优势 | 局限性 | 推荐用途 |
| :--- | :--- | :--- | :--- | :--- |
| **HeyGem（已测试）** | 商业开源对口型 | 中文唇形稳定、工程成熟、AutoDL 已验证 | 上半身动作与微表情幅度有限 | **M3 主力稳定引擎** |
| **MuseTalk 1.5（腾讯开源）** | 潜空间实时唇形同步 | 推理极快（4090 上 60s 视频 `<1` 分钟），吞吐成本最低 | 大角度转头或强遮挡下细节略逊于扩散模型 | **大批量矩阵提速备选** |
| **LatentSync 1.5 / 1.6（字节开源）** | 音频条件扩散模型 | 唇形自然度与牙齿/光影一致性极佳；迁移到 AutoDL 4090 比 Kaggle 快 4–5 倍 | 单条耗时与显存占用高于 MuseTalk | **高画质主力备选** |
| **EchoMimic V2 / LivePortrait + Audio2Motion** | 全脸表情 + 头部微动 + 半身手势驱动 | 彻底打破“只有嘴动、身体僵硬”的 AI 感，支持语义点头与手势强调 | 对参考底片要求严、链路更重 | **旗舰 IP 账号突破天花板** |

##### 2. 下一代「透明抠像无框融合 + 动态 B-roll」
- **AutoDL 尾部实时抠像**：数字人推理完成后在同卡紧接运行 **Robust Video Matting（RVM）** 或 **BiRefNet**（约 15–30s），输出带 Alpha 透明通道的视频（WebM VP9 Alpha 或上下拼帧 `avatar-matte.mp4`），Remotion 直接渲染无边框透明数字人。
- **景深穿插 + 动态 B-roll**：解锁 M3 预留的 `zLayer: "behind-text"`，让超大标题与数据图表置于数字人身后的景深层，字幕置于身前；同时在 [parts.tsx](file:///d:/oral-video-studio/remotion/src/narrated/parts.tsx) 接入 `<OffthreadVideo>` 支持 MP4/MOV 动态 B-roll，形成「动态背景 B-roll → 中景大字/图表 → 前景抠像数字人 → 顶层安全区字幕」的四层演播室级视觉架构。
- **可选运营增强**：BGM 情绪曲库扩充、飞书/企微/钉钉 Webhook 通知、投放表现数据复盘反哺分镜与封面配方。

---

## 四、跨阶段开发红线与验证体系

1. **零根目录依赖**：严格遵守 [AGENTS.md](file:///d:/oral-video-studio/AGENTS.md)，根目录 `package.json` 不新增任何第三方 npm 依赖（Node 20+ 原生 API 实现队列、CLI 与 HTTP 调用；Remotion 依赖严格隔离在 `remotion/`）。
2. **契约与跨端同步**：所有分镜/风格/画幅/Job Spec 字段变更必须同步 `pipeline/plan.mjs`（及 M1 的 `contracts.mjs`）、`pipeline/prompts/*.md`、`remotion/src/types.ts`、`agent/schema.json` 与单元测试。
3. **隐私与凭据安全**：`AUTODL_DEV_TOKEN`、AI Key 等凭据仅允许存于 `config/private.json` 或环境变量，严禁入库或出现在日志与脱敏配置响应中；`episodes/`、`deliverables/`、`output/queue.json` 必须纳入 `.gitignore`。
4. **每阶段自动化门禁**：每次提交均须全绿通过：
   ```powershell
   npm run check
   node --check app.js
   npm test
   ```
   各里程碑按需追加专项零依赖 `node --test` 单测：
   - **M1**：`channels-episodes.test.mjs`、`queue.test.mjs`、`dual-mode-cli.test.mjs`、`contracts.test.mjs`
   - **M2**：`dual-master.test.mjs`、`bgm-ducking.test.mjs`、`safe-zone-cover.test.mjs`、`tts-sentence-cache.test.mjs`
   - **M3**：`autodl-provider.test.mjs`、`avatar-staging.test.mjs`
   - **M4**：`qa-repair.test.mjs`、`archive-blacklist.test.mjs`、`golden-regression.test.mjs`
