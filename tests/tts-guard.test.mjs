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
  assert.equal(res.safe_def, 90);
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

test("02_tts _sentence_bounds and _check_tail_coverage align numeric/percentage endings and homophones", () => {
  const res = runPy(`
import importlib.util, json
spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

sentences = [
    "各国央行的外汇储备，美元占 56.70%。",
    "银行之间的跨境支付，美元占 52.09%。",
    "2008 年危机里，人民币还升了 5%。",
    "真正见分晓，是在危机。",
]
words = [
    {"word": "各国央行的外汇储备美元占", "start": 0.0, "end": 2.4},
    {"word": "56", "start": 2.42, "end": 2.75},
    {"word": ".70%", "start": 2.75, "end": 3.40},
    {"word": "银行之间的跨境支付美元占", "start": 3.60, "end": 5.80},
    {"word": "52.09%", "start": 5.80, "end": 6.80},
    {"word": "2008", "start": 7.00, "end": 7.50},
    {"word": "年", "start": 7.50, "end": 7.70},
    {"word": "危机里人民币还升了", "start": 7.72, "end": 9.30},
    {"word": "5%", "start": 9.30, "end": 9.95},
    {"word": "真正见分晓是在", "start": 10.15, "end": 11.40},
    {"word": "微机", "start": 11.40, "end": 11.95},
]
bounds = mod._sentence_bounds(sentences, words, 12.1)
tail_ok, _, tail_ratio = mod._check_tail_coverage(sentences[:3], words[:9], bounds[:3], 10.0)
print(json.dumps({
    "bounds": [round(x, 3) for x in bounds],
    "tail_ok": tail_ok,
    "tail_ratio": round(tail_ratio, 3),
}))
`);
  assert.ok(res.bounds[0] >= 3.3 && res.bounds[0] <= 3.5, `s0 should end after 56.70% (~3.4s), got ${res.bounds[0]}`);
  assert.ok(res.bounds[1] >= 6.7 && res.bounds[1] <= 6.9, `s1 should end after 52.09% (~6.8s), got ${res.bounds[1]}`);
  assert.ok(res.bounds[2] >= 9.85 && res.bounds[2] <= 10.05, `s2 should end after 5% (~9.95s), got ${res.bounds[2]}`);
  assert.ok(res.bounds[3] >= 11.85 && res.bounds[3] <= 12.1, `s3 homophone end (~11.95s), got ${res.bounds[3]}`);
  assert.equal(res.tail_ok, true);
  assert.ok(res.tail_ratio >= 0.8);
});

test("02_tts _steady_bounds and _insert_page_pauses do not stretch mid-sentence pauses or reuse silence hosts", () => {
  const res = runPy(`
import importlib.util, json
import numpy as np
spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# s1 has a mid-sentence comma pause at 1.45-1.58s, while actual sentence end is 2.10s (just before speech resumes at 2.25s? wait: s1 end has NO silence > 0.28 away, or comma is 0.50s earlier!)
texts = [
    "二零零八年，连黄金都跌了三成，美元却逆势大涨。",
    "因为危机里黄金是资产，美元是氧气。",
]
silences = [(1.45, 1.58), (2.25, 2.38), (3.40, 3.55)]
bounds = [2.10, 4.50]
fixed = mod._steady_bounds(bounds, texts, 4.6, silences)

# Now test _insert_page_pauses when mid-sentence pause is 0.50s earlier than bound and no silence is within 0.25s
sr = 24000
n = int(4.6 * sr)
t = np.arange(n, dtype=np.float32) / sr
seg = np.zeros(n, dtype=np.float32)
for a, b in [(0.05, 1.42), (1.60, 2.85), (3.00, 4.50)]:
    m = (t >= a) & (t <= b)
    seg[m] = 0.15 * np.sin(2.0 * np.pi * 220.0 * t[m]).astype(np.float32)
# Two close bounds (2.05 and 2.18) with only ONE silence (2.10, 2.22): must NOT reuse same silence twice
out, cuts, added = mod._insert_page_pauses(seg, sr, [2.05, 2.18, 4.50], 0.0, [(1.42, 1.60), (2.85, 3.00)], 0.45)
out_dedup, cuts_dedup, added_dedup = mod._insert_page_pauses(seg, sr, [2.88, 2.98, 4.50], 0.0, [(2.85, 3.00)], 0.45)

print(json.dumps({
    "fixed": [round(x, 3) for x in fixed],
    "added_no_mid_stretch": round(added, 3),
    "added_dedup": round(added_dedup, 3),
    "cuts_dedup": [round(x, 3) for x in cuts_dedup],
}))
`);
  assert.ok(Math.abs(res.fixed[0] - 2.315) < 0.05, `Should snap to nearby end pause (2.315s), not comma pause (1.515s), got ${res.fixed[0]}`);
  assert.equal(res.added_no_mid_stretch, 0, "Should NOT stretch mid-sentence comma pause 0.5s away");
  assert.ok(res.added_dedup > 0.25 && res.added_dedup < 0.35, `Silence host used once (~0.30s added), got ${res.added_dedup}`);
});

