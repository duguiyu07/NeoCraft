"""Local BGE inference. Java owns durable vectors and checks visibility on every hit."""
import base64
import hashlib
import os
import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

MODEL = "bge-small-zh-v1.5-q8-2"
FILES = {
    "model_quantized.onnx": "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
    "tokenizer.json": "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
}


class Encoder:
    def __init__(self, folder: Path):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        for name, digest in FILES.items():
            if hashlib.sha256((folder / name).read_bytes()).hexdigest() != digest:
                raise ValueError("Unexpected embedding model")
        self.np = np
        self.tokens = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokens.enable_truncation(max_length=512)
        self.tokens.enable_padding()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.model = ort.InferenceSession(str(folder / "model_quantized.onnx"), options,
                                          providers=["CPUExecutionProvider"])

    def encode(self, texts):
        np = self.np
        batches = []
        for i in range(0, len(texts), 8):
            tokens = self.tokens.encode_batch(texts[i:i + 8])
            ids = np.array([t.ids for t in tokens], dtype=np.int64)
            mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
            hidden = self.model.run(None, dict(input_ids=ids, attention_mask=mask,
                                               token_type_ids=np.zeros_like(ids)))[0][:, 0]
            batches.append(hidden / np.maximum(np.linalg.norm(hidden, axis=1, keepdims=True), 1e-9))
        return np.concatenate(batches).astype("<f4")


class Batch(BaseModel):
    model: str
    texts: list[str] = Field(min_length=1, max_length=64)


class Delta(BaseModel):
    model: str
    previous: str
    generation: str
    remove: list[str]
    vectors: dict[str, list[str]]


class Query(BaseModel):
    model: str
    generation: str
    text: str = Field(min_length=1, max_length=1000)


def decode_matrix(np, rows):
    try:
        matrix = np.stack([np.frombuffer(base64.b64decode(v, validate=True), "<f4") for v in rows])
    except ValueError as error:
        raise HTTPException(422, "Malformed embedding rows") from error
    if matrix.shape[1] != 512 or not np.isfinite(matrix).all():
        raise HTTPException(422, "Invalid embedding values")
    return matrix


def router():
    api = APIRouter(prefix="/internal/guide")
    lock = threading.Lock()
    encoder = None
    generation = ""
    index = {}

    def require(model):
        nonlocal encoder
        if model != MODEL:
            raise HTTPException(409, "Model version mismatch")
        if encoder is None:
            try:
                encoder = Encoder(Path(os.getenv("GUIDE_MODEL_DIR", "models")))
            except (ImportError, OSError, ValueError) as e:
                raise HTTPException(503, "Embeddings unavailable") from e
        return encoder

    @api.post("/embed")
    def embed(batch: Batch):
        if any(len(t) > 1024 for t in batch.texts):
            raise HTTPException(422)
        with lock:
            rows = require(batch.model).encode(batch.texts)
        return [base64.b64encode(row.tobytes()).decode("ascii") for row in rows]

    @api.post("/index")
    def sync(delta: Delta):
        nonlocal generation, index
        with lock:
            if delta.previous and delta.previous != generation:
                return {"generation": ""}
            np = require(delta.model).np
            replacement = dict(index) if delta.previous else {}
            for key in delta.remove:
                replacement.pop(key, None)
            for key, rows in delta.vectors.items():
                replacement[key] = decode_matrix(np, rows)
            index, generation = replacement, delta.generation
            return {"generation": generation}

    @api.post("/search")
    def search(query: Query):
        with lock:
            if not generation or query.generation != generation:
                raise HTTPException(409, "Stale index")
            vector = require(query.model).encode(["为这个句子生成表示以用于检索相关文章：" + query.text])[0]
            snapshot = index
        hits = []
        for key, matrix in snapshot.items():
            scores = matrix @ vector
            pos = int(scores.argmax())
            hits.append(dict(key=key, position=pos, score=float(scores[pos])))
        return sorted(hits, key=lambda h: -h["score"])[:40]

    return api
