# M2 实施规格书：方案 B 一稿三发 + 成品包 + 句级配音 + BGM 闪避

> **对应总路线**：[PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md) · **阶段 M2**  
> **状态**：M2.0–M2.5 已全部完成并验收通过（`2026-12-02`）  
> **前置约束**：遵守 [AGENTS.md](file:///d:/oral-video-studio/AGENTS.md) 全部红线（零根目录 npm 依赖、跨机路径可移植、私有配置脱敏、契约同步）。

---

## 一、目标与范围（Scope）

### In Scope（M2 必须交付）
1. **三平台安全区引擎（`pipeline/safe-zones.mjs`）**：覆盖 `tri-platform`（三平台交集）、`douyin`、`wechat_channels`、`xiaohongshu`、`none`，驱动 `03_timeline.mjs` 字幕自动避让，并在 WebUI 提供实时叠加预览框。
2. **Remotion 自动封面（`<Still id="CoverImage" />` + `pipeline/04b_cover.mjs`）**：基于同一套视觉风格与首幕主题，自动渲染 `cover_xhs_3x4.png`（小红书 3:4）、`cover_wx_3x4.png`（视频号 3:4 兼顾转发中心裁剪区）、`cover_dy_9x16.png`（抖音 9:16）。
3. **方案 B 双母版复用分叉**：分镜（`01`）、配音（`02`）、数字人（`DH`）每集仅跑 1 次；`03_timeline.mjs` / `04_render.mjs` / `05_compose.mjs` / `06_qa.mjs` 支持 `--aspect` 与 `--tag`，复用上游产物产出 `video_9x16.mp4` + `video_3x4.mp4`（同时保留主母版别名 `final.mp4` 向下兼容）。
4. **三平台成品打包器（`pipeline/05b_publish_pack.mjs`）**：输出多画幅成片、多规格封面、字幕 `.srt`、`publish.json` 与可直接复制的 `xiaohongshu.txt` / `wechat_channels.txt` / `douyin.txt`、版权清单 `credits.json`、聚合质检 `qa-summary.json` 及索引 `manifest.json` 到 `deliverables/`（并镜像同步至外部工作区）。
5. **句级 TTS 缓存与频道读音词典（`pipeline/02_tts.py` / `02_tts.mjs`）**：实现 `output/tts-cache/<provider>-<voiceHash>-<sentenceHash>.wav` 缓存命中复用、多音字/专有名词前置替换（不污染字幕原文）与单句试听重配接口 `POST /api/tts/preview-sentence`。
6. **BGM 曲库轮换与人声闪避引擎（`pipeline/bgm.mjs` + `audio-post.mjs` + `05_compose.mjs`）**：支持 `assets/bgm/` 情绪匹配、频道级防连期重复轮换与 FFmpeg `sidechaincompress` 人声自动闪避（`-14` 至 `-18 dB`）+ `-16 LUFS` 立体声混音；无曲库时自动优雅跳过、零报错。
7. **WebUI / CLI / Schema 升级**：安全区预览框、频道双目标与读音词典编辑、逐句试听按钮、双母版切换播放器、封面预览条与一键复制三平台文案。

### Out of Scope（留待 M3–M5）
- AutoDL 弹性部署（HeyGem）与分镜级动态数字人位置/大小补间（归属 **M3**）。
- 生产级 QA `repairHints[]` 自愈闭环、`app.js` 拆文件重构与图源拉黑库（归属 **M4**）。

---

## 二、核心目录与命名约定

### 1. 双母版产物命名（`artifacts/` 与 `deliverables/`）
- 单画幅/主母版兼容别名：`final.mp4`、`props.json`、`subtitles.ass`、`subtitles.srt`、`qa-report.json`、`qa-contact-sheet.jpg`、`cover-frame0.jpg`。
- 多目标带 `--tag <9x16|3x4>` 产物：
  - `props.<tag>.json`、`subtitles.<tag>.ass`、`subtitles.<tag>.srt`、`slides.<tag>.mp4`
  - `video_<tag>.mp4`（例如 `video_9x16.mp4`、`video_3x4.mp4`）
  - `qa-report.<tag>.json`、`qa-contact-sheet.<tag>.jpg`、`cover-frame0.<tag>.jpg`
- 自动封面：`cover_xhs_3x4.png`、`cover_wx_3x4.png`、`cover_dy_9x16.png`、`covers.json`。
- 三平台成品包（`deliverables/`）：
  - `video_9x16.mp4`、`video_3x4.mp4`（及兼容 `final.mp4`）
  - `cover_xhs_3x4.png`、`cover_wx_3x4.png`、`cover_dy_9x16.png`、`cover-frame0*.jpg`
  - `subtitles.srt`（及 `subtitles.*.srt`）
  - `publish.json`、`xiaohongshu.txt`、`wechat_channels.txt`、`douyin.txt`
  - `credits.json`、`qa-summary.json`、`manifest.json`

### 2. BGM 曲库规范（`assets/bgm/`）
- `.gitignore` 忽略 `assets/bgm/*` 音频大文件，仅保留 `.gitkeep` 与 `catalog.example.json`。
- 情绪枚举：`auto` / `calm` / `tech` / `upbeat` / `dramatic` / `warm` / `neutral`。
- 曲库目录为空时，`selectBgmTrack()` 返回 `{ enabled: false, reason: "no-bgm-library", track: null }`，`05_compose.mjs` 自动回退纯人声合成，零报错。

---

## 三、分批实施与验收门禁（Batches M2.0 → M2.5）

| 批次 | 实施内容 | 核心文件 | 验收门禁 |
| :---: | :--- | :--- | :--- |
| **M2.0** | 规格书与 BGM 目录规范 | `docs/M2_SPEC.md`, `assets/bgm/*`, `.gitignore` | 文档与目录模板就绪 |
| **M2.1** | 三平台安全区 + `<Still id="CoverImage" />` + `04b_cover.mjs` | `pipeline/safe-zones.mjs`, `pipeline/03_timeline.mjs`, `remotion/src/{Root,CoverImage,types}.*`, `pipeline/04b_cover.mjs` | 新增 `tests/safe-zone-cover.test.mjs` 通过 |
| **M2.2** | 双母版复用分叉 + `05b_publish_pack.mjs` + 多目标调度 | `pipeline/{config,03_timeline,04_render,05_compose,06_qa,05b_publish_pack,episodes,run}.mjs`, `server/{context,services/runner,routes/static,routes/episodes}.mjs` | 新增 `tests/dual-master.test.mjs` 通过 |
| **M2.3** | 句级 TTS 缓存 + 频道读音词典 + 单句试听接口 | `pipeline/02_tts.py`, `pipeline/02_tts.mjs`, `server/routes/{episodes,static}.mjs` | 新增 `tests/tts-sentence-cache.test.mjs` 通过 |
| **M2.4** | BGM 轮换 + `sidechaincompress` 人声闪避 | `pipeline/bgm.mjs`, `pipeline/audio-post.mjs`, `pipeline/05_compose.mjs`, `pipeline/channels.mjs`, `channels/default.json` | 新增 `tests/bgm-ducking.test.mjs` 通过 |
| **M2.5** | WebUI / CLI / Schema / 文档升级与全量门禁 | `index.html`, `app.js`, `styles.css`, `agent/{cli.mjs,schema.json}`, `SKILL.md`, `docs/ARCHITECTURE.md` | `npm run check`、`node --check app.js`、`npm test` 全绿 |
