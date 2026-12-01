import { AIMessage, ToolMessage, mapChatMessagesToStoredMessages, type BaseMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { clarificationSchema } from '../agent/stream-contract.js';
import type { GraphCheckpoint } from './teaching-graph.js';
import { agentCandidateSchema } from './tool-results.js';

export const resolveStudentTool = 'resolve_schedule_student';
export const chooseCreate = 'CREATE_STUDENT';
export const chooseCancel = 'CANCEL';
export const continueAfterApproval = 'CONTINUE';

export const scheduleStudentPreparation = z.object({ name: z.string().trim().min(1).max(100), questionId: z.string().uuid() }).strict();
export type ScheduleStudentPreparation = z.infer<typeof scheduleStudentPreparation>;

export function resolveStudent(name: string, students: Array<{ id: string; displayName: string; disambiguationNote?: string | null }>) {
  const exact = students.filter(student => student.displayName === name);
  if (exact.length === 1) return { kind: 'STUDENT_FOUND', studentId: exact[0].id };
  const options = [...(exact.length ? exact : students).slice(0, 58).map(student => ({ value: student.id,
    label: (student.displayName + (student.disambiguationNote ? `（${student.disambiguationNote}）` : '')).slice(0, 120) })),
  { value: chooseCreate, label: `新增「${name}」`.slice(0, 120) }, { value: chooseCancel, label: '取消这项排课' }];
  return { kind: 'CLARIFICATION', question: clarificationSchema.parse({ questionId: crypto.randomUUID(),
    title: exact.length ? '有同名学生，请确认是哪一位' : '学生目录里还没有这个名字',
    fields: [{ id: 'student_resolution', label: `这节课安排给谁？（${name}）`.slice(0, 80), type: 'select',
      source: 'suggestions', required: true, options, studentResolution: { type: 'CHOOSE_STUDENT', name } }],
  }) };
}

export function prepareStudentWait(graph: GraphCheckpoint, messages: BaseMessage[], student: ScheduleStudentPreparation, candidatePayload: unknown) {
  const candidate = agentCandidateSchema.parse({ ...z.record(z.string(), z.unknown()).parse(candidatePayload), kind: 'CATALOG' });
  if (candidate.kind !== 'CATALOG' || candidate.preview.type !== 'CREATE_STUDENT') throw new Error('Unexpected student candidate');
  const question = clarificationSchema.parse({ questionId: crypto.randomUUID(), title: '确认新增学生后，继续原来的排课',
    fields: [{ id: 'student_approval', label: '学生新增后继续排课', required: true, type: 'select', source: 'suggestions',
      options: [{ value: continueAfterApproval, label: '继续排课' }, { value: chooseCancel, label: '取消这项排课' }],
      studentResolution: { type: 'WAIT_FOR_STUDENT', candidateId: candidate.id, name: student.name } }],
  });
  const candidateCall = crypto.randomUUID();
  const questionCall = crypto.randomUUID();
  return { ...graph, phase: 'done', messages: mapChatMessagesToStoredMessages([...messages,
    new AIMessage({ content: '', tool_calls: [
      { id: candidateCall, name: 'create_student_candidate', args: { displayName: student.name } },
      { id: questionCall, name: 'request_clarification', args: {} },
    ] }),
    new ToolMessage({ name: 'create_student_candidate', tool_call_id: candidateCall, status: 'success',
      content: JSON.stringify({ kind: 'CATALOG_MUTATION_CANDIDATE', candidate }) }),
    new ToolMessage({ name: 'request_clarification', tool_call_id: questionCall, status: 'success',
      content: JSON.stringify({ kind: 'CLARIFICATION', question }) }),
    new AIMessage('请确认新增学生。成功后我会接着准备原来的排课。'),
  ]) };
}

export function requireResolvedParticipants(participantIds: string[], resolved: string[]) {
  if (!resolved.every(id => participantIds.includes(id))) {
    throw Object.assign(new Error('Resolved participant missing'), { status: 422 });
  }
}
