"""逐句合成配音，输出 voice.wav 与 timeline.json。

provider:
  indextts   本地 IndexTTS-2.5（默认，逐句合成，4GB 显存可跑）
  kaggle     在 Kaggle GPU 上批量跑 IndexTTS-2.5（需 kaggle CLI + 凭据）
  cosyvoice  本地 CosyVoice（备选，需先运行 scripts/setup-cosyvoice.ps1）
  voicestudio 本机 VoiceStudio 服务（CosyVoice3/OmniVoice，逐段稳速）
  edge       微软 Edge-TTS（临时代替，免费无需 Key）
"""

import argparse
import asyncio
import hashlib
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT_ROOT = Path(os.environ.get("OD_OUTPUT_DIR") or (ROOT / "output"))
if not OUT_ROOT.is_absolute():
    OUT_ROOT = ROOT / OUT_ROOT


def default_path(env_name, *parts):
    value = os.environ.get(env_name)
    return Path(value) if value else ROOT.joinpath(*parts)


def venv_python(venv_dir, name="python"):
    return Path(venv_dir) / ("Scripts" if os.name == "nt" else "bin") / (f"{name}.exe" if os.name == "nt" else name)


VOICE_FILE_EXTS = {".wav", ".mp3", ".m4a", ".flac"}


def resolve_voice_ref(cfg, key="refWav"):
    """Use the sample configured for this machine; never fall back to a bundled person's voice."""
    explicit = str(cfg.get(key) or "").strip()
    if explicit:
        return Path(explicit)
    root = str(os.environ.get("OD_VOICEREF") or "").strip()
    if root:
        folder = Path(root)
        if folder.is_file():
            return folder
        if folder.is_dir():
            samples = sorted(
                file for file in folder.iterdir()
                if file.is_file() and file.suffix.lower() in VOICE_FILE_EXTS and not file.name.startswith("_upload-")
            )
            if len(samples) == 1:
                return samples[0]
            if len(samples) > 1:
                raise RuntimeError("参考音色目录中有多个音频，请在首次配置中明确选择你自己的样本声音")
    raise RuntimeError("未配置参考音色：请在首次配置中上传或选择你自己的样本声音")


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise RuntimeError(f"命令失败: {' '.join(map(str, cmd))}\n{p.stderr[-2000:]}")
    return p


def probe_duration(path: Path) -> float:
    p = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True,
    )
    return float(p.stdout.strip())


def spoken_units(text: str) -> float:
    cn = len(re.findall(r"[\u4e00-\u9fff]", text))
    digits = len(re.findall(r"\d", text))
    latin = len(re.findall(r"[A-Za-z]", text))
    percent = text.count("%") * 2
    return cn + digits * 0.6 + latin * 0.8 + percent


CN_DIGITS = "零一二三四五六七八九"


