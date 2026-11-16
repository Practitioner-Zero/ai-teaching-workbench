import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

export function startTracing(env: NodeJS.ProcessEnv) {
  if (!env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) return undefined;
  const endpoint = new URL(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)
    throw new Error('INVALID_OTEL_ENDPOINT');
  const sdk = new NodeSDK({
    serviceName: env.OTEL_SERVICE_NAME ?? 'teaching-agent',
    traceExporter: new OTLPTraceExporter({ url: endpoint.href, timeoutMillis: 3000 }),
    // No automatic HTTP/body capture: authentication and model content stay outside traces.
    instrumentations: [],
  });
  sdk.start();
  return sdk;
}
