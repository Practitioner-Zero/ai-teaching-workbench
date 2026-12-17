import { clarificationInputSchema } from './stream-contract.js';
import type { z } from 'zod';

const fixedChoices = {
  lessonType: [{ value: 'ONE_TO_ONE', label: '一对一' }, { value: 'GROUP', label: '班课' }],
  outcome: [
    { value: 'COMPLETED', label: '正常上课' }, { value: 'CANCELLED', label: '取消' },
    { value: 'LEAVE', label: '请假' }, { value: 'ABSENT', label: '缺席' },
    { value: 'TRIAL', label: '试听' }, { value: 'MAKEUP', label: '补课' },
  ],
  weekdays: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((label, index) => ({ value: String(index + 1), label })),
};

function hasSameGradeGroupEligible(students: Array<{ grade?: string | null }>): boolean {
  const counts = new Map<string, number>();
  for (const s of students) {
    const key = s.grade?.trim() || '__UNASSIGNED__';
    const next = (counts.get(key) ?? 0) + 1;
    if (next >= 2) return true;
    counts.set(key, next);
  }
  return false;
}

function fieldOrderRank(field: { source?: string; type: string; id: string; label: string }): number {
  if (field.source === 'lessonType') return 10;
  if (field.source === 'subjects') return 20;
  if (field.source === 'students') return 30;
  if (field.type === 'date') return /结束|止|until|end/i.test(`${field.id} ${field.label}`) ? 42 : 40;
  if (field.source === 'weekdays') return 50;
  if (field.type === 'time') return 60;
  if (/时长|duration/i.test(`${field.id} ${field.label}`)) return 70;
  return 80;
}

/** Source is explicit; labels never decide identity or permissions. */
export function prepareClarification(question: z.infer<typeof clarificationInputSchema>, catalog: {
  students: Array<{ id: string; displayName: string; grade?: string | null; disambiguationNote?: string | null }>;
  subjects: Array<{ id: string; name: string }>;
}) {
  const canGroup = hasSameGradeGroupEligible(catalog.students);
  const mapped = question.fields.map((field) => {
    if (field.type !== 'select' && field.type !== 'multiselect') return field;
    if (!field.source) throw new Error('Choice source required');
    if (field.source === 'suggestions') return field;
    const allowed = field.source === 'students'
      ? catalog.students.map((item) => {
          const grade = item.grade?.trim() || undefined;
          const note = item.disambiguationNote?.trim() || undefined;
          const meta = [grade, note].filter(Boolean).join(' · ');
          return {
            value: item.id,
            label: meta ? `${item.displayName}（${meta}）` : item.displayName,
            ...(grade ? { grade } : {}),
          };
        })
      : field.source === 'subjects' ? catalog.subjects.map((item) => ({ value: item.id, label: item.name }))
        : field.source === 'lessonType' && !canGroup
          ? fixedChoices.lessonType.filter((item) => item.value !== 'GROUP')
          : fixedChoices[field.source];
    // For subjects and non-disambiguation student pickers, always expose the complete active catalog
    // so the LLM cannot accidentally truncate options or fail when passing display names / uncreated subjects.
    const useFullCatalog = field.source === 'subjects' || (field.source === 'students' && !field.studentResolution);
    if (!useFullCatalog && field.options?.some((option) => !allowed.some((item) => item.value === option.value))) throw new Error('Choice outside allowed source');
    const requested = (!useFullCatalog && field.options?.length) ? field.options : allowed;
    if (!requested.length) throw new Error('No active choices available');
    const normalizedType = field.source === 'students' && !field.studentResolution ? 'multiselect' as const : field.type;
    return { ...field, type: normalizedType, options: requested.map((option) => allowed.find((item) => item.value === option.value)!) };
  });

  // Order fields logically within each group: lessonType -> subject -> students -> date -> weekdays -> time -> duration.
  const groupOrder: string[] = [];
  const grouped = new Map<string, typeof mapped>();
  for (const field of mapped) {
    const key = field.group ?? '__default__';
    if (!grouped.has(key)) {
      groupOrder.push(key);
      grouped.set(key, []);
    }
    grouped.get(key)!.push(field);
  }
  const fields = groupOrder.flatMap((key) =>
    grouped.get(key)!
      .map((f, idx) => ({ f, idx }))
      .sort((a, b) => fieldOrderRank(a.f) - fieldOrderRank(b.f) || a.idx - b.idx)
      .map((entry) => entry.f),
  );

  return clarificationInputSchema.parse({ ...question, fields });
}