test("cosyvoice_nosplit rebalances orphan tail chunks, preserves quotes/ASCII spaces, and joins with clean breath", () => {
  const res = runPy(`
import importlib.util, json, sys, types
import numpy as np
spec = importlib.util.spec_from_file_location("cv", r"pipeline/scripts/cosyvoice_nosplit.py")
cv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cv)

cleaned = cv._clean_script_text("在 Wall   Street 交易，\\n美元占 56.70%。")
quoted_text = '“这是第一句。”“这是第二句比较长，用来测试引号与短尾重平衡效果。”“收尾很短。”'
# Build a case where first group is [s1, s2] (~90 chars <= 100) and tail is [s3] (14 chars < 32)
s1 = "这是第一段比较完整的话用来凑够大概四十五个汉字左右以便于测试分组。"
s2 = "这是第二段比较完整的话同样凑够大概四十五个汉字左右用于触发分块测试。"
s3 = "最后这一小句很短只有十几个字。"
groups = cv._pieces(s1 + s2 + s3, 75)
q_groups = cv._pieces(quoted_text, 40)

sr = 24000
t1 = np.concatenate([
    0.2 * np.sin(2 * np.pi * 220 * np.arange(int(0.4 * sr)) / sr),
    np.random.default_rng(1).normal(0, 0.002, int(0.05 * sr)),
]).astype(np.float32)
t2 = np.concatenate([
    np.random.default_rng(2).normal(0, 0.002, int(0.02 * sr)),
    0.2 * np.sin(2 * np.pi * 220 * np.arange(int(0.4 * sr)) / sr),
]).astype(np.float32)

try:
    import torch
    has_torch = True
    joined = cv._join_chunks(torch.from_numpy(t1), torch.from_numpy(t2), sr, xf=0.05, min_gap=0.16)
    j_sec = joined.numel() / sr
except ImportError:
    has_torch = False
    j_sec = 0.0

print(json.dumps({
    "cleaned": cleaned,
    "groups_lens": [len(g) for g in groups],
    "groups_equal": "".join(groups) == (s1 + s2 + s3),
    "q_groups": q_groups,
    "q_equal": "".join(q_groups) == quoted_text,
    "has_torch": has_torch,
    "joined_sec": round(j_sec, 3),
}, ensure_ascii=False))
`);
  assert.equal(res.cleaned, "在Wall Street交易，美元占56.70%。");
  assert.equal(res.groups_equal, true);
  assert.ok(res.groups_lens.length === 2 && res.groups_lens[1] >= 32, `Orphan tail should be rebalanced, got ${JSON.stringify(res.groups_lens)}`);
  assert.equal(res.q_equal, true);
  assert.ok(!res.q_groups.some((g) => /^[”’」』]/.test(g)), `Closing quote should stay attached: ${JSON.stringify(res.q_groups)}`);
  if (res.has_torch) {
    assert.ok(res.joined_sec >= 0.94, `Expected _join_chunks to preserve >= 0.16s breath (>= 0.94s total), got ${res.joined_sec}`);
  }
});

