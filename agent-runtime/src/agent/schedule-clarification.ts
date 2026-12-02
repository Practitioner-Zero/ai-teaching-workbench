import type { z } from 'zod';
import type { clarificationInputSchema } from './stream-contract.js';

export type ScheduleMissingField =
  | 'subject'
  | 'students'
  | 'lessonType'
  | 'date'
  | 'effectiveFrom'
  | 'effectiveUntil'
  | 'weekdays'
  | 'time'
  | 'duration';
export type ScheduleCompletenessItem = { label: string; missing: ScheduleMissingField[] };
export type ScheduleClarification = z.input<typeof clarificationInputSchema>;

const durationOptions = [
  { value: '30', label: '30 分钟' },
  { value: '45', label: '45 分钟' },
  { value: '60', label: '1 小时' },
  { value: '90', label: '1.5 小时' },
  { value: '120', label: '2 小时' },
];

/** Builds only the typed controls; authorized catalog choices are injected later by prepareClarification. */
export function buildScheduleClarification(items: ScheduleCompletenessItem[]): ScheduleClarification {
  const fields = items.map(item => ({ ...item, label: item.label.slice(0, 100) })).flatMap((item, itemIndex) => item.missing.map((kind) => {
    const id = `lesson_${itemIndex + 1}_${kind}`;
    if (kind === 'subject') return { id, label: '科目', group: item.label, type: 'select' as const, source: 'subjects' as const, required: true };
    if (kind === 'students') return { id, label: '学生', group: item.label, type: 'multiselect' as const, source: 'students' as const, required: true };
    if (kind === 'lessonType') return { id, label: '授课形式', group: item.label, type: 'select' as const, source: 'lessonType' as const, required: true };
    if (kind === 'date') return { id, label: '上课日期', group: item.label, type: 'date' as const, required: true };
    if (kind === 'effectiveFrom') return { id, label: '开始日期', group: item.label, type: 'date' as const, required: true };
    if (kind === 'effectiveUntil') return { id, label: '结束日期', group: item.label, type: 'date' as const, required: true };
    if (kind === 'weekdays') return { id, label: '每周重复日', group: item.label, type: 'multiselect' as const, source: 'weekdays' as const, required: true };
    if (kind === 'time') return { id, label: '开始时间', group: item.label, type: 'time' as const, required: true };
    return { id, label: '上课时长（分钟）', group: item.label, type: 'select' as const, source: 'suggestions' as const, required: true, allowOther: true, options: durationOptions };
  }));
  return { title: '把排课信息一次补完整', fields };
}
