import { AsyncLocalStorage } from 'node:async_hooks';
import { businessFailureMessage } from '../domain/user-errors.js';

export type BackendRequest = <T>(path: string, init?: RequestInit) => Promise<T>;
export type WorkerIdentity = { dispatchId: string; grantToken: string };
export type WorkerRequestContext = {
  // Serialize grant rotation with in-flight requests; an old grant must never escape renewal.
  use<T>(action: (identity: WorkerIdentity) => Promise<T>): Promise<T>;
};
export function createBackendClient(backendBaseUrl: string, serviceToken?: string) {
  const requestCookie = new AsyncLocalStorage<string | undefined>();
  const requestSignal = new AsyncLocalStorage<AbortSignal>();
  const requestWorker = new AsyncLocalStorage<WorkerRequestContext>();
  const BACKEND_TIMEOUT_MS = 8_000;
async function backendRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const worker = requestWorker.getStore();
  if (worker) return worker.use(identity => sendRequest<T>(path, init, identity));
  return sendRequest<T>(path, init);
}
async function sendRequest<T>(path: string, init: RequestInit, worker?: WorkerIdentity): Promise<T> {
  const cookie = requestCookie.getStore();
  const headers = new Headers(init.headers);
  if (headers.has('X-Agent-Dispatch-Id') || headers.has('X-Agent-Dispatch-Grant')) throw new Error('Worker identity must come from trusted context');
  if (worker && (cookie || headers.has('Cookie'))) throw new Error('Mixed backend identities');
  if (worker) {
    if (!serviceToken) throw new Error('Worker service identity missing');
    headers.set('X-Agent-Service-Token', serviceToken);
    headers.set('X-Agent-Dispatch-Id', worker.dispatchId);
    headers.set('X-Agent-Dispatch-Grant', worker.grantToken);
  }
  headers.set("Accept", "application/json");
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (cookie) headers.set("Cookie", cookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${backendBaseUrl}${path}`, {
    ...init,
    signal: AbortSignal.any([AbortSignal.timeout(BACKEND_TIMEOUT_MS), ...(requestSignal.getStore() ? [requestSignal.getStore()!] : []), ...(init.signal ? [init.signal] : [])]),
    headers,
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    const error = new Error(businessFailureMessage(response.status, body?.code));
    error.name = "BusinessApiError";
    Object.assign(error, {
      status: response.status,
      code: body?.code ?? "BUSINESS_API_ERROR",
      traceId: body?.traceId,
    });
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}


return { request: backendRequest,
  withWorker: <T>(worker: WorkerRequestContext, action: () => T) => requestCookie.run(undefined, () => requestWorker.run(worker, action)),
  withCookie: <T>(cookie: string | undefined, action: () => T) => requestCookie.run(cookie, action),
  withSignal: <T>(signal: AbortSignal, action: () => T) => requestSignal.run(signal, action), signal: () => requestSignal.getStore() };
}
type BackendErrorBody = {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  traceId?: string;
};

async function readErrorBody(response: Response): Promise<BackendErrorBody | undefined> {
  try {
    const value = await response.json() as unknown;
    if (!value || typeof value !== "object") return undefined;
    return value as BackendErrorBody;
  } catch {
    return undefined;
  }
}
