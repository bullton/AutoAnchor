import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { paths } from "../pipeline/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PY = [paths.python, "python"].find(Boolean);

function runPy(code) {
  const out = execFileSync(PY, ["-c", code], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  });
  return JSON.parse(out.trim().split(/\r?\n/).pop());
}

test("cosyvoice_nosplit splits 169-char script cleanly and retries when hitting 29s cap", () => {
  const res = runPy(`
import importlib.util, json, types
spec = importlib.util.spec_from_file_location("cv", r"pipeline/scripts/cosyvoice_nosplit.py")
cv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cv)

text = "家人们，珠海的天空彻底沸腾了！这几天，第十六届中国航展的明星战机正在密集落地金湾机场！从率先归来的国产大飞机AG六百“鲲龙”，到“战神”轰-六K、猛龙歼-十C，再到俄罗斯伊尔-七十六运输机，一架接一架震撼登场！而最让人激动的，歼-三十五A也已经飞抵珠海，这次还将首次实现真机进馆近距离展出！这阵容简直太顶了，你最想看哪一架？评论区告诉我！"
groups = cv._pieces(text, 100)
l1, r1 = cv._split_half("这是第一句很完整，这里还有后半句用来测试切分效果。")

class FakeWav:
    def __init__(self, n): self._n = n
    def numel(self): return self._n

model = types.SimpleNamespace(sample_rate=24000)
calls = []
def fake_synth(_m, _s, _v3, part, *_args):
    calls.append(len(part))
    sec = 31.0 if len(part) >= 120 else len(part) * 0.19
    return FakeWav(int(sec * 24000))

parts = cv._synth_safe(model, None, True, text, "", "", 1.0, 2026, max_chunk_sec=29.0, synth_fn=fake_synth, trim_fn=lambda w, sr: w)
print(json.dumps({
    "groups": [len(g) for g in groups],
    "joined_equal": "".join(groups) == text,
    "split_half": [l1, r1],
    "calls": calls,
    "parts_text": "".join(p[0] for p in parts),
    "parts_count": len(parts),
}, ensure_ascii=False))
`);
  assert.ok(res.groups.length >= 2, `Expected >= 2 chunks for 169 chars, got ${JSON.stringify(res.groups)}`);
  assert.ok(res.groups.every((len) => len <= 105));
  assert.equal(res.joined_equal, true);
  assert.equal(res.split_half[0] + res.split_half[1], "这是第一句很完整，这里还有后半句用来测试切分效果。");
  assert.ok(res.parts_count >= 2, "Expected duration cap to split into sub-chunks");
  assert.ok(res.calls[0] > 120 && res.calls.slice(1).every((n) => n < 120));
  assert.match(res.parts_text, /评论区告诉我！$/);
});

test("02_tts detects truncated final sentence and accepts valid full narration", () => {
  const res = runPy(`
import importlib.util, json
spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

texts = [
    "家人们，珠海的天空彻底沸腾了！",
    "这阵容简直太顶了，你最想看哪一架？",
    "评论区告诉我！",
]
words_trunc = [
    {"word": "家人们珠海的天空彻底沸腾了", "start": 0.0, "end": 2.8},
    {"word": "这阵容简直太顶了你最想看哪一架", "start": 28.2, "end": 31.43},
]
ok_trunc, reason_trunc, ratio_trunc = mod._check_tail_coverage(texts, words_trunc, [2.79, 31.43, 31.76], 31.76)

words_full = [
    {"word": "家人们珠海的天空彻底沸腾了", "start": 0.0, "end": 2.8},
    {"word": "这阵容简直太顶了你最想看哪一架", "start": 28.2, "end": 31.43},
    {"word": "评论区告诉我", "start": 31.50, "end": 33.10},
]
ok_full, reason_full, ratio_full = mod._check_tail_coverage(texts, words_full, [2.79, 31.43, 33.30], 33.30)

safe_over, req_over = mod._safe_chunk_chars(180)
safe_def, _ = mod._safe_chunk_chars(None)

print(json.dumps({
    "ok_trunc": ok_trunc,
    "reason_trunc": reason_trunc,
    "ratio_trunc": ratio_trunc,
    "ok_full": ok_full,
    "ratio_full": ratio_full,
    "safe_over": safe_over,
    "req_over": req_over,
    "safe_def": safe_def,
}, ensure_ascii=False))
`);
  assert.equal(res.ok_trunc, false);
  assert.match(res.reason_trunc, /尾句/);
  assert.equal(res.ok_full, true);
  assert.ok(res.ratio_full >= 0.8);
  assert.equal(res.safe_over, 130);
  assert.equal(res.req_over, 180);
  assert.equal(res.safe_def, 100);
});