test("02_tts _tighten_unpunctuated_pauses trims mid-word 0.40s gap while keeping comma & sentence pauses intact", () => {
  const res = runPy(`
import importlib.util, json
import numpy as np
spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

sr = 24000
dur = 5.0
n = int(dur * sr)
rng = np.random.default_rng(17)
noise = rng.normal(0.0, 1.0, n).astype(np.float32)
noise = np.convolve(noise, np.ones(10, dtype=np.float32) / 10.0, mode="same").astype(np.float32)
noise *= (10 ** (-44.0 / 20.0)) / (float(np.sqrt((noise ** 2).mean())) or 1.0)
seg = noise.copy()
t = np.arange(n, dtype=np.float32) / sr

# Segments:
#   0.05..0.95  "美元是氧气" (sentence 0 end pause 0.95..1.30 = 0.35s)
#   1.30..2.10  "手里有自由"
#   2.10..2.50  UNPUNCTUATED 0.40s pause inside "自由美元"
#   2.50..3.40  "美元的巴菲特"
#   3.40..3.80  COMMA 0.40s pause after "巴菲特，"
#   3.80..4.80  "能给高盛"
for a, b in [(0.05, 0.95), (1.30, 2.10), (2.50, 3.40), (3.80, 4.80)]:
    m = (t >= a) & (t <= b)
    env = np.sin(np.pi * np.clip((t[m] - a) / (b - a), 0.0, 1.0)).astype(np.float32)
    seg[m] += 0.18 * env * np.sin(2.0 * np.pi * 220.0 * t[m]).astype(np.float32)

texts = [
    "美元是氧气。",
    "手里有自由美元的巴菲特，能给高盛。",
]
words = [
    {"word": "美元是氧气", "start": 0.05, "end": 0.95},
    {"word": "手里有自由", "start": 1.30, "end": 2.10},
    {"word": "美元的巴菲特", "start": 2.50, "end": 3.40},
    {"word": "能给高盛", "start": 3.80, "end": 4.80},
]
bounds_rel = [1.12, 4.85]
out, new_bounds, cnt, removed = mod._tighten_unpunctuated_pauses(seg, sr, texts, words, bounds_rel, 0.0)

win = int(0.02 * sr)
rms20 = np.sqrt((out[: (out.size // win) * win].reshape(-1, win) ** 2).mean(axis=1))
zero_frames = int(np.sum(rms20 < 1e-6))
after_sil = [(round(a, 3), round(b, 3), round(b - a, 3)) for a, b in mod._speech_silences(out, sr, -40.0, 0.04)]
print(json.dumps({
    "cnt": cnt,
    "removed": round(removed, 3),
    "new_bounds": [round(x, 3) for x in new_bounds],
    "zero_frames": zero_frames,
    "out_dur": round(out.size / sr, 3),
    "after_sil": after_sil,
}))
`);
  assert.equal(res.cnt, 1, `Should tighten exactly 1 unpunctuated pause, got ${JSON.stringify(res)}`);
  assert.ok(res.removed >= 0.30 && res.removed <= 0.40, `Expected ~0.35s removed, got ${res.removed}`);
  assert.equal(res.zero_frames, 0, "Zero digital-silence holes expected");
  assert.ok(Math.abs(res.new_bounds[0] - 1.12) < 0.02, `First sentence bound unchanged: ${res.new_bounds[0]}`);
  assert.ok(Math.abs(res.new_bounds[1] - (4.85 - res.removed)) < 0.02, `Second bound shifted accurately: ${JSON.stringify(res)}`);
  const interiorLongPauses = res.after_sil.filter((s) => s[0] > 0.1 && s[1] < res.out_dur - 0.1 && s[2] >= 0.20);
  assert.equal(interiorLongPauses.length, 2, `Should keep sentence-end & comma pauses (>=0.20s), got ${JSON.stringify(res.after_sil)}`);
});

