---
trigger: glob
globs: "**/pipeline/digital_human/**, **/pipeline/digital_human.mjs, **/pipeline/02_tts.mjs, **/pipeline/02_tts.py, **/pipeline/tts/**, **/pipeline/scripts/**"
description: Rules for Kaggle LatentSync digital human pipeline and multi-provider TTS adapters.
---

# Digital Human & TTS Pipeline Rules

## 1. Kaggle LatentSync（`pipeline/digital_human/`）硬件与模型红线
- **模型锁定 1.5 @ 256**：Kaggle 单张 T4 可用显存约 15 GB，LatentSync 1.6 @ 512 需约 18 GB 会 OOM，且官方 pipeline 不支持跨卡拆分 UNet。
- **4K 预处理与人脸最小尺寸**：4K 源视频必须先缩放（全身长边默认 1440；半身按 `cropPct` 裁头肩后缩至高 1280），同时保证人脸检测框 ≥ `50×80 px`（避免全身缩过小导致 `FaceDetector` 漏检）。
- **远端环境与精度**：Kaggle 镜像默认 Python 3.13，Notebook 内必须通过 `uv` 隔离 Python 3.10 环境；T4（compute capability 7.5）保留 `fp16`（判断条件 `>= 7`，不能退回官方 `<= 7` 强制 fp32）。
- **排队与复用**：推送内核必须显式携带 `--accelerator NvidiaTeslaT4`，保留排队超时自动取消重试（`--queue-timeout-min`、`--queue-retries`）与数据集指纹复用逻辑，避免重复上传大文件。

## 2. 数字人阶段输入输出契约（`pipeline/digital_human.mjs`）
- `--reference` 必须是真实视频文件（`.mp4/.mov/.mkv/.webm/.m4v/.avi`），禁止接受静态人像图片。
- 执行完成后必须：
  1. 将选定变体（`closeup` / `fullbody`）成片复制到 `<outRoot>/avatar.mp4`；
  2. 将带 `width`、`height`、`aspect`、`duration`、`kernel`、`kernelUrl` 的清单写入 `<outRoot>/digital-human.json`，供 `03_timeline.mjs` 自动将布局切为 `mode: "video"` 并回填真实 `aspect`。
- Kaggle 账号与凭据仅通过 `config/private.json`、`config/.kaggle/`、`~/.kaggle/` 或环境变量动态注入，严禁在脚本或 Notebook 中硬编码任何账号、slug 所有者或 Token。

## 3. 多引擎 TTS 契约（`pipeline/02_tts.*` & `pipeline/tts/`）
- 运行时配置通过 `mergeTtsConfig()` 合并 `pipeline/tts/config.json`（公共默认）与 `config/private.json` 的 `tts` 覆盖层，写入 `<outDir>/.tts.config.json` 传给 `02_tts.py`。
- 严禁将个人 `refWav`、`promptWav`、`refText` 或音色缓存写回受版本控制的 `pipeline/tts/config.json`。
- 启动所有 Python 子进程时必须显式设置 `PYTHONUTF8=1` 与 `PYTHONIOENCODING=utf-8`，并使用 `privatePaths()` 解析的 Python 路径。
- 修改 `pipeline/digital_human/run.py` 或 TTS Python 脚本后，使用 `python -m py_compile <file>` 校验语法。
