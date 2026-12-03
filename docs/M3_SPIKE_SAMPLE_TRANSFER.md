# Pre-M3 专项调研（Spike）：AutoDL 弹性部署数字人样片复用与传输协议

> **文档状态**：调研定案（`2026-12-03`）  
> **前置输入**：[PRODUCT_ROADMAP.md](file:///d:/oral-video-studio/docs/PRODUCT_ROADMAP.md)（路线图第 6 项：仅路径 B AutoDL 弹性部署 Pro + HeyGem）

---

## 一、背景与核心矛盾

AutoDL 弹性部署 Pro（`api.autodl.com/api/v1/dev/deployment`）按容器实际存活时间计费，队列空闲时自动 `dep-stop` 停止容器并释放实例状态；而口播工坊的数字人参考底片（通常 30–120 MB 的 MP4）**按频道长期复用、很少频繁更换**。若每集都重新上传整段参考底片，在多集连发或弱上行网络下会造成显著耗时与带宽浪费。

---

## 二、三种样片托管/传输方案对比

| 维度 | 方案 1：固化进 AutoDL 私有镜像（`image-baked`） | 方案 2：云端对象存储拉取（`remote-url`） | 方案 3：内容指纹增量直传 + 租约复用（`fingerprint-upload`） |
| :--- | :--- | :--- | :--- |
| **冷启动上传耗时** | 0 秒（底片已在镜像 `/app/assets/avatars/<sha256>.mp4`） | 取决于云端下行速度（同区 100Mbps+ 通常 2–5s） | 租约内第 1 集上传 1 次，后续集 **0 秒命中** |
| **新增/更换数字人灵活性** | 低（每次换新人像需重建镜像） | 中（需先手工上传至 OSS/COS 并配置签名 URL） | **极高**（本地放入 `assets/avatar/` 即可用，零第三方依赖） |
| **多集队列复用效率** | 100% 复用 | 首次拉取后容器内缓存 100% 复用 | 容器内按 `sha256` 缓存，第 2..N 集 **0 字节跳过** |
| **安全与合规** | 无外网暴露，仅私有镜像可见 | 依赖预签名 URL 有效期控制 | 仅上传至当前独占弹性容器，停机即销毁 |
| **推荐定位** | 稳定主力频道镜像加速补充 | 跨机共享大底片仓库可选扩展 | **M3 默认主方案（兼容 1 与 2）** |

### 调研结论与定案
采用 **「`fingerprint-upload` 为主，同时原生兼容 `image-baked` 与 `remote-url`」** 的统一寻址协议：
1. 本地计算参考底片内容指纹 `sha256 = sha256(reference.mp4)`。
2. Worker 启动后挂载镜像内置固化目录（`--baked-assets-dir`）与运行时缓存目录（`--cache-dir`）。
3. 提交任务前客户端先请求 `HEAD /v1/assets/{sha256}`：
   - **返回 `200`**：命中镜像固化底片或本租约已上传缓存 → **0 字节跳过**；
   - **返回 `404`**：若配置了 `remote-url` 则传 URL 由容器拉取缓存，否则执行一次 `PUT /v1/assets/{sha256}` 二进制上传，随后同队列全部后续剧集自动复用。

---

## 三、标准 HTTP Worker 协议（`dh.worker.v1`）

为保证 M3 主力引擎 **HeyGem** 与 M5 未来演进引擎（**MuseTalk 1.5 / LatentSync 1.5 / EchoMimic V2 / RVM 透明抠像**）对主干完全透明，AutoDL 推理容器统一暴露以下最小 HTTP 接口（默认端口 `8383`）：

| 接口 | 方法 | 用途 | 关键请求 / 响应体 |
| :--- | :---: | :--- | :--- |
| `/health` | `GET` | 容器就绪探活 | `200 {"ok": true, "protocol": "dh.worker.v1", "engine": "heygem", "gpu": "..."}` |
| `/v1/assets/{sha256}` | `HEAD` | 检查底片/音频缓存是否已存在 | `200`（已存在，Header 含 `X-Asset-Source: baked\|cache`）/ `404`（缺失） |
| `/v1/assets/{sha256}` | `PUT` | 增量上传底片或音频切片 | Raw Binary Body（`video/mp4` 或 `audio/wav`）→ `200 {"ok": true, "sha256": "...", "bytes": ...}` |
| `/v1/jobs` | `POST` | 提交对口型推理任务 | `{"referenceSha256", "referenceUrl?", "audioSha256", "variant", "maxSide", "cropPct"}` → `202 {"jobId": "..."}` |
| `/v1/jobs/{jobId}` | `GET` | 查询推理进度与状态 | `{"jobId": "...", "status": "queued\|running\|done\|error", "progress": 0.65, "error?": "..."}` |
| `/v1/jobs/{jobId}/result` | `GET` | 下载推理成片 MP4 | `200 video/mp4` 二进制流 |
