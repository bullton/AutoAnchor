---
trigger: always_on
description: Prevent leaking private credentials, personal media, or local runtime state into git or logs.
---

# Privacy & Git Hygiene Rules

1. **绝不入库的私有与运行态文件**：
   - 密钥与私有配置：`config/private.json`、`.env`、`config/.kaggle/`、`pipeline/tts/voicestudio_profiles.json`
   - 个人素材与成片：`assets/voice-ref/*`、`assets/avatar/*`、`assets/photos/*`、`assets/materials/*`、`input/script.txt`、`input/series.json`、`output/`、`final.mp4`
   - 每机运行态配置：`pipeline/ui.json`、`pipeline/layout.json`、`pipeline/layout-presets.json`、`pipeline/layout-templates.json`、`pipeline/photo-overrides.json`、`pipeline/scene-layouts.json`、`pipeline/motion.json`、`pipeline/ai.json`
2. **模板同步**：在 `pipeline/private.mjs` 的 `EMPTY` 中新增任何配置项时，必须同步更新 `config/private.example.json`（只写占位默认值，不含真实密钥或本机绝对路径）。
3. **日志与错误输出**：禁止在服务端响应、任务日志、终端输出或 commit message 中打印 `apiKey`、`KAGGLE_KEY`、`access_token` 等凭据。
4. **提交前清理**：不要把一次性探针脚本（如 `od-test-*.mjs`）、临时截图或调试日志留在工作区或提交进仓库。
