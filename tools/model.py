"""Fetch model weights and tokenizer only, pinned to an immutable Hugging Face revision."""

from __future__ import annotations

import concurrent.futures
import hashlib
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

name = "mlx-community/Qwen3-4B-Instruct-2507-4bit"
revision = "50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b"
out = Path(os.getenv("MAP_MODEL_DIR", Path(__file__).resolve().parents[1] / "models" / "qwen3-4b"))
api = f"https://huggingface.co/api/models/{name}/revision/{revision}?blobs=true"
fields = [
    "model.safetensors",
    "model.safetensors.index.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "config.json",
    "generation_config.json",
    "special_tokens_map.json",
    "added_tokens.json",
    "vocab.json",
    "merges.txt",
    "chat_template.jinja",
]


def fetch(url, start=None):
    h = {"User-Agent": "OpinionMap-local/1.0", "Accept-Encoding": "identity"}
    if start:
        h["Range"] = "bytes=%d-" % start
    return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=80)


def verified(path, f):
    if not path.exists() or path.stat().st_size != f["size"]:
        return False
    if f.get("lfs", {}).get("sha256"):
        with path.open("rb") as fh:
            return hashlib.file_digest(fh, "sha256").hexdigest() == f["lfs"]["sha256"]
    return hashlib.sha1(b"blob %d\0" % f["size"] + path.read_bytes()).hexdigest() == f["blobId"]


def fileget(f):
    n = f["rfilename"]
    target = out / n
    part = out / (n + ".part")
    if verified(target, f):
        return
    if not verified(part, f):
        for attempt in range(9):
            try:
                size = part.stat().st_size if part.exists() else 0
                if size >= f["size"]:
                    size = 0
                url = f"https://huggingface.co/{name}/resolve/{revision}/{n}?download=true"
                with fetch(url, size) as r:
                    if r.status == 200:
                        size = 0
                    elif r.status != 206 or not r.headers.get("Content-Range", "").startswith(
                        f"bytes {size}-"
                    ):
                        raise ValueError("unexpected response")
                    with part.open("ab" if size else "wb") as fh:
                        start = time.time()
                        while True:
                            block = r.read(1024 * 1024)
                            if not block:
                                break
                            size += len(block)
                            if size > f["size"]:
                                raise ValueError("size mismatch")
                            fh.write(block)
                            if time.time() - start > 20:
                                print(n, "%.1f%%" % (size * 100 / f["size"]), flush=True)
                                start = time.time()
                if not verified(part, f):
                    raise ValueError("integrity mismatch")
                break
            except Exception as ex:
                print(n, type(ex).__name__, getattr(ex, "code", ""), attempt + 1, flush=True)
                if attempt == 8:
                    raise RuntimeError(n) from None
                time.sleep(min(2**attempt, 12))
    os.replace(part, target)
    print("verified", n, f["size"], flush=True)


def main():
    out.mkdir(exist_ok=True, parents=True)
    f = out / "manifest.json"
    if f.exists():
        manifest = json.loads(f.read_text())
    else:
        for i in range(6):
            try:
                with fetch(api) as r:
                    x = json.load(r)
                assert x["sha"] == revision
                manifest = {a["rfilename"]: a for a in x["siblings"] if a["rfilename"] in fields}
                assert all(manifest[n]["size"] for n in fields)
                f.write_text(json.dumps(manifest, indent=2))
                break
            except Exception as ex:
                print("manifest", type(ex).__name__, getattr(ex, "code", ""), i, flush=True)
                if i == 5:
                    raise
                time.sleep(2 + i)
    print(name, revision, "size", sum(d["size"] for d in manifest.values()), flush=True)
    if "--check" in sys.argv:
        for n in fields:
            print(n, verified(out / n, manifest[n]))
        return
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fileget, [manifest[n] for n in fields]))
    print("all files verified", flush=True)


if __name__ == "__main__":
    main()