test("app.js and default tts config clamp chunkChars within safe range", () => {
  const parts = [fs.readFileSync(path.join(ROOT, "app.js"), "utf8")];
  const uiDir = path.join(ROOT, "ui");
  if (fs.existsSync(uiDir)) {
    for (const name of fs.readdirSync(uiDir).filter((n) => n.endsWith(".js")).sort()) {
      parts.push(fs.readFileSync(path.join(uiDir, name), "utf8"));
    }
  }
  const appCode = parts.join("\n");
  const match = appCode.match(/k:\s*"chunkChars"[^\n]*min:\s*(\d+)[^\n]*max:\s*(\d+)/);
  assert.ok(match, "chunkChars range slider should exist in frontend sources");
  assert.ok(Number(match[2]) <= 130, `chunkChars slider max (${match[2]}) should be <= 130`);

  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "pipeline", "tts", "config.json"), "utf8"));
  assert.ok(Number(cfg.voicestudio.chunkChars) <= 130, `Default chunkChars (${cfg.voicestudio.chunkChars}) should be <= 130`);
});

test("02_tts _insert_page_pauses and pad_append fill pauses with continuous room tone instead of digital silence", () => {
  const res = runPy(`
import importlib.util, json, tempfile
from pathlib import Path
import numpy as np
import soundfile as sf

spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

sr = 24000
dur = 4.0
n = int(dur * sr)
rng = np.random.default_rng(7)
# Colored room tone (~ -44 dBFS)
noise = rng.normal(0.0, 1.0, n).astype(np.float32)
noise = np.convolve(noise, np.ones(10, dtype=np.float32) / 10.0, mode="same").astype(np.float32)
noise *= (10 ** (-44 / 20.0)) / (float(np.sqrt((noise ** 2).mean())) or 1.0)
seg = noise.copy()
t = np.arange(n, dtype=np.float32) / sr
# 4 voiced segments separated by 0.14s natural pauses at 0.90s, 1.90s, 2.90s
for a, b in [(0.05, 0.83), (0.97, 1.83), (1.97, 2.83), (2.97, 3.85)]:
    m = (t >= a) & (t <= b)
    env = np.sin(np.pi * np.clip((t[m] - a) / (b - a), 0.0, 1.0)).astype(np.float32)
    seg[m] += 0.18 * env * np.sin(2.0 * np.pi * 220.0 * t[m]).astype(np.float32)

silences = [(0.83, 0.97), (1.83, 1.97), (2.83, 2.97)]
bounds = [0.90, 1.90, 2.90, 3.90]
out, cuts, added = mod._insert_page_pauses(seg, sr, bounds, 0.0, silences, 0.45)

win = int(0.02 * sr)
rms20 = np.sqrt((out[: (out.size // win) * win].reshape(-1, win) ** 2).mean(axis=1))
db20 = 20.0 * np.log10(np.maximum(rms20, 1e-7))
zero_frames = int(np.sum(rms20 < 1e-6))

# Pure digital silence input stays digitally silent in pauses
pure = np.zeros(n, dtype=np.float32)
for a, b in [(0.05, 0.83), (0.97, 1.83)]:
    m = (t >= a) & (t <= b)
    pure[m] = 0.18 * np.sin(2.0 * np.pi * 220.0 * t[m]).astype(np.float32)
pure_out, _, _ = mod._insert_page_pauses(pure, sr, [0.90, 1.90], 0.0, [(0.83, 0.97)], 0.45)
pure_pause_peak = float(np.max(np.abs(pure_out[int(0.95 * sr): int(1.15 * sr)])))

# Verify pad_append also maintains room tone
with tempfile.TemporaryDirectory() as td:
    src = Path(td) / "src.wav"
    dst = Path(td) / "dst.wav"
    sf.write(str(src), seg[: int(1.5 * sr)], sr, subtype="PCM_16")
    mod.pad_append(src, dst, gap=0.35, lead=0.20)
    padded, psr = sf.read(str(dst), dtype="float32")
    pwin = int(0.02 * psr)
    prms = np.sqrt((padded[: (padded.size // pwin) * pwin].reshape(-1, pwin) ** 2).mean(axis=1))
    pad_zero_frames = int(np.sum(prms[1:-1] < 1e-6))
    pad_min_db = float(np.min(20.0 * np.log10(np.maximum(prms[1:-1], 1e-7))))

print(json.dumps({
    "expected_len_diff": abs(out.size - (seg.size + int(round(added * sr)))),
    "zero_frames": zero_frames,
    "min_db": round(float(np.min(db20)), 2),
    "cuts_count": len(cuts),
    "pure_pause_peak": pure_pause_peak,
    "pad_zero_frames": pad_zero_frames,
    "pad_min_db": round(pad_min_db, 2),
}))
`);
  assert.ok(res.expected_len_diff <= 4, `Length mismatch: ${res.expected_len_diff}`);
  assert.equal(res.zero_frames, 0, "Expected zero digital-silence frames in _insert_page_pauses output");
  assert.ok(res.min_db > -52, `Expected room tone floor > -52 dB, got ${res.min_db}`);
  assert.equal(res.cuts_count, 3);
  assert.ok(res.pure_pause_peak < 1e-5, `Pure-zero background should remain silent, got ${res.pure_pause_peak}`);
  assert.equal(res.pad_zero_frames, 0, "Expected zero digital-silence holes in pad_append");
  assert.ok(res.pad_min_db > -52, `Expected pad_append floor > -52 dB, got ${res.pad_min_db}`);
});
