import type { LessonView } from '../../api/types'
import { toast } from 'sonner'
import { BottomSheet } from '../../components/BottomSheet'
import { formatDateTimeInput, formatTimeRange } from '../../lib/format'
import { getLessonStage, lessonStageLabel } from '../../lib/lessonPresentation'
import { useNow } from '../../lib/useNow'

export function LessonDetailSheet({ lesson, timeZone, onClose, onConfirm, onEdit, onCancel, onEndRecurring, onCopy }: { lesson?: LessonView; timeZone: string; onClose: () => void; onConfirm?: (lesson: LessonView) => void; onEdit?: (lesson: LessonView) => void; onCancel?: (lesson: LessonView) => void; onEndRecurring?: (lesson: LessonView) => void; onCopy?: (lesson: LessonView) => void }) {
  const now = useNow()
  if (!lesson) return null
  const stage = getLessonStage(lesson, now)
  const dateTime = formatDateTimeInput(lesson.plannedStartAt, timeZone)
  const timeRange = formatTimeRange(lesson.plannedStartAt, lesson.plannedDurationMinutes, timeZone)
  const canManage = lesson.status === 'SCHEDULED'
  return (
    <BottomSheet open title="课程详情" description={`${dateTime.date} · ${timeRange} · ${lesson.plannedDurationMinutes} 分钟`} onClose={onClose} footer={canManage || onCopy ? <>{canManage && <div className="detail-actions">
      {onConfirm && (stage === 'awaitingRecord' || stage === 'ongoing') && <button className="primary-button" type="button" onClick={() => { onClose(); onConfirm(lesson) }}>{stage === 'ongoing' ? '提前结束并记录' : '记录上课结果'}</button>}
      {onEdit && <button className="secondary-button" type="button" onClick={() => { onClose(); onEdit(lesson) }}>调整排课</button>}
      {onCancel && <button className="secondary-button danger-button" type="button" onClick={() => { onClose(); onCancel(lesson) }}>取消课程</button>}
    </div>}{onCopy && <button className="secondary-button detail-copy-action" type="button" onClick={() => { onClose(); onCopy(lesson); toast.success('课程资料已带入，接着确认时间即可') }}>复制排课</button>}</> : undefined}>
      <section className="lesson-detail-sheet">
        <div className="detail-status-line"><span>当前状态</span><b className={`status status-${lesson.status.toLowerCase()}`}>{lessonStageLabel[stage]}</b></div>
        <dl>
          <div><dt>科目</dt><dd>{lesson.subject.name}</dd></div>
          <div><dt>上课时段</dt><dd>{dateTime.date} {timeRange}</dd></div>
          <div><dt>授课形式</dt><dd>{lesson.lessonType === 'ONE_TO_ONE' ? '1 对 1' : `班课 · ${lesson.participants.length} 人`}</dd></div>
          <div><dt>学生</dt><dd>{lesson.participants.map((student) => student.displayName).join('、') || '未记录学生'}</dd></div>
          <div><dt>课程来源</dt><dd>{lesson.source === 'RECURRING' ? '周期排课生成' : '手工排课'}</dd></div>
          <div><dt>计划时长</dt><dd>{lesson.plannedDurationMinutes} 分钟</dd></div>
        </dl>
        {lesson.recurringScheduleId && onEndRecurring && canManage && <button className="detail-recurring-action" type="button" onClick={() => { onClose(); onEndRecurring(lesson) }}>结束后续周期排课</button>}
        {lesson.status === 'CONFIRMED' && <p className="detail-note">这节课已完成课后确认。实际授课时长、义务课时和绩效课酬请在统计台账中展开查看。</p>}
        {lesson.status === 'EXCEPTION_PENDING' && <p className="detail-note">上课结果已保存，课时核算仍待处理。请在课时统计中查看原因，不要重复记录。</p>}
      </section>
    </BottomSheet>
  )
}
