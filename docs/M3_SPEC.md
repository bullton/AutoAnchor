# M3 实施规格书：AutoDL 弹性部署（HeyGem）+ 动态数字人融合

> **对应总路线**：[PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) · **阶段 M3**  
> **前置调研**：[M3_SPIKE_SAMPLE_TRANSFER.md](file:///d:/oral-video-studio/docs/M3_SPIKE_SAMPLE_TRANSFER.md)  
> **状态**：M3.0–M3.4 已全部完成并验收通过（`2026-12-03`）  
> **前置约束**：遵守 [AGENTS.md](file:///d:/oral-video-studio/AGENTS.md) 全部红线（零根目录 npm 依赖、跨机路径可移植、私有配置脱敏、契约同步）。

---

## 一、目标与范围（Scope）

### In Scope（M3 必须交付）
1. **`DigitalHumanProvider` 抽象层与 `autodl-pro`（HeyGem）接入**：
   - 仅接入 **路径 B（AutoDL 弹性部署 Pro，`https://api.autodl.com` + `AUTODL_DEV_TOKEN`）**；
   - 执行前校验账户余额（`wallet/balance`）与跨可用区 GPU 库存（`machine/region/gpu_stock`）；
   - 按批量队列租约自动 `dep-create`（`POST /api/v1/dev/deployment`）拉起容器并复用；队列排空或显式停止时自动 `dep-stop`（`PUT /api/v1/dev/deployment/operate`）止损停费；
   - 保留 `kaggle-latentsync` 作为低成本兜底引擎。
2. **样片指纹复用与 `dh.worker.v1` 推理协议**：
   - 落地 [pipeline/digital_human/autodl_heygem_worker.py](file:///d:/oral-video-studio/pipeline/digital_human/autodl_heygem_worker.py) 标准化容器端 Worker；
   - 支持 `fingerprint-upload`（SHA-256 去重跳过）/ `image-baked` / `remote-url`。
3. **重点幕按需推理切片（`segmentMode: "active-scenes"`）**：
   - 读取分镜中各幕 `avatar.preset`，自动跳过 `preset === "hidden"` 的纯动画幕音频切片，仅将出镜幕切片送往数字人推理，随后与填充占位段无缝拼接为与 `voice.wav` 严格等长、帧同步的 `avatar.mp4`。
4. **分镜级动态数字人导演与单 `<Video>` 平滑补间**：
   - 统一 `AVATAR_PRESETS`（`hero-full` / `half-split` / `corner-pip` / `bottom-center` / `hidden`）与 `AVATAR_ZLAYERS`（`front` / `behind-text`）；
   - [NarratedVideo.tsx](file:///d:/oral-video-studio/remotion/src/narrated/NarratedVideo.tsx) 顶层保持唯一连续 `<Video>` 实例（`hidden` 时仅置透明不卸载，锁死音画时钟不漂移），同时每幕通过独立 `<LayoutContext.Provider>` 动态驱动 `useSafeBox()` 避让；
   - [AvatarLayer.tsx](file:///d:/oral-video-studio/remotion/src/narrated/AvatarLayer.tsx) 在幕切换前 12 帧内完成位置、宽高、圆角、描边与透明度的平滑立方缓动补间（兼容 `9:16` 与 `3:4`）。
5. **频道 / 队列 / API / CLI / WebUI 全链路打通**：
   - 频道模板与 Job Spec 支持 `digitalHuman.provider` 与 `digitalHuman.segmentMode`；
   - 提供 `GET /api/digital-human/autodl/status` 与 `POST /api/digital-human/autodl/stop` 运维接口，凭据严格经 `maskedPrivate()` 脱敏。

### Out of Scope（留待 M4–M5）
- 生产级 QA `repairHints[]` 自愈闭环、`app.js` 拆文件重构（归属 **M4**）。
- AutoDL 尾部 RVM/BiRefNet 实时透明抠像、`zLayer: "behind-text"` 透明景深穿插实装、MP4 动态 B-roll 与 MuseTalk/EchoMimic 引擎扩充（归属 **M5**）。

---

## 二、分批实施与验收门禁（Batches M3.0 → M3.4）

| 批次 | 实施内容 | 核心文件 | 验收门禁 |
| :---: | :--- | :--- | :--- |
| **M3.0** | 样片传输调研定案 + M3 规格书 | `docs/M3_SPIKE_SAMPLE_TRANSFER.md`, `docs/M3_SPEC.md` | 文档齐备 |
| **M3.1** | `DigitalHumanProvider` 抽象 + `autodl-pro` + 队列租约 + 按需切片 | `pipeline/private.mjs`, `config/private.example.json`, `pipeline/digital_human.mjs`, `pipeline/digital_human/providers/{base,autodl-pro,kaggle-latentsync}.mjs`, `autodl_heygem_worker.py` | `tests/autodl-provider.test.mjs` 通过 |
| **M3.2** | 分镜级动态数字人导演 + 单 `<Video>` 12 帧平滑补间 + 逐幕安全区避让 | `pipeline/avatar-staging.mjs`, `pipeline/plan.mjs`, `pipeline/prompts/director.v1.md`, `remotion/src/{types.ts,narrated/{avatarStaging.ts,AvatarLayer.tsx,NarratedVideo.tsx}}` | `tests/avatar-staging.test.mjs` + Remotion TS 编译通过 |
| **M3.3** | Channel Kit / Runner / Queue 租约联动 / API / CLI / WebUI 集成 | `pipeline/channels.mjs`, `channels/default.json`, `server/{context,services/runner,routes/episodes}.mjs`, `agent/{cli.mjs,schema.json}`, `index.html`, `app.js`, `SKILL.md`, `docs/ARCHITECTURE.md` | 队列联动与接口测试通过 |
| **M3.4** | 全量回归门禁 | `npm run check`, `node --check app.js`, `npm test` | 全部单测零失败 |
