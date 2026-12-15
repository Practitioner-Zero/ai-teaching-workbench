import { z } from 'zod';
import { clarificationErrors } from '../../../shared/clarification.js';

export const studentResolutionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CHOOSE_STUDENT'), name: z.string().trim().min(1).max(100) }).strict(),
  z.object({ type: z.literal('WAIT_FOR_STUDENT'), candidateId: z.string().uuid(), name: z.string().trim().min(1).max(100) }).strict(),
]);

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
    studentResolution: studentResolutionSchema.optional(),
    options: z.array(z.object({ value: z.string().trim().min(1).max(120).refine((value) => !value.startsWith('other:') && value !== '__other__'), label: z.string().trim().min(1).max(120), grade: z.string().trim().max(32).optional() })).max(60).optional(),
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

/** Server-owned links between one question field and its source question/task. */
export const clarificationBindingSchema = z.object({
  fieldId: z.string().max(40), questionId: z.string().uuid(), sourceFieldId: z.string().max(40),
}).strict();
export const questionTargetSchema = z.object({
  questionId: z.string().uuid(), taskId: z.string().max(40),
  // Only needed when one rendered form merges fields owned by several tasks.
  fieldIds: z.array(z.string().max(40)).max(48).optional(),
}).strict();
export const clarificationPreparationSchema = z.object({
  clarification: clarificationSchema.optional(),
  questionIds: z.array(z.string().uuid()).max(48).optional(),
  bindings: z.array(clarificationBindingSchema).max(48).optional(),
  questionTargets: z.array(questionTargetSchema).max(48).optional(),
  targetTaskIds: z.array(z.string().max(40)).max(20).optional(),
}).strict().superRefine((preparation, context) => {
  const ids = new Set(preparation.questionIds ?? []);
  if (preparation.clarification && ids.size && !ids.has(preparation.clarification.questionId)) context.addIssue({ code: 'custom', message: 'Prepared question identity missing' });
  if ((preparation.bindings ?? []).some(binding => !ids.has(binding.questionId))) context.addIssue({ code: 'custom', message: 'Binding without prepared question' });
  if ((preparation.questionTargets ?? []).some(target => !ids.has(target.questionId))) context.addIssue({ code: 'custom', message: 'Target without prepared question' });
  const targets = new Set((preparation.questionTargets ?? []).map(target => target.taskId));
  if ((preparation.targetTaskIds ?? []).some(taskId => !targets.has(taskId))) context.addIssue({ code: 'custom', message: 'Task target without question' });
});
export type ClarificationPreparation = z.infer<typeof clarificationPreparationSchema>;

export function validateClarificationReply(question: AgentClarification, values: Record<string, string>): boolean {
  return Object.keys(clarificationErrors(question, values)).length === 0;
}

export const customModelConfigSchema = z.object({
  baseUrl: z.string().trim().min(1).max(300).refine((value) => {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
      return true;
    } catch {
      return false;
    }
  }, 'Base URL 必须是有效的 http/https 地址'),
  model: z.string().trim().min(1).max(120),
  apiKey: z.string().trim().min(1).max(300),
}).strict();

export type CustomModelConfig = z.infer<typeof customModelConfigSchema>;

export type AgentClarification = z.infer<typeof clarificationSchema>;
export type InvocationControl = {
  routePersistence?: { checkpoint?: import('../domain/domain-policy.js').DomainRoute; save(route: import('../domain/domain-policy.js').DomainRoute): Promise<void> };
  preparationPersistence?: { checkpoint?: ClarificationPreparation; save(value: ClarificationPreparation): Promise<void> };
  budgetPersistence?: import('../models/model-runtime.js').BudgetPersistence;
  coordinatorPersistence?: import('../orchestration/teaching-coordinator.js').CoordinatorPersistence;
  graphPersistence?: import('../orchestration/teaching-graph.js').GraphPersistence;
  customModel?: CustomModelConfig;
  signal?: AbortSignal;
  onText?: (delta: string) => Promise<void>;
  onProgress?: (stage: string, label: string) => Promise<void> | void;
};

/** Only product-facing content crosses the UI stream boundary. */
export type UIStreamChunk =
  | { type: 'start'; messageId: string }
  | { type: 'text-start' | 'text-end'; id: string }
  | { type: 'text-delta'; id: string; delta: string }
  | { type: 'data-progress'; data: { stage: string; label: string } }
  | { type: 'data-result'; data: unknown }
  | { type: 'data-failure'; data: { code: string; status: number; traceId: string; details?: { fieldErrors: Record<string, string> } } }
  | { type: 'finish'; finishReason: 'stop' }
  | { type: 'error'; errorText: string };

export function encodeSse(chunk: UIStreamChunk): string {
  return 'data: ' + JSON.stringify(chunk) + '\n\n';
}
