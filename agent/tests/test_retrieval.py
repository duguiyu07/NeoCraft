import base64
import os
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from guide_agent import retrieval
from guide_agent.contracts import Context, Evidence
from guide_agent.model import mock_context


def test_missing_model_keeps_search_offline(tmp_path, monkeypatch):
    monkeypatch.setenv("GUIDE_MODEL_DIR", str(tmp_path))
    app = FastAPI()
    app.include_router(retrieval.router())
    response = TestClient(app).post("/internal/guide/embed", json={"model": retrieval.MODEL, "texts": ["茶"]})
    assert response.status_code == 503


def test_context_order():
    ctx = Context(purpose="compare", sources=[
        Evidence(title="甲", excerpt="龙泉青瓷有青色釉面。", place=""),
        Evidence(title="乙", excerpt="景德镇有悠久的制瓷历史。", place="")])
    text = mock_context(ctx)
    assert text.index("龙泉") < text.index("景德镇")


def test_invalid_delta_is_rejected_without_replacing_snapshot(monkeypatch):
    import numpy as np

    class FakeEncoder:
        def __init__(self, folder):
            self.np = np

        def encode(self, texts):
            return np.ones((len(texts), 512), dtype="<f4")

    monkeypatch.setattr(retrieval, "Encoder", FakeEncoder)
    app = FastAPI()
    app.include_router(retrieval.router())
    client = TestClient(app)
    vector = base64.b64encode(np.zeros(512, dtype="<f4").tobytes()).decode()
    delta = dict(model=retrieval.MODEL, previous="", generation="a", remove=[], vectors={"tea:1": [vector]})
    assert client.post("/internal/guide/index", json=delta).is_success
    nan = base64.b64encode(np.full(512, np.nan, dtype="<f4").tobytes()).decode()
    for rows in ([], ["!"], ["AA=="], [vector, "AAAAAA=="], [nan]):
        delta.update(previous="a", generation="b", remove=["tea:1"], vectors={"new:1": rows})
        assert client.post("/internal/guide/index", json=delta).status_code == 422
        query = dict(model=retrieval.MODEL, generation="a", text="茶")
        assert client.post("/internal/guide/search", json=query).json()[0]["key"] == "tea:1"


@pytest.mark.skipif(not (Path(os.getenv("GUIDE_MODEL_DIR","models")) / "model_quantized.onnx").exists(),
                    reason="fetch local BGE weights first")
def test_real_vectors_deltas_and_recovery():
    app = FastAPI()
    app.include_router(retrieval.router())
    client = TestClient(app)

    def post(path, **values):
        return client.post("/internal/guide/"+path, json={"model": retrieval.MODEL, **values})

    a,b = post("embed",texts=["绿茶制作技艺，西湖龙井的采摘炒制","京剧是舞台上的表演艺术"]).json()
    assert len(base64.b64decode(a)) == 2048
    assert post("index",previous="",generation="a",remove=[],vectors={"tea:1":[a],"opera:1":[b]}).is_success
    assert post("search",generation="a",text="怎么炒制茶叶").json()[0]["key"] == "tea:1"
    assert post("index",previous="a",generation="b",remove=["tea:1"],vectors={}).is_success
    assert post("search",generation="a",text="茶").status_code == 409
    assert len(post("search",generation="b",text="茶").json()) == 1
    assert not post("index",previous="a",generation="c",remove=[],vectors={}).json()["generation"]
