import { z } from 'zod';

export const LessonTypeEnum = z.enum(['ONE_TO_ONE', 'GROUP']);
export const LessonOutcomeEnum = z.enum(['COMPLETED', 'CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP']);
export const EntityStatusEnum = z.enum(['ACTIVE', 'INACTIVE']);

export const createLessonActionSchema = z.object({
  subjectId: z.string().uuid(),
  lessonType: LessonTypeEnum,
  participantIds: z.array(z.string().uuid()).min(1),
  plannedStartAt: z.string().datetime({ offset: true }),
  plannedDurationMinutes: z.number().int().min(1).max(720),
}).superRefine((cmd, ctx) => {
  if (cmd.lessonType === 'ONE_TO_ONE' && cmd.participantIds.length !== 1) {
    ctx.addIssue({ code: 'custom', path: ['participantIds'], message: '一对一课程必须且只能选择 1 名学生' });
  }
  if (cmd.lessonType === 'GROUP' && cmd.participantIds.length < 2) {
    ctx.addIssue({ code: 'custom', path: ['participantIds'], message: '班课至少需要选择 2 名学生' });
  }
});

export const createRecurringActionSchema = z.object({
  subjectId: z.string().uuid(),
  lessonType: LessonTypeEnum,
  participantIds: z.array(z.string().uuid()).min(1),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  plannedStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  plannedDurationMinutes: z.number().int().min(1).max(720),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
}).superRefine((cmd, ctx) => {
  if (cmd.lessonType === 'ONE_TO_ONE' && cmd.participantIds.length !== 1) {
    ctx.addIssue({ code: 'custom', path: ['participantIds'], message: '一对一周期课必须且只能选择 1 名学生' });
  }
  if (cmd.lessonType === 'GROUP' && cmd.participantIds.length < 2) {
    ctx.addIssue({ code: 'custom', path: ['participantIds'], message: '班课周期课至少需要选择 2 名学生' });
  }
  if (cmd.effectiveUntil < cmd.effectiveFrom) {
    ctx.addIssue({ code: 'custom', path: ['effectiveUntil'], message: '结束日期不能早于开始日期' });
  }
});

export const mutateLessonActionSchema = z.object({
  type: z.enum(['UPDATE', 'CANCEL']),
  lessonId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
  subjectId: z.string().uuid().optional(),
  lessonType: LessonTypeEnum.optional(),
  participantIds: z.array(z.string().uuid()).min(1).optional(),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
  plannedDurationMinutes: z.number().int().min(1).max(720).optional(),
  reason: z.string().trim().min(1).max(500).optional(),
}).superRefine((cmd, ctx) => {
  if (cmd.type === 'CANCEL' && !cmd.reason) {
    ctx.addIssue({ code: 'custom', path: ['reason'], message: '取消课程必须提供教师明确说明的原因' });
  }
  if (cmd.type === 'UPDATE' && (!cmd.subjectId || !cmd.lessonType || !cmd.participantIds || !cmd.plannedStartAt || !cmd.plannedDurationMinutes)) {
    ctx.addIssue({ code: 'custom', message: '改课必须提供完整的最终课程信息（未改字段保留原值）' });
  }
});

export const confirmLessonActionSchema = z.object({
  lessonId: z.string().uuid(),
  command: z.object({
    expectedVersion: z.number().int().min(0),
    outcomeCode: LessonOutcomeEnum,
    actualStartAt: z.string().datetime({ offset: true }).optional(),
    actualDurationMinutes: z.number().int().min(0).max(720),
    actualAttendeeStudentIds: z.array(z.string().uuid()),
    teacherConfirmedHeadcount: z.number().int().min(0).max(100),
  }),
});

export const createStudentActionSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  grade: z.string().trim().max(32).optional(),
  disambiguationNote: z.string().trim().max(255).optional(),
});

export const updateStudentActionSchema = z.object({
  studentId: z.string().uuid(),
  displayName: z.string().trim().min(1).max(100),
  grade: z.string().trim().max(32).optional(),
  disambiguationNote: z.string().trim().max(255).optional(),
  status: EntityStatusEnum,
});

export const createSubjectActionSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const updateSubjectActionSchema = z.object({
  subjectId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  status: EntityStatusEnum,
});

export const createKnowledgeRuleActionSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(2_000),
});
