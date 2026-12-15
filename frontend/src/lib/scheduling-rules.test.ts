import assert from 'node:assert/strict'
import test from 'node:test'
import {
  countStudentsByGrade,
  extractSubjectGrade,
  isLoneGradeInGroup,
  isStudentAllowedByLock,
  resolveGradeLock,
  validateLessonGradeSelection,
} from './grades.ts'
import { currentDateTimeInTimeZone, formatPastLessonWarning, isPastDate, isPastDateTime } from './pastDate.ts'

const students = [
  { id: 's1', displayName: '张小明', grade: '高二', disambiguationNote: '周末班' },
  { id: 's2', displayName: '周子涵', grade: '高二', disambiguationNote: '提高班' },
  { id: 's3', displayName: '李思思', grade: '初三', disambiguationNote: '冲刺班' },
  { id: 's4', displayName: '陈浩然', grade: '高一', disambiguationNote: '基础班' },
  { id: 's5', displayName: '王成', grade: null, disambiguationNote: '成人班' },
]

test('grade counts and lone-grade deadlock detection in GROUP mode', () => {
  const counts = countStudentsByGrade(students)
  assert.equal(counts.get('高二'), 2)
  assert.equal(counts.get('初三'), 1)
  assert.equal(counts.get('高一'), 1)
  assert.equal(counts.get('__UNASSIGNED__'), 1)

  assert.equal(isLoneGradeInGroup('高二', counts), false)
  assert.equal(isLoneGradeInGroup('高一', counts), true)
  assert.equal(isLoneGradeInGroup('初三', counts), true)
  assert.equal(isLoneGradeInGroup(null, counts), true)
})

test('resolveGradeLock locks same grade in GROUP mode and matches subject grade prefix', () => {
  const lockGroup = resolveGradeLock(['s1'], students, { isGroup: true, subjectName: '数学' })
  assert.deepEqual(lockGroup, { kind: 'grade', grade: '高二', source: 'group' })
  assert.equal(isStudentAllowedByLock('高二', lockGroup), true)
  assert.equal(isStudentAllowedByLock('初三', lockGroup), false)
  assert.equal(isStudentAllowedByLock(null, lockGroup), false)

  const lockSubject = resolveGradeLock([], students, { isGroup: false, subjectName: '初三英语' })
  assert.deepEqual(lockSubject, { kind: 'grade', grade: '初三', source: 'subject' })
  assert.equal(extractSubjectGrade('初三英语'), '初三')
  assert.equal(extractSubjectGrade('英语'), undefined)
  assert.equal(isStudentAllowedByLock('初三', lockSubject), true)
  assert.equal(isStudentAllowedByLock('高二', lockSubject), false)
  // Ungraded student is still allowed for a grade-prefixed subject in 1-to-1
  assert.equal(isStudentAllowedByLock(null, lockSubject), true)
})

test('validateLessonGradeSelection catches cross-grade, mixed-ungraded, and subject-grade mismatch', () => {
  assert.equal(validateLessonGradeSelection(['s1', 's2'], students, { isGroup: true, subjectName: '数学' }), undefined)
  assert.match(
    validateLessonGradeSelection(['s1', 's3'], students, { isGroup: true, subjectName: '数学' }) ?? '',
    /跨年级/,
  )
  assert.match(
    validateLessonGradeSelection(['s1', 's5'], students, { isGroup: true, subjectName: '数学' }) ?? '',
    /同年级/,
  )
  assert.match(
    validateLessonGradeSelection(['s1'], students, { isGroup: false, subjectName: '初三英语' }) ?? '',
    /不一致/,
  )
})

test('pastDate compares exact date + time and includes today date & time in warning message', () => {
  const tz = 'Asia/Shanghai'
  const now = currentDateTimeInTimeZone(tz)
  assert.match(now.date, /^\d{4}-\d{2}-\d{2}$/)
  assert.match(now.time, /^\d{2}:\d{2}$/)

  assert.equal(isPastDate('2020-01-01', tz), true)
  assert.equal(isPastDate('2099-01-01', tz), false)
  assert.equal(isPastDateTime('2020-01-01', '23:59', tz), true)
  assert.equal(isPastDateTime('2099-01-01', '00:01', tz), false)

  const pastDayMsg = formatPastLessonWarning('2020-01-01', '09:00', tz)
  assert.ok(pastDayMsg.includes(`今天（${now.date}）`))
  assert.ok(pastDayMsg.includes('2020-01-01 09:00'))

  const sameDayMsg = formatPastLessonWarning(now.date, '00:00', tz)
  assert.ok(sameDayMsg.includes(`今天 ${now.date} ${now.time}`))
})
