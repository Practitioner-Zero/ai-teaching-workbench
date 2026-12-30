import type { BackendRequest } from './backend-client.js';
import { projectTeachingSummary } from '../domain/teaching-summary.js';
type LessonDetail = {
  lesson: { subject: { name: string }; lessonType: string; participants: Array<{ displayName: string }> };
  workHourRecord: {
    accountingOccurredAt: string;
    countedMinutes: number;
    obligationMinutes: number;
    performanceMinutes: number;
  };
  performancePay: { amountFen?: number | null; calculationStatus: string };
};

type SalaryMonthResponse = {
  details: LessonDetail[];
};

type PendingLesson = {
  id: string;
  subject: { id: string; name: string };
  lessonType: "ONE_TO_ONE" | "GROUP";
  participants: Array<{ id: string; displayName: string }>;
  plannedStartAt: string;
  plannedDurationMinutes: number;
  status: string;
  version: number;
};


export function createTeachingData(backendFetch: BackendRequest) {
async function loadTeachingSummary(workspaceId: string, range: "THIS_WEEK" | "THIS_MONTH") {
  const bootstrap = await backendFetch<{ workspace: { timezone: string } }>(`/api/workspaces/${workspaceId}/bootstrap`);
  const today = dateInTimeZone(bootstrap.workspace.timezone);
  const from = range === "THIS_WEEK" ? mondayOf(today) : today.slice(0, 8) + "01";
  const to = range === "THIS_WEEK" ? addDays(from, 6) : lastDayOfMonth(today);
  const months = Array.from(new Set([from.slice(0, 7), to.slice(0, 7)]));
  const monthResponses = await Promise.all(months.map((month) => backendFetch<SalaryMonthResponse>(
    `/api/workspaces/${workspaceId}/salary-months/${month}`,
  )));
  return projectTeachingSummary(monthResponses.flatMap((item) => item.details), from, to, range);
}

async function loadWorkspaceCatalog(workspaceId: string) {
  const bootstrap = await backendFetch<{
    workspace: { timezone: string };
    students: Array<{ id: string; displayName: string; grade?: string | null; disambiguationNote?: string | null; status: string }>;
    subjects: Array<{ id: string; name: string; status: string }>;
  }>(`/api/workspaces/${workspaceId}/bootstrap`);
  return {
    timezone: bootstrap.workspace.timezone,
    today: dateInTimeZone(bootstrap.workspace.timezone),
    students: bootstrap.students
      .filter((item) => item.status === "ACTIVE")
      .map((item) => ({
        id: item.id,
        displayName: item.displayName,
        grade: item.grade ?? undefined,
        disambiguationNote: item.disambiguationNote ?? undefined,
        status: item.status,
      })),
    subjects: bootstrap.subjects.filter((item) => item.status === "ACTIVE"),
  };
}

async function loadPendingLessons(workspaceId: string) {
  const bootstrap = await backendFetch<{ workspace: { timezone: string } }>(`/api/workspaces/${workspaceId}/bootstrap`);
  const today = dateInTimeZone(bootstrap.workspace.timezone);
  const dashboard = await backendFetch<{ lessons: PendingLesson[] }>(`/api/workspaces/${workspaceId}/dashboard?date=${today}`);
  return {
    date: today,
    lessons: dashboard.lessons.filter((lesson) => lesson.status === "SCHEDULED").map((lesson) => ({
      id: lesson.id,
      expectedVersion: lesson.version,
      subject: lesson.subject.name,
      lessonType: lesson.lessonType,
      plannedStartAt: lesson.plannedStartAt,
      plannedDurationMinutes: lesson.plannedDurationMinutes,
      participants: lesson.participants,
    })),
  };
}

async function loadScheduledLessons(
  workspaceId: string,
  query: "THIS_WEEK" | "NEXT_WEEK" | "THIS_MONTH" | { range?: "THIS_WEEK" | "NEXT_WEEK" | "THIS_MONTH"; date?: string; fromDate?: string; toDate?: string },
) {
  const bootstrap = await backendFetch<{ workspace: { timezone: string } }>(`/api/workspaces/${workspaceId}/bootstrap`);
  const today = dateInTimeZone(bootstrap.workspace.timezone);
  const thisMonday = mondayOf(today);
  const opts = typeof query === "string" ? { range: query } : query;
  let from: string;
  let to: string;
  let label: string;
  if (opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    from = opts.date;
    to = opts.date;
    label = opts.date;
  } else if (opts.fromDate && opts.toDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.fromDate) && /^\d{4}-\d{2}-\d{2}$/.test(opts.toDate)) {
    from = opts.fromDate;
    to = opts.toDate;
    label = `${opts.fromDate}~${opts.toDate}`;
  } else {
    const range = opts.range ?? "THIS_WEEK";
    from = range === "THIS_MONTH" ? today.slice(0, 8) + "01" : range === "NEXT_WEEK" ? addDays(thisMonday, 7) : thisMonday;
    to = range === "THIS_MONTH" ? lastDayOfMonth(today) : addDays(from, 6);
    label = range === "THIS_WEEK" ? "本周" : range === "NEXT_WEEK" ? "下周" : "本月";
  }
  const lessons = await backendFetch<PendingLesson[]>(`/api/workspaces/${workspaceId}/lessons?from=${from}T00:00:00%2B08:00&to=${to}T23:59:59%2B08:00`);
  return {
    range: label,
    from,
    to,
    lessons: lessons.filter((lesson) => lesson.status === "SCHEDULED").map((lesson) => ({
      id: lesson.id, expectedVersion: lesson.version, subject: lesson.subject, lessonType: lesson.lessonType,
      participants: lesson.participants, plannedStartAt: lesson.plannedStartAt, plannedDurationMinutes: lesson.plannedDurationMinutes,
    })),
  };
}


return { loadTeachingSummary, loadWorkspaceCatalog, loadPendingLessons, loadScheduledLessons };
}
function dateInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts();
  const value = (part: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === part)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function mondayOf(date: string) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
}

function lastDayOfMonth(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
