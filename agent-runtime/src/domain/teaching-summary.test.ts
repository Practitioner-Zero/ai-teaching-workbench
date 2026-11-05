import assert from 'node:assert/strict';
import test from 'node:test';
import { projectTeachingSummary } from './teaching-summary.js';

const lesson = (amountFen: number | null, calculationStatus = 'CALCULATED') => ({
  lesson: { subject: { name: 'Math' }, participants: [{ displayName: 'A' }] },
  workHourRecord: { accountingOccurredAt: '2026-10-20T10:00:00+08:00', countedMinutes: 60, obligationMinutes: 0, performanceMinutes: 60 },
  performancePay: { amountFen, calculationStatus },
});
test('unknown pay remains unknown instead of silently becoming zero', () => {
  const result = projectTeachingSummary([lesson(8000), lesson(null, 'BLOCKED')], '2026-10-01', '2026-10-31', 'THIS_MONTH');
  assert.equal(result.performancePayFen, null);
  assert.equal(result.knownPerformancePayFen, 8000);
  assert.equal(result.unresolvedPayLessons, 1);
  assert.equal(result.lessons[1].performancePayFen, null);
  assert.equal(projectTeachingSummary([lesson(null)], '2026-10-01', '2026-10-31', 'THIS_MONTH').performancePayFen, null);
});
test('explicit zero, empty range and complete pay stay distinguishable', () => {
  assert.equal(projectTeachingSummary([lesson(0, 'NOT_APPLICABLE')], '2026-10-01', '2026-10-31', 'THIS_MONTH').performancePayFen, 0);
  assert.equal(projectTeachingSummary([lesson(8000)], '2026-10-01', '2026-10-31', 'THIS_MONTH').performancePayFen, 8000);
  assert.equal(projectTeachingSummary([lesson(null, 'BLOCKED')], '2026-11-01', '2026-11-30', 'THIS_MONTH').unresolvedPayLessons, 0);
  assert.throws(() => projectTeachingSummary([lesson(8000, 'UNKNOWN')], '2026-10-01', '2026-10-31', 'THIS_MONTH'));
});
