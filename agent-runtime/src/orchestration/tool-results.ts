import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AgentCandidate } from '../agent/agent.contracts.js';
import { clarificationSchema } from '../agent/stream-contract.js';

const subject = z.object({ id: z.string().uuid(), name: z.string() });
const student = z.object({ id: z.string().uuid(), displayName: z.string() });
const lesson = z.object({ subject, lessonType: z.enum(['ONE_TO_ONE', 'GROUP']), participants: z.array(student), plannedStartAt: z.string(), plannedDurationMinutes: z.number() });
const common = { id: z.string().uuid(), status: z.literal('READY_FOR_CONFIRMATION'), expiresAt: z.string().datetime({ offset: true }) };
const schemas = {
  LESSON_CANDIDATE: z.object({ ...common, preview: lesson }),
  CONFIRMATION_CANDIDATE: z.object({ ...common, preview: z.object({ lesson: lesson.extend({ id: z.string().uuid() }), outcomeCode: z.string(), actualDurationMinutes: z.number(), actualAttendeeStudentIds: z.array(z.string().uuid()), teacherConfirmedHeadcount: z.number(), countedMinutes: z.number(), obligationMinutes: z.number(), performanceMinutes: z.number(), performancePay: z.object({ amountFen: z.number().nullable().optional(), calculationStatus: z.string() }) }) }),
  RECURRING_SCHEDULE_CANDIDATE: z.object({ ...common, preview: z.object({ subject, lessonType: z.enum(['ONE_TO_ONE', 'GROUP']), participants: z.array(student), schedule: z.object({ effectiveFrom: z.string(), effectiveUntil: z.string(), weekdays: z.array(z.number()), occurrenceCount: z.number(), occurrences: z.array(z.object({ plannedStartAt: z.string(), plannedDurationMinutes: z.number() })), conflicts: z.array(z.object({ plannedStartAt: z.string(), conflictingLessonId: z.string(), conflictingLessonStartAt: z.string() })) }) }) }),
  CATALOG_MUTATION_CANDIDATE: z.object({ ...common, preview: z.object({ type: z.enum(['CREATE_STUDENT', 'UPDATE_STUDENT', 'CREATE_SUBJECT', 'UPDATE_SUBJECT']), entityLabel: z.string(), beforeDisplay: z.string().nullable().optional(), afterDisplay: z.string(), beforeStatus: z.string().nullable().optional(), afterStatus: z.string() }) }),
  KNOWLEDGE_RULE_CANDIDATE: z.object({ ...common, preview: z.object({ title: z.string(), content: z.string() }) }),
  LESSON_MUTATION_CANDIDATE: z.object({ ...common, preview: z.object({ type: z.enum(['UPDATE', 'CANCEL']), before: lesson.extend({ id: z.string().uuid(), status: z.string(), version: z.number() }), after: lesson.nullish().transform(value => value ?? undefined), reason: z.string().nullish().transform(value => value ?? undefined) }) }),
};
const kinds = { LESSON_CANDIDATE: 'LESSON', CONFIRMATION_CANDIDATE: 'CONFIRMATION', RECURRING_SCHEDULE_CANDIDATE: 'RECURRING', CATALOG_MUTATION_CANDIDATE: 'CATALOG', KNOWLEDGE_RULE_CANDIDATE: 'KNOWLEDGE_RULE', LESSON_MUTATION_CANDIDATE: 'LESSON_MUTATION' } as const;
// Reuse the same executable contracts at the persistence replay boundary.
export const agentCandidateSchema = z.discriminatedUnion('kind', [
  schemas.LESSON_CANDIDATE.extend({ kind: z.literal('LESSON') }),
  schemas.CONFIRMATION_CANDIDATE.extend({ kind: z.literal('CONFIRMATION') }),
  schemas.RECURRING_SCHEDULE_CANDIDATE.extend({ kind: z.literal('RECURRING') }),
  schemas.CATALOG_MUTATION_CANDIDATE.extend({ kind: z.literal('CATALOG') }),
  schemas.KNOWLEDGE_RULE_CANDIDATE.extend({ kind: z.literal('KNOWLEDGE_RULE') }),
  schemas.LESSON_MUTATION_CANDIDATE.extend({ kind: z.literal('LESSON_MUTATION') }),
]);
type ToolMessage = { content: unknown; name?: string; status?: string; getType?: () => string };
const candidateTools = {
  LESSON_CANDIDATE: 'create_lesson_candidate', CONFIRMATION_CANDIDATE: 'create_confirmation_candidate',
  RECURRING_SCHEDULE_CANDIDATE: 'create_recurring_schedule_candidate', KNOWLEDGE_RULE_CANDIDATE: 'create_knowledge_rule_candidate',
  LESSON_MUTATION_CANDIDATE: 'create_lesson_mutation_candidate',
};
const catalogTools = { CREATE_STUDENT: 'create_student_candidate', UPDATE_STUDENT: 'update_student_candidate',
  CREATE_SUBJECT: 'create_subject_candidate', UPDATE_SUBJECT: 'update_subject_candidate' };