test("02_tts anchors chunk boundaries, handles omitted trailing syllable, and prefers deeper pause over consonant dip", () => {
  const res = runPy(`
import importlib.util, json, tempfile
from pathlib import Path
import numpy as np
spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# 1. ASR omits final syllable "卖" of "割肉甩卖" between 甩(45.12s) and 不(45.88s)
sentences = [
    "而缺现金的美国国际集团，只能把友邦割肉甩卖。",
    "不过，别为了赌汇率去买美元。",
]
words = [
    {"word": "而缺现金的美国国际集团只能把友邦割肉甩", "start": 42.60, "end": 45.12},
    {"word": "不过别为了赌汇率去买美元", "start": 45.88, "end": 48.20},
]
b_omitted = mod._sentence_bounds(sentences, words, 48.50)

# 2. _steady_bounds prefers 0.20s real pause (45.36-45.56) over 0.08s consonant dip (45.12-45.20)
silences = [(45.12, 45.20), (45.36, 45.56)]
b_snapped_from_dip = mod._steady_bounds([45.16, 48.30], sentences, 48.50, silences)
b_snapped_before_real = mod._steady_bounds([45.30, 48.30], sentences, 48.50, silences)

# 3. _anchor_chunk_bounds locks exact chunk-end sentences onto chunks.json endSec and survives _steady_bounds
with tempfile.TemporaryDirectory() as td:
    cf = Path(td) / "voicestudio.chunks.json"
    cf.write_text(json.dumps({
        "sampleRate": 24000,
        "chunks": [
            {"index": 0, "text": "而缺现金的美国国际集团，只能把友邦割肉甩卖。", "endSec": 45.61},
            {"index": 1, "text": "不过，别为了赌汇率去买美元。", "endSec": 48.50},
        ],
    }, ensure_ascii=False), "utf-8")
    anchored, locked = mod._anchor_chunk_bounds([45.12, 48.20], sentences, cf)
    steadiest = mod._steady_bounds(anchored, sentences, 48.50, [(45.10, 45.20)], locked_indices=locked)

# 4. _join_chunks keeps generated room-tone bed RMS <= -47 dB
spec_cv = importlib.util.spec_from_file_location("cv", r"pipeline/scripts/cosyvoice_nosplit.py")
cv = importlib.util.module_from_spec(spec_cv)
spec_cv.loader.exec_module(cv)
sr = 24000
try:
    import torch
    has_torch = True
    rng = np.random.default_rng(5)
    # Two chunks with -37 dB background floor (previously median gave ~-37 dB; new cap must keep <= -47 dB)
    noise_a = (rng.normal(0, 1, int(0.4 * sr)) * (10 ** (-37.5 / 20.0))).astype(np.float32)
    tone_a = (0.18 * np.sin(2 * np.pi * 220 * np.arange(int(0.4 * sr)) / sr)).astype(np.float32) + noise_a
    t1 = np.concatenate([noise_a, tone_a])
    t2 = np.concatenate([tone_a, noise_a])
    joined = cv._join_chunks(torch.from_numpy(t1), torch.from_numpy(t2), sr, xf=0.05, min_gap=0.16)
    mid_slice = joined[t1.size + int(0.02 * sr): t1.size + int(0.12 * sr)].numpy()
    bed_db = round(float(20.0 * np.log10(max(float(np.sqrt((mid_slice ** 2).mean())), 1e-9))), 2)
except ImportError:
    has_torch = False
    bed_db = -99.0

print(json.dumps({
    "b_omitted": round(b_omitted[0], 3),
    "b_snapped_from_dip": round(b_snapped_from_dip[0], 3),
    "b_snapped_before_real": round(b_snapped_before_real[0], 3),
    "locked": sorted(locked),
    "anchored": [round(x, 3) for x in anchored],
    "steadiest": [round(x, 3) for x in steadiest],
    "has_torch": has_torch,
    "bed_db": bed_db,
}))
`);
  assert.ok(res.b_omitted >= 45.32 && res.b_omitted < 45.88, `Omitted trailing syllable should advance bound after 卖 (~45.32..45.84), got ${res.b_omitted}`);
  assert.ok(Math.abs(res.b_snapped_from_dip - 45.46) < 0.02, `Should jump from 0.08s dip forward to real pause 45.46, got ${res.b_snapped_from_dip}`);
  assert.ok(Math.abs(res.b_snapped_before_real - 45.46) < 0.02, `Should prefer real pause 45.46 over consonant dip, got ${res.b_snapped_before_real}`);
  assert.deepEqual(res.locked, [0]);
  assert.equal(res.anchored[0], 45.61);
  assert.equal(res.steadiest[0], 45.61);
  if (res.has_torch) {
    assert.ok(res.bed_db <= -47.0, `Expected inter-chunk bed <= -47 dB, got ${res.bed_db} dB`);
  }
});

