import crypto from 'node:crypto';
import { selectedValues } from '../../../shared/clarification.js';
import type { AgentCandidate, AgentClarification, ClarificationAnswer } from './agent.contracts.js';
import type { BackendRequest } from '../infrastructure/backend-client.js';
import { agentCandidateSchema, candidateKey } from '../orchestration/tool-results.js';
import { buildScheduleClarification, type ScheduleMissingField } from './schedule-clarification.js';
import { prepareClarification } from './clarification-policy.js';

type Catalog = {
  timezone: string;
  today: string;
  students: Array<{ id: string; displayName: string; grade?: string | null; disambiguationNote?: string | null }>;
  subjects: Array<{ id: string; name: string }>;
};

const KNOWN_SUBJECT_ROOTS = [
  '语文', '数学', '英语', '物理', '化学', '生物', '政治', '历史', '地理',
  '科学', '道德与法治', '信息科技', '奥数', '作文', '阅读', '口语', '雅思', '托福',
  '美术', '音乐', '钢琴', '书法', '围棋', '体育',
];

function matchSubjectFromText(
  text: string,
  subjects: Catalog['subjects'],
): { subject?: Catalog['subjects'][number]; uncreatedSubject?: string } {
  const exact = subjects.filter((s) => s.name && text.includes(s.name));
  if (exact.length === 1) return { subject: exact[0] };
  if (exact.length > 1) return {};

  const mentionedRoots = KNOWN_SUBJECT_ROOTS.filter((root) => text.includes(root));
  if (mentionedRoots.length === 1) {
    const root = mentionedRoots[0];
    const fuzzy = subjects.filter((s) => s.name.includes(root));
    if (fuzzy.length === 1) return { subject: fuzzy[0] };
    if (fuzzy.length === 0) return { uncreatedSubject: root };
  }
  return {};
}

function formatChineseDateWithWeekday(isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return `${year}年${month}月${day}日（${weekdays[date.getUTCDay()]}）`;
}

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

