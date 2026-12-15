import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareClarification } from './clarification-policy.js';
import { clarificationErrors, optionStudentGrade } from '../../../shared/clarification.js';

const catalog = {
  students: [
    { id: '11111111-1111-4111-8111-111111111111', displayName: '张小明', grade: '高二', disambiguationNote: '周末班' },
    { id: '22222222-2222-4222-8222-222222222222', displayName: '周子涵', grade: '高二', disambiguationNote: '提高班' },
    { id: '33333333-3333-4333-8333-333333333333', displayName: '李思思', grade: '初三', disambiguationNote: '冲刺班' },
    { id: '44444444-4444-4444-8444-444444444444', displayName: '陈浩然', grade: '高一', disambiguationNote: '基础班' },
    { id: '55555555-5555-4555-8555-555555555555', displayName: '王成', grade: null, disambiguationNote: '成人班' },
  ],
  subjects: [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: '数学' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: '英语' },
    { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: '初三英语' },
  ],
};

test('prepareClarification never truncates subjects or students and enforces logical order + multiselect', () => {
  const prepared = prepareClarification({
    title: '补充排课信息',
    fields: [
      { id: 'duration', label: '时长', type: 'number', required: true },
      { id: 'students', label: '学生', type: 'select', source: 'students', required: true, options: [{ value: catalog.students[0].id, label: '张小明' }] },
      { id: 'subject', label: '科目', type: 'select', source: 'subjects', required: true, options: [{ value: catalog.subjects[2].id, label: '初三英语' }] },
      { id: 'lessonType', label: '授课形式', type: 'select', source: 'lessonType', required: true },
      { id: 'startDate', label: '上课日期', type: 'date', required: true },
      { id: 'startTime', label: '开始时间', type: 'time', required: true },
    ],
  }, catalog);

  assert.deepEqual(
    prepared.fields.map((f) => f.id),
    ['lessonType', 'subject', 'students', 'startDate', 'startTime', 'duration'],
  );
  const subjectField = prepared.fields.find((f) => f.id === 'subject')!;
  const studentField = prepared.fields.find((f) => f.id === 'students')!;
  assert.equal(subjectField.options?.length, 3);
  assert.equal(studentField.type, 'multiselect');
  assert.equal(studentField.options?.length, 5);
  assert.equal(studentField.options?.[0].grade, '高二');
});

test('prepareClarification disables GROUP when every grade has only 1 student', () => {
  const singlePerGradeCatalog = {
    students: [catalog.students[0], catalog.students[2], catalog.students[3]],
    subjects: catalog.subjects,
  };
  const prepared = prepareClarification({
    title: '补充排课信息',
    fields: [
      { id: 'lessonType', label: '授课形式', type: 'select', source: 'lessonType', required: true },
      { id: 'students', label: '学生', type: 'multiselect', source: 'students', required: true },
    ],
  }, singlePerGradeCatalog);

  const lessonTypeField = prepared.fields.find((f) => f.id === 'lessonType')!;
  assert.deepEqual(lessonTypeField.options?.map((o) => o.value), ['ONE_TO_ONE']);
});

test('clarificationErrors enforces same-grade group, subject-grade consistency, and historical select fallback', () => {
  const prepared = prepareClarification({
    title: '补充排课信息',
    fields: [
      { id: 'lessonType', label: '授课形式', type: 'select', source: 'lessonType', required: true },
      { id: 'subject', label: '科目', type: 'select', source: 'subjects', required: true },
      { id: 'students', label: '学生', type: 'multiselect', source: 'students', required: true },
      { id: 'duration', label: '上课时长（分钟）', type: 'number', required: true },
    ],
  }, catalog);

  // 1) Same-grade GROUP (高二 + 高二) + pure subject -> PASS
  assert.deepEqual(clarificationErrors(prepared, {
    lessonType: 'GROUP',
    subject: catalog.subjects[0].id,
    students: JSON.stringify([catalog.students[0].id, catalog.students[1].id]),
    duration: '60',
  }), {});

  // 2) Cross-grade GROUP (高二 + 初三) -> REJECT
  const crossGradeErr = clarificationErrors(prepared, {
    lessonType: 'GROUP',
    subject: catalog.subjects[0].id,
    students: JSON.stringify([catalog.students[0].id, catalog.students[2].id]),
    duration: '60',
  });
  assert.match(crossGradeErr.students ?? '', /跨年级/);

  // 3) Mixed graded + ungraded GROUP (高二 + 未设年级) -> REJECT
  const mixedErr = clarificationErrors(prepared, {
    lessonType: 'GROUP',
    subject: catalog.subjects[0].id,
    students: JSON.stringify([catalog.students[0].id, catalog.students[4].id]),
    duration: '60',
  });
  assert.match(mixedErr.students ?? '', /同年级/);

  // 4) Subject with grade prefix (初三英语) + 高二 student -> REJECT
  const subjectMismatchErr = clarificationErrors(prepared, {
    lessonType: 'ONE_TO_ONE',
    subject: catalog.subjects[2].id,
    students: JSON.stringify([catalog.students[0].id]),
    duration: '60',
  });
  assert.match(subjectMismatchErr.students ?? '', /年级不一致/);

  // 5) GROUP with only 1 student -> REJECT
  const singleGroupErr = clarificationErrors(prepared, {
    lessonType: 'GROUP',
    subject: catalog.subjects[0].id,
    students: JSON.stringify([catalog.students[0].id]),
    duration: '60',
  });
  assert.match(singleGroupErr.students ?? '', /至少需要选择 2 名学生/);

  // 6) Invalid duration -> REJECT
  const durationErr = clarificationErrors(prepared, {
    lessonType: 'ONE_TO_ONE',
    subject: catalog.subjects[0].id,
    students: JSON.stringify([catalog.students[0].id]),
    duration: '999',
  });
  assert.match(durationErr.duration ?? '', /1–720/);
});

test('clarificationErrors validates recurring date ranges and weekday membership', () => {
  const prepared = prepareClarification({
    title: '补充周期排课',
    fields: [
      { id: 'from', label: '开始日期', type: 'date', required: true },
      { id: 'until', label: '结束日期', type: 'date', required: true },
      { id: 'days', label: '每周重复日', type: 'multiselect', source: 'weekdays', required: true },
    ],
  }, catalog);

  // endDate < startDate
  const reversed = clarificationErrors(prepared, {
    from: '2026-12-20',
    until: '2026-12-18',
    days: JSON.stringify(['7']),
  });
  assert.match(reversed.until ?? '', /不能早于开始日期/);

  // 2026-12-14 is Monday (1) -> selecting Friday (5) in a 1-day range fails
  const missingWeekday = clarificationErrors(prepared, {
    from: '2026-12-14',
    until: '2026-12-14',
    days: JSON.stringify(['5']),
  });
  assert.match(missingWeekday.days ?? '', /不包含该星期/);

  // Valid weekday in range passes
  assert.deepEqual(clarificationErrors(prepared, {
    from: '2026-12-14',
    until: '2026-12-14',
    days: JSON.stringify(['1']),
  }), {});
});

test('optionStudentGrade extracts grade from explicit property or legacy label parentheses', () => {
  assert.equal(optionStudentGrade({ label: '张小明', grade: '高二' }), '高二');
  assert.equal(optionStudentGrade({ label: '李思思（初三英语）' }), '初三');
  assert.equal(optionStudentGrade({ label: '王成（成人英语）' }), undefined);
});
