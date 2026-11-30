import argparse
import json
import os
import sys


def write_result(out_path, payload):
    if out_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
    print(json.dumps(payload, ensure_ascii=False))


def run_faster_whisper(audio_path, model_name, language):
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="auto", compute_type="default")
    segments, _ = model.transcribe(audio_path, language=language, word_timestamps=True)
    words = []
    for seg in segments:
        for w in getattr(seg, "words", None) or []:
            text = str(getattr(w, "word", "") or "").strip()
            if not text:
                continue
            words.append({
                "word": text,
                "start": round(float(w.start), 3),
                "end": round(float(w.end), 3),
            })
    return words


def run_openai_whisper(audio_path, model_name, language):
    import whisper

    model = whisper.load_model(model_name)
    result = model.transcribe(audio_path, language=language, word_timestamps=True)
    words = []
    for seg in result.get("segments") or []:
        for w in seg.get("words") or []:
            text = str(w.get("word") or "").strip()
            if not text:
                continue
            words.append({
                "word": text,
                "start": round(float(w["start"]), 3),
                "end": round(float(w["end"]), 3),
            })
    return words


def run_funasr(audio_path):
    from funasr import AutoModel

    model = AutoModel(model="paraformer-zh", vad_model="fsmn-vad", punc_model="ct-punc")
    res = model.generate(input=audio_path)
    words = []
    if not res:
        return words
    item = res[0]
    text = str(item.get("text") or "").replace(" ", "")
    stamps = item.get("timestamp") or []
    chars = [ch for ch in text if not ch.isspace()]
    for ch, pair in zip(chars, stamps):
        if not isinstance(pair, (list, tuple)) or len(pair) < 2:
            continue
        words.append({
            "word": ch,
            "start": round(float(pair[0]) / 1000.0, 3),
            "end": round(float(pair[1]) / 1000.0, 3),
        })
    return words


def detect_engine(requested):
    order = ["faster-whisper", "whisper", "funasr"] if requested == "auto" else [requested]
    module_map = {
        "faster-whisper": "faster_whisper",
        "whisper": "whisper",
        "funasr": "funasr",
    }
    for name in order:
        mod = module_map.get(name)
        if not mod:
            continue
        try:
            __import__(mod)
            return name
        except Exception:
            continue
    return None


def main():
    parser = argparse.ArgumentParser(description="Optional word-level ASR alignment")
    parser.add_argument("--audio", required=True, help="Input WAV audio path")
    parser.add_argument("--out", default="", help="Output JSON path")
    parser.add_argument("--engine", default="auto", choices=["auto", "faster-whisper", "whisper", "funasr"])
    parser.add_argument("--model", default="base")
    parser.add_argument("--language", default="zh")
    args = parser.parse_args()

    if not os.path.exists(args.audio):
        write_result(args.out, {
            "ok": False,
            "available": False,
            "engine": None,
            "reason": f"音频文件不存在：{args.audio}",
            "words": [],
        })
        return 0

    engine = detect_engine(args.engine)
    if not engine:
        write_result(args.out, {
            "ok": False,
            "available": False,
            "engine": None,
            "reason": "未安装 faster-whisper / whisper / funasr，已跳过词级对齐",
            "words": [],
        })
        return 0

    try:
        if engine == "faster-whisper":
            words = run_faster_whisper(args.audio, args.model, args.language)
        elif engine == "whisper":
            words = run_openai_whisper(args.audio, args.model, args.language)
        else:
            words = run_funasr(args.audio)
        write_result(args.out, {
            "ok": True,
            "available": True,
            "engine": engine,
            "reason": "",
            "words": words,
        })
    except Exception as exc:
        write_result(args.out, {
            "ok": False,
            "available": True,
            "engine": engine,
            "reason": str(exc),
            "words": [],
        })
    return 0


if __name__ == "__main__":
    sys.exit(main())
