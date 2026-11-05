export async function observeTool<T>(traceId: string, workspaceId: string, toolName: string, operation: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await operation();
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
