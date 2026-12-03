"""AutoDL Elastic Deployment HTTP Worker implementing dh.worker.v1 for HeyGem (or custom engine)."""

import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

SHA256_RE = re.compile(r"^[a-f0-9]{64}$")


class WorkerState:
    def __init__(self, cache_dir: Path, baked_dir: Path, heygem_cmd: str):
        self.cache_dir = cache_dir
        self.baked_dir = baked_dir
        self.assets_dir = cache_dir / "assets"
        self.jobs_dir = cache_dir / "jobs"
        self.assets_dir.mkdir(parents=True, exist_ok=True)
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.heygem_cmd = heygem_cmd
        self.jobs = {}
        self.lock = threading.Lock()

    def find_asset(self, sha: str):
        if not SHA256_RE.match(sha):
            return None, ""
        for p in sorted(self.baked_dir.glob(f"{sha}*")) if self.baked_dir.is_dir() else []:
            if p.is_file():
                return p, "baked"
        for p in sorted(self.assets_dir.glob(f"{sha}*")):
            if p.is_file():
                return p, "cache"
        return None, ""

    def save_asset(self, sha: str, content: bytes, ext: str = ".bin") -> Path:
        target = self.assets_dir / f"{sha}{ext}"
        tmp = self.assets_dir / f".{sha}.{os.getpid()}.tmp"
        tmp.write_bytes(content)
        os.replace(tmp, target)
        return target

    def run_job(self, job_id: str, payload: dict):
        with self.lock:
            self.jobs[job_id]["status"] = "running"
            self.jobs[job_id]["progress"] = 0.1
        try:
            ref_sha = str(payload.get("referenceSha256") or "")
            audio_sha = str(payload.get("audioSha256") or "")
            ref_path, _ = self.find_asset(ref_sha)
            if ref_path is None and payload.get("referenceUrl"):
                with urlopen(str(payload["referenceUrl"]), timeout=120) as resp:
                    data = resp.read()
                ref_path = self.save_asset(ref_sha or hashlib.sha256(data).hexdigest(), data, ".mp4")
            audio_path, _ = self.find_asset(audio_sha)
            if ref_path is None or audio_path is None:
                raise RuntimeError("Missing reference or audio asset in worker cache")

            out_dir = self.jobs_dir / job_id
            out_dir.mkdir(parents=True, exist_ok=True)
            out_mp4 = out_dir / "result.mp4"

            if self.heygem_cmd:
                cmd_str = self.heygem_cmd.format(
                    video=str(ref_path),
                    audio=str(audio_path),
                    output=str(out_mp4),
                    variant=str(payload.get("variant") or "closeup"),
                    max_side=int(payload.get("maxSide") or 1440),
                )
                proc = subprocess.run(shlex.split(cmd_str), capture_output=True, text=True, check=False)
                if proc.returncode != 0:
                    raise RuntimeError(proc.stderr[-1200:] or f"HeyGem failed with exit code {proc.returncode}")
            else:
                shutil.copy2(ref_path, out_mp4)

            if not out_mp4.is_file():
                raise RuntimeError("Inference completed without producing result.mp4")
            with self.lock:
                self.jobs[job_id]["status"] = "done"
                self.jobs[job_id]["progress"] = 1.0
                self.jobs[job_id]["resultPath"] = str(out_mp4)
        except Exception as exc:
            with self.lock:
                self.jobs[job_id]["status"] = "error"
                self.jobs[job_id]["error"] = str(exc)


def make_handler(state: WorkerState):
    class Handler(BaseHTTPRequestHandler):
        def _send_json(self, code: int, obj: dict):
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == "/health":
                return self._send_json(200, {"ok": True, "protocol": "dh.worker.v1", "engine": "heygem"})
            if self.path.startswith("/v1/jobs/"):
                tail = self.path[len("/v1/jobs/"):]
                if tail.endswith("/result"):
                    jid = tail[:-len("/result")]
                    job = state.jobs.get(jid)
                    if not job or not job.get("resultPath") or not Path(job["resultPath"]).is_file():
                        return self._send_json(404, {"error": "Result not found"})
                    data = Path(job["resultPath"]).read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "video/mp4")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                job = state.jobs.get(tail)
                if not job:
                    return self._send_json(404, {"error": "Job not found"})
                return self._send_json(200, job)
            return self._send_json(404, {"error": "Not found"})

        def do_HEAD(self):
            if self.path.startswith("/v1/assets/"):
                sha = self.path[len("/v1/assets/"):]
                found, src = state.find_asset(sha)
                if found is None:
                    self.send_response(404)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("X-Asset-Source", src)
                self.send_header("Content-Length", str(found.stat().st_size))
                self.end_headers()
                return
            self.send_response(404)
            self.end_headers()

        def do_PUT(self):
            if self.path.startswith("/v1/assets/"):
                sha = self.path[len("/v1/assets/"):]
                if not SHA256_RE.match(sha):
                    return self._send_json(400, {"error": "Invalid sha256"})
                length = int(self.headers.get("Content-Length") or 0)
                data = self.rfile.read(length)
                ctype = (self.headers.get("Content-Type") or "").lower()
                ext = ".wav" if "audio" in ctype else ".mp4"
                saved = state.save_asset(sha, data, ext)
                return self._send_json(200, {"ok": True, "sha256": sha, "bytes": saved.stat().st_size})
            return self._send_json(404, {"error": "Not found"})

        def do_POST(self):
            if self.path == "/v1/jobs":
                length = int(self.headers.get("Content-Length") or 0)
                payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                job_id = uuid.uuid4().hex[:12]
                with state.lock:
                    state.jobs[job_id] = {"jobId": job_id, "status": "queued", "progress": 0.0}
                t = threading.Thread(target=state.run_job, args=(job_id, payload), daemon=True)
                t.start()
                return self._send_json(202, {"jobId": job_id})
            return self._send_json(404, {"error": "Not found"})

        def log_message(self, fmt, *args):
            return

    return Handler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8383)
    ap.add_argument("--cache-dir", default="/tmp/dh-worker-cache")
    ap.add_argument("--baked-assets-dir", default="/app/assets/avatars")
    ap.add_argument("--heygem-cmd", default="")
    args = ap.parse_args()

    state = WorkerState(Path(args.cache_dir), Path(args.baked_assets_dir), args.heygem_cmd)
    server = ThreadingHTTPServer((args.host, args.port), make_handler(state))
    print(f"[dh.worker.v1] listening on http://{args.host}:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
