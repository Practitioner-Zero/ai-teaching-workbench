import asyncio
import threading
import unittest
from contextlib import asynccontextmanager

import httpx

from .app import create_app
from .bm25 import compare

BODY = {"documents": [{"id": "leave", "tokens": ["请假", "提前"]},
                      {"id": "pay", "tokens": ["课酬", "人数"]}],
        "queries": [["请假"]], "candidateLimit": 20}


@asynccontextmanager
async def client_for(retrieve=compare, timeout=2, peer="127.0.0.1"):
    api = create_app(retrieve, timeout)
    async with api.router.lifespan_context(api):
        transport = httpx.ASGITransport(app=api, client=(peer, 1234))
        async with httpx.AsyncClient(transport=transport, base_url="http://local") as client:
            yield api, client


class RetrievalTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_bm25_and_zero_score_filter(self):
        # Warm imports outside the service deadline; no external models or services.
        self.assertEqual(compare(BODY), [["leave"]])
        async with client_for() as (_, client):
            self.assertEqual((await client.get("/health")).json()["engine"], "llama-index-bm25")
            response = await client.post("/retrieve", json=BODY)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"rankings": [["leave"]]})
            for changes in ({"queries": [["未知"]]}, {"queries": [[]]}, {"documents": []},
                            {"documents": [{"id": "empty", "tokens": []}]}):
                response = await client.post("/retrieve", json={**BODY, **changes})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"rankings": [[]]})

    async def test_validation_is_strict_and_does_not_echo_input(self):
        async with client_for() as (_, client):
            for changes in ({"private": "PRIVATE_RULE"}, {"candidateLimit": "20"},
                            {"candidateLimit": True}, {"candidateLimit": 21},
                            {"documents": [BODY["documents"][0]] * 2},
                            {"queries": [["PRIVATE_RULE"]]}, {"queries": [[], []]},
                            {"queries": [["x"] * 1001]},
                            {"documents": [{"id": "x", "tokens": ["x"] * 2201}]}):
                response = await client.post("/retrieve", json={**BODY, **changes})
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("PRIVATE_RULE", response.text)

    async def test_local_only_and_actual_body_limit(self):
        async with client_for(peer="192.168.0.1") as (_, client):
            self.assertEqual((await client.get("/health")).status_code, 403)
        async with client_for() as (_, client):
            response = await client.post("/retrieve", content=b"x" * (4 * 1024 * 1024 + 1),
                                         headers={"content-length": "1"})
            self.assertEqual(response.status_code, 413)

    async def test_failure_and_invalid_output_recover_without_data_leak(self):
        for result in (None, [], [["unknown"]], [["leave", "leave"]], [[1]],
                       [["leave"], []], [["leave"] * 21]):
            async with client_for(lambda body: result) as (_, client):
                self.assertEqual((await client.post("/retrieve", json=BODY)).status_code, 503)
        attempts = 0

        def retrieve(body):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise RuntimeError("PRIVATE_RULE")
            return [["leave"]]

        async with client_for(retrieve) as (_, client):
            response = await client.post("/retrieve", json=BODY)
            self.assertEqual(response.status_code, 503)
            self.assertNotIn("PRIVATE_RULE", response.text)
            self.assertEqual((await client.post("/retrieve", json=BODY)).status_code, 200)

    async def test_timeout_and_cancel_retain_busy_until_cpu_job_finishes(self):
        for cancel in (False, True):
            release, started = threading.Event(), threading.Event()

            def retrieve(body):
                started.set()
                release.wait(5)
                return [["leave"]]

            async with client_for(retrieve, timeout=0.1 if not cancel else 2) as (api, client):
                request = asyncio.create_task(client.post("/retrieve", json=BODY))
                try:
                    self.assertTrue(await asyncio.to_thread(started.wait, 1))
                    if cancel:
                        request.cancel()
                        with self.assertRaises(asyncio.CancelledError):
                            await request
                    else:
                        self.assertEqual((await request).status_code, 504)
                    self.assertTrue(api.state.busy)
                    self.assertEqual((await client.post("/retrieve", json=BODY)).status_code, 503)
                finally:
                    release.set()
                await asyncio.gather(*list(api.state.jobs))
                await asyncio.sleep(0)
                self.assertFalse(api.state.busy)
                self.assertEqual((await client.post("/retrieve", json=BODY)).status_code, 200)


if __name__ == "__main__":
    unittest.main()
