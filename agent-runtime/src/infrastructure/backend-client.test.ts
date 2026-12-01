import assert from 'node:assert/strict';
import test from 'node:test';
import { createBackendClient } from './backend-client.js';

test('trusted worker grants survive cookie-free nesting and reject caller-supplied identities', async () => {
  const original = globalThis.fetch;
  const seen: Headers[] = [];
  globalThis.fetch = async (_url, init) => { seen.push(new Headers(init?.headers)); return Response.json({ ok: true }); };
  try {
    const client = createBackendClient('http://backend.invalid', 'fixture-service-identity');
    const context = { use: async <T>(action: (identity: { dispatchId: string; grantToken: string }) => Promise<T>) => action({ dispatchId: 'dispatch', grantToken: 'short-lived' }) };
    await client.withCookie('session=browser', () => client.withWorker(context, async () => {
      await client.withCookie(undefined, () => client.request('/worker'));
      await assert.rejects(client.withCookie('session=other', () => client.request('/mixed')), /Mixed backend identities/);
    }));
    assert.equal(seen[0].get('Cookie'), null);
    assert.equal(seen[0].get('X-Agent-Service-Token'), 'fixture-service-identity');
    assert.equal(seen[0].get('X-Agent-Dispatch-Id'), 'dispatch');
    assert.equal(seen[0].get('X-Agent-Dispatch-Grant'), 'short-lived');
    await assert.rejects(client.request('/spoof', { headers: { 'X-Agent-Dispatch-Grant': 'spoof' } }), /trusted context/);
    await client.request('/outside');
    assert.equal(seen[1].get('X-Agent-Dispatch-Grant'), null);
  } finally { globalThis.fetch = original; }
});

test('backend identity and cancellation remain scoped to each client and asynchronous request', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ path: string; cookie: string | null; signal: AbortSignal }> = [];
  globalThis.fetch = async (url, init) => {
    const signal = init!.signal as AbortSignal;
    signal.throwIfAborted();
    calls.push({ path: String(url), cookie: new Headers(init!.headers).get('Cookie'), signal });
    return Response.json({ ok: true });
  };
  try {
    const first = createBackendClient('http://backend.invalid');
    const second = createBackendClient('http://other.invalid');
    const controller = new AbortController();
    await first.withCookie('session=first', () => first.withSignal(controller.signal, async () => {
      await Promise.resolve();
      await Promise.all([
        first.request('/first'),
        second.request('/isolated'),
        first.withCookie('session=nested', async () => { await Promise.resolve(); return first.request('/nested'); }),
      ]);
      await first.request('/restored');
    }));
    await first.request('/outside');
    const lookup = (path: string) => calls.find(call => call.path.endsWith(path))!;
    assert.equal(lookup('/first').cookie, 'session=first');
    assert.equal(lookup('/nested').cookie, 'session=nested');
    assert.equal(lookup('/restored').cookie, 'session=first');
    assert.equal(lookup('/isolated').cookie, null);
    assert.equal(lookup('/outside').cookie, null);
    controller.abort();
    for (const path of ['/first', '/nested', '/restored']) assert.equal(lookup(path).signal.aborted, true);
    for (const path of ['/isolated', '/outside']) assert.equal(lookup(path).signal.aborted, false);
    assert.equal(first.signal(), undefined);
    await assert.rejects(first.withSignal(controller.signal, () => first.request('/cancelled')), { name: 'AbortError' });
    assert.equal(calls.length, 5);
  } finally { globalThis.fetch = originalFetch; }
});
