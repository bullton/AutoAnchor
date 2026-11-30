"""Batch image text-area scorer for network photo candidates.

Reads JSON from stdin: {"items": [{"id": "...", "path": "..."}]}
Writes JSON to stdout: {"engine": "rapidocr" | "heuristic", "results": [...]}
"""

import io
import json
import sys
from pathlib import Path


def _force_utf8_stdio() -> None:
    for stream_name in ("stdin", "stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def _compute_metrics(mask_bool, box_count: int, flat_bg_ratio: float = 0.0, use_flat_boost: bool = False) -> dict:
    h, w = mask_bool.shape
    text_area_ratio = round(float(mask_bool.mean()), 4)
    y0, y1 = int(h * 0.15), max(int(h * 0.15) + 1, int(h * 0.85))
    x0, x1 = int(w * 0.08), max(int(w * 0.08) + 1, int(w * 0.92))
    center_mask = mask_bool[y0:y1, x0:x1]
    center_text_ratio = round(float(center_mask.mean()), 4) if center_mask.size else text_area_ratio
    text_box_count = int(box_count)
    text_penalty = round(
        text_area_ratio
        + 0.6 * center_text_ratio
        + 0.015 * max(0, text_box_count - 2)
        + (0.04 if (use_flat_boost and flat_bg_ratio > 0.60 and text_box_count >= 4) else 0.0),
        4,
    )
    is_text_heavy = bool(
        text_area_ratio >= 0.10
        or center_text_ratio >= 0.08
        or (text_box_count >= 6 and text_area_ratio >= 0.045)
        or (use_flat_boost and flat_bg_ratio > 0.60 and text_box_count >= 5 and text_area_ratio >= 0.04)
    )
    return {
        "ok": True,
        "textAreaRatio": text_area_ratio,
        "centerTextRatio": center_text_ratio,
        "textBoxCount": text_box_count,
        "textPenalty": text_penalty,
        "isTextHeavy": is_text_heavy,
    }


def _score_rapidocr(ocr, img_path: Path) -> dict:
    import numpy as np
    from PIL import Image, ImageDraw

    with Image.open(img_path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        long_side = max(w, h)
        if long_side > 720:
            scale = 720.0 / float(long_side)
            nw = max(32, int(round(w * scale)))
            nh = max(32, int(round(h * scale)))
            rgb = rgb.resize((nw, nh), Image.Resampling.BILINEAR)
        else:
            nw, nh = w, h
        arr = np.asarray(rgb, dtype=np.uint8)

    out = ocr(arr)
    raw_boxes = out[0] if isinstance(out, tuple) else out
    boxes = []
    if raw_boxes:
        for entry in raw_boxes:
            # Handle either direct 4-point polygon or nested [box, ...] entries
            poly = entry[0] if (isinstance(entry, (list, tuple)) and len(entry) >= 2 and isinstance(entry[0], (list, tuple)) and isinstance(entry[0][0], (list, tuple))) else entry
            if isinstance(poly, (list, tuple)) and len(poly) >= 4:
                pts = []
                for pt in poly[:4]:
                    if isinstance(pt, (list, tuple)) and len(pt) >= 2:
                        pts.append((float(pt[0]), float(pt[1])))
                if len(pts) >= 3:
                    boxes.append(pts)

    mask_img = Image.new("L", (nw, nh), 0)
    if boxes:
        draw = ImageDraw.Draw(mask_img)
        for pts in boxes:
            draw.polygon(pts, fill=255)
    mask_bool = np.asarray(mask_img, dtype=np.uint8) > 0
    return _compute_metrics(mask_bool, len(boxes))


def _score_heuristic(img_path: Path) -> dict:
    import numpy as np
    from PIL import Image
    from scipy import ndimage

    with Image.open(img_path) as im:
        gray_im = im.convert("L")
        w, h = gray_im.size
        long_side = max(w, h)
        if long_side > 480:
            scale = 480.0 / float(long_side)
            nw = max(32, int(round(w * scale)))
            nh = max(32, int(round(h * scale)))
            gray_im = gray_im.resize((nw, nh), Image.Resampling.BILINEAR)
        else:
            nw, nh = w, h
        gray = np.asarray(gray_im, dtype=np.float32)

    dx = np.zeros_like(gray)
    dy = np.zeros_like(gray)
    dx[:, 1:] = np.abs(np.diff(gray, axis=1))
    dy[1:, :] = np.abs(np.diff(gray, axis=0))
    edges = (dx > 24.0) | (dy > 24.0)

    # Low-gradient flat background ratio (slides/posters/charts have large uniform regions)
    flat_ratio = float(((dx < 6.0) & (dy < 6.0)).mean())

    closed = ndimage.binary_closing(edges, structure=np.ones((3, 15), dtype=bool))
    opened = ndimage.binary_opening(closed, structure=np.ones((2, 6), dtype=bool))
    labeled, count = ndimage.label(opened)
    slices = ndimage.find_objects(labeled)

    mask = np.zeros((nh, nw), dtype=bool)
    box_count = 0
    for idx, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        ys, xs = sl
        bh = int(ys.stop - ys.start)
        bw = int(xs.stop - xs.start)
        if bh < 6 or bh > max(65, int(nh * 0.22)):
            continue
        if bw / max(float(bh), 1.0) < 1.4 or bw < 16:
            continue
        sub_mask = labeled[ys, xs] == idx
        edge_density = float(edges[ys, xs][sub_mask].mean()) if sub_mask.any() else 0.0
        if 0.10 <= edge_density <= 0.80:
            mask[ys, xs] |= sub_mask
            box_count += 1

    return _compute_metrics(mask, box_count, flat_bg_ratio=flat_ratio, use_flat_boost=True)


def main() -> int:
    _force_utf8_stdio()
    force_heuristic = "--force-heuristic" in sys.argv[1:]
    raw_in = sys.stdin.read().strip()
    if not raw_in:
        print(json.dumps({"engine": "heuristic", "results": []}))
        return 0
    payload = json.loads(raw_in)
    items = payload.get("items") or []

    ocr = None
    engine = "heuristic"
    if not force_heuristic:
        try:
            # Suppress noisy stdout/stderr during ONNX model init if any
            from rapidocr_onnxruntime import RapidOCR

            buf_out, buf_err = io.StringIO(), io.StringIO()
            old_out, old_err = sys.stdout, sys.stderr
            try:
                sys.stdout, sys.stderr = buf_out, buf_err
                ocr = RapidOCR(use_det=True, use_cls=False, use_rec=False)
            finally:
                sys.stdout, sys.stderr = old_out, old_err
            engine = "rapidocr"
        except Exception:
            ocr = None
            engine = "heuristic"

    results = []
    for entry in items:
        cid = str(entry.get("id") or "")
        cpath = Path(str(entry.get("path") or ""))
        try:
            if not cpath.is_file():
                results.append({"id": cid, "ok": False, "error": "missing-file"})
                continue
            if ocr is not None:
                metrics = _score_rapidocr(ocr, cpath)
            else:
                metrics = _score_heuristic(cpath)
            results.append({"id": cid, **metrics})
        except Exception as exc:
            results.append({"id": cid, "ok": False, "error": str(exc)[:180]})

    print(json.dumps({"engine": engine, "results": results}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
