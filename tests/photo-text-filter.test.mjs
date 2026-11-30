import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { paths } from "../pipeline/config.mjs";
import { rankCandidatesWithTextScores, textMetaPenalty } from "../pipeline/photos.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PY = [paths.python, "python"].find(Boolean);

function createSyntheticTestImages(dir) {
  execFileSync(
    PY,
    [
      "-c",
      `
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(r"""${dir}""")
w, h = 480, 640

# 1. Clean natural-like photo (smooth sky + ground gradient, no text)
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
r = np.clip(45 + (yy / h) * 90 + 18 * np.sin(xx / 45.0), 0, 255)
g = np.clip(95 + (yy / h) * 85 + 14 * np.cos(yy / 55.0), 0, 255)
b = np.clip(170 - (yy / h) * 70, 0, 255)
clean_arr = np.stack([r, g, b], axis=-1).astype(np.uint8)
Image.fromarray(clean_arr).save(out / "clean.jpg", quality=92)

# 2. Text-heavy poster/cover image (many crisp horizontal text lines across frame)
poster = Image.new("RGB", (w, h), (242, 244, 248))
draw = ImageDraw.Draw(poster)
try:
    font_big = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 36)
    font_mid = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 24)
except Exception:
    font_big = ImageFont.load_default()
    font_mid = ImageFont.load_default()

lines = [
    ("MARKET WEEKLY REPORT 2026", 45, font_big),
    ("S&P 500 +5.6% NASDAQ +6.7%", 115, font_mid),
    ("DOW JONES INDUSTRIAL +5.5%", 165, font_mid),
    ("TOP 10 AI SEMICONDUCTOR STOCKS", 230, font_big),
    ("KEY SUPPORT & RESISTANCE CHART", 300, font_mid),
    ("NONFARM PAYROLL PREVIEW DATA", 355, font_mid),
    ("JENSEN HUANG CONGRESSIONAL TESTIMONY", 415, font_mid),
    ("INVESTOR BRIEFING SLIDE DECK", 480, font_big),
    ("SOURCE: FINANCIAL SUMMARY PPT", 550, font_mid),
]
for text, y, fnt in lines:
    draw.text((22, y), text, fill=(18, 22, 30), font=fnt)
poster.save(out / "poster.jpg", quality=92)
`,
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    },
  );
}

