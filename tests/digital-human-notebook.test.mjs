import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT, paths } from "../pipeline/config.mjs";

const NOTEBOOK_PATH = path.join(ROOT, "pipeline", "digital_human", "latentsync_kaggle_t4x2.ipynb");
const RUN_PY_PATH = path.join(ROOT, "pipeline", "digital_human", "run.py");

function runPython(code, extraArgs = []) {
  return execFileSync(paths.python, ["-c", code, ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  });
}

test("latentsync_kaggle_t4x2.ipynb has valid JSON and Python syntax in all code cells", () => {
  const nb = JSON.parse(fs.readFileSync(NOTEBOOK_PATH, "utf8"));
  assert.ok(Array.isArray(nb.cells) && nb.cells.length >= 10);
  const codeCells = nb.cells.filter((cell) => cell.cell_type === "code");
  assert.ok(codeCells.length >= 6);

  const checkScript = `
import json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
for idx, cell in enumerate(nb["cells"]):
    if cell.get("cell_type") == "code":
        src = "".join(cell.get("source") or [])
        compile(src, f"cell-{idx}", "exec")
print("OK")
`;
  const out = runPython(checkScript, [NOTEBOOK_PATH]).trim();
  assert.equal(out, "OK");
});

test("compute_smart_crop skips closeups, crops far fullbody shots accurately, and clamps edges", () => {
  const testScript = `
import json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
cell7 = "".join(nb["cells"][7]["source"] or []) if len(nb["cells"]) > 7 else ""
marker = "def _even(x):"
end_marker = "_p = subprocess.run"
src = "".join(
    "".join(c.get("source") or [])
    for c in nb["cells"]
    if c.get("cell_type") == "code" and "def compute_smart_crop" in "".join(c.get("source") or [])
)
assert "def compute_smart_crop" in src, "compute_smart_crop not found"
block = src[src.index(marker):src.index(end_marker)]
ns = {}
exec(block, ns)
compute_smart_crop = ns["compute_smart_crop"]

# 1) 720x1280 closeup portrait (face height >= 22%) -> returns None to preserve full framing
assert compute_smart_crop(720, 1280, [{"frame": 0, "bbox": [220, 260, 500, 620]}]) is None

# 2) 2160x3840 fullbody portrait (face height ~9%) -> crops even box containing face inside frame
box = compute_smart_crop(2160, 3840, [{"frame": 0, "bbox": [950, 420, 1210, 760]}])
assert box is not None
cw, ch, cx, cy = box
assert cw % 2 == 0 and ch % 2 == 0 and cx % 2 == 0 and cy % 2 == 0
assert 0 <= cx and cx + cw <= 2160
assert 0 <= cy and cy + ch <= 3840
assert cx <= 950 and 1210 <= cx + cw
assert cy <= 420 and 760 <= cy + ch
assert cw < 2160 and ch < 3840

# 3) Top-left edge face -> clamped within frame and preserves full face
edge_box = compute_smart_crop(1080, 1920, [{"frame": 0, "bbox": [10, 15, 190, 240]}])
assert edge_box is not None
ecw, ech, ecx, ecy = edge_box
assert 0 <= ecx and ecx + ecw <= 1080
assert 0 <= ecy and ecy + ech <= 1920
assert ecx <= 10 and 190 <= ecx + ecw
assert ecy <= 15 and 240 <= ecy + ech

# 4) Empty or missing-bbox samples -> returns None cleanly
assert compute_smart_crop(720, 1280, []) is None
assert compute_smart_crop(720, 1280, [{"frame": 0, "bbox": None}]) is None
print("CROP_OK")
`;
  const out = runPython(testScript, [NOTEBOOK_PATH]).trim();
  assert.match(out, /保留完整构图不裁切/);
  assert.ok(out.endsWith("CROP_OK"));
});

test("format_kaggle_log decodes Kaggle JSON logs into readable tail lines", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "od-dh-log-"));
  const logFile = path.join(tmpDir, "latentsync-dual.log");
  try {
    const entries = [
      { stream_name: "stdout", time: 1.0, data: "半身：裁 266x474+166+294 -> 718x1280\n" },
      { stream_name: "stderr", time: 2.0, data: "SystemExit: closeup 检测不到人脸\n" },
    ];
    fs.writeFileSync(logFile, JSON.stringify(entries), "utf8");
    const pyCode = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("dh_run", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
lines = mod.format_kaggle_log(sys.argv[2], 10)
print(json.dumps(lines, ensure_ascii=False))
`;
    const parsed = JSON.parse(runPython(pyCode, [RUN_PY_PATH, logFile]));
    assert.deepEqual(parsed, [
      "半身：裁 266x474+166+294 -> 718x1280",
      "SystemExit: closeup 检测不到人脸",
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
