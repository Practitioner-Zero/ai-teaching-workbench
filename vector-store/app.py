import ipaddress
import json
import os
import re
import threading
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI
from fastapi.responses import JSONResponse

DATA_DIR = Path(os.environ.get("VECTOR_STORE_DIR", str(Path(__file__).resolve().parent / ".data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)
STORE_FILE = DATA_DIR / "collections.json"

_lock = threading.Lock()
_collections: dict[str, dict[str, Any]] = {}


def _load_store() -> None:
    global _collections
    if STORE_FILE.exists():
        try:
            _collections = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        except Exception:
            _collections = {}


def _save_store() -> None:
    tmp = STORE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(_collections), encoding="utf-8")
    tmp.replace(STORE_FILE)


def _parse_filter(expr: str) -> tuple[str | None, set[str] | None]:
    ws_match = re.search(r'workspaceId\s*==\s*"([^"]+)"', expr or "")
    ids_match = re.search(r"id\s+in\s+(\[[^\]]*\])", expr or "")
    workspace_id = ws_match.group(1) if ws_match else None
    allowed_ids = None
    if ids_match:
        try:
            parsed = json.loads(ids_match.group(1))
            if isinstance(parsed, list):
                allowed_ids = {str(item) for item in parsed}
        except Exception:
            allowed_ids = set()
    return workspace_id, allowed_ids


ALLOW_DOCKER_NET = os.environ.get("VECTOR_ALLOW_DOCKER_NET", "0") == "1"


def _is_allowed_peer(host: str) -> bool:
    if host in ("127.0.0.1", "::1"):
        return True
    if not ALLOW_DOCKER_NET:
        return False
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


class LocalOnlyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            peer = scope.get("client")
            if not peer or not _is_allowed_peer(peer[0]):
                return await JSONResponse({"code": 403, "message": "LOCAL_ONLY"}, 403)(scope, receive, send)
        return await self.app(scope, receive, send)


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(LocalOnlyMiddleware)
_load_store()


@app.get("/health")
async def health():
    with _lock:
        counts = {name: len(col.get("entities", {})) for name, col in _collections.items()}
    return {"ready": True, "engine": "local-milvus-v2-compat", "collections": counts}


@app.post("/v2/vectordb/collections/has")
async def collections_has(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    with _lock:
        exists = name in _collections
    return {"code": 0, "data": {"has": exists}}


@app.post("/v2/vectordb/collections/create")
async def collections_create(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    dim = int(body.get("dimension", 0))
    if not name or dim <= 0:
        return {"code": 1, "message": "invalid collection"}
    with _lock:
        if name not in _collections:
            _collections[name] = {
                "dimension": dim,
                "metricType": str(body.get("metricType", "COSINE")),
                "entities": {},
            }
            _save_store()
    return {"code": 0, "data": {}}


@app.post("/v2/vectordb/collections/describe")
async def collections_describe(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    with _lock:
        col = _collections.get(name)
    if not col:
        return {"code": 100, "message": "collection not found"}
    return {
        "code": 0,
        "data": {
            "collectionName": name,
            "autoId": False,
            "enableDynamicField": True,
            "fields": [
                {"name": "id", "primaryKey": True, "type": "VarChar", "params": [{"key": "max_length", "value": "64"}]},
                {"name": "vector", "primaryKey": False, "type": "FloatVector", "params": [{"key": "dim", "value": str(col["dimension"])}]},
            ],
        },
    }


@app.post("/v2/vectordb/entities/query")
async def entities_query(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    ws_id, allowed_ids = _parse_filter(str(body.get("filter", "")))
    limit = int(body.get("limit", 200))
    with _lock:
        col = _collections.get(name)
        if not col:
            return {"code": 100, "message": "collection not found"}
        rows = []
        for entity_id, item in col["entities"].items():
            if ws_id is not None and item.get("workspaceId") != ws_id:
                continue
            if allowed_ids is not None and entity_id not in allowed_ids:
                continue
            rows.append({"id": entity_id, "workspaceId": item["workspaceId"]})
            if len(rows) >= limit:
                break
    return {"code": 0, "data": rows}


@app.post("/v2/vectordb/entities/upsert")
async def entities_upsert(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    rows = body.get("data", [])
    with _lock:
        col = _collections.get(name)
        if not col:
            return {"code": 100, "message": "collection not found"}
        dim = col["dimension"]
        for row in rows:
            vec = row.get("vector")
            if not isinstance(vec, list) or len(vec) != dim:
                return {"code": 1, "message": "vector dimension mismatch"}
            col["entities"][str(row["id"])] = {
                "workspaceId": str(row["workspaceId"]),
                "vector": [float(v) for v in vec],
            }
        _save_store()
    return {"code": 0, "data": {"upsertCount": len(rows)}}


@app.post("/v2/vectordb/entities/search")
async def entities_search(body: dict[str, Any]):
    name = str(body.get("collectionName", ""))
    vectors = body.get("data", [])
    limit = int(body.get("limit", 10))
    ws_id, allowed_ids = _parse_filter(str(body.get("filter", "")))
    if not vectors or not isinstance(vectors[0], list):
        return {"code": 1, "message": "missing query vector"}
    q = np.asarray(vectors[0], dtype=np.float32)
    q_norm = float(np.linalg.norm(q))
    if q_norm == 0.0:
        return {"code": 0, "data": []}
    q_unit = q / q_norm

    with _lock:
        col = _collections.get(name)
        if not col:
            return {"code": 100, "message": "collection not found"}
        scored: list[tuple[float, str, str]] = []
        for entity_id, item in col["entities"].items():
            if ws_id is not None and item.get("workspaceId") != ws_id:
                continue
            if allowed_ids is not None and entity_id not in allowed_ids:
                continue
            v = np.asarray(item["vector"], dtype=np.float32)
            v_norm = float(np.linalg.norm(v))
            if v_norm == 0.0:
                continue
            cos = float(np.dot(q_unit, v / v_norm))
            scored.append((cos, entity_id, item["workspaceId"]))

    scored.sort(key=lambda pair: (-pair[0], pair[1]))
    top = [{"id": eid, "workspaceId": wid, "distance": round(score, 6)} for score, eid, wid in scored[:limit]]
    return {"code": 0, "data": top}
