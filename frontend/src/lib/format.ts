const datePartFormatterCache = new Map<string, Intl.DateTimeFormat>()

function getDatePartFormatter(timeZone: string) {
  let formatter = datePartFormatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
    datePartFormatterCache.set(timeZone, formatter)
  }
  return formatter
}

function getZonedParts(date: Date, timeZone: string) {
  const parts = getDatePartFormatter(timeZone).formatToParts(date)
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)])) as Record<string, number>
}

export function dateKeyInTimeZone(date: Date, timeZone: string) {
  const parts = getZonedParts(date, timeZone)
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
}

export function monthKeyInTimeZone(date: Date, timeZone: string) {
  return dateKeyInTimeZone(date, timeZone).slice(0, 7)
}

export function localDateTimeToIso(dateKey: string, time: string, timeZone: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0)
  let instant = desiredUtc

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = getZonedParts(new Date(instant), timeZone)
    const representedUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
    instant += desiredUtc - representedUtc
  }

  return new Date(instant).toISOString()
}

export function dateRangeToInstants(dateKey: string, timeZone: string) {
  const nextDate = addDays(dateKey, 1)
  return {
    from: localDateTimeToIso(dateKey, '00:00', timeZone),
    to: localDateTimeToIso(nextDate, '00:00', timeZone),
  }
}

export function dateSpanToInstants(fromDate: string, toDateExclusive: string, timeZone: string) {
  return {
    from: localDateTimeToIso(fromDate, '00:00', timeZone),
    to: localDateTimeToIso(toDateExclusive, '00:00', timeZone),
  }
}

export function startOfWeek(dateKey: string, weekStartsOn = 1) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const current = date.getUTCDay() || 7
  const offset = (current - weekStartsOn + 7) % 7
  return addDays(dateKey, -offset)
}

export function monthBounds(dateKey: string) {
  const [year, month] = dateKey.split('-').map(Number)
  const from = `${year}-${String(month).padStart(2, '0')}-01`
  const next = new Date(Date.UTC(year, month, 1))
  const to = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`
  return { from, to }
}

export function dateKeyFromInstant(instant: string, timeZone: string) {
  return dateKeyInTimeZone(new Date(instant), timeZone)
}

export function weekdayShort(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', weekday: 'short' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)))
}

export function dayNumber(dateKey: string) {
  return Number(dateKey.slice(-2))
}

export function addDays(dateKey: string, amount: number) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + amount))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function formatDateHeading(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date(Date.UTC(year, month - 1, day, 12)))
}

export function formatTime(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant))
}

export function formatEndTime(instant: string, durationMinutes: number, timeZone: string) {
  const startMs = new Date(instant).getTime()
  const safeDuration = Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : 60
  return formatTime(new Date(startMs + safeDuration * 60_000).toISOString(), timeZone)
}

export function formatTimeRange(instant: string, durationMinutes: number, timeZone: string, separator = ' - ') {
  return `${formatTime(instant, timeZone)}${separator}${formatEndTime(instant, durationMinutes, timeZone)}`
}

export function formatTimeRangeFromClock(hhmm: string, durationMinutes: number) {
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/)
  if (!match || !Number.isFinite(durationMinutes) || durationMinutes <= 0) return ''
  const startTotal = Number(match[1]) * 60 + Number(match[2])
  const endTotal = startTotal + Math.round(durationMinutes)
  const nextDay = endTotal >= 24 * 60
  const endNorm = ((endTotal % (24 * 60)) + 24 * 60) % (24 * 60)
  const eh = String(Math.floor(endNorm / 60)).padStart(2, '0')
  const em = String(endNorm % 60).padStart(2, '0')
  const sh = String(Number(match[1])).padStart(2, '0')
  return `${sh}:${match[2]} - ${nextDay ? '次日 ' : ''}${eh}:${em}`
}

export function formatDateTimeInput(instant: string, timeZone: string) {
  const parts = getZonedParts(new Date(instant), timeZone)
  return {
    date: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
  }
}

export function formatMinutes(minutes: number) {
  const hours = minutes / 60
  return Number.isInteger(hours) ? `${hours} 小时` : `${hours.toFixed(1)} 小时`
}

export function formatCompactMinutes(minutes: number) {
  const hours = minutes / 60
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`
}

export function formatCurrencyFen(fen?: number | null) {
  if (fen === undefined || fen === null) return '待确认'
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', minimumFractionDigits: fen % 100 === 0 ? 0 : 2 }).format(fen / 100)
}

export function newIdempotencyKey() {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
      const random = Math.floor(Math.random() * 16)
      const value = character === 'x' ? random : (random & 0x3) | 0x8
      return value.toString(16)
    })
}
