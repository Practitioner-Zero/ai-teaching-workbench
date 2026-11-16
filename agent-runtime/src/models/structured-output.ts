import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';

// Keep provider usage out of domain objects and HTTP contracts.
const usageSources = new WeakMap<object, unknown>();
export function usageSource(value: unknown): unknown {
  return value && typeof value === 'object' ? usageSources.get(value) ?? value : value;
}

export function structuredModel<T extends z.ZodType>(model: ChatOpenAI, schema: T, name: string) {
  return model.withStructuredOutput(schema, { name, method: 'functionCalling', includeRaw: true }).pipe(result => {
    // includeRaw intentionally catches parser failures; restore fail-closed semantics.
    const parsed = schema.parse(result.parsed);
    if (parsed && typeof parsed === 'object') usageSources.set(parsed, result.raw);
    return parsed as z.infer<T>;
  });
}
