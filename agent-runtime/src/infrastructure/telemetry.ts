import { trace, SpanStatusCode, type Attributes } from '@opentelemetry/api';

// Attributes are supplied explicitly at call sites. Never attach prompts, outputs or exceptions.
export async function traceOperation<T>(name: string, attributes: Attributes, operation: () => Promise<T>,
  succeeded?: (result: T) => boolean): Promise<T> {
  return trace.getTracer('teaching-agent', '1').startActiveSpan(name, { attributes }, async span => {
    try {
      const result = await operation();
      const success = succeeded ? succeeded(result) : true;
      span.setAttribute('operation.outcome', success ? 'SUCCESS' : 'FAILED');
      if (!success) span.setStatus({ code: SpanStatusCode.ERROR });
      return result;
    }
    catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.setAttribute('operation.outcome', 'FAILED');
      throw error;
    } finally { span.end(); }
  });
}

export async function observeTool<T>(traceId: string, workspaceId: string, toolName: string, operation: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await traceOperation('agent.tool', { 'tool.name': toolName, 'workspace.id': workspaceId, 'request.correlation_id': traceId }, operation);
    logEvent("agent_tool", { traceId, workspaceId, toolName, status: "SUCCESS", durationMs: Date.now() - startedAt });
    return result;
  } catch (error) {
    logEvent("agent_tool", { traceId, workspaceId, toolName, status: isTimeoutError(error) ? "TIMEOUT" : "FAILED", durationMs: Date.now() - startedAt });
    throw error;
  }
}

function isTimeoutError(error: unknown) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

export function logEvent(event: string, fields: Record<string, string | number>) {
  console.info(JSON.stringify({ event, ...fields }));
}
