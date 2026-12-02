import { ChatOpenAI } from '@langchain/openai';
import { domainRouteRawSchema, domainReviewSchema, normalizeDomainRoute } from '../domain/domain-policy.js';
import { z } from 'zod';
import { handoffSchema } from '../orchestration/teaching-coordinator.js';
import { structuredModel } from './structured-output.js';

// DeepSeek requires non-thinking mode for forced function selection.
export const DOMAIN_MODEL_KWARGS = { thinking: { type: 'disabled' } } as const;

const scheduleMissingFieldEnum = z.enum([
  'subject', 'students', 'lessonType', 'date', 'effectiveFrom', 'effectiveUntil', 'weekdays', 'time', 'duration',
]);

export const scheduleIntentRawSchema = z.object({
  isScheduleRequest: z.boolean(),
  items: z.array(z.object({
    label: z.string(),
    missing: z.array(scheduleMissingFieldEnum).default([]),
  })).default([]),
});

export const scheduleIntentSchema = z.object({
  isScheduleRequest: z.boolean(),
  items: z.array(z.object({
    label: z.string().trim().min(1).max(120),
    missing: z.array(scheduleMissingFieldEnum).max(9),
  })).max(8),
}).superRefine((value, context) => {
  if (!value.isScheduleRequest && value.items.length) context.addIssue({ code: 'custom', message: 'Non-schedule request cannot contain schedule items' });
  if (value.isScheduleRequest && !value.items.length) context.addIssue({ code: 'custom', message: 'Schedule request must contain an item' });
});

export function normalizeScheduleIntent(raw: z.infer<typeof scheduleIntentRawSchema>): z.infer<typeof scheduleIntentSchema> {
  if (!raw.isScheduleRequest) {
    return scheduleIntentSchema.parse({ isScheduleRequest: false, items: [] });
  }
  const items = raw.items
    .map(item => ({
      label: item.label.trim().slice(0, 120),
      missing: [...new Set(item.missing)].slice(0, 9),
    }))
    .filter(item => item.label.length > 0)
    .slice(0, 8);
  if (!items.length) {
    return scheduleIntentSchema.parse({ isScheduleRequest: false, items: [] });
  }
  return scheduleIntentSchema.parse({ isScheduleRequest: true, items });
}

// Use forced tool calls: the configured provider does not support json_schema.
// LangChain still parses and validates each result against the original schema.
export function createDomainGuard(model: ChatOpenAI) {
  return {
    handoff: structuredModel(model, handoffSchema, 'teaching_worker_handoff'),
    route: structuredModel(model, domainRouteRawSchema, 'teaching_domain_route', normalizeDomainRoute),
    review: structuredModel(model, domainReviewSchema, 'teaching_reply_review'),
    scheduleIntent: structuredModel(model, scheduleIntentRawSchema, 'teaching_schedule_completeness', normalizeScheduleIntent),
  };
}
