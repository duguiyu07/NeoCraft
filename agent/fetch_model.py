"""Run explicitly at install time. The running Agent never downloads model weights."""
import hashlib
import os
import urllib.request
from pathlib import Path

from guide_agent.retrieval import FILES

root = os.getenv("GUIDE_MODEL_URL", "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master")
folder = Path(os.getenv("GUIDE_MODEL_DIR", "models"))
folder.mkdir(parents=True, exist_ok=True)
for name, digest in FILES.items():
    target = folder / name
    if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
        continue
    with urllib.request.urlopen(root + ("/onnx/" if name.endswith(".onnx") else "/") + name, timeout=120) as r:
        content = r.read(30_000_000)
    if hashlib.sha256(content).hexdigest() != digest:
        raise SystemExit("Model verification failed: " + name)
    tmp = target.with_suffix(".part")
    tmp.write_bytes(content)
    tmp.replace(target)
