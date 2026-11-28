# 风格提取 Prompt · v1

> 用途：让视觉模型看参考视频/截图，输出可导入的风格包。风格复刻功能暂缓，但本 Prompt 与 `styles/packs/*.json` 的字段已对齐。

## Prompt

你是视觉风格分析器。观察参考视频或截图，输出可复用的竖屏风格包 JSON。

观察维度：

- `palette`：bg / bgSoft / ink / inkDim / inkFaint / accent / accentSoft / line
- `typography`：displayFont 类别（sans / serif / mono / heavy / rounded）、titleWeight、titleTracking、大小写
- `composition`：标题位置（顶部 / 居中 / 贴底）、图片占比、正文对齐、留白
- `motion`：进场（rise / slide / zoom / blur / wipe）、出场、标题效果（mask / pop / typewriter）、节奏
- `signature`：1-3 个最容易被认出的动作或装饰

输出：

```json
{
  "id": "short-name",
  "name": "中文名",
  "palette": {
    "bg": "#0E1116",
    "bgSoft": "#161B23",
    "ink": "#F5F1EA",
    "inkDim": "rgba(245,241,234,0.62)",
    "inkFaint": "rgba(245,241,234,0.34)",
    "accent": "#E8A33D",
    "accentSoft": "rgba(232,163,61,0.16)",
    "line": "rgba(245,241,234,0.16)"
  },
  "look": {
    "displayFont": "sans",
    "titleWeight": 800,
    "titleTracking": 1,
    "titleAlign": "left",
    "marker": "bar",
    "rule": "bar",
    "radius": 2,
    "pattern": "lines",
    "cta": "pill"
  },
  "motion": {
    "enter": "rise",
    "exit": "fade",
    "title": "mask",
    "body": "stagger",
    "accent": "sweep",
    "pace": "steady",
    "intensity": 1
  },
  "signature": ["标题遮罩上移", "扫光"],
  "notes": "一句可执行的复刻建议"
}
```

只输出 JSON。
