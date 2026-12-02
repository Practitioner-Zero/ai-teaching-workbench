import { selectedValues } from '../../../shared/clarification.js';
import type { AgentCandidate, ClarificationAnswer } from './agent.contracts.js';
import type { BackendRequest } from '../infrastructure/backend-client.js';
import { agentCandidateSchema, candidateKey } from '../orchestration/tool-results.js';

type Catalog = {
  timezone: string;
  today: string;
  students: Array<{ id: string; displayName: string; disambiguationNote?: string }>;
  subjects: Array<{ id: string; name: string }>;
};

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function nextMonday(today: string): string {
  const date = new Date(`${today}T12:00:00Z`);
  const day = date.getUTCDay(); // 0=Sun..6=Sat
  const daysUntilNextMonday = day === 0 ? 1 : 8 - day;
  return addDays(today, daysUntilNextMonday);
}

function parseTimeFromText(text: string): string | undefined {
  const m = text.match(/(上午|早上|中午|下午|晚上)?\s*(\d{1,2})\s*(?::|：|点)\s*(半|\d{1,2})?/);
  if (!m) return undefined;
  let hour = Number(m[2]);
  const period = m[1] ?? '';
  if ((period === '下午' || period === '晚上') && hour < 12) hour += 12;
  if (period === '中午' && hour < 11) hour += 12;
  const min = m[3] === '半' ? 30 : m[3] ? Number(m[3]) : 0;
  if (hour < 0 || hour > 23 || min < 0 || min > 59) return undefined;
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function parseDurationFromText(text: string): number | undefined {
  const minMatch = text.match(/(\d{1,3})\s*分钟/);
  if (minMatch) {
    const v = Number(minMatch[1]);
    if (Number.isInteger(v) && v >= 1 && v <= 720) return v;
  }
  const hourMatch = text.match(/(\d(?:\.\d)?)\s*(?:个)?小时/);
  if (hourMatch) {
    const v = Math.round(Number(hourMatch[1]) * 60);
    if (Number.isInteger(v) && v >= 1 && v <= 720) return v;
  }
  return undefined;
}

function parseSingleDateFromText(text: string, today: string): string | undefined {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  if (text.includes('大后天')) return addDays(today, 3);
  if (text.includes('后天')) return addDays(today, 2);
  if (text.includes('明天')) return addDays(today, 1);
  if (text.includes('今天')) return today;
  return undefined;
}

function parseWeekdaysFromText(text: string): number[] {
  const map: Array<[RegExp, number]> = [
    [/周一|星期一/, 1],
    [/周二|星期二/, 2],
    [/周三|星期三/, 3],
    [/周四|星期四/, 4],
    [/周五|星期五/, 5],
    [/周六|星期六/, 6],
    [/周日|周天|星期日|星期天/, 7],
  ];
  return map.filter(([re]) => re.test(text)).map(([, d]) => d);
}

/**
 * Deterministic fast-path for completing a single or recurring schedule directly
 * after the user submits a validated clarification card — skips a second LLM loop.
 */
export async function tryDeterministicScheduleFastPath(params: {
  workspaceId: string;
  requestId: string;
  originalMessage: string;
  answers: ClarificationAnswer[];
  catalog: Catalog;
  backendRequest: BackendRequest;
}): Promise<{ answer: string; candidate: AgentCandidate; candidates: AgentCandidate[] } | undefined> {
  const { workspaceId, requestId, originalMessage, answers, catalog, backendRequest } = params;
  if (!answers.length) return undefined;

  // Never hijack student-resolution flows, cancellations/mutations, or multi-intent requests.
  if (answers.some(({ question }) => question.fields.some((f) => f.studentResolution))) return undefined;
  if (/改课|取消|调整|推迟|提前|删除|顺便|另外|同时|帮我查|课酬|规则|记住/.test(originalMessage)) return undefined;

  let subjectId: string | undefined;
  let participantIds: string[] = [];
  let lessonType: 'ONE_TO_ONE' | 'GROUP' | undefined;
  let date: string | undefined;
  let effectiveFrom: string | undefined;
  let effectiveUntil: string | undefined;
  let weekdays: number[] = [];
  let startTime: string | undefined;
  let durationMinutes: number | undefined;

  // 1. Collect explicit answers from clarification cards
  for (const { question, values } of answers) {
    for (const field of question.fields) {
      const raw = (values[field.id] ?? '').trim();
      if (!raw) continue;
      if (field.source === 'subjects') {
        subjectId = raw;
      } else if (field.source === 'students') {
        participantIds = field.type === 'multiselect' ? (selectedValues(raw) ?? []) : [raw];
      } else if (field.source === 'lessonType' && (raw === 'ONE_TO_ONE' || raw === 'GROUP')) {
        lessonType = raw;
      } else if (field.source === 'weekdays') {
        const list = field.type === 'multiselect' ? (selectedValues(raw) ?? []) : [raw];
        weekdays = list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);
      } else if (field.type === 'time') {
        startTime = raw;
      } else if (field.type === 'date') {
        const tag = `${field.id} ${field.label}`;
        if (/开始|起|from|start/i.test(tag)) effectiveFrom = raw;
        else if (/结束|止|until|end/i.test(tag)) effectiveUntil = raw;
        else date = raw;
      } else if (/时长|duration/i.test(`${field.id} ${field.label}`)) {
        const numText = raw.startsWith('other:') ? raw.slice(6).trim().replace(/分钟$/u, '') : raw;
        const parsed = Number(numText);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 720) durationMinutes = parsed;
      }
    }
  }

  // 2. Fill remaining known slots deterministically from originalMessage + catalog
  if (!subjectId) {
    const matched = catalog.subjects.filter((s) => originalMessage.includes(s.name));
    if (matched.length === 1) subjectId = matched[0].id;
  }
  if (!participantIds.length) {
    const matched = catalog.students.filter((s) => s.displayName.length >= 2 && originalMessage.includes(s.displayName));
    if (matched.length) participantIds = matched.map((s) => s.id);
  }
  if (!lessonType) {
    if (/班课|小班/.test(originalMessage)) lessonType = 'GROUP';
    else if (/一对一|1对1/.test(originalMessage)) lessonType = 'ONE_TO_ONE';
    else if (participantIds.length >= 2) lessonType = 'GROUP';
  }
  if (!startTime) startTime = parseTimeFromText(originalMessage);
  if (!durationMinutes) durationMinutes = parseDurationFromText(originalMessage);

  // Verify catalog IDs & business coupling rules strictly
  const subject = catalog.subjects.find((s) => s.id === subjectId);
  const validStudentIds = new Set(catalog.students.map((s) => s.id));
  const uniqueParticipants = [...new Set(participantIds)].filter((id) => validStudentIds.has(id));
  if (!subject || !lessonType || !startTime || !durationMinutes) return undefined;
  if (lessonType === 'ONE_TO_ONE' && uniqueParticipants.length !== 1) return undefined;
  if (lessonType === 'GROUP' && uniqueParticipants.length < 2) return undefined;

  const isRecurring = Boolean(
    effectiveFrom || effectiveUntil || weekdays.length
    || /每周|周期|连排|持续\s*\d+\s*周/.test(originalMessage),
  );

  try {
    if (isRecurring) {
      if (!weekdays.length) weekdays = parseWeekdaysFromText(originalMessage);
      if (!effectiveFrom) {
        effectiveFrom = /下周/.test(originalMessage) ? nextMonday(catalog.today) : catalog.today;
      }
      if (!effectiveUntil) {
        const weeksMatch = originalMessage.match(/(?:持续|连排|排)?\s*(\d{1,2})\s*周/);
        if (weeksMatch) {
          const weeks = Math.max(1, Math.min(26, Number(weeksMatch[1])));
          effectiveUntil = addDays(effectiveFrom, weeks * 7 - 1);
        } else if (/一个月|1个月/.test(originalMessage)) {
          effectiveUntil = addDays(effectiveFrom, 29);
        }
      }
      if (!weekdays.length || !effectiveFrom || !effectiveUntil || effectiveUntil < effectiveFrom) return undefined;

      const command = {
        subjectId: subject.id,
        lessonType,
        participantIds: uniqueParticipants,
        effectiveFrom,
        effectiveUntil,
        plannedStartTime: startTime,
        plannedDurationMinutes: durationMinutes,
        weekdays: [...new Set(weekdays)].sort((a, b) => a - b),
      };
      const rawCandidate = await backendRequest<Record<string, unknown>>(
        `/api/workspaces/${workspaceId}/agent/recurring-schedule-candidates`,
        {
          method: 'POST',
          body: JSON.stringify({
            command,
            sourceMessage: originalMessage,
            idempotencyKey: candidateKey(requestId, 'recurring-fast', command),
          }),
        },
      );
      const candidate = agentCandidateSchema.parse({ ...rawCandidate, kind: 'RECURRING' });
      const conflicts = candidate.kind === 'RECURRING' ? candidate.preview.schedule.conflicts : [];
      const count = candidate.kind === 'RECURRING' ? candidate.preview.schedule.occurrenceCount : 0;
      const answer = conflicts.length > 0
        ? `已按你的补充生成了周期排课预览（共 ${count} 节），但检测到 ${conflicts.length} 节与现有课表存在时间冲突，请先核对下方冲突时间并调整后再确认。`
        : `已按你的补充准备好周期排课候选（共 ${count} 节，${effectiveFrom} 至 ${effectiveUntil}，每次 ${durationMinutes} 分钟）。请在下方核对后点击确认，确认后才会正式写入课表。`;
      return { answer, candidate, candidates: [candidate] };
    }

    // Single lesson fast-path
    if (!date) date = parseSingleDateFromText(originalMessage, catalog.today);
    if (!date) return undefined;
    const command = {
      subjectId: subject.id,
      lessonType,
      participantIds: uniqueParticipants,
      plannedStartAt: `${date}T${startTime}:00+08:00`,
      plannedDurationMinutes: durationMinutes,
    };
    const rawCandidate = await backendRequest<Record<string, unknown>>(
      `/api/workspaces/${workspaceId}/agent/lesson-candidates`,
      {
        method: 'POST',
        body: JSON.stringify({
          command,
          sourceMessage: originalMessage,
          idempotencyKey: candidateKey(requestId, 'lesson-fast', command),
        }),
      },
    );
    const candidate = agentCandidateSchema.parse({ ...rawCandidate, kind: 'LESSON' });
    const studentNames = uniqueParticipants
      .map((id) => catalog.students.find((s) => s.id === id)?.displayName ?? '')
      .filter(Boolean)
      .join('、');
    const answer = `已按你的补充准备好排课候选：${date} ${startTime}，${subject.name}（${lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}，${durationMinutes} 分钟，学生：${studentNames}）。请在下方点击确认，确认后才会正式排上。`;
    return { answer, candidate, candidates: [candidate] };
  } catch {
    // Any backend conflict (e.g. 409 time conflict) or unexpected error safely falls back to the LLM worker.
    return undefined;
  }
}
