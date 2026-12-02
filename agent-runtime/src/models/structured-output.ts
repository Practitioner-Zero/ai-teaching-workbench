import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';

// Keep provider usage out of domain objects and HTTP contracts.
const usageSources = new WeakMap<object, unknown>();
export function usageSource(value: unknown): unknown {
  return value && typeof value === 'object' ? usageSources.get(value) ?? value : value;
}

export function structuredModel<T extends z.ZodType, R = z.infer<T>>(
  model: ChatOpenAI,
  schema: T,
  name: string,
  transform?: (value: z.infer<T>) => R,
) {
  return model.withStructuredOutput(schema, { name, method: 'functionCalling', includeRaw: true }).pipe(result => {
    // includeRaw intentionally catches parser failures; restore fail-closed semantics.
    const parsed = schema.parse(result.parsed);
    const output = transform ? transform(parsed) : (parsed as unknown as R);
    if (output && typeof output === 'object') usageSources.set(output, result.raw);
    return output;
  });
}
