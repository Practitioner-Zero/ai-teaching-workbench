import { ChatOpenAI } from '@langchain/openai';
import { domainRouteSchema, domainReviewSchema } from '../domain/domain-policy.js';
import { z } from 'zod';
import { handoffSchema } from '../orchestration/teaching-coordinator.js';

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
    handoff: model.withStructuredOutput(handoffSchema, { name: 'teaching_worker_handoff', method: 'functionCalling' }),
    route: model.withStructuredOutput(domainRouteSchema, { name: 'teaching_domain_route', method: 'functionCalling' }),
    review: model.withStructuredOutput(domainReviewSchema, { name: 'teaching_reply_review', method: 'functionCalling' }),
    scheduleIntent: model.withStructuredOutput(scheduleIntentSchema, { name: 'teaching_schedule_completeness', method: 'functionCalling' }),
  };
}
