import { z } from 'zod';

const detailSchema = z.object({
  lesson: z.object({ subject: z.object({ name: z.string() }), participants: z.array(z.object({ displayName: z.string() })) }),
  workHourRecord: z.object({ accountingOccurredAt: z.string(), countedMinutes: z.number().int(), obligationMinutes: z.number().int(), performanceMinutes: z.number().int() }),
  performancePay: z.object({ amountFen: z.number().int().safe().nullable().optional(), calculationStatus: z.enum(['CALCULATED', 'BLOCKED', 'NOT_APPLICABLE']) }),
});

/** Projection of deterministic business results, never a replacement calculation engine. */
export function projectTeachingSummary(details: unknown[], from: string, to: string, range: 'THIS_WEEK' | 'THIS_MONTH') {
  const lessons = z.array(detailSchema).parse(details).filter((item) => {
    const date = item.workHourRecord.accountingOccurredAt.slice(0, 10);
    return date >= from && date <= to;
  });
  const unresolved = lessons.filter((item) => item.performancePay.calculationStatus === 'BLOCKED' || item.performancePay.amountFen == null);
  const knownPay = lessons.filter((item) => !unresolved.includes(item)).reduce((sum, item) => sum + item.performancePay.amountFen!, 0);
  return {
    range: range === 'THIS_WEEK' ? '本周' : '本月', from, to,
    confirmedLessons: lessons.length,
    effectiveMinutes: lessons.reduce((sum, item) => sum + item.workHourRecord.countedMinutes, 0),
    obligationMinutes: lessons.reduce((sum, item) => sum + item.workHourRecord.obligationMinutes, 0),
    performanceMinutes: lessons.reduce((sum, item) => sum + item.workHourRecord.performanceMinutes, 0),
    performancePayFen: unresolved.length ? null : knownPay,
    knownPerformancePayFen: knownPay,
    unresolvedPayLessons: unresolved.length,
    lessons: lessons.map((item) => ({
      date: item.workHourRecord.accountingOccurredAt, subject: item.lesson.subject.name,
      students: item.lesson.participants.map((student) => student.displayName), countedMinutes: item.workHourRecord.countedMinutes,
      performancePayFen: item.performancePay.calculationStatus === 'BLOCKED' ? null : item.performancePay.amountFen ?? null,
      calculationStatus: item.performancePay.calculationStatus,
    })),
  };
}
