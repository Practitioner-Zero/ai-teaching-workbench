"""Test-only ASGI bridge: real FastAPI/BM25, no listening socket or account data."""
import asyncio
import json
import sys

import httpx

from .app import create_app


async def probe(body):
    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app, client=("127.0.0.1", 1234))
        async with httpx.AsyncClient(transport=transport, base_url="http://local") as client:
            response = await client.post("/retrieve", json=body)
            return {"status": response.status_code, "body": response.json()}


if __name__ == "__main__":
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        print(json.dumps(asyncio.run(probe(json.loads(line))), ensure_ascii=True), flush=True)
