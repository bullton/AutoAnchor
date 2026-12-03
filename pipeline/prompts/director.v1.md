# 导演 Prompt · v1

> 版本：`director.input.v1` → `storyboard.plan.v1`
> 用途：把文案交给任意高级模型（GPT / Claude / Gemini / DeepSeek…），产出可直接导入本系统的分镜 JSON。

## 使用方式

1. 在控制台「外部导演方案」里点 **复制 Prompt** 或 **导出 .md**（或 `GET /api/plan/export`）；若在控制台或「后台配置」填写了自定义公共规则与分镜规则，导出时会自动追加到 Prompt 中。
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
  "seriesTitle": "时隔21年\n中国U17男足重返世界赛场",
  "seriesTagline": "从绝境翻盘到八球横扫，这批少年靠什么突围",
  "scenes": [
    {
      "sentences": [1, 2],
      "role": "data",
      "variant": "stat-row",
      "title": "40% 的家庭\n卡在这一步",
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
        "photoQuery": "香港 港币 钞票",
        "wikiTitle": "Hong Kong dollar"
      }
    }
  ]
}
```

## 硬约束

- `seriesTitle`（主标题）：提炼全片核心冲突、结果或反差，有短视频封面抓人感，8-18 个汉字，不要书名号、不要句末句号，不要笼统空泛标签；超过 10 字时主动用 `\n` 断成 2 行，且**严禁在词语、成语、专有名词、数字+单位或英文缩写中间换行**。
- `seriesTagline`（副标题）：补充核心悬念、收益或关键数字，与主标题形成互补不重复，10-22 个汉字，超过 14 字时可在语义停顿处用 `\n` 断成 2 行（同样不截断词语）。
- `sentences` 必须从 1 开始连续覆盖全部句子，不重不漏。
- 第一幕 `role=hook`，最后一幕 `role=closing`。
- `variant` 必须属于当前 `role`；越界会回退为该角色默认变体。
- 相邻两幕 `variant` 不同；全片至少 3 种角色。
- `transition` ∈ `cut / fade / push / blur / wipe / scale / flash`。
- `focal` ∈ `title / number / quote / keyword / photo`。
- `pace` ∈ `fast / steady / calm`。
- 可选每幕 `avatar`（开启数字人时动态控制出镜形态）：
  - `preset` ∈ `hero-full / half-split / corner-pip / bottom-center / hidden`（支持首幕全屏出镜、数据/图表幕缩小为角落画中画或隐藏纯动画，12 帧平滑补间过渡）
  - 可选 `x` / `y` / `width`（`0–1` 归一化坐标与宽度占比）、`shape`（`rounded / circle / ellipse / square`）、`zLayer` ∈ `front / behind-text`
- `title`（每幕标题）：8-18 个汉字的高信息密度短句（不要复述原文整句，不要书名号）；超过 10 字时可用 `\n` 主动断成 2 行，且必须落在完整词边界，绝不截断词语。
- `bullets` 最多 3 条，每条 ≤ 24 字（不加数字序号）。
- `media.photoQuery` 优先写 **中文检索词**（2–4 个精准中文关键词，空格分隔），并遵循分幕贴题铁律：
  - 第一幕（`hook`）必须紧扣 `seriesTitle` 大标题核心主体；
  - 中间幕以该幕正文最具象的实体/机型/人物/地点关键词为主；
  - 最后一幕（`closing`）必须回扣整条视频主题，**严禁**依据“评论区告诉我/关注点赞/你怎么看”等引导语去搜“观众、网友、手机、评论区”等跑偏词。
- 竖屏 9:16 优先纵向层次（`timeline`/`steps` 为竖向推进，慎用多字横排挤压，对比内容较多时优先 `compare-stack`）。
- 只输出 JSON。

## 导入接口

```http
POST /api/plan/import
Content-Type: application/json

{ "plan": { "scenes": [ ... ] }, "apply": true }
```

返回 `{ ok, count, scenes, applied, warnings }`。`apply=true` 会立即重生成预览稿（`01b`），不触发配音与渲染。
