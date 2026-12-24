import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

function parseOtlpHeaders(raw: string | undefined): Record<string, string> {
  if (!raw?.trim()) return {};
  const headers: Record<string, string> = {};
  for (const part of raw.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && val) headers[key] = val;
  }
  return headers;
}

export function startTracing(env: NodeJS.ProcessEnv) {
  let rawEndpoint = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim();
  const headers = parseOtlpHeaders(env.OTEL_EXPORTER_OTLP_HEADERS);

  // Zero-boilerplate Langfuse OTLP integration: just set LANGFUSE_PUBLIC_KEY + LANGFUSE_SECRET_KEY.
  const lfPublic = env.LANGFUSE_PUBLIC_KEY?.trim();
  const lfSecret = env.LANGFUSE_SECRET_KEY?.trim();
  if (!rawEndpoint && lfPublic && lfSecret) {
    const lfBase = (env.LANGFUSE_BASE_URL?.trim() || 'https://cloud.langfuse.com').replace(/\/+$/, '');
    rawEndpoint = `${lfBase}/api/public/otel/v1/traces`;
    headers.Authorization = `Basic ${Buffer.from(`${lfPublic}:${lfSecret}`).toString('base64')}`;
  }

  if (!rawEndpoint) return undefined;
  const endpoint = new URL(rawEndpoint);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)
    throw new Error('INVALID_OTEL_ENDPOINT');
  const sdk = new NodeSDK({
    serviceName: env.OTEL_SERVICE_NAME ?? 'teaching-agent',
    traceExporter: new OTLPTraceExporter({
      url: endpoint.href,
      headers: Object.keys(headers).length ? headers : undefined,
      timeoutMillis: 5000,
    }),
    // No automatic HTTP/body capture: authentication and model content stay outside traces.
    instrumentations: [],
  });
  sdk.start();
  return sdk;
}
