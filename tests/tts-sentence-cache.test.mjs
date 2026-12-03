import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { paths } from "../pipeline/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("02_tts.py sentence cache & pronunciation dictionary hit/miss works end-to-end", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-tts-cache-"));
  try {
    const pyScript = `
import importlib.util
import json
import math
import os
import struct
import sys
import wave
from pathlib import Path

root = Path(${JSON.stringify(ROOT)})
spec = importlib.util.spec_from_file_location("tts_mod", root / "pipeline" / "02_tts.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# 1. Pronunciation dictionary longest-match-first
d = {"重": "chong2", "重复": "chong2 fu4", "银行": "yin2 hang2"}
assert mod.apply_pronunciation_dict("重复去银行", d) == "chong2 fu4去yin2 hang2"

# 2. Voice hash sensitivity
h1 = mod.compute_voice_hash("voicestudio", {"voice": "a", "seed": 1})
h2 = mod.compute_voice_hash("voicestudio", {"voice": "a", "seed": 2})
h3 = mod.compute_voice_hash("edge", {"voice": "zh-CN-XiaoxiaoNeural"})
assert h1 != h2
assert h1 != h3

# 3. Cache path layout
sh = mod.compute_sentence_hash("你好世界")
cp = mod.sentence_cache_path(Path(${JSON.stringify(tmp)}) / "cache", "edge", h3, sh)
assert cp.name == f"edge-{h3}-{sh}.wav"

# 4. End-to-end 4 sentences -> edit 1 sentence -> 3 hits, 1 miss
work = Path(${JSON.stringify(tmp)})
cache_dir = work / "cache"
out_dir = work / "tts"
slides_file = work / "slides.json"
voice_file = work / "voice.wav"
timeline_file = work / "timeline.json"
cfg_file = work / "cfg.json"
cfg_file.write_text(json.dumps({
    "provider": "edge",
    "gapSeconds": 0.1,
    "pronunciationDict": {"银行": "yin2 hang2"},
    "edge": {"voice": "zh-CN-XiaoxiaoNeural"},
    "matchPageLevel": False,
}, ensure_ascii=False), encoding="utf-8")

calls = []
def fake_synth_edge(texts, outs, cfg):
    sr = 24000
    dur = 0.35
    n = int(sr * dur)
    for t, out in zip(texts, outs):
        calls.append(t)
        out.parent.mkdir(parents=True, exist_ok=True)
        with wave.open(str(out), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            frames = bytearray()
            for i in range(n):
                val = int(6000 * math.sin(2 * math.pi * 440 * i / sr))
                frames += struct.pack("<h", val)
            wf.writeframes(bytes(frames))

mod.synth_edge = fake_synth_edge

slides1 = {
    "slides": [
        {"id": "s01", "index": 0, "title": "第一句", "speech": "第一句去银行。"},
        {"id": "s02", "index": 1, "title": "第二句", "speech": "第二句测试。"},
        {"id": "s03", "index": 2, "title": "第三句", "speech": "第三句测试。"},
        {"id": "s04", "index": 3, "title": "第四句", "speech": "第四句测试。"},
    ]
}
slides_file.write_text(json.dumps(slides1, ensure_ascii=False), encoding="utf-8")

sys.argv = [
    "02_tts.py",
    "--slides", str(slides_file),
    "--out-dir", str(out_dir),
    "--voice", str(voice_file),
    "--timeline", str(timeline_file),
    "--config", str(cfg_file),
    "--cache-dir", str(cache_dir),
    "--provider", "edge",
    "--no-tighten",
]
mod.main()
assert len(calls) == 4, f"Expected 4 synth calls on cold run, got {len(calls)}"
assert "yin2 hang2" in calls[0], f"Expected pronunciation dict applied in TTS text: {calls[0]}"
tl1 = json.loads(timeline_file.read_text("utf-8"))
assert tl1["items"][0]["speech"] == "第一句去银行。", "Subtitle speech must preserve original written text"
assert tl1["cache"]["hits"] == 0 and tl1["cache"]["misses"] == 4

# Edit only sentence 2 and re-run
calls.clear()
slides2 = {
    "slides": [
        {"id": "s01", "index": 0, "title": "第一句", "speech": "第一句去银行。"},
        {"id": "s02", "index": 1, "title": "第二句", "speech": "第二句改成新文案。"},
        {"id": "s03", "index": 2, "title": "第三句", "speech": "第三句测试。"},
        {"id": "s04", "index": 3, "title": "第四句", "speech": "第四句测试。"},
    ]
}
slides_file.write_text(json.dumps(slides2, ensure_ascii=False), encoding="utf-8")
mod.main()
assert len(calls) == 1, f"Expected only 1 synth call after editing 1 sentence, got {len(calls)}"
assert calls[0] == "第二句改成新文案。"
tl2 = json.loads(timeline_file.read_text("utf-8"))
assert tl2["cache"]["hits"] == 3 and tl2["cache"]["misses"] == 1
assert voice_file.is_file() and voice_file.stat().st_size > 1000

# Preview single sentence
calls.clear()
preview_wav = work / "preview.wav"
sys.argv = [
    "02_tts.py",
    "--config", str(cfg_file),
    "--cache-dir", str(cache_dir),
    "--out-dir", str(out_dir),
    "--provider", "edge",
    "--preview-text", "第一句去银行。",
    "--out-wav", str(preview_wav),
]
mod.main()
assert len(calls) == 0, "Preview should hit existing sentence cache"
assert preview_wav.is_file() and preview_wav.stat().st_size > 1000
print("OK")
`;
    const pyFile = path.join(tmp, "run_cache_test.py");
    fs.writeFileSync(pyFile, pyScript, "utf8");
    const res = spawnSync(paths.python, [pyFile], {
      cwd: ROOT,
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      encoding: "utf8",
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /OK/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
