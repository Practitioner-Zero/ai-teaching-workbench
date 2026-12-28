import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { LessonView } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { addDays, dateKeyFromInstant, dateSpanToInstants, formatTime, formatTimeRange, localDateTimeToIso, newIdempotencyKey, weekdayShort } from '../../lib/format'

interface CopyLastWeekSheetProps {
  open: boolean
  workspaceId: string
  weekStartDate: string
  timeZone: string
  currentWeekLessons: LessonView[]
  onClose: () => void
  onCopied: (createdCount: number) => void
}

interface CopyCandidate {
  source: LessonView
  targetDate: string
  targetStartTime: string
  targetStartIso: string
  targetEndMs: number
  hasConflict: boolean
}

export function CopyLastWeekSheet({
  open,
  workspaceId,
  weekStartDate,
  timeZone,
  currentWeekLessons,
  onClose,
  onCopied,
}: CopyLastWeekSheetProps) {
  const queryClient = useQueryClient()
  const prevWeekStart = addDays(weekStartDate, -7)
  const prevSpan = useMemo(() => dateSpanToInstants(prevWeekStart, weekStartDate, timeZone), [prevWeekStart, weekStartDate, timeZone])

  const prevLessonsQuery = useQuery({
    queryKey: ['workspace', workspaceId, 'copy-last-week', prevSpan.from, prevSpan.to],
    queryFn: () => lessonApi.list(workspaceId, prevSpan.from, prevSpan.to),
    enabled: open,
  })

  const activeCurrentIntervals = useMemo(() => {
    return currentWeekLessons
      .filter((lesson) => lesson.status !== 'CANCELLED')
      .map((lesson) => {
        const startMs = Date.parse(lesson.plannedStartAt)
        const endMs = startMs + (lesson.plannedDurationMinutes || 60) * 60_000
        return { startMs, endMs }
      })
  }, [currentWeekLessons])

  const candidates = useMemo<CopyCandidate[]>(() => {
    const prevActive = (prevLessonsQuery.data ?? [])
      .filter((lesson) => lesson.status !== 'CANCELLED')
      .sort((a, b) => a.plannedStartAt.localeCompare(b.plannedStartAt))
    return prevActive.map((source) => {
      const sourceDate = dateKeyFromInstant(source.plannedStartAt, timeZone)
      const targetDate = addDays(sourceDate, 7)
      const targetStartTime = formatTime(source.plannedStartAt, timeZone)
      const targetStartIso = localDateTimeToIso(targetDate, targetStartTime, timeZone)
      const startMs = Date.parse(targetStartIso)
      const targetEndMs = startMs + (source.plannedDurationMinutes || 60) * 60_000
      const hasConflict = activeCurrentIntervals.some((slot) => startMs < slot.endMs && targetEndMs > slot.startMs)
      return { source, targetDate, targetStartTime, targetStartIso, targetEndMs, hasConflict }
    })
  }, [activeCurrentIntervals, prevLessonsQuery.data, timeZone])

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setSelectedIds(candidates.filter((c) => !c.hasConflict).map((c) => c.source.id))
  }, [open, candidates])

  function toggleId(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  async function handleCopy() {
    const chosen = candidates.filter((c) => selectedIds.includes(c.source.id))
    if (chosen.length === 0 || busy) return
    setBusy(true)
    setError('')
    let created = 0
    try {
      for (const item of chosen) {
        await lessonApi.create(
          workspaceId,
          {
            subjectId: item.source.subject.id,
            lessonType: item.source.lessonType,
            participantIds: item.source.participants.map((p) => p.id),
            plannedStartAt: item.targetStartIso,
            plannedDurationMinutes: item.source.plannedDurationMinutes,
          },
          newIdempotencyKey(),
        )
        created += 1
      }
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      onClose()
      onCopied(created)
    } catch (cause) {
      if (created > 0) {
        await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      }
      setError(`${created > 0 ? `已复制 ${created} 节，其余失败：` : ''}${getRequestError(cause).message}`)
    } finally {
      setBusy(false)
    }
  }

  const weekLabel = `${weekStartDate.slice(5).replace('-', '.')} 至 ${addDays(weekStartDate, 6).slice(5).replace('-', '.')}`

  return (
    <BottomSheet
      open={open}
      title="复制上周课表"
      description={`将上周课程一键搬到本周（${weekLabel}），冲突时段已自动取消勾选`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <button
          className="primary-button"
          type="button"
          disabled={busy || selectedIds.length === 0}
          onClick={() => void handleCopy()}
        >
          {busy ? '正在复制课表…' : `一键复制到本周（${selectedIds.length} 节）`}
        </button>
      }
    >
      <div className="form-grid">
        {prevLessonsQuery.isPending && <p className="queue-note">正在读取上周课表…</p>}
        {prevLessonsQuery.isError && <p className="inline-error" role="alert">{getRequestError(prevLessonsQuery.error).message}</p>}
        {prevLessonsQuery.isSuccess && candidates.length === 0 && (
          <p className="queue-note">上周（{prevWeekStart.slice(5).replace('-', '.')} 起）暂无可复制的课程。</p>
        )}
        {candidates.length > 0 && (
          <div className="student-choice-list">
            {candidates.map((item) => {
              const checked = selectedIds.includes(item.source.id)
              const students = item.source.participants.map((p) => p.displayName).join('、')
              return (
                <button
                  key={item.source.id}
                  type="button"
                  className={checked ? 'student-choice selected' : 'student-choice'}
                  aria-pressed={checked}
                  disabled={busy}
                  onClick={() => toggleId(item.source.id)}
                >
                  <span className="choice-check" aria-hidden="true">{checked ? '✓' : ''}</span>
                  <span>
                    <b>
                      {weekdayShort(item.targetDate)} {item.targetDate.slice(5).replace('-', '/')} ·{' '}
                      {formatTimeRange(item.targetStartIso, item.source.plannedDurationMinutes, timeZone, '-')} · {item.source.subject.name}
                    </b>
                    <small>
                      {students} · {item.source.plannedDurationMinutes}分钟
                      {item.hasConflict ? ' · 本周该时段已有课（冲突）' : ''}
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {error && <div className="inline-error" role="alert"><b>{error}</b></div>}
      </div>
    </BottomSheet>
  )
}
