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

/** Source is explicit; labels never decide identity or permissions. */
export function prepareClarification(question: z.infer<typeof clarificationInputSchema>, catalog: {
  students: Array<{ id: string; displayName: string; disambiguationNote?: string }>;
  subjects: Array<{ id: string; name: string }>;
}) {
  const fields = question.fields.map((field) => {
    if (field.type !== 'select' && field.type !== 'multiselect') return field;
    if (!field.source) throw new Error('Choice source required');
    if (field.source === 'suggestions') return field;
    const allowed = field.source === 'students'
      ? catalog.students.map((item) => ({ value: item.id, label: item.displayName + (item.disambiguationNote ? '（' + item.disambiguationNote + '）' : '') }))
      : field.source === 'subjects' ? catalog.subjects.map((item) => ({ value: item.id, label: item.name }))
        : field.source === 'lessonType' && catalog.students.length < 2
          ? fixedChoices.lessonType.filter((item) => item.value !== 'GROUP')
          : fixedChoices[field.source];
    if (field.options?.some((option) => !allowed.some((item) => item.value === option.value))) throw new Error('Choice outside allowed source');
    const requested = field.options?.length ? field.options : allowed;
    if (!requested.length) throw new Error('No active choices available');
    return { ...field, options: requested.map((option) => allowed.find((item) => item.value === option.value)!) };
  });
  return clarificationInputSchema.parse({ ...question, fields });
}