function parseSingleDateFromText(text: string, today: string): { date: string; label?: string } | undefined {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return { date: iso[1] };
  const md = text.match(/(\d{1,2})月(\d{1,2})[日号]/);
  if (md) {
    const year = today.slice(0, 4);
    const m = Number(md[1]);
    const d = Number(md[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { date: `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
    }
  }
  if (text.includes('大后天')) return { date: addDays(today, 3), label: '大后天' };
  if (text.includes('后天')) return { date: addDays(today, 2), label: '后天' };
  if (text.includes('明天')) return { date: addDays(today, 1), label: '明天' };
  if (text.includes('今天')) return { date: today, label: '今天' };
  const weekMatch = text.match(/(下周|本周|这周)([一二三四五六日天])/);
  if (weekMatch) {
    const dayMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
    const targetDay = dayMap[weekMatch[2]];
    const todayDate = new Date(`${today}T12:00:00Z`);
    const currentDay = todayDate.getUTCDay() === 0 ? 7 : todayDate.getUTCDay();
    const monday = addDays(today, 1 - currentDay);
    const offset = (weekMatch[1] === '下周' ? 7 : 0) + (targetDay - 1);
    return { date: addDays(monday, offset), label: `${weekMatch[1]}${weekMatch[2]}` };
  }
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
    const { subject: matchedSubject } = matchSubjectFromText(originalMessage, catalog.subjects);
    if (matchedSubject) subjectId = matchedSubject.id;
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
    if (!date) date = parseSingleDateFromText(originalMessage, catalog.today)?.date;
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

const SINGLE_SCHEDULE_INTENT_RE = /(?:排课|排一节|排节|排个|上节.{0,8}课|上一节.{0,8}课|要上.{0,6}课|约一节|约节)/;
const NON_FAST_SCHEDULE_RE = /(?:并且|同时|顺便|另外|再帮我|还要|以及|，再|然后帮我|每周|周期|连排|持续\s*\d+\s*周|改课|调课|取消|推迟|提前|删除|记课|上完|课时|课酬|工资|薪资|底薪|绩效|规则|记住|新增|添加|归档|写代码|代码|编程|python|java|sql|股票|基金|天气|写诗|翻译|解题)/i;

/**
 * Deterministic fast-path for initial single-lesson scheduling requests (0 LLM calls).
 * - If required fields are missing or the requested subject is not yet in catalog, immediately
 *   returns a clear explanation + validated ClarificationForm (< 100ms).
 * - If all required fields are present and valid (and not a past date), immediately creates
 *   the lesson candidate card (< 150ms).
 * - Falls back cleanly to the LLM for ambiguous, multi-lesson, recurring, or unknown-student inputs.
 */
export async function tryDeterministicInitialScheduleFastPath(params: {
  workspaceId: string;
  requestId: string;
  message: string;
  catalog: Catalog;
  backendRequest: BackendRequest;
}): Promise<{
  answer: string;
  candidate?: AgentCandidate;
  candidates: AgentCandidate[];
  clarification?: AgentClarification;
} | undefined> {
  const { workspaceId, requestId, message, catalog, backendRequest } = params;
  const text = message.trim();
  if (!text || text.length > 140) return undefined;
  if (!SINGLE_SCHEDULE_INTENT_RE.test(text) || NON_FAST_SCHEDULE_RE.test(text)) return undefined;
  if (!catalog.subjects.length || !catalog.students.length) return undefined;

  // If the user explicitly names a student after "给/帮" that is NOT in catalog, fall back to LLM student creation flow.
  const namedStudentHint = text.match(/(?:给|帮)([\u4e00-\u9fa5]{2,4})(?:排|上|约)/);
  const matchedStudents = catalog.students.filter((s) => s.displayName.length >= 2 && text.includes(s.displayName));
  if (namedStudentHint && !matchedStudents.some((s) => namedStudentHint[1].includes(s.displayName) || s.displayName.includes(namedStudentHint[1]))) {
    return undefined;
  }

  const parsedDate = parseSingleDateFromText(text, catalog.today);
  const date = parsedDate?.date;
  // Let LLM handle past-date backfill confirmation flow.
  if (date && date < catalog.today) return undefined;

  const { subject, uncreatedSubject } = matchSubjectFromText(text, catalog.subjects);
  const participantIds = matchedStudents.map((s) => s.id);
  let lessonType: 'ONE_TO_ONE' | 'GROUP' | undefined;
  if (/班课|小班/.test(text)) lessonType = 'GROUP';
  else if (/一对一|1对1/.test(text)) lessonType = 'ONE_TO_ONE';
  else if (participantIds.length >= 2) lessonType = 'GROUP';

  const startTime = parseTimeFromText(text);
  const durationMinutes = parseDurationFromText(text);

  const missing: ScheduleMissingField[] = [];
  if (!subject) missing.push('subject');
  if (!participantIds.length || (lessonType === 'GROUP' && participantIds.length < 2)) missing.push('students');
  if (!lessonType) missing.push('lessonType');
  if (!date) missing.push('date');
  if (!startTime) missing.push('time');
  if (!durationMinutes) missing.push('duration');

  if (missing.length > 0 || uncreatedSubject) {
    try {
      const labelSubject = subject?.name ?? (uncreatedSubject ? `${uncreatedSubject}课` : '新课程');
      const itemLabel = parsedDate?.label ? `${parsedDate.label}${labelSubject}` : labelSubject;
      const generated = buildScheduleClarification([{ label: itemLabel, missing }]);
      const prepared = prepareClarification(generated, catalog);
      const clarification: AgentClarification = { ...prepared, questionId: crypto.randomUUID() };

      const parts: string[] = [];
      if (date) {
        const prefix = parsedDate?.label ? `${parsedDate.label}是 ` : '上课日期为 ';
        parts.push(`${prefix}**${formatChineseDateWithWeekday(date)}**。`);
      }
      if (uncreatedSubject) {
        parts.push(`当前科目目录里还没有「${uncreatedSubject}」，暂时不能按${uncreatedSubject}排课；你可以先到「我的 → 科目管理」添加${uncreatedSubject}，或在下方直接选择已有科目。`);
      } else if (subject) {
        parts.push(`已匹配到现有科目「${subject.name}」。`);
      }
      parts.push('请在下方补充剩余排课信息，填好后我立刻为你生成待确认的排课候选。');
      return { answer: parts.join('\n\n'), candidates: [], clarification };
    } catch {
      return undefined;
    }
  }

  // All 6 fields are present and valid: create the lesson candidate directly (0 LLM calls).
  if (!subject || !lessonType || !date || !startTime || !durationMinutes) return undefined;
  if (lessonType === 'ONE_TO_ONE' && participantIds.length !== 1) return undefined;
  if (lessonType === 'GROUP' && participantIds.length < 2) return undefined;

  try {
    const command = {
      subjectId: subject.id,
      lessonType,
      participantIds,
      plannedStartAt: `${date}T${startTime}:00+08:00`,
      plannedDurationMinutes: durationMinutes,
    };
    const rawCandidate = await backendRequest<Record<string, unknown>>(
      `/api/workspaces/${workspaceId}/agent/lesson-candidates`,
      {
        method: 'POST',
        body: JSON.stringify({
          command,
          sourceMessage: text,
          idempotencyKey: candidateKey(requestId, 'lesson-init-fast', command),
        }),
      },
    );
    const candidate = agentCandidateSchema.parse({ ...rawCandidate, kind: 'LESSON' });
    const studentNames = matchedStudents.map((s) => s.displayName).join('、');
    const answer = `已为你准备好排课候选：${formatChineseDateWithWeekday(date)} ${startTime}，${subject.name}（${lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}，${durationMinutes} 分钟，学生：${studentNames}）。请在下方核对并点击确认，确认后才会正式写入课表。`;
    return { answer, candidate, candidates: [candidate] };
  } catch {
    return undefined;
  }
}
