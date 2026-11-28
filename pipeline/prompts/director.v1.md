# 导演 Prompt · v1

> 版本：`director.input.v1` → `storyboard.plan.v1`
> 用途：把文案交给任意高级模型（GPT / Claude / Gemini / DeepSeek…），产出可直接导入本系统的分镜 JSON。

## 使用方式

1. 在控制台「外部导演方案」里点 **导出 Prompt**（或 `GET /api/plan/export`）。
2. 把整段 Prompt 粘贴给外部模型。
3. 把模型返回的 JSON 存成文件，点 **导入方案**（或 `POST /api/plan/import`）。
4. 系统校验句子覆盖、角色/变体白名单、字段长度；越界字段只回退该字段，不会整份丢弃。

## 幕角色

| role | 中文 | 用途 | 变体 |
| --- | --- | --- | --- |
| `hook` | 钩子 | 开场第一眼 | hero-backdrop / hero-split / hero-mask |
| `claim` | 主张 | 明确判断 | statement / statement-side |
| `data` | 数据证据 | 数字、比例、排名 | stat-hero / stat-row / bars / progress |
| `compare` | 对比 | 前后 / 正反 | compare-split / compare-stack |
| `list` | 清单 | 并列要点 | list-stack / list-cards / list-chips |
| `quote` | 引语 | 引用 / 设问 | quote-card / quote-mask |
| `process` | 流程 | 步骤 / 因果 | steps / timeline |
| `place` | 地点 | 地点 / 现场 | location-card / location-full |
| `reveal` | 揭晓 | 反转 / 结论 | reveal-stack / reveal-split |
| `closing` | 收尾 | 总结 / 行动 | closing-cta / closing-minimal |

## 输出结构

```json
{
  "version": "storyboard.plan.v1",
  "scenes": [
    {
      "sentences": [1, 2],
      "role": "data",
      "variant": "stat-row",
      "title": "40% 的家庭卡在这一步",
      "barTitle": "数据",
      "bullets": ["跨境重复征税", "申报窗口只有 90 天"],
      "number": "40",
      "unit": "%",
      "focal": "number",
      "transition": "push",
      "pace": "fast",
      "emphasis": [{ "text": "40%", "at": 0.6 }],
      "media": {
        "photoKey": "hk-banknotes",
        "photoQuery": "Hong Kong dollar banknotes",
        "wikiTitle": "Hong Kong dollar"
      }
    }
  ]
}
```

## 硬约束

- `sentences` 必须从 1 开始连续覆盖全部句子，不重不漏。
- 第一幕 `role=hook`，最后一幕 `role=closing`。
- `variant` 必须属于当前 `role`；越界会回退为该角色默认变体。
- 相邻两幕 `variant` 不同；全片至少 3 种角色。
- `transition` ∈ `cut / fade / push / blur / wipe / scale / flash`。
- `focal` ∈ `title / number / quote / keyword / photo`。
- `pace` ∈ `fast / steady / calm`。
- `bullets` 最多 3 条，每条 ≤ 24 字；`title` ≤ 26 字。
- 只输出 JSON。

## 导入接口

```http
POST /api/plan/import
Content-Type: application/json

{ "plan": { "scenes": [ ... ] }, "apply": true }
```

返回 `{ ok, count, scenes, applied, warnings }`。`apply=true` 会立即重生成预览稿（`01b`），不触发配音与渲染。
