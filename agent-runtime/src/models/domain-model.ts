import { ChatOpenAI } from '@langchain/openai';
import { domainRouteSchema, domainReviewSchema } from '../domain/domain-policy.js';
import { z } from 'zod';
import { handoffSchema } from '../orchestration/teaching-coordinator.js';
import { structuredModel } from './structured-output.js';

// DeepSeek requires non-thinking mode for forced function selection.
export const DOMAIN_MODEL_KWARGS = { thinking: { type: 'disabled' } } as const;

export const scheduleIntentSchema = z.object({
  isScheduleRequest: z.boolean(),
  items: z.array(z.object({
    label: z.string().trim().min(1).max(120),
    missing: z.array(z.enum(['subject', 'students', 'lessonType', 'date', 'time', 'duration'])).max(6),
  })).max(8),
}).superRefine((value, context) => {
  if (!value.isScheduleRequest && value.items.length) context.addIssue({ code: 'custom', message: 'Non-schedule request cannot contain schedule items' });
  if (value.isScheduleRequest && !value.items.length) context.addIssue({ code: 'custom', message: 'Schedule request must contain an item' });
});

// Use forced tool calls: the configured provider does not support json_schema.
// LangChain still parses and validates each result against the original schema.
export function createDomainGuard(model: ChatOpenAI) {
  return {
    handoff: structuredModel(model, handoffSchema, 'teaching_worker_handoff'),
    route: structuredModel(model, domainRouteSchema, 'teaching_domain_route'),
    review: structuredModel(model, domainReviewSchema, 'teaching_reply_review'),
    scheduleIntent: structuredModel(model, scheduleIntentSchema, 'teaching_schedule_completeness'),
  };
}
