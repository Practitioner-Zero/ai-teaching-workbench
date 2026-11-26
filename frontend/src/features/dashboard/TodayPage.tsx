import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { Check, Plus } from 'lucide-react'
import { dashboardApi, lessonApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { LessonCard } from '../../components/LessonCard'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { addDays, dateKeyInTimeZone, dateKeyFromInstant, dateSpanToInstants, dayNumber, formatCompactMinutes, formatCurrencyFen, formatDateHeading, formatTime } from '../../lib/format'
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
  const nextLesson = upcomingLessons[0]
  const obligationPercent = month.obligationTargetMinutes > 0 ? Math.min(100, Math.round(month.obligationMinutes / month.obligationTargetMinutes * 100)) : 0
  const createdLessonDate = createdLesson ? dateKeyFromInstant(createdLesson.plannedStartAt, dashboard.timezone) : undefined

  function openCreateLesson(targetDate: string, templateLesson?: LessonView) {
    setCreateDate(targetDate)
    setCreateTemplate(templateLesson)
    setCreateOpen(true)
  }

  return (
    <>
      <header className="today-hero">
        <h1>今天的课</h1>
        <time dateTime={date} className="today-display-date" aria-label={formatDateHeading(date)}>{dayNumber(date)}</time>
        <p className="today-caption">{formatDateHeading(date)}<span aria-hidden="true"> · </span>{dashboard.todaySummary.plannedLessonCount} 节安排</p>
        {nextLesson && <section className="today-next" aria-label="下一节课">
          <div className="today-next-heading"><span>下一节</span><span>{nextLesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</span></div>
          <div className="today-next-main">
            <div><h2>{nextLesson.subject.name}</h2><p>{nextLesson.participants.map((student) => student.displayName).join('、')}</p></div>
            <time dateTime={nextLesson.plannedStartAt}>{formatTime(nextLesson.plannedStartAt, dashboard.timezone)}</time>
          </div>
          <div className="today-next-foot"><span>{dateKeyFromInstant(nextLesson.plannedStartAt, dashboard.timezone) === date ? '今天' : formatDateHeading(dateKeyFromInstant(nextLesson.plannedStartAt, dashboard.timezone))} · {nextLesson.plannedDurationMinutes} 分钟</span><button className="text-button" type="button" onClick={() => setDetailLesson(nextLesson)}>查看课程</button></div>
        </section>}
      </header>
      <section className="daily-actions" aria-label="日常操作">
        <button className="primary-button" type="button" onClick={() => openCreateLesson(date)}><Plus size={18} strokeWidth={2} aria-hidden="true" />排一节课</button>
        <button className="secondary-button" type="button" disabled={followUpQuery.isPending || followUpQuery.isError} onClick={() => { if (overdueLessons[0]) { setRecordHint(''); setConfirmingLesson(overdueLessons[0]) } else setRecordHint('近 7 天没有已结束、待记录的课程。更早的课程可以到日历查看。') }}>{followUpQuery.isPending ? '正在读取课程…' : <><Check size={18} strokeWidth={2.2} />记录上课</>}</button>
      </section>
      {recordHint && <p className="queue-note" role="status">{recordHint} <Link to="/calendar">查看日历</Link></p>}
      {createdLesson && createdLessonDate && <section className="saved-lesson-notice" role="status"><div><b>排课已保存</b><p>{formatDateHeading(createdLessonDate)} · {new Intl.DateTimeFormat('zh-CN', { timeZone: dashboard.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(createdLesson.plannedStartAt))} · {createdLesson.subject.name}</p></div><div className="saved-lesson-actions"><button className="primary-button" type="button" onClick={() => openCreateLesson(createdLessonDate, createdLesson)}>继续排下一节</button><Link to={`/calendar?date=${createdLessonDate}&view=day`}>查看安排 →</Link></div></section>}
      {followUpQuery.isError && <p className="queue-note">待记录课程暂时无法读取，<button className="text-button" type="button" onClick={() => followUpQuery.refetch()}>重新读取</button>，或到日历查看。</p>}
      {overdueLessons.length > 0 && <section className="dashboard-queue overdue-queue">
        <div className="queue-heading"><h2>待记录</h2><span>近 7 天 · {overdueLessons.length} 节</span></div>
        <ul className="today-pending-list">
          {(showAllPending ? overdueLessons : overdueLessons.slice(0, 3)).map((lesson) => (
            <li className="today-pending-row" key={lesson.id}>
              <time dateTime={lesson.plannedStartAt}>
                <b>{formatTime(lesson.plannedStartAt, dashboard.timezone)}</b>
                <small>{dateKeyFromInstant(lesson.plannedStartAt, dashboard.timezone).slice(5).replace('-', '/')}</small>
              </time>
              <button className="today-pending-detail text-button" type="button" onClick={() => setDetailLesson(lesson)}>
                <b>{lesson.subject.name}</b><small>{lesson.participants.map((student) => student.displayName).join('、')} · {lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</small>
              </button>
              <button className="today-pending-record secondary-button" type="button" aria-label={`记录${lesson.subject.name}上课结果`} onClick={() => setConfirmingLesson(lesson)}>记录</button>
            </li>
          ))}
        </ul>
        {overdueLessons.length > 3 && <button className="queue-more text-button" type="button" onClick={() => setShowAllPending((value) => !value)}>{showAllPending ? '收起' : `展开其余 ${overdueLessons.length - 3} 节`}</button>}
      </section>}
      <section className="today-month" aria-label="本月进度">
        <motion.div className="obligation-card" initial={reduceMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.24 }}>
          <p>本月义务课时</p>
          <strong>{formatCompactMinutes(month.obligationMinutes)} <small>/ {formatCompactMinutes(month.obligationTargetMinutes)}</small></strong>
          <div className="progress-track" role="progressbar" aria-valuenow={obligationPercent} aria-label="本月义务课时进度"><i style={{ width: `${obligationPercent}%` }} /></div>
          <div className="card-foot">剩余 {formatCompactMinutes(month.remainingObligationMinutes)}</div>
        </motion.div>
        <div className="today-pay">
          <p>本月绩效课酬</p><strong>{formatCurrencyFen(month.performancePayFen)}</strong>
          <Link to="/statistics">查看课酬</Link>
        </div>
      </section>
      <section className="today-metrics" aria-label="今日统计">
        <div><span>计划课程</span><b>{dashboard.todaySummary.plannedLessonCount} 节</b></div>
        <div><span>实际授课</span><b>{formatCompactMinutes(dashboard.todaySummary.actualTeachingMinutes)}</b></div>
        <div><span>今日绩效</span><b>{formatCurrencyFen(dashboard.todaySummary.performancePayFen)}</b></div>
      </section>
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
