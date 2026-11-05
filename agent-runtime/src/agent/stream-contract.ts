import { z } from 'zod';
import { clarificationErrors } from '../../../shared/clarification.js';

export const clarificationInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  fields: z.array(z.object({
    id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/),
    label: z.string().trim().min(1).max(80),
    group: z.string().trim().min(1).max(100).optional(),
    type: z.enum(['text', 'date', 'time', 'number', 'select', 'multiselect']),
    required: z.boolean(),
    source: z.enum(['students', 'subjects', 'lessonType', 'outcome', 'weekdays', 'suggestions']).optional(),
    allowOther: z.boolean().optional(),
    options: z.array(z.object({ value: z.string().trim().min(1).max(120).refine((value) => !value.startsWith('other:') && value !== '__other__'), label: z.string().trim().min(1).max(120) })).max(60).optional(),
  })).min(1).max(48),
}).superRefine((question, context) => {
  if (new Set(question.fields.map((field) => field.id)).size !== question.fields.length) context.addIssue({ code: 'custom', message: 'Duplicate field identity' });
  for (const field of question.fields) {
    if (field.type === 'select' || field.type === 'multiselect') {
      const catalogSource = field.source && field.source !== 'suggestions';
      if ((!field.options?.length && !catalogSource) || (field.options && new Set(field.options.map((item) => item.value)).size !== field.options.length)) context.addIssue({ code: 'custom', message: 'Invalid choices' });
    }
    if (field.allowOther && (field.source !== 'suggestions' || !['select', 'multiselect'].includes(field.type))) context.addIssue({ code: 'custom', message: 'Custom answers require suggestion choices' });
  }
});

export const clarificationSchema = clarificationInputSchema.safeExtend({ questionId: z.string().uuid() });

export const clarificationReplySchema = z.object({ questionId: z.string().uuid(), values: z.record(z.string(), z.string().max(500)) });

export function validateClarificationReply(question: AgentClarification, values: Record<string, string>): boolean {
  return Object.keys(clarificationErrors(question, values)).length === 0;
}

export type AgentClarification = z.infer<typeof clarificationSchema>;
export type InvocationControl = {
  routePersistence?: { checkpoint?: import('../domain/domain-policy.js').DomainRoute; save(route: import('../domain/domain-policy.js').DomainRoute): Promise<void> };
  preparationPersistence?: { checkpoint?: { clarification?: AgentClarification }; save(value: { clarification?: AgentClarification }): Promise<void> };
  budgetPersistence?: import('../models/model-runtime.js').BudgetPersistence;
  coordinatorPersistence?: import('../orchestration/teaching-coordinator.js').CoordinatorPersistence;
  graphPersistence?: import('../orchestration/teaching-graph.js').GraphPersistence;
  signal?: AbortSignal;
  onText?: (delta: string) => Promise<void>;
};

/** Only product-facing content crosses the UI stream boundary. */
export type UIStreamChunk =
  | { type: 'start'; messageId: string }
  | { type: 'text-start' | 'text-end'; id: string }
  | { type: 'text-delta'; id: string; delta: string }
  | { type: 'data-result'; data: unknown }
  | { type: 'data-failure'; data: { code: string; status: number; traceId: string } }
  | { type: 'finish'; finishReason: 'stop' }
  | { type: 'error'; errorText: string };

export function encodeSse(chunk: UIStreamChunk): string {
  return 'data: ' + JSON.stringify(chunk) + '\n\n';
}
