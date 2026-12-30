import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ONTOLOGY_OBJECTS,
  ONTOLOGY_VERSION,
  renderOntologyPromptContract,
  resolveStudentByOntology,
  type OntologyStudent,
} from '../../../shared/ontology/teaching-ontology.js';
import {
  confirmLessonActionSchema,
  createKnowledgeRuleActionSchema,
  createLessonActionSchema,
  createRecurringActionSchema,
  createStudentActionSchema,
  mutateLessonActionSchema,
} from './action-schemas.js';
import { createTeachingData } from '../infrastructure/teaching-data.js';

const S1 = '22222222-2222-4222-8222-222222222201';
const S2 = '22222222-2222-4222-8222-222222222202';
const S5 = '22222222-2222-4222-8222-222222222205';
const S6 = '22222222-2222-4222-8222-222222222206';
const S8 = '22222222-2222-4222-8222-222222222208';
const SUB1 = '33333333-3333-4333-8333-333333333301';
const L1 = '44444444-4444-4444-8444-444444444401';

const STUDENTS: OntologyStudent[] = [
  { id: S1, displayName: '林小禾', grade: '高一', disambiguationNote: '数学提分', status: 'ACTIVE' },
  { id: S2, displayName: '陈子轩', grade: '初三', status: 'ACTIVE' },
  { id: S5, displayName: '王明', grade: '高一', disambiguationNote: '1班', status: 'ACTIVE' },
  { id: S6, displayName: '王明', grade: '高二', disambiguationNote: '2班', status: 'ACTIVE' },
  { id: S8, displayName: '张旧生', grade: '高三', status: 'INACTIVE' },
];

