import asyncio
import math
from contextlib import asynccontextmanager
from typing import Callable

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from model_config import MODEL_ID, MODEL_PATH, REVISION


class InputTooLong(Exception):
    pass


class RerankRequest(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    model: str
    query: str = Field(min_length=1, max_length=1000)
    documents: list[str] = Field(min_length=1, max_length=20)
    top_n: int = Field(ge=1, le=20)

    @model_validator(mode="after")
    def check_candidates(self):
        if not self.query.strip() or self.top_n != len(self.documents):
            raise ValueError("INVALID_CANDIDATES")
        if any(not doc.strip() or len(doc) > 6000 for doc in self.documents):
            raise ValueError("INVALID_DOCUMENT")
        return self


class CpuScorer:
    def __init__(self):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        torch.set_num_threads(4)
        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(
            MODEL_PATH, local_files_only=True, trust_remote_code=False)
        self.model = AutoModelForSequenceClassification.from_pretrained(
            MODEL_PATH, local_files_only=True, trust_remote_code=False,
            use_safetensors=True).eval()
        self("warmup", ["local reranker warmup"])

    def __call__(self, query: str, documents: list[str]) -> list[float]:
        # Reject excessive input explicitly; never silently truncate a teacher's rule.
        pairs = [[query, doc] for doc in documents]
        tokens = self.tokenizer(pairs, truncation=False, padding=False)
        if any(len(ids) > 1024 for ids in tokens["input_ids"]):
            raise InputTooLong()
        scores = []
        with self.torch.inference_mode():
            for offset in range(0, len(pairs), 4):
                batch = self.tokenizer(pairs[offset:offset + 4], padding=True,
                                       truncation=False, return_tensors="pt")
                scores.extend(self.model(**batch).logits.reshape(-1).float().tolist())
        return scores


class LocalOnlyBodyLimit:
    """Restrict peers and actual bytes, independent of Content-Length headers."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        peer = scope.get("client")
        if not peer or peer[0] not in ("127.0.0.1", "::1"):
            return await JSONResponse({"code": "LOCAL_ONLY"}, 403)(scope, receive, send)
        chunks, total = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            total += len(message.get("body", b""))
            if total > 512 * 1024:
                return await JSONResponse({"code": "BODY_TOO_LARGE"}, 413)(scope, receive, send)
            chunks.append(message.get("body", b""))
            if not message.get("more_body", False):
                break
        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": b"".join(chunks), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


def create_app(scorer_factory: Callable = CpuScorer, timeout_seconds: float = 18):
    @asynccontextmanager
    async def lifespan(api):
        api.state.scorer = await asyncio.to_thread(scorer_factory)
        api.state.jobs = set()
        api.state.busy = False
        yield
        # A CPU thread cannot be killed safely. Keep ownership until it has stopped.
        if api.state.jobs:
            await asyncio.gather(*api.state.jobs, return_exceptions=True)

    api = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    api.add_middleware(LocalOnlyBodyLimit)

    @api.exception_handler(RequestValidationError)
    async def invalid_request(_request, _error):
        # Pydantic's default errors include input values; don't echo private rule text.
        return JSONResponse({"code": "INVALID_RERANK_REQUEST"}, 422)

    @api.get("/health")
    async def health():
        return {"ready": True, "model": MODEL_ID, "revision": REVISION,
                "device": "cpu", "busy": api.state.busy}

    @api.post("/rerank")
    async def rerank(body: RerankRequest):
        if body.model != MODEL_ID:
            raise HTTPException(422, detail="MODEL_MISMATCH")
        if api.state.busy:
            raise HTTPException(503, detail="RERANK_BUSY")
        api.state.busy = True
        job = asyncio.create_task(asyncio.to_thread(api.state.scorer, body.query, body.documents))
        api.state.jobs.add(job)

        def finished(task):
            api.state.jobs.discard(task)
            api.state.busy = False
            if not task.cancelled():
                task.exception()  # Observe late errors after a timeout or disconnected request.

        job.add_done_callback(finished)
        try:
            scores = await asyncio.wait_for(asyncio.shield(job), timeout_seconds)
        except asyncio.TimeoutError:
            raise HTTPException(504, detail="RERANK_TIMEOUT") from None
        except InputTooLong:
            raise HTTPException(422, detail="RERANK_INPUT_TOO_LONG") from None
        except asyncio.CancelledError:
            raise
        except Exception:
            raise HTTPException(503, detail="RERANK_FAILED") from None
        if (not isinstance(scores, list) or len(scores) != len(body.documents)
                or any(isinstance(s, bool) or not isinstance(s, (int, float))
                       or not math.isfinite(s) for s in scores)):
            raise HTTPException(503, detail="RERANK_INVALID_OUTPUT")
        results = [{"index": i, "relevance_score": score} for i, score in enumerate(scores)]
        return {"results": sorted(results, key=lambda item: (-item["relevance_score"], item["index"]))}

    return api


app = create_app()
