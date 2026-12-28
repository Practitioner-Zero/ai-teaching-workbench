import { Check, Grid2x2, List } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import type { LessonView } from '../../api/types'
import { addDays, dateKeyInTimeZone, dayNumber, formatEndTime, formatTime, formatTimeRange, weekdayShort } from '../../lib/format'

const HOUR_HEIGHT = 62

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

// Narrow columns: keep the last two characters (高中数学 -> 数学) like a campus timetable.
function shortSubject(name: string): string {
  const chars = Array.from(name.trim())
  return chars.length > 3 ? chars.slice(-2).join('') : name.trim()
}

export type WeekDisplayStyle = 'grid' | 'list'

export function WeekTimetableGrid({
  startDate,
  selectedDate,
  grouped,
  timeZone,
  displayStyle,
  onDisplayStyleChange,
  selectionMode,
  selectedIds,
  onToggleSelection,
  onSelectDate,
  onOpenDetails,
  onSlotClick,
}: {
  startDate: string
  selectedDate: string
  grouped: Map<string, LessonView[]>
  timeZone: string
  displayStyle: WeekDisplayStyle
  onDisplayStyleChange: (next: WeekDisplayStyle) => void
  selectionMode: boolean
  selectedIds: string[]
  onToggleSelection: (lesson: LessonView) => void
  onSelectDate: (date: string) => void
  onOpenDetails: (lesson: LessonView) => void
  onSlotClick?: (date: string, time: string) => void
}) {
  const reduceMotion = useReducedMotion()
  const dates = Array.from({ length: 7 }, (_, index) => addDays(startDate, index))
  const todayKey = dateKeyInTimeZone(new Date(), timeZone)
  const nowMinutes = parseMinutes(formatTime(new Date().toISOString(), timeZone))

  // Collect all non-cancelled lessons across the 7 days to compute visible hour bounds
  const activeByDate = dates.map((date) =>
    (grouped.get(date) ?? []).filter((lesson) => lesson.status !== 'CANCELLED'),
  )
  const allActive = activeByDate.flat()

  let startHour = 8
  let endHour = 21 // inclusive last slot -> displays 08:00..22:00
  for (const lesson of allActive) {
    const startMin = parseMinutes(formatTime(lesson.plannedStartAt, timeZone))
    const endMin = startMin + (lesson.plannedDurationMinutes || 60)
    const sH = Math.floor(startMin / 60)
    const eH = Math.min(23, Math.ceil(endMin / 60) - 1)
    if (sH < startHour) startHour = Math.max(6, sH)
    if (eH > endHour) endHour = Math.min(23, eH)
  }

  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i)
  const gridHeight = hours.length * HOUR_HEIGHT
  const monthLabel = `${Number(startDate.slice(5, 7))}月`

  return (
    <section className="week-timetable-card" aria-label="本周课程表">
      <div className="week-timetable-head">
        <div className="week-timetable-head-row">
          <div className="week-timetable-title">
            <span>WEEK TIMETABLE</span>
            <h2>本周课程表</h2>
          </div>
          <div className="week-style-switch" role="group" aria-label="周课表展示方式">
            <button
              type="button"
              className={displayStyle === 'grid' ? 'is-active' : ''}
              onClick={() => onDisplayStyleChange('grid')}
            >
              {displayStyle === 'grid' && (
                <motion.span
                  layoutId="week-style-pill"
                  className="week-style-pill"
                  aria-hidden="true"
                  transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 460, damping: 34 }}
                />
              )}
              <Grid2x2 size={13} aria-hidden="true" />
              <span>课表</span>
            </button>
            <button
              type="button"
              className={displayStyle === 'list' ? 'is-active' : ''}
              onClick={() => onDisplayStyleChange('list')}
            >
              {displayStyle === 'list' && (
                <motion.span
                  layoutId="week-style-pill"
                  className="week-style-pill"
                  aria-hidden="true"
                  transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 460, damping: 34 }}
                />
              )}
              <List size={13} aria-hidden="true" />
              <span>列表</span>
            </button>
          </div>
        </div>
        <div className="week-timetable-legend">
          <i className="legend-dot is-oto">一对一</i>
          <i className="legend-dot is-group">班课</i>
          <span className="legend-hint">本周 {allActive.length} 节 · 轻触课块看详情 · 点空白格直接排课</span>
        </div>
      </div>

      {displayStyle === 'grid' && (
        <div className="week-timetable-scroll">
          <div className="week-timetable-header-row">
            <div className="week-timetable-corner">{monthLabel}</div>
            {dates.map((date, idx) => {
              const count = activeByDate[idx].length
              const isSelected = date === selectedDate
              const isToday = date === todayKey
              return (
                <button
                  key={date}
                  type="button"
                  className={`week-timetable-day-col-head ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                  onClick={() => onSelectDate(date)}
                >
                  <span>{weekdayShort(date).replace('周', '')}</span>
                  <b>{dayNumber(date)}</b>
                  {count > 0 && <em aria-label={`${count}节课`} />}
                </button>
              )
            })}
          </div>

          <div className="week-timetable-body" style={{ height: gridHeight }}>
            {/* Left time labels */}
            <div className="week-timetable-axis">
              {hours.map((hour) => (
                <div key={hour} className="week-timetable-axis-cell" style={{ height: HOUR_HEIGHT }}>
                  <span>{String(hour).padStart(2, '0')}</span>
                </div>
              ))}
            </div>

            {/* 7 day columns */}
            <div className="week-timetable-columns">
              {/* Background horizontal hour lines */}
              <div className="week-timetable-hlines" aria-hidden="true">
                {hours.map((hour) => (
                  <div key={hour} style={{ height: HOUR_HEIGHT }} />
                ))}
              </div>

              {dates.map((date, idx) => {
                const dayLessons = activeByDate[idx]
                const isSelected = date === selectedDate
                const isToday = date === todayKey
                const nowTop =
                  isToday && nowMinutes >= startHour * 60 && nowMinutes <= (endHour + 1) * 60
                    ? ((nowMinutes - startHour * 60) / 60) * HOUR_HEIGHT
                    : null

                return (
                  <div
                    key={date}
                    className={`week-timetable-col ${isSelected ? 'is-selected' : ''}`}
                    style={onSlotClick && !selectionMode ? { cursor: 'cell' } : undefined}
                    title={onSlotClick && !selectionMode ? '点击空白时段直接排课' : undefined}
                    onClick={(event) => {
                      onSelectDate(date)
                      if (onSlotClick && !selectionMode) {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const offsetY = Math.max(0, event.clientY - rect.top)
                        const rawMinutes = startHour * 60 + Math.floor((offsetY / HOUR_HEIGHT) * 2) * 30
                        const clamped = Math.min(23 * 60 + 30, Math.max(startHour * 60, rawMinutes))
                        const hh = String(Math.floor(clamped / 60)).padStart(2, '0')
                        const mm = String(clamped % 60).padStart(2, '0')
                        onSlotClick(date, `${hh}:${mm}`)
                      }
                    }}
                  >
                    {nowTop !== null && (
                      <div className="week-timetable-now-line" style={{ top: nowTop }} aria-hidden="true">
                        <i className="week-timetable-now-dot" />
                      </div>
                    )}

                    {dayLessons.map((lesson, lessonIdx) => {
                      const timeText = formatTime(lesson.plannedStartAt, timeZone)
                      const endText = formatEndTime(lesson.plannedStartAt, lesson.plannedDurationMinutes, timeZone)
                      const timeRangeText = formatTimeRange(lesson.plannedStartAt, lesson.plannedDurationMinutes, timeZone, '-')
                      const startMin = parseMinutes(timeText)
                      const durationMin = Math.max(15, lesson.plannedDurationMinutes || 60)
                      const top = Math.max(0, ((startMin - startHour * 60) / 60) * HOUR_HEIGHT)
                      const rawHeight = (durationMin / 60) * HOUR_HEIGHT - 3
                      const height = Math.max(36, rawHeight)
                      const isCompact = height < 52
                      const isTall = height >= 82
                      const isGroup = lesson.lessonType === 'GROUP'
                      const isConfirmed = lesson.status === 'CONFIRMED'
                      const isPicked = selectionMode && selectedIds.includes(lesson.id)
                      const studentText = isGroup
                        ? `${lesson.participants.length}人班`
                        : lesson.participants[0]?.displayName ?? ''

                      return (
                        <motion.button
                          key={lesson.id}
                          type="button"
                          className={`week-timetable-block ${isGroup ? 'is-group' : 'is-oto'} ${isConfirmed ? 'is-confirmed' : ''} ${isPicked ? 'is-picked' : ''} ${isCompact ? 'is-compact' : isTall ? 'is-tall' : 'is-medium'}`}
                          style={{ top, height }}
                          initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.93 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={reduceMotion ? { duration: 0.01 } : { duration: 0.28, delay: Math.min(0.28, idx * 0.028 + lessonIdx * 0.024), ease: [0.16, 1, 0.3, 1] }}
                          title={`${timeRangeText}（${durationMin}分钟） ${lesson.subject.name} · ${lesson.participants.map((s) => s.displayName).join('、')}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (selectionMode) onToggleSelection(lesson)
                            else onOpenDetails(lesson)
                          }}
                        >
                          {isCompact ? (
                            <>
                              <strong className="wt-subject">{shortSubject(lesson.subject.name)}</strong>
                              <small className="wt-time">{timeText}-{endText}</small>
                            </>
                          ) : (
                            <>
                              <small className="wt-time">{timeText}</small>
                              <strong className="wt-subject">{shortSubject(lesson.subject.name)}</strong>
                              {studentText && <span className="wt-student">{studentText}</span>}
                              <small className="wt-end">-{endText}</small>
                              {isTall && <em className="wt-duration">{durationMin}分</em>}
                            </>
                          )}
                          {isConfirmed && (
                            <i className="wt-check" aria-label="已记录">
                              <Check size={8.5} strokeWidth={3} aria-hidden="true" />
                            </i>
                          )}
                        </motion.button>
                      )
                    })}
                  </div>
                )
              })}

              {allActive.length === 0 && (
                <div className="week-timetable-empty-pill" role="status">
                  本周暂无排课 · 点击空白时段、上方「复制上周」或「排一节课」
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
