import { dateKeyInTimeZone, localDateTimeToIso } from './format'

export function currentDateTimeInTimeZone(timeZone?: string): { date: string; time: string; dateTime: string } {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  const now = new Date()
  const date = dateKeyInTimeZone(now, tz)
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now)
  return { date, time, dateTime: `${date} ${time}` }
}

export function isPastDate(dateStr: string, timeZone?: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  return dateStr < dateKeyInTimeZone(new Date(), tz)
}

export function isPastDateTime(dateStr: string, timeStr?: string, timeZone?: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  const today = dateKeyInTimeZone(new Date(), tz)
  if (dateStr < today) return true
  if (dateStr > today) return false
  if (!timeStr || !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr)) return false
  const iso = localDateTimeToIso(dateStr, timeStr, tz)
  const ts = Date.parse(iso)
  return Number.isFinite(ts) && ts < Date.now()
}

export function isPastIso(iso?: string | null): boolean {
  if (!iso) return false
  const ts = Date.parse(iso)
  return Number.isFinite(ts) && ts < Date.now()
}

export function formatPastLessonWarning(dateStr: string, timeStr?: string, timeZone?: string): string {
  const now = currentDateTimeInTimeZone(timeZone)
  const chosen = timeStr ? `${dateStr} ${timeStr}` : dateStr
  if (isPastDate(dateStr, timeZone)) {
    return `所选日期（${chosen}）早于今天（${now.date}），请确认不是填错日期；如果是补录已上完的课程，请二次确认后继续。`
  }
  return `所选时间（${chosen}）早于当前时间（今天 ${now.date} ${now.time}）；如果是补录已上完的课程，请二次确认后继续。`
}
