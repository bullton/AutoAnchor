---
trigger: glob
globs: "**/agent/**, **/server.mjs, **/server/**, **/app.js, **/index.html, **/admin.*, **/setup.*, **/pipeline/photos.mjs, **/pipeline/private.mjs, **/pipeline/net-guard.mjs"
description: Rules for Agent CLI (agent/), server.mjs HTTP API, image proxy security, and frontend console.
---

# Agent CLI & Server API Rules

## 1. Agent 入口协议（`agent/run.mjs` & `agent/schema.json`）
- `agent/run.mjs` 的 `stdout` 是结构化 **NDJSON（每行一个 JSON 对象）**，供上游 Agent 机器解析；禁止向 `stdout` 打印非 JSON 调试日志（错误用法提示只走 `stderr`）。
- 保持事件类型稳定：`server`、`accepted`、`status`、`done`、`error`、`canceled`、`timeout`；保持退出码语义稳定：`0` 成功、`1` 启动/参数/网络错误、`2` 任务执行失败、`3` 超时、`130` 取消。
- `agent/schema.json` 必须与 `server.mjs` 的 `/api/agent/run` 参数校验以及 `remotion/src/theme.ts` 的 `StyleId` 枚举保持同步。

## 2. `server.mjs` 安全与路由规范
- 服务默认绑定 `127.0.0.1:4310`（仅限本机）；除非用户显式设置 `OD_UI_HOST`，不要放开公网监听。
- **防 SSRF（图片代理）**：`/api/scene/network/thumb` 必须维持 `https:` 协议校验、固定白名单（`IMAGE_PROXY_HOSTS`）+ 当次搜索结果限时白名单（`IMAGE_PROXY_EXTRA`）+ 响应 `Content-Type: image/*` 校验，禁止退化为任意 URL 抓取器。
- **防路径穿越**：所有文件读写/上传/下载接口必须校验解析后的目标路径位于允许的项目子目录内（如 `assets/`、`output/runs/`、`input/`）。
- **凭据脱敏**：所有向前端或外部返回私有配置的接口必须经 `maskedPrivate()` 或等价脱敏逻辑，仅返回 `hasApiKey`/`hasKey`/`hasToken` 布尔状态，绝不回显明文密钥。

## 3. 网络配图与无依赖约束
- `pipeline/photos.mjs` 自动搜图顺序为百度图片 → Openverse / Wikimedia Commons；写入 `assets/photos/manifest.json` 时必须保留 `author`、`license`、`source`、`title`，并在百度等非 CC 图源上明确标注版权待确认。
- 根目录（`server.mjs`、`app.js`、`agent/`、`pipeline/*.mjs`）不引入第三方 npm 包，仅使用 Node.js 内置模块与浏览器原生 API。
- 修改 `server.mjs`、`app.js`、`agent/run.mjs` 或 `pipeline/*.mjs` 后，使用 `node --check <file>` 校验语法。
