import asyncio
import threading
import unittest
from contextlib import asynccontextmanager

import httpx

from app import InputTooLong, create_app
from model_config import MODEL_ID

BODY = {"model": MODEL_ID, "query": "teacher rule", "documents": ["first", "second"], "top_n": 2}


@asynccontextmanager
async def client_for(scorer, timeout=1, peer="127.0.0.1"):
    api = create_app(lambda: scorer, timeout)
    async with api.router.lifespan_context(api):
        transport = httpx.ASGITransport(app=api, client=(peer, 1234))
        async with httpx.AsyncClient(transport=transport, base_url="http://local") as client:
            yield api, client


class RerankTests(unittest.IsolatedAsyncioTestCase):
    async def test_identity_sort_and_health(self):
        async with client_for(lambda query, docs: [-1.0, 3.0]) as (_, client):
            health = (await client.get("/health")).json()
            self.assertEqual(health["model"], MODEL_ID)
            self.assertFalse(health["busy"])
            response = await client.post("/rerank", json=BODY)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["results"], [
                {"index": 1, "relevance_score": 3.0}, {"index": 0, "relevance_score": -1.0}])

    async def test_validation_does_not_echo_input(self):
        async with client_for(lambda query, docs: [1.0, 0.0]) as (_, client):
            for changes in ({"top_n": 1}, {"top_n": "2"}, {"documents": [""]},
                            {"unknown": "PRIVATE_RULE"}, {"query": " "},
                            {"documents": ["PRIVATE_RULE" * 6001]}):
                response = await client.post("/rerank", json={**BODY, **changes})
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("PRIVATE_RULE", response.text)
            self.assertEqual((await client.post("/rerank", json={**BODY, "model": "other"})).status_code, 422)

    async def test_rejects_nonlocal_peer_and_oversized_body(self):
        async with client_for(lambda q, d: [], peer="192.168.0.1") as (_, client):
            self.assertEqual((await client.get("/health")).status_code, 403)
        async with client_for(lambda q, d: []) as (_, client):
            response = await client.post("/rerank", content=b"x" * (512 * 1024 + 1))
            self.assertEqual(response.status_code, 413)

    async def test_timeout_retains_busy_until_inference_really_finishes(self):
        release = threading.Event()

        def scorer(query, docs):
            release.wait(10)
            return [1.0, 0.0]

        async with client_for(scorer, timeout=0.5) as (api, client):
            try:
                self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 504)
                self.assertTrue(api.state.busy)
                self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 503)
            finally:
                release.set()
            await asyncio.gather(*list(api.state.jobs))
            await asyncio.sleep(0)
            self.assertFalse(api.state.busy)
            self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 200)

    async def test_cancel_does_not_release_running_cpu_job(self):
        release = threading.Event()
        started = threading.Event()

        def scorer(query, docs):
            started.set()
            release.wait(2)
            return [1.0, 0.0]

        async with client_for(scorer) as (api, client):
            request = asyncio.create_task(client.post("/rerank", json=BODY))
            try:
                self.assertTrue(await asyncio.to_thread(started.wait, 1))
                request.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await request
                self.assertTrue(api.state.busy)
                self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 503)
            finally:
                release.set()
            await asyncio.gather(*list(api.state.jobs))
            await asyncio.sleep(0)
            self.assertFalse(api.state.busy)

    async def test_failure_recovers_without_private_error_leak(self):
        attempts = 0

        def scorer(query, docs):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise RuntimeError("PRIVATE_RULE")
            return [1.0, 0.0]

        async with client_for(scorer) as (_, client):
            response = await client.post("/rerank", json=BODY)
            self.assertEqual(response.status_code, 503)
            self.assertNotIn("PRIVATE_RULE", response.text)
            self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 200)

    async def test_invalid_model_output_and_excessive_tokens(self):
        for scores in ([float("nan"), 1], [1], [None, 1], ["invalid", 1], [True, 1], None):
            async with client_for(lambda q, d: scores) as (_, client):
                self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 503)

        def too_long(query, docs):
            raise InputTooLong()

        async with client_for(too_long) as (_, client):
            self.assertEqual((await client.post("/rerank", json=BODY)).status_code, 422)


if __name__ == "__main__":
    unittest.main()