test("photo_text_score.py distinguishes text-heavy posters from clean images in both RapidOCR and heuristic modes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-pts-test-"));
  try {
    createSyntheticTestImages(tmpDir);
    const input = JSON.stringify({
      items: [
        { id: "clean", path: path.join(tmpDir, "clean.jpg") },
        { id: "poster", path: path.join(tmpDir, "poster.jpg") },
      ],
    });
    const script = path.join(ROOT, "pipeline", "photo_text_score.py");

    const mainOut = execFileSync(PY, [script], {
      cwd: ROOT,
      input,
      encoding: "utf8",
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    const mainData = JSON.parse(mainOut.trim());
    const byIdMain = new Map(mainData.results.map((r) => [r.id, r]));
    assert.equal(byIdMain.get("clean")?.ok, true);
    assert.equal(byIdMain.get("poster")?.ok, true);
    assert.equal(byIdMain.get("clean")?.isTextHeavy, false, `Unexpected text-heavy clean in ${mainOut}`);
    assert.equal(byIdMain.get("poster")?.isTextHeavy, true, `Poster must be flagged text-heavy in ${mainOut}`);
    assert.ok(byIdMain.get("poster").textAreaRatio > byIdMain.get("clean").textAreaRatio);

    const heurOut = execFileSync(PY, [script, "--force-heuristic"], {
      cwd: ROOT,
      input,
      encoding: "utf8",
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    const heurData = JSON.parse(heurOut.trim());
    assert.equal(heurData.engine, "heuristic");
    const byIdHeur = new Map(heurData.results.map((r) => [r.id, r]));
    assert.equal(byIdHeur.get("clean")?.isTextHeavy, false, `Heuristic false positive on clean: ${heurOut}`);
    assert.equal(byIdHeur.get("poster")?.isTextHeavy, true, `Heuristic missed poster: ${heurOut}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("textMetaPenalty and rankCandidatesWithTextScores put clean photos first and fall back gracefully", () => {
  assert.equal(textMetaPenalty({ title: "美股行情分析PPT模板下载" }), 2);
  assert.equal(textMetaPenalty({ title: "New York Stock Exchange Trading Floor" }), 0);

  const candidates = [
    { title: "财经一图看懂海报", width: 1080, height: 1920, downloadUrl: "https://a" },
    { title: "华尔街交易大厅实拍", width: 1080, height: 1920, downloadUrl: "https://b" },
    { title: "纳斯达克大屏特写", width: 1080, height: 1920, downloadUrl: "https://c" },
  ];
  const scoreMap = new Map([
    ["0", { textAreaRatio: 0.24, centerTextRatio: 0.28, textBoxCount: 9, textPenalty: 0.513, isTextHeavy: true }],
    ["1", { textAreaRatio: 0.01, centerTextRatio: 0.0, textBoxCount: 1, textPenalty: 0.01, isTextHeavy: false }],
    ["2", { textAreaRatio: 0.04, centerTextRatio: 0.02, textBoxCount: 2, textPenalty: 0.052, isTextHeavy: false }],
  ]);

  const ranked = rankCandidatesWithTextScores(candidates, scoreMap, {
    desiredOrientation: "portrait",
    avoidText: true,
  });
  assert.equal(ranked[0].title, "华尔街交易大厅实拍");
  assert.equal(ranked[1].title, "纳斯达克大屏特写");
  assert.equal(ranked[2].title, "财经一图看懂海报");
  assert.equal(ranked[2].isTextHeavy, true);

  // When every candidate is text-heavy, graceful fallback picks the one with lowest textPenalty
  const allHeavy = [
    { title: "大字报A", width: 1080, height: 1920 },
    { title: "大字报B", width: 1080, height: 1920 },
  ];
  const heavyMap = new Map([
    ["0", { textAreaRatio: 0.35, centerTextRatio: 0.3, textBoxCount: 12, textPenalty: 0.68, isTextHeavy: true }],
    ["1", { textAreaRatio: 0.12, centerTextRatio: 0.08, textBoxCount: 5, textPenalty: 0.213, isTextHeavy: true }],
  ]);
  const fallbackRanked = rankCandidatesWithTextScores(allHeavy, heavyMap, {
    desiredOrientation: "portrait",
    avoidText: true,
  });
  assert.equal(fallbackRanked[0].title, "大字报B");
});

test("textMetaPenalty catches Chinese infographic keywords and rankCandidatesWithTextScores puts verified clean before unscored", () => {
  assert.equal(textMetaPenalty({ title: "下周二众议院闭门听证会全程文字记录" }), 2);
  assert.equal(textMetaPenalty({ title: "英伟达最新AI芯片解析" }), 2);
  assert.equal(textMetaPenalty({ title: "一文看懂芯片全览" }), 2);

  const candidates = [
    { title: "美国国会大厦实拍", width: 1080, height: 1920 }, // index 0: unscored neutral
    { title: "闭门听证会文字记录", width: 1080, height: 1920 }, // index 1: unscored suspicious
    { title: "英伟达最新AI芯片全览", width: 1080, height: 1920 }, // index 2: verified heavy
    { title: "华盛顿国会山现场照片", width: 1080, height: 1920 }, // index 3: verified clean
  ];
  const scoreMap = new Map([
    ["2", { textAreaRatio: 0.14, centerTextRatio: 0.12, textBoxCount: 8, textPenalty: 0.302, isTextHeavy: true }],
    ["3", { textAreaRatio: 0.01, centerTextRatio: 0.0, textBoxCount: 1, textPenalty: 0.03, isTextHeavy: false }],
  ]);
  const ranked = rankCandidatesWithTextScores(candidates, scoreMap, {
    desiredOrientation: "portrait",
    avoidText: true,
  });
  assert.deepEqual(
    ranked.map((item) => item.title),
    ["华盛顿国会山现场照片", "美国国会大厦实拍", "闭门听证会文字记录", "英伟达最新AI芯片全览"],
  );
});