def _int_cn(n: int) -> str:
    if n < 10:
        return CN_DIGITS[n]
    if n < 20:
        return "十" + (CN_DIGITS[n % 10] if n % 10 else "")
    if n < 100:
        return CN_DIGITS[n // 10] + "十" + (CN_DIGITS[n % 10] if n % 10 else "")
    if n < 1000:
        head = CN_DIGITS[n // 100] + "百"
        rest = n % 100
        if rest == 0:
            return head
        return head + ("零" + _int_cn(rest) if rest < 10 else _int_cn(rest))
    if n < 10000:
        head = CN_DIGITS[n // 1000] + "千"
        rest = n % 1000
        if rest == 0:
            return head
        return head + ("零" + _int_cn(rest) if rest < 100 else _int_cn(rest))
    head = _int_cn(n // 10000) + "万"
    rest = n % 10000
    if rest == 0:
        return head
    return head + ("零" + _int_cn(rest) if rest < 1000 else _int_cn(rest))


def _num_cn(value: str) -> str:
    if "." in value:
        whole, frac = value.split(".", 1)
        return _int_cn(int(whole)) + "点" + "".join(CN_DIGITS[int(c)] for c in frac)
    return _int_cn(int(value))


def normalize_tts_text(text: str) -> str:
    text = re.sub(r"(\d{2,4})(?=\s*年)", lambda m: "".join(CN_DIGITS[int(c)] for c in m.group(1)), text)
    text = re.sub(r"(\d+(?:\.\d+)?)%", lambda m: "百分之" + _num_cn(m.group(1)), text)
    text = re.sub(r"(\d+)\.(\d+)", lambda m: _int_cn(int(m.group(1))) + "点"
                  + "".join(CN_DIGITS[int(c)] for c in m.group(2)), text)
    text = re.sub(r"\d+", lambda m: _int_cn(int(m.group(0))), text)
    return text


def load_pronunciation_dict(explicit_file=None, cfg=None, episode_dir=None) -> dict:
    """Merge channel pronunciationDict, script.review.json polyphones, and explicit dict file."""
    merged = {}
    if isinstance(cfg, dict) and isinstance(cfg.get("pronunciationDict"), dict):
        for k, v in cfg["pronunciationDict"].items():
            ks, vs = str(k or "").strip(), str(v or "").strip()
            if ks and vs:
                merged[ks] = vs

    ep = Path(episode_dir) if episode_dir else (Path(os.environ["OD_EPISODE_DIR"]) if os.environ.get("OD_EPISODE_DIR") else None)
    if ep:
        review_file = ep / "contracts" / "script.review.json"
        if review_file.is_file():
            try:
                review = json.loads(review_file.read_text("utf-8"))
                for item in review.get("polyphones") or []:
                    if isinstance(item, dict):
                        w = str(item.get("word") or "").strip()
                        r = str(item.get("reading") or "").strip()
                        if w and r:
                            merged[w] = r
            except Exception:
                pass

    if explicit_file:
        pf = Path(explicit_file)
        if pf.is_file():
            try:
                raw = json.loads(pf.read_text("utf-8"))
                src = raw.get("pronunciationDict") if isinstance(raw, dict) and isinstance(raw.get("pronunciationDict"), dict) else raw
                if isinstance(src, dict):
                    for k, v in src.items():
                        ks, vs = str(k or "").strip(), str(v or "").strip()
                        if ks and vs:
                            merged[ks] = vs
            except Exception:
                pass
    return merged


def apply_pronunciation_dict(text: str, pron_dict: dict) -> str:
    if not text or not pron_dict:
        return text
    out = str(text)
    for k in sorted(pron_dict.keys(), key=lambda x: len(str(x)), reverse=True):
        val = str(pron_dict.get(k) or "").strip()
        if k and val and k in out:
            out = out.replace(k, val)
    return out


def _file_fingerprint(ref_path_str: str) -> str:
    clean = str(ref_path_str or "").strip()
    if not clean:
        return ""
    p = Path(clean)
    if not p.is_absolute():
        p = ROOT / p
    if p.is_file():
        try:
            size = p.stat().st_size
            with p.open("rb") as fh:
                head = fh.read(262144)
            return hashlib.sha1(f"{size}:".encode("utf-8") + head).hexdigest()[:16]
        except Exception:
            pass
    return clean.replace("\\", "/").lower()


def compute_voice_hash(provider: str, provider_cfg: dict) -> str:
    cfg = provider_cfg if isinstance(provider_cfg, dict) else {}
    ref_fp = _file_fingerprint(cfg.get("refWav") or cfg.get("promptWav") or "")
    parts = {
        "provider": str(provider or ""),
        "ref": ref_fp,
        "voice": str(cfg.get("voice") or cfg.get("profileId") or ""),
        "model": str(cfg.get("model") or cfg.get("modelRepo") or ""),
        "mode": str(cfg.get("mode") or ""),
        "endpoint": str(cfg.get("endpoint") or ""),
        "effectPreset": str(cfg.get("effectPreset") or ""),
        "language": str(cfg.get("language") or ""),
        "seed": "" if cfg.get("seed") in (None, "") else str(cfg.get("seed")),
        "instruct": str(cfg.get("instruct") or cfg.get("instructPreset") or ""),
        "rate": str(cfg.get("rate") or ""),
        "speakRate": str(cfg.get("speakRate") or ""),
    }
    blob = json.dumps(parts, sort_keys=True, ensure_ascii=False)
    return hashlib.sha1(blob.encode("utf-8")).hexdigest()[:12]


def compute_sentence_hash(tts_text: str) -> str:
    return hashlib.sha1(str(tts_text or "").strip().encode("utf-8")).hexdigest()[:16]


def sentence_cache_path(cache_dir: Path, provider: str, voice_hash: str, sentence_hash: str) -> Path:
    clean_prov = re.sub(r"[^a-zA-Z0-9_-]", "", str(provider or "tts")) or "tts"
    return Path(cache_dir) / f"{clean_prov}-{voice_hash}-{sentence_hash}.wav"


def _atomic_copy_to_cache(src: Path, dst: Path) -> None:
    if not src.is_file() or src.stat().st_size <= 44:
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f".{dst.name}.tmp.{os.getpid()}.{int(time.time() * 1000)}")
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def normalize(src: Path, dst: Path, speak_rate: float = 1.0) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src)]
    if abs(speak_rate - 1.0) > 1e-4:
        cmd += ["-af", f"atempo={speak_rate:.4f}"]
    cmd += ["-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(dst)]
    run(cmd)


def tighten_gaps(src: Path, dst: Path) -> None:
    import numpy as np
    import soundfile as sf

    data, sr = sf.read(src, dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    win = max(1, int(sr * 0.01))
    n = len(data) // win
    frames = data[: n * win].reshape(n, win)
    rms = np.sqrt((frames ** 2).mean(axis=1))
    db = 20 * np.log10(np.maximum(rms, 1e-8))
    voiced = db > -44.0

    runs = []
    i = 0
    while i < n:
        if not voiced[i]:
            j = i
            while j < n and not voiced[j]:
                j += 1
            runs.append((i, j))
            i = j
        else:
            i += 1

    pieces = []
    cursor = 0
    for start, end in runs:
        if start == 0 or end == n:
            continue
        dur = (end - start) * 0.01
        if dur < 0.05:
            continue
        if dur < 0.13:
            target = 0.120
        elif dur < 0.28:
            target = 0.180
        elif dur < 0.60:
            target = 0.220
        else:
            target = 0.260
        keep = max(1, int(round(target / 0.01)))
        run_len = end - start
        if keep >= run_len - 1:
            if keep - run_len >= 3:
                pieces.append(data[cursor * win:start * win])
                pieces.append(_room_tone(keep * 0.01 - dur, sr))
                cursor = end
            continue
        left = (end - start - keep) // 2
        cut_start = start + left
        cut_end = cut_start + keep
        pieces.append(data[cursor * win: cut_start * win])
        cursor = cut_end
    pieces.append(data[cursor * win:])
    out = np.concatenate(pieces) if pieces else data
    sf.write(str(dst), out, sr, subtype="PCM_16")


ROOM_TONE_AMP = 0.0007


def _room_tone(seconds: float, sr: int):
    """Low-level noise bed so joins never fall into digital silence."""
    import numpy as np

    n = max(0, int(round(seconds * sr)))
    if n <= 0:
        return np.zeros(0, dtype=np.float32)
    rng = np.random.default_rng(20261116 + n)
    bed = rng.normal(0.0, 1.0, n).astype(np.float32)
    bed = np.convolve(bed, np.ones(12, dtype=np.float32) / 12.0, mode="same").astype(np.float32)
    peak = float(np.max(np.abs(bed))) or 1.0
    return (bed / peak * ROOM_TONE_AMP).astype(np.float32)


def _synthesize_room_tone_bed(seg, sr: int, n_samples: int, local_idx: int | None = None, rng_seed: int = 20261129):
    """Synthesize continuous room tone sampled from the recording itself via Hann OLA."""
    import numpy as np

    n = max(0, int(n_samples))
    if n <= 0:
        return np.zeros(0, dtype=np.float32)
    src = np.asarray(seg, dtype=np.float32).reshape(-1)
    if src.size == 0:
        return np.zeros(n, dtype=np.float32)

    w20 = max(1, int(0.02 * sr))
    nf = src.size // w20
    if nf <= 0:
        return np.zeros(n, dtype=np.float32)
    max_noise_rms = 10 ** (-42.0 / 20.0)
    frames20 = src[: nf * w20].reshape(nf, w20)
    rms20 = np.sqrt((frames20 ** 2).mean(axis=1))
    nz = rms20[(rms20 > 1e-6) & (rms20 <= max_noise_rms)]
    if nz.size == 0:
        return np.zeros(n, dtype=np.float32)

    p5 = float(np.percentile(nz, 5))
    p12 = float(np.percentile(nz, 12))
    p20 = float(np.percentile(nz, 20))
    target_rms = p12
    if local_idx is not None:
        win_rad = int(0.12 * sr)
        a = max(0, int(local_idx) - win_rad)
        b = min(src.size, int(local_idx) + win_rad)
        local_seg = src[a:b]
        lnf = local_seg.size // w20
        if lnf > 0:
            lrms = np.sqrt((local_seg[: lnf * w20].reshape(lnf, w20) ** 2).mean(axis=1))
            if float(np.min(lrms)) <= 1e-6:
                return np.zeros(n, dtype=np.float32)
            lnz = lrms[(lrms > 1e-6) & (lrms <= max_noise_rms)]
            if lnz.size > 0:
                target_rms = float(np.min(lnz))
        target_rms = min(max(target_rms, p5 * 0.65), max(p20 * 1.35, p5))
    target_rms = min(target_rms, 10 ** (-44.0 / 20.0))

    grain_len = max(32, min(int(0.08 * sr), max(32, src.size // 4)))
    if grain_len % 2 == 1:
        grain_len -= 1
    grain_len = max(32, grain_len)
    hop = max(16, grain_len // 2)

    ceiling = min(max_noise_rms, max(p12 * 1.25, p5 * 1.6))
    pool = []
    quiet_fallback = []
    for pos in range(0, max(1, src.size - grain_len + 1), hop):
        g = src[pos: pos + grain_len]
        if g.size < grain_len:
            continue
        grms = float(np.sqrt((g ** 2).mean()))
        if grms <= 1e-6 or grms > max_noise_rms:
            continue
        gpeak = float(np.max(np.abs(g)))
        gdiff = float(np.sqrt((np.diff(g) ** 2).mean())) if g.size > 1 else 0.0
        is_clean = (gpeak / max(grms, 1e-9) <= 4.5) and (gdiff / max(grms, 1e-9) <= 1.35)
        quiet_fallback.append((0 if is_clean else 1, grms, g))
        if grms <= ceiling and is_clean:
            pool.append((grms, g))

    if len(pool) < 3 and quiet_fallback:
        quiet_fallback.sort(key=lambda item: (item[0], item[1]))
        pool = [(grms, g) for _, grms, g in quiet_fallback[: min(6, len(quiet_fallback))]]
    if not pool:
        return np.zeros(n, dtype=np.float32)

    win = np.hanning(grain_len).astype(np.float32)
    out = np.zeros(n + grain_len, dtype=np.float32)
    wsum = np.zeros(n + grain_len, dtype=np.float32)
    rng = np.random.default_rng(int(rng_seed))
    count = len(pool)
    pos = 0
    step = 0
    while pos < n:
        grms, raw_g = pool[int(rng.integers(0, count))]
        g = raw_g[::-1].copy() if (step % 2 == 1 or float(rng.random()) < 0.5) else raw_g.copy()
        gain = min(2.0, target_rms / max(grms, 1e-7))
        g = g * gain * win
        out[pos: pos + grain_len] += g
        wsum[pos: pos + grain_len] += win
        pos += hop
        step += 1

    valid = wsum[:n]
    res = np.zeros(n, dtype=np.float32)
    mask = valid > 1e-6
    res[mask] = out[:n][mask] / valid[mask]
    return res.astype(np.float32)


def _equal_power_join(left, right, xfade: int):
    """Join two audio arrays with an equal-power cos/sin crossfade."""
    import numpy as np

    a = np.asarray(left, dtype=np.float32).reshape(-1)
    b = np.asarray(right, dtype=np.float32).reshape(-1)
    xf = min(int(xfade), a.size, b.size)
    if xf < 4:
        return np.concatenate([a, b])
    t = np.linspace(0.0, 1.0, xf, dtype=np.float32)
    fade_out = np.cos(t * (np.pi / 2.0)).astype(np.float32)
    fade_in = np.sin(t * (np.pi / 2.0)).astype(np.float32)
    joined = a[-xf:] * fade_out + b[:xf] * fade_in
    return np.concatenate([a[:-xf], joined, b[xf:]])


def _quietest_cut_time(seg, sr: int, t0: float, t1: float) -> float:
    """Locate the quietest 20ms window midpoint inside [t0, t1] for clean splicing."""
    import numpy as np

    src = np.asarray(seg, dtype=np.float32).reshape(-1)
    dur = src.size / float(sr) if sr > 0 else 0.0
    a = max(0.0, float(t0))
    b = min(dur, float(t1))
    if b <= a:
        return a
    if b - a >= 0.06:
        a += 0.015
        b -= 0.015
    win = max(1, int(0.02 * sr))
    step = max(1, int(0.005 * sr))
    i_start = max(0, int(a * sr))
    i_end = min(src.size, int(b * sr))
    if i_end - i_start <= win:
        return (a + b) / 2.0
    best_pos = i_start
    best_energy = float("inf")
    for pos in range(i_start, i_end - win + 1, step):
        e = float((src[pos: pos + win] ** 2).mean())
        if e < best_energy:
            best_energy = e
            best_pos = pos
    return (best_pos + win * 0.5) / float(sr)


def pad(src: Path, dst: Path, gap: float, lead: float = 0.0) -> None:
    """Keep the natural tail, fade edges, and fill the pause with room tone."""
    import numpy as np
    import soundfile as sf

    data, sr = sf.read(src, dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    lead = max(lead, 0.06)
    if data.size == 0:
        sf.write(str(dst), np.zeros(int((lead + gap) * sr), dtype=np.float32), sr, subtype="PCM_16")
        return

    win = max(1, int(sr * 0.01))
    nf = data.size // win
    rms = np.sqrt((data[: nf * win].reshape(nf, win) ** 2).mean(axis=1))
    voiced = np.flatnonzero(rms > 10 ** (-58 / 20))
    if voiced.size:
        start = max(0, int(voiced[0] * win - 0.03 * sr))
        end = min(data.size, int((voiced[-1] + 1) * win + 0.06 * sr))
        data = data[start:end]

    fade = max(1, int(0.012 * sr))
    if data.size > 2 * fade:
        data = data.copy()
        data[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
        data[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)

    out = np.concatenate([
        _room_tone(lead, sr),
        data.astype(np.float32),
        _room_tone(gap, sr),
    ])
    sf.write(str(dst), out, sr, subtype="PCM_16")


def pad_append(src: Path, dst: Path, gap: float, lead: float = 0.0) -> None:
    """Join a take to continuous room-tone pauses via equal-power crossfades."""
    import numpy as np
    import soundfile as sf

    data, sr = sf.read(src, dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    data = data.astype(np.float32)

    head_len = int(round(max(lead, 0.0) * sr))
    tail_len = int(round(max(gap, 0.0) * sr))
    out = data.copy()

    xf_h = min(int(0.025 * sr), head_len, max(0, data.size // 3))
    if head_len > 0:
        if xf_h >= 4:
            h_bed = _synthesize_room_tone_bed(data, sr, head_len + xf_h, local_idx=0, rng_seed=20261131)
            out = _equal_power_join(h_bed, out, xf_h)
        else:
            h_bed = _synthesize_room_tone_bed(data, sr, head_len, local_idx=0, rng_seed=20261131)
            out = np.concatenate([h_bed, out])

    xf_t = min(int(0.025 * sr), tail_len, max(0, data.size // 3))
    if tail_len > 0:
        if xf_t >= 4:
            t_bed = _synthesize_room_tone_bed(data, sr, tail_len + xf_t, local_idx=max(0, data.size - 1), rng_seed=20261137)
            out = _equal_power_join(out, t_bed, xf_t)
        else:
            t_bed = _synthesize_room_tone_bed(data, sr, tail_len, local_idx=max(0, data.size - 1), rng_seed=20261137)
            out = np.concatenate([out, t_bed])

    # Tiny 2ms de-click on outer boundaries without creating a silence hole
    edge = max(1, int(0.002 * sr))
    if out.size > 2 * edge:
        t = np.linspace(0.0, 1.0, edge, dtype=np.float32)
        ramp = (0.5 * (1.0 - np.cos(t * np.pi))).astype(np.float32)
        out = out.copy()
        out[:edge] *= ramp
        out[-edge:] *= ramp[::-1]

    sf.write(str(dst), out.astype(np.float32), sr, subtype="PCM_16")


def match_page_levels(items, voice_path: Path, max_cut_db: float = 6.0) -> None:
    """Even out loudness across pages so joins don't jump like a switch."""
    import numpy as np
    import soundfile as sf

    data, sr = sf.read(str(voice_path), dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    levels = []
    for it in items:
        a, b = int(it["start"] * sr), int(it["end"] * sr)
        seg = data[a:b]
        loud = np.abs(seg) > 0.01
        if not loud.any():
            levels.append(None)
            continue
        first = int(np.flatnonzero(loud)[0])
        active = seg[first:]
        levels.append(20 * np.log10(max(float(np.sqrt((active ** 2).mean())), 1e-9)))
    vals = [v for v in levels if v is not None]
    if len(vals) < 2:
        return
    target = float(np.percentile(vals, 25))

    out = data.copy()
    ramp = max(1, int(0.05 * sr))
    for it, lv in zip(items, levels):
        if lv is None:
            continue
        gain_db = min(0.0, max(-max_cut_db, target - lv))
        if abs(gain_db) < 0.2:
            continue
        a, b = int(it["start"] * sr), int(it["end"] * sr)
        seg = out[a:b] * (10 ** (gain_db / 20.0))
        r = min(ramp, seg.size // 2)
        if r > 1:
            seg[:r] *= np.linspace(0.0, 1.0, r, dtype=np.float32)
            seg[-r:] *= np.linspace(1.0, 0.0, r, dtype=np.float32)
        out[a:b] = seg

    sf.write(str(voice_path), out, sr, subtype="PCM_16")


def synth_edge(texts, outs, cfg):
    import edge_tts

    voice = cfg.get("voice", "zh-CN-XiaoxiaoNeural")
    rate = cfg.get("rate", "+0%")

    async def _all():
        for text, out in zip(texts, outs):
            communicate = edge_tts.Communicate(text, voice, rate=rate)
            await communicate.save(str(out))

    asyncio.run(_all())


def synth_cosyvoice(texts, outs, cfg):
    sys.path.insert(0, str(HERE / "tts"))
    from cosyvoice_synth import CosyVoiceEngine

    engine = CosyVoiceEngine(cfg)
    engine.synthesize(texts, outs)


VS_PROFILE_CACHE = HERE / "tts" / "voicestudio_profiles.json"


def _vs_read_json(url, timeout=30):
    with urllib.request.urlopen(url, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _vs_post_json(url, payload, timeout=1800):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _vs_post_form(url, fields, timeout=1800):
    import uuid

    boundary = uuid.uuid4().hex
    body = bytearray()
    for key, value in fields.items():
        body += f"--{boundary}\r\n".encode()
        body += f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode()
        body += str(value).encode("utf-8") + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(url, data=bytes(body), method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _vs_healthy(base: str) -> bool:
    try:
        with urllib.request.urlopen(base + "/health", timeout=4) as resp:
            return resp.status == 200
    except Exception:
        return False


def _vs_profile_exists(base: str, profile_id: str) -> bool:
    try:
        _vs_read_json(f"{base}/profiles/{profile_id}", timeout=10)
        return True
    except urllib.error.HTTPError as err:
        return err.code != 404
    except Exception:
        return False


def _vs_create_profile(base: str, ref: Path, ref_text: str):
    import uuid

    boundary = "----vs" + uuid.uuid4().hex
    body = bytearray()

    def field(name: str, value: str):
        body.extend(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n".encode("utf-8")
        )

    cjk = bool(re.search(r"[\u4e00-\u9fff]", ref_text or ref.name))
    field("name", ref.stem)
    field("ref_text", ref_text or "")
    field("language", "Chinese" if cjk else "English")
    mime = mimetypes.guess_type(ref.name)[0] or "application/octet-stream"
    body.extend(
        f'--{boundary}\r\nContent-Disposition: form-data; name="ref_audio"; '
        f'filename="{ref.name}"\r\nContent-Type: {mime}\r\n\r\n'.encode("utf-8")
    )
    body.extend(ref.read_bytes())
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))

    req = urllib.request.Request(f"{base}/profiles", data=bytes(body), method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=300) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _vs_ref_text(ref: Path, cfg) -> str:
    side = ref.with_suffix(".txt")
    if side.is_file():
        text = side.read_text("utf-8").strip()
        if text:
            return text
    return str(cfg.get("refText") or "").strip()


def _vs_voice_id(base: str, cfg) -> str:
    explicit = str(cfg.get("profileId") or "").strip()
    if explicit:
        return explicit
    ref = resolve_voice_ref(cfg, "refWav")
    if not ref.is_file():
        raise RuntimeError(f"找不到参考音色：{ref}")
    ref_text = _vs_ref_text(ref, cfg)
    key = "|".join([
        base,
        hashlib.sha1(ref.read_bytes()).hexdigest(),
        hashlib.sha1(ref_text.encode("utf-8")).hexdigest(),
    ])
    cache = {}
    if VS_PROFILE_CACHE.is_file():
        try:
            cache = json.loads(VS_PROFILE_CACHE.read_text("utf-8"))
        except Exception:
            cache = {}
    hit = cache.get(key)
    if isinstance(hit, dict) and hit.get("id") and _vs_profile_exists(base, hit["id"]):
        return str(hit["id"])
    try:
        for row in _vs_read_json(f"{base}/profiles", timeout=15):
            if row.get("name") == ref.stem and (row.get("ref_text") or "").strip() == ref_text:
                cache[key] = {"id": row["id"], "name": row["name"]}
                VS_PROFILE_CACHE.parent.mkdir(parents=True, exist_ok=True)
                VS_PROFILE_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=2), "utf-8")
                return str(row["id"])
    except Exception:
        pass
    profile = _vs_create_profile(base, ref, ref_text)
    cache[key] = {"id": profile["id"], "name": profile.get("name") or ref.stem}
    VS_PROFILE_CACHE.parent.mkdir(parents=True, exist_ok=True)
    VS_PROFILE_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=2), "utf-8")
    return str(profile["id"])


def _vs_split_text(text: str, max_chars: int):
    pieces = [p.strip() for p in re.split(r"(?<=[，。！？；：、,.!?;:])", text) if p.strip()]
    chunks, buf = [], ""
    for piece in pieces:
        while len(piece) > max_chars:
            if buf:
                chunks.append(buf)
                buf = ""
            chunks.append(piece[:max_chars])
            piece = piece[max_chars:]
        if not piece:
            continue
        if buf and len(buf) + len(piece) > max_chars:
            chunks.append(buf)
            buf = piece
        else:
            buf += piece
    if buf:
        chunks.append(buf)
    if len(chunks) > 1 and len(chunks[-1]) < 6 and len(chunks[-2]) + len(chunks[-1]) <= max_chars + 6:
        chunks[-2] += chunks[-1]
        chunks.pop()
    return chunks or [text]


def _median_f0(path: Path) -> float:
    """Median fundamental frequency of a WAV, used to catch a sudden voice break."""
    try:
        import wave

        import numpy as np

        with wave.open(str(path), "rb") as wf:
            sr = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    except Exception:
        return 0.0
    if sr <= 0 or data.size < sr // 20:
        return 0.0
    frame = int(0.04 * sr)
    hop = max(1, frame // 2)
    lo, hi = int(sr / 400), int(sr / 70)
    vals = []
    for start in range(0, data.size - frame, hop):
        seg = data[start:start + frame]
        if float(np.sqrt((seg ** 2).mean())) < 0.01:
            continue
        seg = seg - seg.mean()
        ac = np.correlate(seg, seg, "full")[seg.size - 1:]
        if hi >= ac.size:
            continue
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.3 * ac[0]:
            vals.append(sr / k)
    return float(np.median(vals)) if vals else 0.0


def _onset_f0(path: Path, span: float = 0.12) -> float:
    """Median F0 of the first voiced frames: catches a falsetto-like opening."""
    try:
        import wave

        import numpy as np

        with wave.open(str(path), "rb") as wf:
            sr = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    except Exception:
        return 0.0
    if sr <= 0 or data.size < sr // 20:
        return 0.0
    frame = int(0.04 * sr)
    hop = max(1, frame // 2)
    lo, hi = int(sr / 500), int(sr / 70)
    need = max(2, int(span / (hop / sr)))
    vals = []
    for start in range(0, data.size - frame, hop):
        if len(vals) >= need:
            break
        seg = data[start:start + frame]
        if float(np.sqrt((seg ** 2).mean())) < 0.015:
            continue
        seg = seg - seg.mean()
        ac = np.correlate(seg, seg, "full")[seg.size - 1:]
        if hi >= ac.size:
            continue
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.45 * ac[0]:
            vals.append(sr / k)
    return float(np.median(vals)) if vals else 0.0


def _apply_effect_preset(path: Path, preset: str, backend_dir: str, leveler_amount=None) -> bool:
    """Run VoiceStudio's own effect chain on a finished take (parity with /generate)."""
    if not preset or preset == "raw":
        return False
    try:
        import sys
        import wave

        import numpy as np
        import torch

        if backend_dir and backend_dir not in sys.path:
            sys.path.insert(0, backend_dir)
        from services import audio_dsp  # type: ignore[import-not-found]

        chain = [dict(step) for step in audio_dsp.get_effect_chain(preset)]
        if preset == "broadcast":
            for step in chain:
                if step.get("type") == "eq" and "high_gain_db" in step:
                    step["high_gain_db"] = min(float(step.get("high_gain_db") or 0.0), 0.0)
        if leveler_amount is not None:
            amount = float(leveler_amount)
            chain = [
                ({**step, "amount": amount} if step.get("type") == "leveler" else step)
                for step in chain
            ]
        with wave.open(str(path), "rb") as wf:
            sr = wf.getframerate()
            channels = wf.getnchannels()
            data = np.frombuffer(wf.readframes(wf.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
        if channels > 1:
            data = data.reshape(-1, channels).mean(axis=1)
        tensor = torch.from_numpy(data.copy())
        tensor = audio_dsp.apply_effects_chain(tensor, sample_rate=sr, chain=chain)
        tensor = audio_dsp.normalize_audio(tensor, target_dBFS=-2.0)
        out = np.clip(tensor.detach().cpu().numpy(), -1.0, 1.0)
        with wave.open(str(path), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes((out * 32767.0).astype("<i2").tobytes())
        return True
    except Exception as exc:  # noqa: BLE001 - DSP is an enhancement, never fatal
        print(f"  效果链（{preset}）跳过：{exc}")
        return False


def _polish_voice_track(voice_path: Path, sr: int, out_dir: Path, gain_db: float = 0.0, polish: bool = True) -> None:
    """Apply gentle sub-rumble highpass + sibilance/vocoder-fizz softening + optional gain/limiter."""
    filters = []
    if polish:
        filters.append("highpass=f=75,equalizer=f=7600:t=q:w=1.4:g=-2.5,lowpass=f=10800")
    if abs(float(gain_db or 0.0)) > 1e-4:
        filters.append(f"volume={float(gain_db):.2f}dB,alimiter=limit=0.891:attack=5:release=60:level=0")
    if not filters:
        return
    out_dir.mkdir(parents=True, exist_ok=True)
    boosted = out_dir / "voice.mastered.wav"
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(voice_path),
        "-af", ",".join(filters),
        "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", str(boosted),
    ])
    boosted.replace(voice_path)


def _synth_chunks_steady(texts, outs, cfg, out_dir, synth_chunk, tag="vs"):
    base_speed = float(cfg.get("speed") or 1.0)
    steady = cfg.get("steady") is not False
    target_cps = float(cfg.get("targetCps") or 0)
    max_chars = max(8, int(cfg.get("maxChars") or 22))
    sub_gap = float(cfg.get("subGap", 0.12))
    seed = cfg.get("seed")
    seed_base = int(seed) if str(seed if seed is not None else "").strip() else None
    tone_tol = float(cfg.get("toneTolerance") or 0.09)
    try:
        ref_f0 = _median_f0(resolve_voice_ref(cfg, "refWav"))
    except Exception:
        ref_f0 = 0.0
    f0_samples = []

    if steady and target_cps > 0:
        print(f"{tag} 逐段稳速：目标 {target_cps:.2f} 字/秒，每段 ≤{max_chars} 字")
    else:
        print(f"{tag} 固定语速：{base_speed:.2f}×，每段 ≤{max_chars} 字")
    if ref_f0 > 0:
        print(f"音高守护：参考 {ref_f0:.0f}Hz，允许偏离 ±{tone_tol * 100:.0f}%")

    for text, out in zip(texts, outs):
        chunks = _vs_split_text(text, max_chars)
        tmp = out.parent / (out.stem + f".{tag}")
        tmp.mkdir(parents=True, exist_ok=True)
        raws = []
        for i, chunk in enumerate(chunks):
            desired = spoken_units(chunk) / target_cps if (steady and target_cps > 0) else 0.0
            speed = base_speed
            raw_path = tmp / f"c{i:02d}.wav"
            pool = f0_samples + ([ref_f0] if ref_f0 > 0 else [])
            target_f0 = float(sorted(pool)[len(pool) // 2]) if pool else 0.0

            best_dev, best_pcm, chosen_seed, best_score = None, None, seed_base, None
            pcm = b""
            used = 0
            for attempt in range(3):
                s = (seed_base + attempt) if seed_base is not None else None
                pcm = synth_chunk(chunk, round(speed, 3), s)
                used += 1
                raw_path.write_bytes(pcm)
                f0 = _median_f0(raw_path) if target_f0 > 0 else 0.0
                dev = abs(f0 - target_f0) / target_f0 if (target_f0 > 0 and f0 > 0) else 0.0
                onset = _onset_f0(raw_path) if target_f0 > 0 else 0.0
                onset_ratio = (onset / target_f0) if (target_f0 > 0 and onset > 0) else 1.0
                score = dev + 0.6 * abs(min(onset_ratio, 1.6) - 1.0)
                if best_score is None or score < best_score:
                    best_score, best_dev, best_pcm, chosen_seed = score, dev, pcm, s
                if dev <= tone_tol and onset_ratio <= 1.32:
                    break
            if best_pcm is not None and best_pcm is not pcm:
                raw_path.write_bytes(best_pcm)
            if target_f0 > 0 and best_dev is not None and best_dev > tone_tol:
                print(f"  {out.stem} 段{i + 1} 音高仍偏离 {best_dev * 100:.0f}%（目标 {target_f0:.0f}Hz），已取最接近版本")
            elif used > 1:
                print(f"  {out.stem} 段{i + 1} 音高不稳，换种子重合成 {used} 次后稳定")

            for _ in range(3):
                if not desired:
                    break
                duration = probe_duration(raw_path)
                if duration <= 0 or abs(duration - desired) / desired <= 0.04:
                    break
                # 引擎原生 speed 走 CosyVoice 的 token 级 pace 控制，压到 0.85 会把
                # 句首抬成气声假声（实测起音 275Hz -> 310~350Hz）。这里保持 1.0
                # 合成，再用 atempo 对齐时长，音高和韵律不变。
                ratio = duration / desired
                if ratio > 1.6 or ratio < 0.62:
                    break
                tmp_fit = tmp / f"fit{i:02d}.wav"
                run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_path),
                     "-af", f"atempo={ratio:.5f}", "-ar", "24000", "-ac", "1",
                     "-c:a", "pcm_s16le", str(tmp_fit)])
                tmp_fit.replace(raw_path)

            f0_final = _median_f0(raw_path) if target_f0 > 0 else 0.0
            if f0_final > 0:
                f0_samples.append(f0_final)
            raws.append(raw_path)

        passthrough = bool(cfg.get("passthrough"))
        padded = []
        for i, raw_path in enumerate(raws):
            shaped = tmp / f"p{i:02d}.wav"
            if passthrough and len(raws) == 1:
                shaped.write_bytes(raw_path.read_bytes())
                padded.append(shaped)
                continue
            filters = [
                "silenceremove=start_periods=1:start_duration=0.03:start_threshold=-50dB",
                "areverse",
                "silenceremove=start_periods=1:start_duration=0.03:start_threshold=-50dB",
                "areverse",
            ]
            if i < len(raws) - 1:
                filters.append(f"apad=pad_dur={sub_gap:.3f}")
            run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_path),
                 "-af", ",".join(filters), "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(shaped)])
            padded.append(shaped)

        list_file = tmp / "concat.txt"
        list_file.write_text(
            "\n".join(f"file '{p.as_posix()}'" for p in padded),
            encoding="utf-8",
        )
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
             "-f", "concat", "-safe", "0", "-i", str(list_file),
             "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(out)])

        preset = str(cfg.get("effectPreset") or "").strip()
        if preset and preset != "raw" and not passthrough:
            backend_dir = str(cfg.get("dspBackendDir") or default_path("OD_VOICESTUDIO_BACKEND", "vendor", "VoiceStudio", "backend"))
            _apply_effect_preset(out, preset, backend_dir, cfg.get("effectLevelerAmount"))


def synth_voicestudio(texts, outs, cfg, out_dir):
    base = str(cfg.get("apiBase") or "http://127.0.0.1:3900").rstrip("/")
    if not _vs_healthy(base):
        raise RuntimeError(f"VoiceStudio 服务未启动（{base}），请先在配音方案里点“启动服务”。")

    model = str(cfg.get("model") or "cosyvoice")
    voice_id = _vs_voice_id(base, cfg)
    seed = cfg.get("seed")
    instruct = str(cfg.get("instruct") or "").strip() or str(cfg.get("instructPreset") or "").strip()
    endpoint = str(cfg.get("endpoint") or "speech").strip().lower()
    language = str(cfg.get("language") or "Chinese")
    if instruct:
        print(f"风格指令：{instruct[:40]}")
    if endpoint == "generate":
        print("调用 UI 同一接口 /generate（与界面生成完全同参）")

    def synth_chunk(chunk, speed, seed_override=None):
        use_seed = seed_override if seed_override is not None else (
            int(seed) if seed not in (None, "") else None
        )
        if endpoint == "generate":
            fields = {
                "text": chunk,
                "profile_id": voice_id,
                "engine": model,
                "speed": f"{speed:.3f}",
                "language": language,
                "denoise": "true",
                "postprocess_output": "true",
                "guidance_scale": "2.0",
                "effect_preset": str(cfg.get("effectPreset") or "broadcast"),
                "wav_bits": "16",
                "max_chunk_chars": "0",
            }
            if use_seed is not None:
                fields["seed"] = str(int(use_seed))
            if instruct:
                fields["instruct"] = instruct
            return _vs_post_form(f"{base}/generate", fields)

        payload = {
            "model": model,
            "input": chunk,
            "voice": voice_id,
            "response_format": "wav",
            "speed": speed,
        }
        if use_seed is not None:
            payload["seed"] = int(use_seed)
        if instruct:
            payload["instruct"] = instruct
        return _vs_post_json(f"{base}/v1/audio/speech", payload)

    _synth_chunks_steady(texts, outs, cfg, out_dir, synth_chunk, tag="VoiceStudio")


def synth_local3(texts, outs, cfg, out_dir):
    """CosyVoice 3 driven in-process via the engine's own sidecar (no server)."""
    import sys as _sys

    scripts = HERE / "scripts"
    if str(scripts) not in _sys.path:
        _sys.path.insert(0, str(scripts))
    from cosyvoice3_worker import LocalCosyVoice

    ref = resolve_voice_ref(cfg, "refWav")
    if not ref.is_file():
        raise RuntimeError(f"找不到参考音色：{ref}")
    ref_text = str(cfg.get("refText") or "").strip()
    if not ref_text:
        sidecar_txt = ref.with_suffix(".txt")
        if sidecar_txt.is_file():
            ref_text = sidecar_txt.read_text(encoding="utf-8").strip()
    if not ref_text:
        raise RuntimeError(f"缺少参考文本（{ref.with_suffix('.txt')}）")

    seed = cfg.get("seed")
    instruct = str(cfg.get("instruct") or "").strip() or str(cfg.get("instructPreset") or "").strip()
    if instruct:
        print(f"风格指令：{instruct[:40]}")
    log_path = out_dir / "cosyvoice3_worker.log"
    print(f"本机直连 CosyVoice 3（{cfg.get('modelDir') or 'Fun-CosyVoice3-0.5B'}），首次加载约 1–2 分钟...", flush=True)

    engine = LocalCosyVoice(log_path=log_path)
    try:
        def synth_chunk(chunk, speed, seed_override=None):
            use_seed = seed_override if seed_override is not None else (
                int(seed) if seed not in (None, "") else None
            )
            pcm = engine.synthesize(
                chunk,
                ref_audio=str(ref),
                ref_text=ref_text,
                speed=speed,
                seed=use_seed,
                instruct=instruct or None,
            )
            tmp_wav = out_dir / f".local3_{abs(hash((chunk, speed))) % 10 ** 8}.wav"
            LocalCosyVoice.write_wav(pcm, tmp_wav)
            data = tmp_wav.read_bytes()
            tmp_wav.unlink(missing_ok=True)
            return data

        _synth_chunks_steady(texts, outs, cfg, out_dir, synth_chunk, tag="local3")
    finally:
        engine.close()


def synth_indextts(texts, outs, cfg, out_dir):
    import subprocess

    repo = Path(cfg.get("repoPath") or default_path("OD_INDEXTTS_REPO", "vendor", "indextts"))
    python = Path(cfg.get("python") or os.environ.get("OD_INDEXTTS_PYTHON") or venv_python(repo / ".venv"))
    helper = Path(cfg.get("batchScript", HERE / "tts" / "indextts_batch.py"))
    model_dir = Path(cfg.get("modelDir", repo / "checkpoints"))
    prompt = resolve_voice_ref(cfg, "promptWav")

    if not python.exists():
        raise RuntimeError(f"找不到 IndexTTS 的 Python：{python}")
    if not prompt.exists():
        raise RuntimeError(f"找不到参考音色：{prompt}")

    jobs = [
        {"id": out.name.split(".")[0], "text": text, "out": str(out)}
        for text, out in zip(texts, outs)
    ]
    jobs_file = out_dir / "indextts_jobs.json"
    jobs_file.write_text(json.dumps(jobs, ensure_ascii=False, indent=2), "utf-8")

    cmd = [
        str(python), str(helper),
        "--jobs", str(jobs_file),
        "--model-dir", str(model_dir),
        "--prompt", str(prompt),
        "--lang", cfg.get("lang", "ZH"),
    ]
    if cfg.get("fp32"):
        cmd.append("--fp32")
    if cfg.get("useQwenEmo"):
        cmd.append("--qwen-emo")
    if cfg.get("device"):
        cmd.extend(["--device", cfg["device"]])

    env = dict(os.environ)
    env["PYTHONPATH"] = str(repo)
    env["PYTHONUTF8"] = "1"

    print("IndexTTS 逐句合成中（4GB 显存下单句约 3 分钟，首次更慢）...", flush=True)
    result = subprocess.run(cmd, cwd=str(repo), env=env)
    if result.returncode != 0:
        raise RuntimeError(f"IndexTTS 合成失败，退出码 {result.returncode}")


def find_kaggle_bin(cfg):
    explicit = cfg.get("kaggleBin") or os.environ.get("KAGGLE_BIN")
    if explicit and Path(explicit).is_file():
        return str(Path(explicit))
    found = shutil.which("kaggle") or shutil.which("kaggle.exe")
    if found:
        return found
    home = Path(os.environ.get("USERPROFILE") or Path.home())
    for candidate in (home / ".local" / "bin" / "kaggle.exe", home / ".local" / "bin" / "kaggle"):
        if candidate.is_file():
            return str(candidate)
    return None


def synth_kaggle(texts, outs, cfg, out_dir, ids):
    runner = HERE / "tts" / "kaggle" / "run_kaggle_tts.py"
    if not runner.is_file():
        raise RuntimeError(f"找不到 Kaggle 配音脚本：{runner}")

    prompt = resolve_voice_ref(cfg, "promptWav")
    if not prompt.is_file():
        raise RuntimeError(f"找不到参考音色：{prompt}")

    missing = [
        (sid, text, out)
        for sid, text, out in zip(ids, texts, outs)
        if not (out.is_file() and out.stat().st_size > 10000)
    ]
    if not missing:
        print("Kaggle 配音命中缓存，跳过合成")
        return

    cache = out_dir / "kaggle"
    cache.mkdir(parents=True, exist_ok=True)
    job_id = f"{time.strftime('%Y%m%d-%H%M%S')}-{os.getpid()}"
    request_path = cache / f"request-{job_id}.json"
    summary_path = cache / "last_run.json"
    if summary_path.exists():
        summary_path.unlink()

    request = {
        "job_id": job_id,
        "text": "\n".join(texts),
        "segments": [{"id": sid, "text": text} for sid, text, _ in missing],
        "voice_path": str(prompt),
        "lang": cfg.get("lang", "ZH"),
        "max_text_tokens_per_segment": int(cfg.get("maxTextTokens", 120)),
        "use_bf16": bool(cfg.get("useBf16", False)),
        "duration_factor": float(cfg.get("durationFactor", 1.0)),
        "output_name": "audio.wav",
        "repo_ref": cfg.get("repoRef", "main"),
        "model_repo": cfg.get("modelRepo", "IndexTeam/IndexTTS-2.5"),
    }
    if cfg.get("repoUrl"):
        request["repo_url"] = cfg["repoUrl"]
    request_path.write_text(json.dumps(request, ensure_ascii=False, indent=2), "utf-8")

    cmd = [
        cfg.get("python") or sys.executable,
        str(runner),
        "--request", str(request_path),
        "--voice", str(prompt),
        "--out", str(cache),
        "--work-dir", str(cache / "jobs"),
        "--json-out", str(summary_path),
        "--job-id", job_id,
        "--timeout", str(int(cfg.get("timeoutSec", 7200))),
        "--poll-interval", str(int(cfg.get("pollIntervalSec", 20))),
        "--queue-timeout", str(int(cfg.get("queueTimeoutSec", 180))),
        "--queue-retries", str(int(cfg.get("queueRetries", 3))),
        "--queue-retry-delay", str(int(cfg.get("queueRetryDelaySec", 20))),
        "--repo-ref", cfg.get("repoRef", "main"),
        "--model-repo", cfg.get("modelRepo", "IndexTeam/IndexTTS-2.5"),
    ]
    if cfg.get("accelerator"):
        cmd += ["--accelerator", cfg["accelerator"]]
    if cfg.get("modelDataset"):
        cmd += ["--model-dataset", cfg["modelDataset"]]
    if cfg.get("kernel"):
        cmd += ["--kernel", cfg["kernel"]]

    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    kaggle_bin = find_kaggle_bin(cfg)
    if kaggle_bin:
        env["KAGGLE_BIN"] = kaggle_bin

    print(
        f"Kaggle 批量合成 {len(missing)} 句（排队 + 冷启动通常 10–20 分钟；"
        f"排队超过 {cfg.get('queueTimeoutSec', 180)} 秒会取消重排，最多 {cfg.get('queueRetries', 3)} 次，"
        f"总超时 {cfg.get('timeoutSec', 7200)} 秒）...",
        flush=True,
    )
    result = subprocess.run(cmd, cwd=str(runner.parent), env=env,
                            text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise RuntimeError(f"Kaggle 合成失败，退出码 {result.returncode}")

    if not summary_path.is_file():
        raise RuntimeError(f"Kaggle 未返回摘要：{summary_path}")
    summary = json.loads(summary_path.read_text("utf-8"))
    if summary.get("status") != "ok":
        raise RuntimeError(
            f"Kaggle 合成失败：{summary.get('error')}\n日志：{summary.get('log_path')}"
        )

    job_root = cache / (summary.get("job_id") or job_id)
    manifests = sorted(job_root.glob(f"**/output/{job_id}/manifest.json"))
    if not manifests:
        manifests = sorted(job_root.glob("**/manifest.json"))
    if not manifests:
        raise RuntimeError(f"Kaggle 输出中缺少 manifest.json：{job_root}")

    manifest = json.loads(manifests[0].read_text("utf-8"))
    by_id = {segment["id"]: segment for segment in manifest.get("segments", [])}
    out_by_id = {sid: out for sid, _, out in missing}
    for sid, out in out_by_id.items():
        segment = by_id.get(sid)
        if not segment:
            raise RuntimeError(f"Kaggle 未返回句子 {sid}")
        src = Path(segment["file"])
        if not src.is_absolute():
            src = job_root / src
        if not src.is_file():
            candidates = sorted(job_root.glob(f"**/segments/{sid}.wav"))
            if not candidates:
                raise RuntimeError(f"Kaggle 返回路径不存在：{src}")
            src = candidates[0]
        shutil.copy2(src, out)
        print(f"  {sid} {segment.get('duration_sec', 0):.2f}s <- {src.name}")


def _vs_transcribe(base: str, path: Path, model: str = "whisperx", language: str = "zh"):
    """Word-level timestamps from VoiceStudio's own ASR, used to place page cuts."""
    import json as _json
    import uuid

    boundary = uuid.uuid4().hex
    body = bytearray()

    def field(key: str, value: str) -> None:
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode())
        body.extend(str(value).encode("utf-8") + b"\r\n")

    field("model", model)
    field("language", language)
    field("response_format", "verbose_json")
    field("timestamp_granularities[]", "word")
    body.extend(f"--{boundary}\r\n".encode())
    body.extend(b'Content-Disposition: form-data; name="file"; filename="voice.wav"\r\n')
    body.extend(b"Content-Type: audio/wav\r\n\r\n")
    body.extend(path.read_bytes())
    body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())

    req = urllib.request.Request(f"{base}/v1/audio/transcriptions", data=bytes(body), method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=3600) as resp:
        return _json.loads(resp.read())


def _align_clean(text: str) -> str:
    norm = normalize_tts_text(str(text or ""))
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", norm).lower()


def _merge_asr_numeric_words(words):
    merged = []
    for w in words or []:
        tok = str(w.get("word") or "")
        start = float(w.get("start") or 0.0)
        end = float(w.get("end") or start)
        if merged:
            prev_w = merged[-1]["word"]
            prev_end = merged[-1]["end"]
            if (
                start - prev_end <= 0.45
                and re.search(r"[0-9]\.?$", prev_w.strip())
                and re.match(r"^\s*[.%％年0-9]", tok)
            ):
                merged[-1]["word"] = prev_w.rstrip() + tok.lstrip()
                merged[-1]["end"] = max(prev_end, end)
                continue
        merged.append({"word": tok, "start": start, "end": max(start, end)})
    return merged


def _sentence_bounds(sentences, words, duration: float):
    """Map each sentence end onto the ASR word timeline."""
    import difflib

    merged_words = _merge_asr_numeric_words(words)
    flat = []
    for w in merged_words:
        start = float(w.get("start") or 0.0)
        end = float(w.get("end") or start)
        for ch in _align_clean(str(w.get("word") or "")):
            flat.append((ch, start, end))
    asr = "".join(c for c, _, _ in flat)
    expected = "".join(_align_clean(s) for s in sentences)
    if not flat or not expected:
        step = duration / max(1, len(sentences))
        return [step * (i + 1) for i in range(len(sentences))]

    sm = difflib.SequenceMatcher(None, expected, asr, autojunk=False)
    exp2asr = {}
    for a, b, size in sm.get_matching_blocks():
        for k in range(size):
            exp2asr[a + k] = b + k

    bounds, pos, last = [], 0, 0.0
    for s in sentences:
        pos += len(_align_clean(s))
        idx = exp2asr.get(pos - 1)
        if idx is None:
            prev_k = max((k for k in exp2asr if k < pos), default=None)
            next_k = min((k for k in exp2asr if k >= pos), default=None)
            if prev_k is not None and next_k is not None and exp2asr[next_k] == exp2asr[prev_k] + 1:
                prev_end = flat[exp2asr[prev_k]][2]
                next_start = flat[exp2asr[next_k]][1]
                missing_tail = max(1, (pos - 1) - prev_k)
                if next_start > prev_end + 0.10:
                    t = min(
                        next_start - 0.04,
                        prev_end + min(0.28 * missing_tail, (next_start - prev_end) * 0.72),
                    )
                    t = max(prev_end, min(next_start, t))
                else:
                    t = prev_end
            else:
                if prev_k is not None and next_k is not None and exp2asr[next_k] > exp2asr[prev_k]:
                    span_e = max(1, next_k - prev_k)
                    span_a = exp2asr[next_k] - exp2asr[prev_k]
                    idx = exp2asr[prev_k] + round((pos - 1 - prev_k) * span_a / span_e)
                    idx = max(exp2asr[prev_k], min(exp2asr[next_k] - 1, idx))
                elif prev_k is not None:
                    idx = min(len(flat) - 1, exp2asr[prev_k] + (pos - 1 - prev_k))
                else:
                    idx = 0
                t = flat[min(idx, len(flat) - 1)][2]
        else:
            t = flat[min(idx, len(flat) - 1)][2]
        t = max(t, last + 0.25)
        t = min(t, duration)
        bounds.append(t)
        last = t
    return bounds


VS_DEFAULT_CHUNK_CHARS = 90
VS_MAX_CHUNK_CHARS = 130
VS_MAX_CHUNK_SEC = 29.0


def _safe_chunk_chars(raw_value):
    try:
        req = int(raw_value if raw_value not in (None, "") else VS_DEFAULT_CHUNK_CHARS)
    except (TypeError, ValueError):
        req = VS_DEFAULT_CHUNK_CHARS
    if req <= 0:
        req = VS_DEFAULT_CHUNK_CHARS
    return max(50, min(VS_MAX_CHUNK_CHARS, req)), req


def _check_tail_coverage(texts, words, bounds, duration: float):
    """Detect truncated TTS synthesis when the final sentence is missing or cut short."""
    import difflib

    if not texts or not words:
        return True, "", 1.0
    exp_tail = _align_clean(texts[-1])
    if len(exp_tail) < 3:
        return True, "", 1.0

    merged_words = _merge_asr_numeric_words(words)
    asr_all = "".join(_align_clean(w.get("word") or "") for w in merged_words)
    if not asr_all:
        return False, "ASR 未识别出任何有效文字", 0.0

    tail_win = max(len(exp_tail) * 2 + 10, 24)
    asr_tail = asr_all[-tail_win:]
    sm = difflib.SequenceMatcher(None, exp_tail, asr_tail, autojunk=False)
    matched = sum(block.size for block in sm.get_matching_blocks())
    tail_ratio = matched / len(exp_tail)

    last_start = bounds[-2] if len(bounds) >= 2 else 0.0
    last_dur = max(0.0, duration - last_start)
    min_last_dur = max(0.55, len(exp_tail) * 0.11)
    exp_total = len("".join(_align_clean(t) for t in texts)) or 1
    total_ratio = len(asr_all) / exp_total

    if tail_ratio < 0.34 and (last_dur < min_last_dur or total_ratio < 0.80):
        reason = (
            f"尾句疑似被模型截断（目标「{exp_tail}」末尾匹配 {tail_ratio:.0%}，"
            f"尾句仅 {last_dur:.2f}s，全文识别覆盖 {total_ratio:.0%}）"
        )
        return False, reason, tail_ratio
    return True, "", tail_ratio


def _engine_take(text: str, cfg, out_dir: Path, raw: Path, chunk_chars_override=None, seed_override=None) -> None:
    """Whole script through the local engine in model-safe chunks with crossfades."""
    py = str(cfg.get("enginePython") or os.environ.get("OD_COSYVOICE_PYTHON") or venv_python(default_path("OD_COSYVOICE_VENDOR", "vendor", "CosyVoice") / ".venv"))
    script = Path(__file__).resolve().parent / "scripts" / "cosyvoice_nosplit.py"
    ref = resolve_voice_ref(cfg, "refWav")
    if not ref.is_file():
        raise RuntimeError(f"ref wav missing: {ref}")
    ref_text = _vs_ref_text(ref, cfg)
    work = out_dir / "_engine"
    work.mkdir(parents=True, exist_ok=True)
    txt = work / "take.txt"
    txt.write_text(text, encoding="utf-8")
    rt = work / "ref.txt"
    rt.write_text(ref_text, encoding="utf-8")
    safe_chunk, req_chunk = _safe_chunk_chars(chunk_chars_override if chunk_chars_override is not None else cfg.get("chunkChars"))
    if req_chunk > VS_MAX_CHUNK_CHARS and chunk_chars_override is None:
        print(f"  chunkChars={req_chunk} 超过模型安全上限，自动限制为 {safe_chunk} 字")
    cmd = [
        py, str(script),
        "--text-file", str(txt), "--out", str(raw), "--ref", str(ref),
        "--ref-text-file", str(rt),
        "--chunk-chars", str(safe_chunk),
        "--max-chunk-sec", str(VS_MAX_CHUNK_SEC),
        "--xfade", str(float(cfg.get("xfadeSeconds") or 0.05)),
        "--chunks-json", str(raw.with_suffix(".chunks.json")),
    ]
    seed_val = seed_override if seed_override is not None else cfg.get("seed")
    if seed_val not in (None, ""):
        cmd += ["--seed", str(int(seed_val))]
    print(f"  engine take: chunked synthesis (<= {safe_chunk} chars/chunk, cap {VS_MAX_CHUNK_SEC:.0f}s)")
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0 or not raw.is_file():
        tail = (proc.stderr or "")[-900:] or (proc.stdout or "")[-900:]
        raise RuntimeError(f"engine take failed: {tail}")
    for line in (proc.stdout or "").splitlines():
        if line.startswith("{"):
            print("   ", line)
    preset = str(cfg.get("effectPreset") or "broadcast")
    if preset and preset != "raw":
        backend_dir = str(cfg.get("dspBackendDir") or default_path("OD_VOICESTUDIO_BACKEND", "vendor", "VoiceStudio", "backend"))
        _apply_effect_preset(raw, preset, backend_dir, cfg.get("effectLevelerAmount"))


def _speech_silences(data, sr, floor_db: float = -45.0, min_len: float = 0.10):
    """Silence midpoints; used to snap a page cut away from a misheard word."""
    import numpy as np

    win = max(1, int(0.02 * sr))
    n = max(1, len(data) // win)
    frames = data[: n * win].reshape(n, win)
    db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-9)
    quiet = db < floor_db
    out, i = [], 0
    while i < n:
        if quiet[i]:
            j = i
            while j < n and quiet[j]:
                j += 1
            if (j - i) * 0.02 >= min_len:
                out.append((i * 0.02, j * 0.02))
            i = j
        else:
            i += 1
    return out


def _insert_page_pauses(seg, sr, bounds, lead, silences, target):
    """Lengthen the pause at each page turn with real room tone and equal-power crossfades."""
    import numpy as np

    seg = np.asarray(seg, dtype=np.float32).reshape(-1)
    rel = [(max(0.0, s0 - lead), s1 - lead) for s0, s1 in silences]
    inserts, cuts = [], []
    used_idx = set()
    shift = 0.0
    for b in bounds[:-1]:
        t = b - lead + shift
        host_idx = None
        best_dist = float("inf")
        for idx, (s0, s1) in enumerate(rel):
            if idx in used_idx:
                continue
            a, z = s0 + shift, s1 + shift
            if a - 0.10 <= t <= z + 0.10:
                mid = (a + z) / 2.0
                dist = abs(mid - t)
                if dist < best_dist:
                    best_dist = dist
                    host_idx = idx
        if host_idx is None:
            # Prefer a pause right at or just after the ASR cut within a tight window,
            # avoiding stretching comma pauses far inside a sentence.
            best_key = None
            for idx, (s0, s1) in enumerate(rel):
                if idx in used_idx:
                    continue
                a, z = s0 + shift, s1 + shift
                if 0.0 <= a - t <= 0.25 or 0.0 <= t - z <= 0.18:
                    sil_len = z - a
                    tier = 0 if sil_len >= 0.07 else 1
                    dist = 0.0 if a <= t <= z else ((a - t) if a > t else (t - z) + 0.08)
                    key = (tier, dist)
                    if best_key is None or key < best_key:
                        best_key = key
                        host_idx = idx
        if host_idx is None:
            cuts.append(t)
            continue
        used_idx.add(host_idx)
        host = (rel[host_idx][0] + shift, rel[host_idx][1] + shift)
        existing = host[1] - host[0]
        extra = target - existing
        cut_orig = _quietest_cut_time(seg, sr, host[0] - shift, host[1] - shift)
        if extra > 0.02:
            inserts.append((cut_orig, extra))
            cuts.append(cut_orig + shift + extra / 2.0)
            shift += extra
        else:
            cuts.append(cut_orig + shift)

    if not inserts:
        return seg, cuts, 0.0

    clean_inserts = []
    prev_i = 0
    for orig_t, extra in sorted(inserts, key=lambda item: item[0]):
        i0 = max(prev_i, min(seg.size, int(round(orig_t * sr))))
        extra_n = int(round(extra * sr))
        if extra_n <= 0:
            continue
        clean_inserts.append((i0, extra_n))
        prev_i = i0
    if not clean_inserts:
        return seg, cuts, 0.0

    split_pts = [0] + [i0 for i0, _ in clean_inserts] + [seg.size]
    parts = [seg[split_pts[k]: split_pts[k + 1]].copy() for k in range(len(clean_inserts) + 1)]
    xf_base = int(0.035 * sr)
    acc = parts[0]
    for k, (i0, extra_n) in enumerate(clean_inserts):
        nxt = parts[k + 1]
        xf = min(xf_base, extra_n // 2, acc.size // 2, nxt.size // 2)
        if xf >= 4:
            bed = _synthesize_room_tone_bed(seg, sr, extra_n + 2 * xf, local_idx=i0, rng_seed=20261129 + k * 97)
            acc = _equal_power_join(acc, bed, xf)
            acc = _equal_power_join(acc, nxt, xf)
        else:
            bed = _synthesize_room_tone_bed(seg, sr, extra_n, local_idx=i0, rng_seed=20261129 + k * 97)
            acc = np.concatenate([acc, bed, nxt])
    return acc.astype(np.float32), cuts, shift


def _tighten_unpunctuated_pauses(
    seg,
    sr: int,
    texts,
    words,
    bounds_rel,
    lead: float,
    min_pause: float = 0.22,
    target_pause: float = 0.05,
    floor_db: float = -40.0,
):
    """Shorten unnatural >=0.22s pauses inside unpunctuated word spans down to ~0.05s."""
    import difflib
    import numpy as np

    seg = np.asarray(seg, dtype=np.float32).reshape(-1)
    if seg.size == 0 or not texts or not words:
        return seg, list(bounds_rel), 0, 0.0

    exp_chars = []
    punct_after = []
    for t in texts:
        norm_t = normalize_tts_text(str(t or ""))
        for ch in norm_t:
            if re.match(r"[\u4e00-\u9fffA-Za-z0-9]", ch):
                exp_chars.append(ch.lower())
                punct_after.append(False)
            elif ch in "，,、；;：:。！？!?—…·\n":
                if punct_after:
                    punct_after[-1] = True
        if punct_after:
            punct_after[-1] = True

    merged_words = _merge_asr_numeric_words(words)
    asr_flat = []
    for w in merged_words:
        start = max(0.0, float(w.get("start") or 0.0) - lead)
        end = max(start, float(w.get("end") or start) - lead)
        for ch in _align_clean(str(w.get("word") or "")):
            asr_flat.append((ch, start, end))
    if not exp_chars or not asr_flat:
        return seg, list(bounds_rel), 0, 0.0

    sm = difflib.SequenceMatcher(None, "".join(exp_chars), "".join(c for c, _, _ in asr_flat), autojunk=False)
    asr2exp = {}
    for a, b, size in sm.get_matching_blocks():
        for k in range(size):
            asr2exp[b + k] = a + k

    raw_sil = _speech_silences(seg, sr, floor_db=floor_db, min_len=0.04)
    sil = []
    thr_bridge = 10.0 ** (-32.0 / 20.0)
    for a, b in raw_sil:
        if sil and a - sil[-1][1] < 0.06:
            i0 = max(0, int(sil[-1][1] * sr))
            i1 = min(seg.size, int(a * sr))
            if i1 <= i0 or float(np.sqrt((seg[i0:i1] ** 2).mean())) < thr_bridge:
                sil[-1] = (sil[-1][0], b)
                continue
        sil.append((a, b))

    dur_total = seg.size / float(sr)
    cuts = []
    for s0, s1 in sil:
        if s1 - s0 < min_pause:
            continue
        mid = (s0 + s1) / 2.0
        if s0 < 0.08 or s1 > dur_total - 0.08:
            continue
        if any(abs(mid - b) <= 0.30 for b in bounds_rel):
            continue

        prev_i = None
        for i, (_, _, w_end) in enumerate(asr_flat):
            if w_end <= mid + 0.08:
                prev_i = i
            else:
                break
        if prev_i is None:
            continue
        next_i = None
        for i in range(prev_i + 1, len(asr_flat)):
            if asr_flat[i][1] >= mid - 0.08:
                next_i = i
                break
        if next_i is None or prev_i not in asr2exp or next_i not in asr2exp:
            continue
        exp_prev = asr2exp[prev_i]
        exp_next = asr2exp[next_i]
        if not (0 < exp_next - exp_prev <= 3):
            continue
        if any(punct_after[k] for k in range(max(0, exp_prev - 1), min(len(punct_after), exp_next))):
            continue
        cuts.append((s0, s1))

    if not cuts:
        return seg, list(bounds_rel), 0, 0.0

    target_n = max(16, int(round(target_pause * sr)))
    keep_l = target_n // 2
    keep_r = target_n - keep_l
    applied = []
    acc = None
    prev_end = 0
    for s0, s1 in cuts:
        s0_i = max(prev_end, int(round(s0 * sr)))
        s1_i = min(seg.size, int(round(s1 * sr)))
        remove_n = (s1_i - s0_i) - target_n
        xf = min(int(0.020 * sr), keep_l, keep_r, remove_n // 2)
        if xf < 4 or remove_n <= xf:
            continue
        half_l = xf // 2
        half_r = xf - half_l
        i_a = s0_i + keep_l + half_l
        i_b = s1_i - keep_r - half_r
        if i_a <= prev_end + xf or i_b <= i_a or i_b >= seg.size - xf:
            continue
        head = seg[prev_end:i_a]
        acc = head if acc is None else _equal_power_join(acc, head, applied[-1][2])
        applied.append(((s0 + s1) / 2.0, remove_n / float(sr), xf))
        prev_end = i_b

    if not applied:
        return seg, list(bounds_rel), 0, 0.0

    tail = seg[prev_end:]
    acc = _equal_power_join(acc, tail, applied[-1][2])
    removed_total = sum(r for _, r, _ in applied)
    new_bounds = []
    prev_b = 0.0
    max_dur = acc.size / float(sr)
    for b in bounds_rel:
        shift = sum(r for mid_t, r, _ in applied if b > mid_t)
        nb = max(prev_b + 0.15 if prev_b > 0 else 0.0, min(max_dur, b - shift))
        new_bounds.append(nb)
        prev_b = nb
    return acc.astype(np.float32), new_bounds, len(applied), removed_total


def _anchor_chunk_bounds(bounds, texts, chunks_file: Path):
    """Lock sentence boundaries that coincide with exact TTS chunk joins onto chunk endSec."""
    anchored = list(bounds)
    locked = set()
    if not chunks_file or not Path(chunks_file).is_file():
        return anchored, locked
    try:
        payload = json.loads(Path(chunks_file).read_text("utf-8"))
    except Exception:
        return anchored, locked
    chunks = payload.get("chunks") if isinstance(payload, dict) else None
    if not isinstance(chunks, list) or len(chunks) < 2:
        return anchored, locked

    sent_cum = []
    acc = 0
    for t in texts:
        acc += len(_align_clean(t))
        sent_cum.append(acc)

    chunk_cum = []
    c_acc = 0
    for ch in chunks:
        c_acc += len(_align_clean(ch.get("text") or ""))
        chunk_cum.append(c_acc)

    by_cum = {}
    for idx, total in enumerate(sent_cum[:-1]):
        if total > 0:
            by_cum[total] = idx

    for k, total in enumerate(chunk_cum[:-1]):
        sent_i = by_cum.get(total)
        if sent_i is None or sent_i >= len(anchored) - 1:
            continue
        end_sec = chunks[k].get("endSec")
        if isinstance(end_sec, (int, float)) and end_sec > 0:
            anchored[sent_i] = float(end_sec)
            locked.add(sent_i)
    return anchored, locked


def _steady_bounds(bounds, texts, duration: float, silences, locked_indices=None) -> list:
    """Snap ASR sentence cuts onto nearby real pauses without global linear drift."""
    units = [max(1.0, spoken_units(t)) for t in texts]
    total_u = sum(units) or 1.0
    mids = [round((a + b) / 2, 3) for a, b in silences] or [0.0]
    locked = set(locked_indices or ())
    fixed, prev = [], 0.0
    for i, _text in enumerate(texts):
        page_want = max(0.35, duration * units[i] / total_u)
        got = bounds[i] if i < len(bounds) else duration
        if i in locked:
            got = max(got, prev + 0.25)
            fixed.append(min(got, duration))
            prev = fixed[-1]
            continue
        span = got - prev
        blatant = (
            got <= prev + 0.15
            or span > max(3.5, 2.8 * page_want + 1.8)
            or span < min(0.35, 0.22 * page_want)
        )
        if blatant:
            exp_end = min(duration, prev + page_want)
            cands = [m for m in mids if m > prev + 0.25 and abs(m - exp_end) <= 1.2]
            if cands:
                got = min(cands, key=lambda m: abs(m - exp_end))
            else:
                got = exp_end
        else:
            inside = [
                (a, b) for a, b in silences
                if (a + b) / 2.0 > prev + 0.25 and a - 0.08 <= got <= b + 0.08
            ]
            forward_real = [
                (a, b) for a, b in silences
                if (a + b) / 2.0 > prev + 0.25 and (b - a) >= 0.12 and 0.0 <= a - got <= 0.30
            ]
            if inside:
                best_in = min(
                    inside,
                    key=lambda ab: (0 if (ab[1] - ab[0]) >= 0.12 else 1, abs((ab[0] + ab[1]) / 2.0 - got)),
                )
                if (best_in[1] - best_in[0]) < 0.10 and forward_real:
                    best_fwd = min(forward_real, key=lambda ab: ab[0] - got)
                    got = (best_fwd[0] + best_fwd[1]) / 2.0
                else:
                    got = (best_in[0] + best_in[1]) / 2.0
            else:
                nearby = []
                for a, b in silences:
                    mid = (a + b) / 2.0
                    if mid <= prev + 0.25:
                        continue
                    tier = 0 if (b - a) >= 0.12 else 1
                    if 0.0 <= a - got <= 0.30:
                        nearby.append((tier, a - got, mid))
                    elif 0.0 <= got - b <= 0.14:
                        nearby.append((tier, (got - b) + 0.08, mid))
                if nearby:
                    got = min(nearby, key=lambda item: (item[0], item[1]))[2]
        got = max(got, prev + 0.25)
        fixed.append(min(got, duration))
        prev = fixed[-1]
    return fixed


def single_pass_narration(slides, cfg, out_dir: Path, voice_path: Path, timeline_path: Path, pron_dict=None):
    """One continuous take for the whole script, pages located by ASR pauses."""
    import numpy as np
    import soundfile as sf

    base = str(cfg.get("apiBase") or "http://127.0.0.1:3900").rstrip("/")
    if not _vs_healthy(base):
        raise RuntimeError(f"VoiceStudio 服务未启动（{base}）")

    texts = [apply_pronunciation_dict(normalize_tts_text(s.get("speech") or s["title"]), pron_dict or {}) for s in slides]
    merged = "".join(texts)
    voice_id = _vs_voice_id(base, cfg)
    print(f"整篇一次连续合成：{len(merged)} 字（{len(texts)} 页）")

    fields = {
        "text": merged,
        "profile_id": voice_id,
        "engine": str(cfg.get("model") or "cosyvoice"),
        "speed": "1.000",
        "language": str(cfg.get("language") or "Chinese"),
        "denoise": "true",
        "postprocess_output": "true",
        "guidance_scale": "2.0",
        "effect_preset": str(cfg.get("effectPreset") or "broadcast"),
        "wav_bits": "16",
        "max_chunk_chars": "0",
    }
    seed = cfg.get("seed")
    if seed not in (None, ""):
        fields["seed"] = str(int(seed))
    raw = out_dir / "voicestudio.full.wav"
    side = out_dir / "voicestudio.full.txt"
    if raw.is_file() and side.is_file() and side.read_text("utf-8") == merged:
        print(f"  复用整篇合成 {probe_duration(raw):.2f}s")
    elif cfg.get("engineTake") is not False:
        _engine_take(merged, cfg, out_dir, raw)
        side.write_text(merged, encoding="utf-8")
        print(f"  engine take {probe_duration(raw):.2f}s")
    else:
        raw.write_bytes(_vs_post_form(f"{base}/generate", fields))
        side.write_text(merged, encoding="utf-8")
        print(f"  合成完成 {probe_duration(raw):.2f}s")

    print("  识别停顿以定位分页…")
    result = _vs_transcribe(base, raw, str(cfg.get("asrModel") or "whisperx"))
    words = result.get("words") or []
    if not words:
        raise RuntimeError("ASR 未返回词级时间戳，无法自动分页")
    print(f"  识别到 {len(words)} 个字，文本：{str(result.get('text'))[:40]}")

    data, sr = sf.read(str(raw), dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    duration = len(data) / sr
    bounds = _sentence_bounds(texts, words, duration)
    chunks_file = raw.with_suffix(".chunks.json")
    bounds, locked_bounds = _anchor_chunk_bounds(bounds, texts, chunks_file)
    silences = _speech_silences(data, sr)
    bounds = _steady_bounds(bounds, texts, duration, silences, locked_indices=locked_bounds)

    tail_ok, tail_reason, _ = _check_tail_coverage(texts, words, bounds, duration)
    if not tail_ok:
        print(f"  警告：{tail_reason}")
        if cfg.get("engineTake") is not False:
            cur_chunk, _ = _safe_chunk_chars(cfg.get("chunkChars"))
            retry_chunk = max(55, min(90, int(cur_chunk * 0.6)))
            retry_seed = (int(seed) + 1) if seed not in (None, "") else None
            print(f"  自动缩块重试（chunkChars={retry_chunk}）以补全尾句…")
            _engine_take(merged, cfg, out_dir, raw, chunk_chars_override=retry_chunk, seed_override=retry_seed)
            side.write_text(merged, encoding="utf-8")
            result = _vs_transcribe(base, raw, str(cfg.get("asrModel") or "whisperx"))
            words = result.get("words") or []
            if not words:
                raise RuntimeError("缩块重试后 ASR 未返回词级时间戳")
            print(f"  重试识别到 {len(words)} 个字，文本：{str(result.get('text'))[:40]}")
            data, sr = sf.read(str(raw), dtype="float32")
            if data.ndim > 1:
                data = data.mean(axis=1)
            duration = len(data) / sr
            bounds = _sentence_bounds(texts, words, duration)
            bounds, locked_bounds = _anchor_chunk_bounds(bounds, texts, chunks_file)
            silences = _speech_silences(data, sr)
            bounds = _steady_bounds(bounds, texts, duration, silences, locked_indices=locked_bounds)
            tail_ok, tail_reason, _ = _check_tail_coverage(texts, words, bounds, duration)
        if not tail_ok:
            raise RuntimeError(f"配音尾句截断：{tail_reason}；请调小切块字数后重试")
    loud = np.flatnonzero(np.abs(data) > 10 ** (-45 / 20.0))
    speech_end = float(loud[-1]) / sr if loud.size else duration
    bounds[-1] = max(bounds[-1], min(speech_end, duration))

    lead = max(0.05, float(words[0].get("start") or 0.0) - 0.12)
    tail_end = min(duration, max(bounds[-1] + 0.45, speech_end + 0.25))
    seg = data[int(lead * sr): int(tail_end * sr)]
    bounds_rel = [max(0.0, b - lead) for b in bounds]
    if cfg.get("tightenMidPauses") is not False and len(bounds_rel) >= 1:
        seg, bounds_rel, trimmed_cnt, trimmed_sec = _tighten_unpunctuated_pauses(
            seg, sr, texts, words, bounds_rel, lead
        )
        if trimmed_cnt > 0:
            print(f"  收紧无标点句中误停顿 {trimmed_cnt} 处（压缩 {trimmed_sec:.2f}s）")
    page_pause = cfg.get("pagePauseSeconds")
    page_pause = 0.38 if page_pause is None else float(page_pause)
    cuts = list(bounds_rel[:-1])
    if page_pause > 0 and len(bounds_rel) > 1:
        breaths = _speech_silences(seg, sr, -42.0, 0.05)
        seg, cuts, added = _insert_page_pauses(seg, sr, bounds_rel, 0.0, breaths, page_pause)
        print(f"  page pauses -> {page_pause:.2f}s (added {added:.2f}s)")
    fade = max(1, int(0.025 * sr))
    seg = seg.copy()
    if seg.size > 2 * fade:
        t = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        ramp = (0.5 * (1.0 - np.cos(t * np.pi))).astype(np.float32)
        seg[:fade] *= ramp
        seg[-fade:] *= ramp[::-1]
    sf.write(str(voice_path), seg, sr, subtype="PCM_16")

    items, cursor = [], 0.0
    starts = [0.0] + cuts
    ends = cuts + [len(seg) / sr]
    for s, a, b in zip(slides, starts, ends):
        a, b = max(0.0, a), min(len(seg) / sr, b)
        items.append({
            "id": s["id"], "index": s["index"],
            "start": round(a, 3), "end": round(b, 3), "duration": round(b - a, 3),
            "speech": s.get("speech") or s["title"],
        })
        cursor = b
    timeline = {
        "provider": "voicestudio",
        "sampleRate": sr,
        "gapSeconds": 0.0,
        "total": round(len(seg) / sr, 3),
        "items": items,
    }
    timeline_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), "utf-8")

    _polish_voice_track(
        voice_path,
        sr,
        out_dir,
        gain_db=float(cfg.get("masterGainDb") or 0.0),
        polish=(cfg.get("voicePolish") is not False),
    )

    for it in items:
        print(f"  {it['id']} {it['start']:6.2f}-{it['end']:6.2f}")
    print(f"配音完成：{timeline_path}（总时长 {timeline['total']:.2f}s）-> {voice_path}")


def _synthesize_by_provider(provider: str, texts, outs, ids, cfg: dict, out_dir: Path):
    if provider == "cosyvoice":
        synth_cosyvoice(texts, outs, cfg.get("cosyvoice", {}))
    elif provider == "voicestudio":
        synth_voicestudio(texts, outs, cfg.get("voicestudio", {}), out_dir)
    elif provider == "local3":
        synth_local3(texts, outs, cfg.get("local3", {}), out_dir)
    elif provider == "indextts":
        synth_indextts(texts, outs, cfg.get("indextts", {}), out_dir)
    elif provider == "kaggle":
        kaggle_cfg = cfg.get("kaggle", {})
        try:
            synth_kaggle(texts, outs, kaggle_cfg, out_dir, ids)
        except Exception as exc:
            if not kaggle_cfg.get("fallbackToEdge"):
                raise
            print(f"Kaggle 合成失败，按 fallbackToEdge 降级到 edge：{exc}", flush=True)
            synth_edge(texts, outs, cfg.get("edge", {}))
    elif provider == "edge":
        synth_edge(texts, outs, cfg.get("edge", {}))
    else:
        raise SystemExit(f"未知配音引擎：{provider}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--slides", default=str(OUT_ROOT / "slides.json"))
    ap.add_argument("--out-dir", default=str(OUT_ROOT / "tts"))
    ap.add_argument("--voice", default=str(OUT_ROOT / "voice.wav"))
    ap.add_argument("--timeline", default=str(OUT_ROOT / "timeline.json"))
    ap.add_argument("--config", default="pipeline/tts/config.json")
    ap.add_argument("--provider", default=None)
    ap.add_argument("--gap", type=float, default=None)
    ap.add_argument("--no-tighten", action="store_true", help="disable micro-pause tightening")
    ap.add_argument("--speak-rate", type=float, default=None, help="语速倍率，<1 更慢（如 0.94）")
    ap.add_argument("--rate-match", type=float, default=None, help="逐句对齐到目标字/秒，如 4.0")
    ap.add_argument("--lead-in", type=float, default=0.0, help="第一句前垫静音秒数，如 0.25")
    ap.add_argument("--page-pause", type=float, default=None, help="翻页处停顿总长（秒），默认取 pagePauseSeconds")
    ap.add_argument("--pronunciation-dict", default="", help="可选读音词典 JSON 路径")
    ap.add_argument("--cache-dir", default=os.environ.get("OD_TTS_CACHE_DIR", str(ROOT / "output" / "tts-cache")), help="句级 TTS 缓存目录")
    ap.add_argument("--no-cache", action="store_true", help="禁用句级 TTS 缓存")
    ap.add_argument("--sentence-cache", action="store_true", help="强制按句缓存合成（即使 singlePass 开启）")
    ap.add_argument("--preview-text", default="", help="单句试听文本，仅合成该句到 --out-wav")
    ap.add_argument("--out-wav", default="", help="配合 --preview-text 输出的单句 WAV 路径")
    ap.add_argument("--force-line", action="store_true", help="配合 --preview-text 强制忽略旧缓存重配")
    args = ap.parse_args()

    root = HERE.parent
    resolve = lambda p: (root / p) if not os.path.isabs(p) else Path(p)

    out_dir = resolve(args.out_dir)
    cfg_path = resolve(args.config)

    cfg = {}
    if cfg_path.exists():
        cfg = json.loads(cfg_path.read_text("utf-8"))

    pron_dict = load_pronunciation_dict(
        explicit_file=resolve(args.pronunciation_dict) if args.pronunciation_dict else None,
        cfg=cfg,
    )
    provider = args.provider or os.environ.get("OD_TTS_PROVIDER") or cfg.get("provider", "indextts")
    provider_cfg = cfg.get(provider) if isinstance(cfg.get(provider), dict) else {}
    cache_enabled = (not args.no_cache) and (os.environ.get("OD_TTS_NO_CACHE") != "1")
    cache_dir = resolve(args.cache_dir)
    voice_hash = compute_voice_hash(provider, provider_cfg)

    # ---------- 单句试听模式 ----------
    if args.preview_text:
        if not args.out_wav:
            raise SystemExit("--preview-text 需要同时指定 --out-wav")
        out_dir.mkdir(parents=True, exist_ok=True)
        out_wav = resolve(args.out_wav)
        out_wav.parent.mkdir(parents=True, exist_ok=True)
        tts_text = apply_pronunciation_dict(normalize_tts_text(args.preview_text), pron_dict)
        sent_hash = compute_sentence_hash(tts_text)
        cpath = sentence_cache_path(cache_dir, provider, voice_hash, sent_hash)
        raw_one = out_dir / f"preview-{sent_hash}.raw.wav"
        cached = False
        if cache_enabled and (not args.force_line) and cpath.is_file() and cpath.stat().st_size > 44:
            shutil.copy2(cpath, raw_one)
            cached = True
        else:
            _synthesize_by_provider(provider, [tts_text], [raw_one], ["preview"], cfg, out_dir)
            if cache_enabled:
                _atomic_copy_to_cache(raw_one, cpath)
        speak_rate = (
            args.speak_rate if args.speak_rate is not None
            else float(provider_cfg.get("speakRate", cfg.get("speakRate", 1.0)))
        )
        normalize(raw_one, out_wav, speak_rate)
        dur = probe_duration(out_wav)
        print(json.dumps({
            "ok": True,
            "provider": provider,
            "cached": cached,
            "duration": round(dur, 3),
            "ttsText": tts_text,
            "outWav": str(out_wav),
        }, ensure_ascii=False))
        return

    slides_path = resolve(args.slides)
    voice_path = resolve(args.voice)
    timeline_path = resolve(args.timeline)
    data = json.loads(slides_path.read_text("utf-8"))
    slides = data["slides"]

    vs_cfg = cfg.get("voicestudio", {})
    if provider == "voicestudio" and vs_cfg.get("singlePass") and (not args.sentence_cache):
        out_dir.mkdir(parents=True, exist_ok=True)
        vs_cfg = dict(vs_cfg)
        if args.page_pause is not None:
            vs_cfg["pagePauseSeconds"] = args.page_pause
        elif vs_cfg.get("pagePauseSeconds") is None and cfg.get("pagePauseSeconds") is not None:
            vs_cfg["pagePauseSeconds"] = cfg["pagePauseSeconds"]
        single_pass_narration(slides, vs_cfg, out_dir, voice_path, timeline_path, pron_dict=pron_dict)
        return
    gap = args.gap if args.gap is not None else float(cfg.get("gapSeconds", 0.32))
    speak_rate = (
        args.speak_rate if args.speak_rate is not None
        else float(provider_cfg.get("speakRate", cfg.get("speakRate", 1.0)))
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    texts = [s.get("speech") or s["title"] for s in slides]
    tts_texts = [apply_pronunciation_dict(normalize_tts_text(t), pron_dict) for t in texts]
    raw_paths = [out_dir / f"{s['id']}.{provider}.raw.wav" for s in slides]
    cache_paths = [
        sentence_cache_path(cache_dir, provider, voice_hash, compute_sentence_hash(t))
        for t in tts_texts
    ]

    miss_indices = []
    hits = 0
    for idx, (raw_p, cp) in enumerate(zip(raw_paths, cache_paths)):
        if cache_enabled and cp.is_file() and cp.stat().st_size > 44:
            shutil.copy2(cp, raw_p)
            hits += 1
        else:
            miss_indices.append(idx)

    print(f"合成配音：{provider}，共 {len(texts)} 句（句级缓存：命中 {hits}/{len(texts)} 句，待合成 {len(miss_indices)} 句）")
    if miss_indices:
        miss_texts = [tts_texts[i] for i in miss_indices]
        miss_outs = [raw_paths[i] for i in miss_indices]
        miss_ids = [slides[i]["id"] for i in miss_indices]
        _synthesize_by_provider(provider, miss_texts, miss_outs, miss_ids, cfg, out_dir)
        if cache_enabled:
            for i in miss_indices:
                _atomic_copy_to_cache(raw_paths[i], cache_paths[i])

    target_cps = args.rate_match
    if target_cps:
        print(f"逐句语速对齐：目标 {target_cps:.2f} 字/秒（单句 0.90–1.15x）")
    elif abs(speak_rate - 1.0) > 1e-4:
        print(f"语速调整：{speak_rate:.2f}x（{100 / speak_rate - 100:+.1f}% 时长）")

    norm_paths, padded_paths = [], []
    passthrough = bool(cfg.get("passthrough"))
    for s, raw, text in zip(slides, raw_paths, texts):
        norm = out_dir / f"{s['id']}.wav"
        padded = out_dir / f"{s['id']}.padded.wav"
        lead = args.lead_in if s["index"] == 0 else 0.0

        if passthrough:
            norm.write_bytes(raw.read_bytes())
            pad_append(norm, padded, gap, lead)
            norm_paths.append(norm)
            padded_paths.append(padded)
            speech_duration = probe_duration(norm)
            units = spoken_units(text)
            cps = units / speech_duration if speech_duration > 0 else 0.0
            print(
                f"  {s['id']} {probe_duration(padded):.2f}s  "
                f"{cps:.2f} 字/秒  {s['title'][:24]}（原样保留）"
            )
            continue

        units = spoken_units(text)
        factor = speak_rate
        if target_cps and units >= 8:
            raw_duration = probe_duration(raw)
            factor = target_cps * raw_duration / units
            factor = min(max(factor, 0.90), 1.15)

        normalize(raw, norm, factor)
        tight = out_dir / f"{s['id']}.tight.wav"
        if args.no_tighten:
            shaped = norm
        else:
            tighten_gaps(norm, tight)
            shaped = tight
        pad(shaped, padded, gap, lead)
        norm_paths.append(norm)
        padded_paths.append(padded)

        speech_duration = probe_duration(norm)
        cps = units / speech_duration if speech_duration > 0 else 0.0
        print(
            f"  {s['id']} {probe_duration(padded):.2f}s  "
            f"{cps:.2f} 字/秒  {s['title'][:24]}"
        )

    list_file = out_dir / "concat.txt"
    list_file.write_text(
        "\n".join(f"file '{p.as_posix()}'" for p in padded_paths),
        encoding="utf-8",
    )
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
         "-f", "concat", "-safe", "0", "-i", str(list_file),
         "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(voice_path)])

    items, cursor = [], 0.0
    for s, padded in zip(slides, padded_paths):
        dur = probe_duration(padded)
        items.append({
            "id": s["id"],
            "index": s["index"],
            "start": round(cursor, 3),
            "end": round(cursor + dur, 3),
            "duration": round(dur, 3),
            "speech": s.get("speech") or s["title"],
        })
        cursor += dur

    timeline = {
        "provider": provider,
        "sampleRate": 24000,
        "gapSeconds": gap,
        "total": round(cursor, 3),
        "cache": {
            "enabled": cache_enabled,
            "hits": hits,
            "misses": len(miss_indices),
            "total": len(texts),
            "voiceHash": voice_hash,
        },
        "items": items,
    }
    timeline_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), "utf-8")

    if cfg.get("matchPageLevel", True):
        match_page_levels(items, voice_path)
        print("  分段响度已对齐（避免页间像开关一样忽大忽小）")
    print(f"配音完成：{timeline_path}（总时长 {cursor:.2f}s）-> {voice_path}")


if __name__ == "__main__":
    main()