export function extractToolResults(messages: ToolMessage[], answeredQuestionIds: string[] = []) {
  const candidates = new Map<string, AgentCandidate>();
  const clarifications: z.infer<typeof clarificationSchema>[] = [];
  const clarificationIds = new Set<string>();
  for (const message of messages) {
    if (message.getType?.() !== 'tool' || message.status !== 'success' || typeof message.content !== 'string') continue;
    let payload: unknown;
    try { payload = JSON.parse(message.content); } catch { continue; }
    const envelope = z.object({ kind: z.string(), candidate: z.unknown().optional(), question: z.unknown().optional() }).safeParse(payload);
    if (!envelope.success) continue;
    if (envelope.data.kind === 'CLARIFICATION') {
      if (message.name !== 'request_clarification' && message.name !== 'resolve_schedule_student') continue;
      const question = clarificationSchema.parse(envelope.data.question);
      if (answeredQuestionIds.includes(question.questionId)) continue;
      if (!clarificationIds.has(question.questionId)) { clarificationIds.add(question.questionId); clarifications.push(question); }
    } else if (Object.hasOwn(schemas, envelope.data.kind)) {
      const key = envelope.data.kind as keyof typeof schemas;
      if (key !== 'CATALOG_MUTATION_CANDIDATE' && message.name !== candidateTools[key]) continue;
      const parsed = schemas[key].parse(envelope.data.candidate);
      if (key === 'CATALOG_MUTATION_CANDIDATE') {
        const catalog = schemas.CATALOG_MUTATION_CANDIDATE.parse(parsed);
        if (message.name !== catalogTools[catalog.preview.type]) continue;
      }
      const candidate = { ...parsed, kind: kinds[key] } as AgentCandidate;
      candidates.set(candidate.id, candidate);
    }
  }
  if (clarifications.reduce((total, question) => total + question.fields.length, 0) > 48) throw new Error('Too many clarification fields');
  const merged = mergeClarifications(clarifications);
  return { candidates: [...candidates.values()], clarification: merged.clarification, questions: clarifications, questionIds: clarifications.map(question => question.questionId), clarificationBindings: merged.bindings };
}

/** Combines question fields into one renderable form while preserving original identity. */
export function mergeClarifications(clarifications: z.infer<typeof clarificationSchema>[]) {
  const bindings: Array<{ fieldId: string; questionId: string; sourceFieldId: string }> = [];
  if (!clarifications.length) return { clarification: undefined, bindings };
  const clarification = clarifications.length <= 1 ? clarifications[0] : clarificationSchema.parse({
    questionId: clarifications[0].questionId, title: '把这些安排补完整',
    fields: clarifications.flatMap((question, index) => question.fields.map((field, fieldIndex) => {
      const id = 'q' + (index + 1) + '_f' + (fieldIndex + 1);
      bindings.push({ fieldId: id, questionId: question.questionId, sourceFieldId: field.id });
      return { ...field, id, group: (field.group ?? question.title).slice(0, 100) };
    })),
  });
  if (clarifications.length === 1) bindings.push(...clarifications[0].fields.map(field => ({ fieldId: field.id, questionId: clarifications[0].questionId, sourceFieldId: field.id })));
  return { clarification, bindings };
}

/** Stable within a request, different for distinct commands; no random retry keys. */
export function candidateKey(requestId: string, tool: string, command: unknown): string {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
  return 'agent-' + createHash('sha256').update(JSON.stringify([requestId, tool, canonical(command)])).digest('hex');
}
