import type { LessonView } from '../api/types'

export function getLessonStage(lesson: LessonView, now: number) {
  if (lesson.status === 'CONFIRMED') return 'recorded'
  if (lesson.status === 'CANCELLED') return 'cancelled'
  if (lesson.status === 'EXCEPTION_PENDING') return 'exception'
  const start = Date.parse(lesson.plannedStartAt)
  if (now < start) return 'upcoming'
  return now < start + lesson.plannedDurationMinutes * 60_000 ? 'ongoing' : 'awaitingRecord'
}

export const lessonStageLabel = {
  upcoming: '未开始',
  ongoing: '进行中',
  awaitingRecord: '已结束 · 待记录',
  recorded: '已记录',
  cancelled: '已取消',
  exception: '已保存 · 待处理',
} as const
