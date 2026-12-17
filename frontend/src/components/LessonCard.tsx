import type { LessonView } from '../api/types'
import { Check, ChevronRight } from 'lucide-react'
import { dateKeyFromInstant, formatEndTime, formatTime } from '../lib/format'
import { getLessonStage, lessonStageLabel } from '../lib/lessonPresentation'
import { useNow } from '../lib/useNow'

export function LessonCard({
  lesson,
  timeZone,
  showDate = false,
  selectionMode = false,
  selected = false,
  onToggleSelection,
  onConfirm,
  onEdit,
  onCancel,
  onEndRecurring,
  onOpenDetails,
}: {
  lesson: LessonView
  timeZone: string
  showDate?: boolean
  selectionMode?: boolean
  selected?: boolean
  onToggleSelection?: (lesson: LessonView) => void
  onConfirm?: (lesson: LessonView) => void
  onEdit?: (lesson: LessonView) => void
  onCancel?: (lesson: LessonView) => void
  onEndRecurring?: (lesson: LessonView) => void
  onOpenDetails?: (lesson: LessonView) => void
}) {
  const now = useNow()
  const stage = getLessonStage(lesson, now)
  const participantNames = lesson.participants.map((student) => student.displayName).join('、')
  const canConfirm = stage === 'awaitingRecord' && Boolean(onConfirm)
  const canManage = lesson.status === 'SCHEDULED' && (Boolean(onEdit) || Boolean(onCancel) || Boolean(onEndRecurring && lesson.recurringScheduleId))

  return (
    <article className={`lesson-card ${selected ? 'is-selected' : ''}`}>
      {selectionMode && stage === 'awaitingRecord' && (
        <label className="lesson-selection">
          <input type="checkbox" checked={selected} onChange={() => onToggleSelection?.(lesson)} />
          <span>选择</span>
        </label>
      )}
      <div className="lesson-clock">
        {showDate && <span>{dateKeyFromInstant(lesson.plannedStartAt, timeZone).slice(5).replace('-', '/')}</span>}
        <b>{formatTime(lesson.plannedStartAt, timeZone)}</b>
        <em className="lesson-clock-end">- {formatEndTime(lesson.plannedStartAt, lesson.plannedDurationMinutes, timeZone)}</em>
        <span>{lesson.plannedDurationMinutes} 分钟</span>
      </div>
      <div className="lesson-card-copy">
        <div className="lesson-card-title">
          <b>{lesson.subject.name}</b>
          <span className={`status status-${lesson.status.toLowerCase()}`}>
            {lessonStageLabel[stage]}
          </span>
        </div>
        <p>{lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : `班课 · ${lesson.participants.length} 人`} · {participantNames}</p>
      </div>
      {!selectionMode && (canConfirm || canManage || onOpenDetails) && (
        <div className="lesson-actions">
          {onOpenDetails && <button className="lesson-action" type="button" onClick={() => onOpenDetails(lesson)}>详情<ChevronRight size={14} aria-hidden="true" /></button>}
          {canConfirm && <button className="lesson-action primary" type="button" onClick={() => onConfirm?.(lesson)}><Check size={14} strokeWidth={2.3} aria-hidden="true" />记录上课结果</button>}
          {!onOpenDetails && onEdit && lesson.status === 'SCHEDULED' && <button className="lesson-action" type="button" onClick={() => onEdit(lesson)}>调整</button>}
          {!onOpenDetails && onCancel && lesson.status === 'SCHEDULED' && <button className="lesson-action danger" type="button" onClick={() => onCancel(lesson)}>取消</button>}
          {!onOpenDetails && onEndRecurring && lesson.status === 'SCHEDULED' && lesson.recurringScheduleId && <button className="lesson-action" type="button" onClick={() => onEndRecurring(lesson)}>结束周期</button>}
        </div>
      )}
    </article>
  )
}
