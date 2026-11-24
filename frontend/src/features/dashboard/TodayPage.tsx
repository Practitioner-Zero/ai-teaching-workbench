import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { Check, Pencil } from 'lucide-react'
import { dashboardApi, lessonApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { LessonCard } from '../../components/LessonCard'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { addDays, dateKeyInTimeZone, dateKeyFromInstant, dateSpanToInstants, formatCompactMinutes, formatCurrencyFen, formatDateHeading } from '../../lib/format'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { ConfirmLessonSheet } from '../lessons/ConfirmLessonSheet'
import { LessonDetailSheet } from '../lessons/LessonDetailSheet'
import { CreateLessonSheet } from '../lessons/CreateLessonSheet'
import { getLessonStage } from '../../lib/lessonPresentation'
import { useNow } from '../../lib/useNow'

export function TodayPage() {
  const { workspaceId } = useWorkspace()
  if (!workspaceId) return <WorkspaceRequired />
  return <TodayContent workspaceId={workspaceId} />
}

function TodayContent({ workspaceId }: { workspaceId: string }) {
  const now = useNow()
  const reduceMotion = useReducedMotion()
  const [createOpen, setCreateOpen] = useState(false)
  const [createDate, setCreateDate] = useState<string>()
  const [createTemplate, setCreateTemplate] = useState<LessonView>()
  const [createdLesson, setCreatedLesson] = useState<LessonView>()
  const [showAllPending, setShowAllPending] = useState(false)
  const [recordHint, setRecordHint] = useState('')
  const [confirmingLesson, setConfirmingLesson] = useState<LessonView>()
  const [detailLesson, setDetailLesson] = useState<LessonView>()
  const bootstrapQuery = useQuery({ queryKey: queryKeys.bootstrap(workspaceId), queryFn: () => workspaceApi.getBootstrap(workspaceId) })
  const date = bootstrapQuery.data ? dateKeyInTimeZone(new Date(now), bootstrapQuery.data.workspace.timezone) : undefined
  const dashboardQuery = useQuery({
    queryKey: date ? queryKeys.dashboard(workspaceId, date) : ['workspace', workspaceId, 'dashboard', 'waiting'],
    queryFn: () => dashboardApi.getByDate(workspaceId, date!),
    enabled: Boolean(date),
  })
  const followUpRange = date && bootstrapQuery.data ? dateSpanToInstants(addDays(date, -7), addDays(date, 8), bootstrapQuery.data.workspace.timezone) : undefined
  const followUpQuery = useQuery({
    queryKey: followUpRange ? queryKeys.lessonRange(workspaceId, followUpRange.from, followUpRange.to) : ['workspace', workspaceId, 'follow-up-lessons', 'waiting'],
    queryFn: () => lessonApi.list(workspaceId, followUpRange!.from, followUpRange!.to),
    enabled: Boolean(followUpRange),
  })

  if (bootstrapQuery.isPending) return <LoadingState label="正在读取教师工作区…" />
  if (bootstrapQuery.isError) {
    const error = getRequestError(bootstrapQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} />
  }
  if (!bootstrapQuery.data || !date) return <ErrorState message="教师工作区返回了空数据。" />
  if (dashboardQuery.isPending) return <LoadingState />
  if (dashboardQuery.isError) {
    const error = getRequestError(dashboardQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => { bootstrapQuery.refetch(); dashboardQuery.refetch() }} />
  }
  if (!dashboardQuery.data) return <ErrorState message="今日工作台返回了空数据。" />

  const dashboard = dashboardQuery.data
  const month = dashboard.monthSummary
  const lessons = [...dashboard.lessons].sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const followUpLessons = (followUpQuery.data ?? []).filter((lesson) => lesson.status === 'SCHEDULED')
  const overdueLessons = followUpLessons.filter((lesson) => getLessonStage(lesson, now) === 'awaitingRecord').sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const upcomingLessons = followUpLessons.filter((lesson) => new Date(lesson.plannedStartAt).getTime() > now).sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const obligationPercent = month.obligationTargetMinutes > 0 ? Math.min(100, Math.round(month.obligationMinutes / month.obligationTargetMinutes * 100)) : 0
  const createdLessonDate = createdLesson ? dateKeyFromInstant(createdLesson.plannedStartAt, dashboard.timezone) : undefined

  function openCreateLesson(targetDate: string, templateLesson?: LessonView) {
    setCreateDate(targetDate)
    setCreateTemplate(templateLesson)
    setCreateOpen(true)
  }

  return (
    <>
      <section className="greeting">
        <div><p className="eyebrow">{formatDateHeading(date)}</p><h1>今天的课</h1></div>
        <div className="avatar" aria-hidden="true">师</div>
      </section>
      <section className="daily-actions" aria-label="日常操作">
        <button className="primary-button" type="button" onClick={() => openCreateLesson(date)}><Pencil size={17} strokeWidth={2} />排一节课</button>
        <button className="secondary-button" type="button" disabled={followUpQuery.isPending || followUpQuery.isError} onClick={() => { if (overdueLessons[0]) { setRecordHint(''); setConfirmingLesson(overdueLessons[0]) } else setRecordHint('近 7 天没有已结束、待记录的课程。更早的课程可以到日历查看。') }}>{followUpQuery.isPending ? '正在读取课程…' : <><Check size={18} strokeWidth={2.2} />记录上课</>}</button>
      </section>
      {recordHint && <p className="queue-note" role="status">{recordHint} <Link to="/calendar">查看日历</Link></p>}
      {createdLesson && createdLessonDate && <section className="saved-lesson-notice" role="status"><div><b>排课已保存</b><p>{formatDateHeading(createdLessonDate)} · {new Intl.DateTimeFormat('zh-CN', { timeZone: dashboard.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(createdLesson.plannedStartAt))} · {createdLesson.subject.name}</p></div><div className="saved-lesson-actions"><button className="primary-button" type="button" onClick={() => openCreateLesson(createdLessonDate, createdLesson)}>继续排下一节</button><Link to={`/calendar?date=${createdLessonDate}&view=day`}>查看安排 →</Link></div></section>}
      <motion.section className="obligation-card" initial={reduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}>
        <img className="obligation-sculpt" src="/assets/sculpt/book.png" alt="" aria-hidden="true" loading="lazy" />
        <div className="decor-mark" aria-hidden="true">✦</div>
        <p>{month.month} 义务课时</p>
        <strong>{formatCompactMinutes(month.obligationMinutes)} <small>/ {formatCompactMinutes(month.obligationTargetMinutes)}</small></strong>
        <div className="progress-track"><i style={{ width: `${obligationPercent}%` }} /></div>
        <div className="card-foot"><span>剩余 {formatCompactMinutes(month.remainingObligationMinutes)}</span><span className="warning">{followUpQuery.isPending ? '正在读取待记录课程…' : followUpQuery.isError ? '待记录课程读取失败' : `近 7 天待记录 ${overdueLessons.length} 节`}</span></div>
      </motion.section>
      <section className="today-metrics">
        <div><span>计划课程</span><b>{dashboard.todaySummary.plannedLessonCount} 节</b></div>
        <div><span>实际授课</span><b>{formatCompactMinutes(dashboard.todaySummary.actualTeachingMinutes)}</b></div>
        <div><span>今日绩效</span><b>{formatCurrencyFen(dashboard.todaySummary.performancePayFen)}</b></div>
      </section>
      {followUpQuery.isError && <p className="queue-note">待记录课程暂时无法读取，<button className="text-button" type="button" onClick={() => followUpQuery.refetch()}>重新读取</button>，或到日历查看。</p>}
      {overdueLessons.length > 0 && <section className="dashboard-queue overdue-queue">
        <div className="queue-heading"><div><span>近 7 天</span><h2>上完了，待记录</h2></div><b>{overdueLessons.length} 节</b></div>
        <p className="queue-note">核对上课结果，保存后查看本节课时和课酬。</p>
        <div className="calendar-lesson-list compact-list">{(showAllPending ? overdueLessons : overdueLessons.slice(0, 3)).map((lesson) => <LessonCard lesson={lesson} timeZone={dashboard.timezone} showDate onConfirm={setConfirmingLesson} onOpenDetails={setDetailLesson} key={lesson.id} />)}</div>
        {overdueLessons.length > 3 && <button className="queue-more text-button" type="button" onClick={() => setShowAllPending((value) => !value)}>{showAllPending ? '收起' : `展开其余 ${overdueLessons.length - 3} 节`}</button>}
      </section>}
      <section className="section-block">
        <div className="section-title"><h2>今日课程</h2><Link to="/calendar">查看日历</Link></div>
        {lessons.length === 0 ? (
          <EmptyState title="今天还没有课程" description="在这里排一节课，也可以选择其他日期。" action={<button className="primary-button" type="button" onClick={() => openCreateLesson(date)}>排一节课</button>} />
        ) : (
          <div className="calendar-lesson-list compact-list">
            {lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={dashboard.timezone} onConfirm={setConfirmingLesson} onOpenDetails={setDetailLesson} key={lesson.id} />)}
          </div>
        )}
      </section>
      {upcomingLessons.length > 0 && <section className="dashboard-queue upcoming-queue">
        <div className="queue-heading"><div><span>未来 7 天</span><h2>接下来要教</h2></div><Link to="/calendar">看全部</Link></div>
        <div className="upcoming-list">{upcomingLessons.slice(0, 3).map((lesson) => <div className="upcoming-row" key={lesson.id}><time>{dateKeyFromInstant(lesson.plannedStartAt, dashboard.timezone).slice(5).replace('-', '/')} · {new Intl.DateTimeFormat('zh-CN', { timeZone: dashboard.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(lesson.plannedStartAt))}</time><b>{lesson.subject.name}</b><span>{lesson.participants.map((student) => student.displayName).join('、')}</span></div>)}</div>
      </section>}
      <section className="notice-card">
        <b>{month.baseSalaryStatus === 'CONFIRMED' ? '本月底薪已确认' : '本月底薪仍待确认'}</b>
        <span>绩效课时 {formatCompactMinutes(month.performanceMinutes)} · 预计绩效课酬 {formatCurrencyFen(month.performancePayFen)}</span>
      </section>
      <div className="quick-actions"><Link to="/calendar">查看日历</Link><Link to="/statistics">课时统计</Link><Link to="/settings">薪资规则</Link></div>
      <CreateLessonSheet open={createOpen} workspaceId={workspaceId} date={createDate ?? date} bootstrap={bootstrapQuery.data} templateLesson={createTemplate} onClose={() => setCreateOpen(false)} onCreated={setCreatedLesson} />
      <ConfirmLessonSheet lesson={confirmingLesson} workspaceId={workspaceId} timeZone={dashboard.timezone} onClose={() => setConfirmingLesson(undefined)} />
      <LessonDetailSheet lesson={detailLesson} timeZone={dashboard.timezone} onClose={() => setDetailLesson(undefined)} onConfirm={setConfirmingLesson} />
    </>
  )
}