test("02_tts _synthesize_room_tone_bed filters breath/click grains and _polish_voice_track softens sibilance/fizz", () => {
  const res = runPy(`
import importlib.util, json, tempfile
from pathlib import Path
import numpy as np
import soundfile as sf

spec = importlib.util.spec_from_file_location("tts02", r"pipeline/02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

sr = 24000
n = int(2.0 * sr)
rng = np.random.default_rng(29)
# Clean stationary -45.5 dB room floor
clean = rng.normal(0.0, 1.0, n).astype(np.float32)
clean = np.convolve(clean, np.ones(12, dtype=np.float32) / 12.0, mode="same").astype(np.float32)
clean *= (10 ** (-45.5 / 20.0)) / (float(np.sqrt((clean ** 2).mean())) or 1.0)
seg = clean.copy()
# Inject -38 dB high-frequency breath burst (0.30..0.70s) and impulsive lip clicks
t_burst = np.arange(int(0.40 * sr), dtype=np.float32) / sr
hiss = (rng.normal(0.0, 1.0, t_burst.size).astype(np.float32) * ((-1.0) ** np.arange(t_burst.size))).astype(np.float32)
hiss *= (10 ** (-38.0 / 20.0)) / (float(np.sqrt((hiss ** 2).mean())) or 1.0)
seg[int(0.30 * sr): int(0.70 * sr)] = hiss
seg[int(1.10 * sr)] += 0.09
seg[int(1.15 * sr)] -= 0.09

bed = mod._synthesize_room_tone_bed(seg, sr, int(0.40 * sr), local_idx=int(1.50 * sr))
bed_rms_db = float(20.0 * np.log10(max(float(np.sqrt((bed ** 2).mean())), 1e-9)))
bed_peak_db = float(20.0 * np.log10(max(float(np.max(np.abs(bed))), 1e-9)))
crest = bed_peak_db - bed_rms_db
sp_b = np.abs(np.fft.rfft(bed)) ** 2
ff_b = np.fft.rfftfreq(len(bed), 1.0 / sr)
bed_hf = float(sp_b[ff_b > 4000].sum() / (sp_b.sum() + 1e-12))
win = int(0.02 * sr)
bed_rms20 = np.sqrt((bed[: (bed.size // win) * win].reshape(-1, win) ** 2).mean(axis=1))
zero_frames = int(np.sum(bed_rms20 < 1e-6))

# Test _polish_voice_track with FFmpeg on 300Hz speech + 7.6kHz sibilance + 11.5kHz fizz
t = np.arange(sr, dtype=np.float32) / sr
sig = (
    0.15 * np.sin(2.0 * np.pi * 300.0 * t)
    + 0.08 * np.sin(2.0 * np.pi * 7600.0 * t)
    + 0.06 * np.sin(2.0 * np.pi * 11500.0 * t)
).astype(np.float32)

def tone_db(arr, f0):
    sp = np.abs(np.fft.rfft(arr)) ** 2
    ff = np.fft.rfftfreq(len(arr), 1.0 / sr)
    band = (ff >= f0 - 60) & (ff <= f0 + 60)
    return float(10.0 * np.log10(max(float(sp[band].sum()), 1e-18)))

before_300, before_7600, before_11500 = tone_db(sig, 300), tone_db(sig, 7600), tone_db(sig, 11500)
with tempfile.TemporaryDirectory() as td:
    tdp = Path(td)
    wav = tdp / "voice.wav"
    sf.write(str(wav), sig, sr, subtype="PCM_16")
    mod._polish_voice_track(wav, sr, tdp, gain_db=0.0, polish=True)
    after, _ = sf.read(str(wav), dtype="float32")
    after_300, after_7600, after_11500 = tone_db(after, 300), tone_db(after, 7600), tone_db(after, 11500)
    peak_after = float(np.max(np.abs(after)))

print(json.dumps({
    "bed_rms_db": round(bed_rms_db, 2),
    "bed_peak_db": round(bed_peak_db, 2),
    "bed_hf": round(bed_hf, 3),
    "crest": round(crest, 2),
    "zero_frames": zero_frames,
    "delta_300": round(after_300 - before_300, 2),
    "atten_7600": round(before_7600 - after_7600, 2),
    "atten_11500": round(before_11500 - after_11500, 2),
    "peak_after": round(peak_after, 3),
}))
`);
  assert.ok(res.bed_rms_db <= -44.0, `Expected clean room-tone RMS <= -44 dB, got ${res.bed_rms_db}`);
  assert.ok(res.bed_peak_db <= -33.0, `Expected injected clicks (-21 dB) filtered out, got peak=${res.bed_peak_db}`);
  assert.ok(res.bed_hf <= 0.10, `Expected HF breath hiss filtered out (hf>4k=${res.bed_hf})`);
  assert.equal(res.zero_frames, 0, "Expected zero digital silence holes in room-tone bed");
  assert.ok(res.crest <= 13.0, `Expected stationary room-tone crest <= 13 dB, got ${res.crest}`);
  assert.ok(Math.abs(res.delta_300) <= 1.5, `Speech fundamental 300Hz should remain intact (±1.5 dB), got ${res.delta_300}`);
  assert.ok(res.atten_7600 >= 1.8, `Expected 7.6kHz sibilance attenuation >= 1.8 dB, got ${res.atten_7600}`);
  assert.ok(res.atten_11500 >= 2.0, `Expected 11.5kHz fizz attenuation >= 2.0 dB, got ${res.atten_11500}`);
  assert.ok(res.peak_after < 0.99, `Should not clip: peak=${res.peak_after}`);
});
