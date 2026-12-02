"""Loopback-only, stateless lexical recall; tenant filtering belongs to the caller."""
import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .bm25 import compare


class LocalBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        peer = scope.get("client")
        allow_docker = os.environ.get("LLAMA_ALLOW_DOCKER_NET") == "1"
        allowed_peer = peer and (
            peer[0] in ("127.0.0.1", "::1")
            or (allow_docker and peer[0].startswith(("10.", "172.", "192.168.")))
        )
        if not allowed_peer:
            return await JSONResponse({"code": "LOCAL_ONLY"}, 403)(scope, receive, send)
        chunks, total = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            total += len(message.get("body", b""))
            if total > 4 * 1024 * 1024:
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


class Document(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    id: str = Field(min_length=1, max_length=128)
    tokens: list[str] = Field(max_length=2200)


class RetrievalRequest(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    documents: list[Document] = Field(max_length=200)
    queries: list[list[str]] = Field(min_length=1, max_length=1)
    candidateLimit: int = Field(ge=1, le=20)

    @model_validator(mode="after")
    def validate_tokens(self):
        ids = [doc.id for doc in self.documents]
        if len(set(ids)) != len(ids) or len(self.queries[0]) > 1000:
            raise ValueError("INVALID_INPUT")
        for tokens in [self.queries[0], *[doc.tokens for doc in self.documents]]:
            if any(not token.isalnum() or len(token) > 2120 for token in tokens):
                raise ValueError("INVALID_TOKEN")
        return self


def create_app(retrieve=compare, timeout_seconds=4):
    @asynccontextmanager
    async def lifespan(api):
        api.state.jobs = set()
        api.state.busy = False
        yield
        if api.state.jobs:
            await asyncio.gather(*api.state.jobs, return_exceptions=True)

    api = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    api.add_middleware(LocalBodyLimit)

    @api.exception_handler(RequestValidationError)
    async def invalid_request(_request, _error):
        return JSONResponse({"code": "INVALID_RETRIEVAL_REQUEST"}, 422)

    @api.get("/health")
    async def health():
        return {"ready": True, "engine": "llama-index-bm25", "busy": api.state.busy}

    @api.post("/retrieve")
    async def retrieve_rules(body: RetrievalRequest):
        if api.state.busy:
            raise HTTPException(503, detail="RETRIEVAL_BUSY")
        api.state.busy = True
        task = asyncio.create_task(asyncio.to_thread(retrieve, body.model_dump()))
        api.state.jobs.add(task)

        def done(job):
            api.state.jobs.discard(job)
            api.state.busy = False
            if not job.cancelled():
                job.exception()

        task.add_done_callback(done)
        try:
            rankings = await asyncio.wait_for(asyncio.shield(task), timeout_seconds)
        except asyncio.TimeoutError:
            raise HTTPException(504, detail="RETRIEVAL_TIMEOUT") from None
        except Exception:
            raise HTTPException(503, detail="RETRIEVAL_FAILED") from None
        allowed = {doc.id for doc in body.documents}
        if (not isinstance(rankings, list) or len(rankings) != 1
                or not isinstance(rankings[0], list)
                or any(not isinstance(value, str) for value in rankings[0])
                or len(rankings[0]) > body.candidateLimit
                or len(set(rankings[0])) != len(rankings[0])
                or any(value not in allowed for value in rankings[0])):
            raise HTTPException(503, detail="RETRIEVAL_INVALID_OUTPUT")
        return {"rankings": rankings}

    return api


app = create_app()