describe('Operational Ontology — Objects, Grounding & Action Invariants', () => {
  it('exposes canonical objects and concise prompt contract', () => {
    assert.equal(ONTOLOGY_VERSION, '1.0.0');
    assert.ok(ONTOLOGY_OBJECTS.Lesson && ONTOLOGY_OBJECTS.Student && ONTOLOGY_OBJECTS.RecurringSchedule);
    const prompt = renderOntologyPromptContract();
    assert.match(prompt, /支持跨年级\/混龄/);
    assert.match(prompt, /先查后写/);
    assert.ok(prompt.length < 2000, `Ontology prompt should stay compact, got ${prompt.length} chars`);
  });

  it('resolves unique active student directly', () => {
    const res = resolveStudentByOntology('林小禾', STUDENTS);
    assert.equal(res.status, 'RESOLVED');
    if (res.status === 'RESOLVED') assert.equal(res.student.id, S1);
  });

  it('disambiguates homonym student deterministically via grade/note context', () => {
    const r1 = resolveStudentByOntology('王明', STUDENTS, '给高一1班的王明排数学课');
    assert.equal(r1.status, 'RESOLVED');
    if (r1.status === 'RESOLVED') assert.equal(r1.student.id, S5);

    const r2 = resolveStudentByOntology('王明', STUDENTS, '给高二2班王明排物理课');
    assert.equal(r2.status, 'RESOLVED');
    if (r2.status === 'RESOLVED') assert.equal(r2.student.id, S6);
  });

  it('returns AMBIGUOUS when homonym has no disambiguating attributes', () => {
    const res = resolveStudentByOntology('王明', STUDENTS, '给王明排数学课');
    assert.equal(res.status, 'AMBIGUOUS');
    if (res.status === 'AMBIGUOUS') assert.equal(res.matches.length, 2);
  });

  it('never resolves INACTIVE or nonexistent students', () => {
    assert.equal(resolveStudentByOntology('张旧生', STUDENTS).status, 'NOT_FOUND');
    assert.equal(resolveStudentByOntology('李不存在', STUDENTS).status, 'NOT_FOUND');
  });

  it('enforces createLessonActionSchema participant invariants (1-on-1 vs Group)', () => {
    assert.equal(createLessonActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'ONE_TO_ONE', participantIds: [S1],
      plannedStartAt: '2027-01-05T10:00:00+08:00', plannedDurationMinutes: 90,
    }).success, true);

    assert.equal(createLessonActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'ONE_TO_ONE', participantIds: [S1, S2],
      plannedStartAt: '2027-01-05T10:00:00+08:00', plannedDurationMinutes: 90,
    }).success, false);

    assert.equal(createLessonActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'GROUP', participantIds: [S1],
      plannedStartAt: '2027-01-05T10:00:00+08:00', plannedDurationMinutes: 90,
    }).success, false);

    assert.equal(createLessonActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'GROUP', participantIds: [S1, S2],
      plannedStartAt: '2027-01-05T10:00:00+08:00', plannedDurationMinutes: 90,
    }).success, true);
  });

  it('enforces createRecurringActionSchema date range and weekdays invariants', () => {
    assert.equal(createRecurringActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'ONE_TO_ONE', participantIds: [S1],
      effectiveFrom: '2027-01-31', effectiveUntil: '2027-01-01',
      plannedStartTime: '18:30', plannedDurationMinutes: 90, weekdays: [2, 4],
    }).success, false);

    assert.equal(createRecurringActionSchema.safeParse({
      subjectId: SUB1, lessonType: 'ONE_TO_ONE', participantIds: [S1],
      effectiveFrom: '2027-01-01', effectiveUntil: '2027-01-31',
      plannedStartTime: '18:30', plannedDurationMinutes: 90, weekdays: [2, 4],
    }).success, true);
  });

  it('enforces mutateLessonActionSchema CANCEL reason and UPDATE completeness', () => {
    assert.equal(mutateLessonActionSchema.safeParse({
      type: 'CANCEL', lessonId: L1, expectedVersion: 1,
    }).success, false);

    assert.equal(mutateLessonActionSchema.safeParse({
      type: 'CANCEL', lessonId: L1, expectedVersion: 1, reason: '家长临时出差',
    }).success, true);

    assert.equal(mutateLessonActionSchema.safeParse({
      type: 'UPDATE', lessonId: L1, expectedVersion: 1, plannedDurationMinutes: 90,
    }).success, false);

    assert.equal(mutateLessonActionSchema.safeParse({
      type: 'UPDATE', lessonId: L1, expectedVersion: 1,
      subjectId: SUB1, lessonType: 'ONE_TO_ONE', participantIds: [S1],
      plannedStartAt: '2027-01-02T16:30:00+08:00', plannedDurationMinutes: 90,
    }).success, true);
  });

  it('validates confirmation, student, and knowledge rule action schemas', () => {
    assert.equal(confirmLessonActionSchema.safeParse({
      lessonId: L1,
      command: {
        expectedVersion: 1, outcomeCode: 'LEAVE',
        actualDurationMinutes: 0, actualAttendeeStudentIds: [], teacherConfirmedHeadcount: 0,
      },
    }).success, true);
    assert.equal(createStudentActionSchema.safeParse({ displayName: '孙晓晨', grade: '初二' }).success, true);
    assert.equal(createKnowledgeRuleActionSchema.safeParse({ title: '调课约定', content: '提前12小时通知' }).success, true);
  });

  it('supports exact date and date-range queries in loadScheduledLessons without month-boundary bugs', async () => {
    const requestedUrls: string[] = [];
    const data = createTeachingData(async <T>(url: string) => {
      requestedUrls.push(url);
      if (url.endsWith('/bootstrap')) return { workspace: { timezone: 'Asia/Shanghai' } } as T;
      return [{
        id: L1, version: 3, subject: { id: SUB1, name: '数学' }, lessonType: 'ONE_TO_ONE',
        participants: [{ id: S1, displayName: '林小禾' }],
        plannedStartAt: '2027-01-02T14:00:00+08:00', plannedDurationMinutes: 120, status: 'SCHEDULED',
      }] as T;
    });

    const exact = await data.loadScheduledLessons('ws-1', { date: '2027-01-02' });
    assert.equal(exact.from, '2027-01-02');
    assert.equal(exact.to, '2027-01-02');
    assert.equal(exact.lessons.length, 1);
    assert.ok(requestedUrls.some((u) => u.includes('from=2027-01-02T00:00:00%2B08:00&to=2027-01-02T23:59:59%2B08:00')));

    const span = await data.loadScheduledLessons('ws-1', { fromDate: '2026-12-31', toDate: '2027-01-02' });
    assert.equal(span.from, '2026-12-31');
    assert.equal(span.to, '2027-01-02');
    assert.ok(requestedUrls.some((u) => u.includes('from=2026-12-31T00:00:00%2B08:00&to=2027-01-02T23:59:59%2B08:00')));
  });
});
