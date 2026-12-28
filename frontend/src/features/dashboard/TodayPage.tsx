import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowUpRight, CalendarDays, Check, Clock3, Plus, Sparkles } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { dashboardApi, lessonApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { PhotoKnockoutHero } from '../../components/GlassArtwork'
import { LessonCard } from '../../components/LessonCard'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { addDays, dateKeyFromInstant, dateKeyInTimeZone, dateSpanToInstants, dayNumber, formatCompactMinutes, formatCurrencyFen, formatDateHeading, formatTimeRange, newIdempotencyKey } from '../../lib/format'
import { detectPayMode } from '../../lib/compensationMode'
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
  const queryClient = useQueryClient()
  const reduceMotion = useReducedMotion()
  const [createOpen, setCreateOpen] = useState(false)
  const [createDate, setCreateDate] = useState<string>()
  const [createTemplate, setCreateTemplate] = useState<LessonView>()
  const [createdLesson, setCreatedLesson] = useState<LessonView>()
  const [showAllPending, setShowAllPending] = useState(false)
  const [recordHint, setRecordHint] = useState('')
  const [quickConfirmingId, setQuickConfirmingId] = useState<string | null>(null)
  const [quickConfirmingAll, setQuickConfirmingAll] = useState(false)
  const [confirmingLesson, setConfirmingLesson] = useState<LessonView>()
  const [detailLesson, setDetailLesson] = useState<LessonView>()
  const onboardingStorageKey = 'kejian.onboardingGuide:' + workspaceId
  const [guideDismissed, setGuideDismissed] = useState(() => {
    try { return localStorage.getItem(onboardingStorageKey) === 'dismissed' } catch { return false }
  })
  const [guideExplicitlyActive] = useState(() => {
    try { return localStorage.getItem(onboardingStorageKey) === 'active' } catch { return false }
  })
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
  if (!dashboardQuery.data) return <ErrorState message="今天的课表没拉下来，点一下重试看看。" />

  const dashboard = dashboardQuery.data
  const month = dashboard.monthSummary
  const lessons = [...dashboard.lessons].sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const followUpLessons = (followUpQuery.data ?? []).filter((lesson) => lesson.status === 'SCHEDULED')
  const overdueLessons = followUpLessons.filter((lesson) => getLessonStage(lesson, now) === 'awaitingRecord').sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const upcomingLessons = followUpLessons.filter((lesson) => new Date(lesson.plannedStartAt).getTime() > now).sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const nextLesson = upcomingLessons[0]
  const payMode = detectPayMode(bootstrapQuery.data.compensationRule)
  const hasObligation = month.obligationTargetMinutes > 0
  const hasBaseSalary = (bootstrapQuery.data.compensationRule?.monthlyBaseSalaryFen ?? 0) > 0
  const isHoursOnly = payMode === 'HOURS_ONLY'
  const totalConfirmedMinutes = month.obligationMinutes + month.performanceMinutes
  const obligationPercent = hasObligation ? Math.min(100, Math.round(month.obligationMinutes / month.obligationTargetMinutes * 100)) : 0
  const createdLessonDate = createdLesson ? dateKeyFromInstant(createdLesson.plannedStartAt, dashboard.timezone) : undefined

  function openCreateLesson(targetDate: string, templateLesson?: LessonView) {
    setCreateDate(targetDate)
    setCreateTemplate(templateLesson)
    setCreateOpen(true)
  }

  async function quickConfirmLesson(lesson: LessonView) {
    if (quickConfirmingId || quickConfirmingAll) return
    setQuickConfirmingId(lesson.id)
    setRecordHint('')
    try {
      await lessonApi.confirm(
        workspaceId,
        lesson.id,
        {
          expectedVersion: lesson.version,
          outcomeCode: 'COMPLETED',
          actualStartAt: lesson.plannedStartAt,
          actualDurationMinutes: lesson.plannedDurationMinutes,
          actualAttendeeStudentIds: lesson.participants.map((s) => s.id),
          teacherConfirmedHeadcount: lesson.participants.length,
        },
        newIdempotencyKey(),
      )
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      setRecordHint(`已按原计划记课：${lesson.subject.name}（${lesson.plannedDurationMinutes} 分钟）。`)
    } catch (cause) {
      setRecordHint(getRequestError(cause).message)
    } finally {
      setQuickConfirmingId(null)
    }
  }

  async function quickConfirmAllPending() {
    if (quickConfirmingId || quickConfirmingAll || overdueLessons.length === 0) return
    setQuickConfirmingAll(true)
    setRecordHint('')
    let done = 0
    try {
      for (const lesson of overdueLessons) {
        await lessonApi.confirm(
          workspaceId,
          lesson.id,
          {
            expectedVersion: lesson.version,
            outcomeCode: 'COMPLETED',
            actualStartAt: lesson.plannedStartAt,
            actualDurationMinutes: lesson.plannedDurationMinutes,
            actualAttendeeStudentIds: lesson.participants.map((s) => s.id),
            teacherConfirmedHeadcount: lesson.participants.length,
          },
          newIdempotencyKey(),
        )
        done += 1
      }
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      setRecordHint(`已按原计划一键确认全部 ${done} 节待记录课程。`)
    } catch (cause) {
      if (done > 0) await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      setRecordHint(`${done > 0 ? `已确认 ${done} 节，其余失败：` : ''}${getRequestError(cause).message}`)
    } finally {
      setQuickConfirmingAll(false)
    }
  }

  const hasConfiguredSalary = (bootstrapQuery.data.compensationRule?.monthlyBaseSalaryFen ?? 0) > 0
    || (bootstrapQuery.data.compensationRule?.oneToOneHourlyRateFen ?? 0) > 0
    || (bootstrapQuery.data.compensationRule?.monthlyObligationMinutes ?? 0) > 0
  const hasRealStudents = bootstrapQuery.data.students.some((student) => student.status === 'ACTIVE' && student.displayName !== '示例学生')
  const hasAnyLesson = dashboard.todaySummary.plannedLessonCount > 0 || followUpLessons.length > 0 || (month.obligationMinutes + month.performanceMinutes) > 0
  const showOnboardingGuide = !guideDismissed && (guideExplicitlyActive || !hasConfiguredSalary)
  function dismissOnboardingGuide() {
    setGuideDismissed(true)
    try { localStorage.setItem(onboardingStorageKey, 'dismissed') } catch { /* ignore */ }
  }

  const weekdayCodes = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const
  const weekdayCode = weekdayCodes[new Date(`${date}T12:00:00Z`).getUTCDay()]
  const currentHour = new Date(now).getHours()
  const timeGreeting = currentHour < 12 ? '早安，开启今天的教学' : currentHour < 18 ? '下午好，教学节奏稳步推进' : '晚上好，今天辛苦了'

  return (
    <>
      <header className="today-hero-card">
        <div className="today-hero-kicker">
          <span>{timeGreeting}</span>
          <span>TODAY</span>
        </div>
        <div className="today-hero-stage">
          <div className="today-hero-knockout-wrap">
            <time dateTime={date} className="today-knockout-link" aria-label={formatDateHeading(date)}>
              <PhotoKnockoutHero
                topText={weekdayCode}
                bottomText={String(dayNumber(date)).padStart(2, '0')}
                topPhoto="sky-trees"
                bottomPhoto="campus-lawn"
              />
            </time>
            <div className="today-hero-aside">
              <h1>今天的课</h1>
              <p className="today-caption">{formatDateHeading(date)}</p>
              <div className="today-hero-pills">
                <span className="glass-pill-tag">{dashboard.todaySummary.plannedLessonCount > 0 ? `今日 ${dashboard.todaySummary.plannedLessonCount} 节` : '今日无课'}</span>
                <span className="glass-pill-tag">{overdueLessons.length > 0 ? `${overdueLessons.length} 节待记` : '课表清爽'}</span>
              </div>
            </div>
          </div>
        </div>
        {nextLesson && (
          <section className="today-next" aria-label="下一节课">
            <div className="today-next-heading">
              <span>下一节 · {dateKeyFromInstant(nextLesson.plannedStartAt, dashboard.timezone) === date ? '今天' : formatDateHeading(dateKeyFromInstant(nextLesson.plannedStartAt, dashboard.timezone))}</span>
              <span className="glass-mini-pill">{nextLesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</span>
            </div>
            <div className="today-next-main">
              <div>
                <h2>{nextLesson.subject.name}</h2>
                <p>{nextLesson.participants.map((student) => student.displayName).join('、')} · {nextLesson.plannedDurationMinutes} 分钟</p>
              </div>
              <time dateTime={nextLesson.plannedStartAt}>{formatTimeRange(nextLesson.plannedStartAt, nextLesson.plannedDurationMinutes, dashboard.timezone, '-')}</time>
            </div>
            <div className="today-next-foot">
              <span>快上课了，瞄一眼时间和学生名单</span>
              <button className="glass-inline-link" type="button" onClick={() => setDetailLesson(nextLesson)}>看详情<ArrowUpRight size={14} aria-hidden="true" /></button>
            </div>
          </section>
        )}
        <div className="today-hero-foot-bar" aria-label="视图速览">
          <span className="today-foot-label">随手直达</span>
          <div className="today-foot-capsules">
            <Link className="hero-capsule-chip is-active" to="/calendar?view=day">日课表</Link>
            <Link className="hero-capsule-chip" to="/statistics">月账单</Link>
            <Link className="hero-capsule-chip" to="/agent">小序</Link>
          </div>
        </div>
      </header>

      {showOnboardingGuide && (
        <section className="onboarding-guide-card" aria-label="新手上手引导">
          <div className="onboarding-guide-head">
            <div>
              <span>QUICK START</span>
              <h2>三步开启你的个人课表</h2>
            </div>
            <button type="button" className="onboarding-guide-dismiss" onClick={dismissOnboardingGuide}>
              收起引导
            </button>
          </div>
          <div className="onboarding-guide-steps">
            <Link className={`onboarding-step${hasConfiguredSalary ? ' is-done' : ''}`} to="/settings/compensation-rules">
              <i className="onboarding-step-badge">{hasConfiguredSalary ? <Check size={13} /> : '1'}</i>
              <div>
                <b>配置底薪与课酬规则</b>
                <small>{hasConfiguredSalary ? '已配置，可随时按月升级版本' : '填好底薪、义务课时与一对一/班课费率，自动算月薪'}</small>
              </div>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <Link className={`onboarding-step${hasRealStudents ? ' is-done' : ''}`} to="/settings/catalog">
              <i className="onboarding-step-badge">{hasRealStudents ? <Check size={13} /> : '2'}</i>
              <div>
                <b>录入常用学生与科目</b>
                <small>{hasRealStudents ? '已有学生名单，排课可直接点选' : '先把常带的学生和科目加上，后续排课更快'}</small>
              </div>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <Link className={`onboarding-step${hasAnyLesson ? ' is-done' : ''}`} to="/agent">
              <i className="onboarding-step-badge">{hasAnyLesson ? <Check size={13} /> : '3'}</i>
              <div>
                <b>和「小序」说一句试试排课</b>
                <small>{hasAnyLesson ? '已完成首节排课，继续用语音或文字记课吧' : '支持语音和文字，也能直接打开周期排课表一键排齐'}</small>
              </div>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      <section className="daily-actions-panel" aria-label="日常操作">
        <div className="daily-actions-head">
          <span>顺手记一笔</span>
          <Sparkles size={15} aria-hidden="true" />
        </div>
        <div className="daily-actions">
          <button className="primary-button" type="button" onClick={() => openCreateLesson(date)}><Plus size={18} strokeWidth={2.1} aria-hidden="true" />排一节课</button>
          <button className="secondary-button" type="button" disabled={followUpQuery.isPending || followUpQuery.isError} onClick={() => { if (overdueLessons[0]) { setRecordHint(''); setConfirmingLesson(overdueLessons[0]) } else setRecordHint('近 7 天的课都记齐啦，真利落！想补更早的课可以去日历翻翻。') }}>{followUpQuery.isPending ? '翻看课表中…' : <><Check size={18} strokeWidth={2.1} aria-hidden="true" />记一节上课</>}</button>
        </div>
      </section>

      {recordHint && <p className="queue-note glass-inline-banner" role="status">{recordHint} <Link to="/calendar">去日历翻翻</Link></p>}
      {createdLesson && createdLessonDate && (
        <section className="saved-lesson-notice" role="status">
          <div>
            <b>新课已放进课表</b>
            <p>{formatDateHeading(createdLessonDate)} · {formatTimeRange(createdLesson.plannedStartAt, createdLesson.plannedDurationMinutes, dashboard.timezone)}（{createdLesson.plannedDurationMinutes} 分钟）· {createdLesson.subject.name}</p>
          </div>
          <div className="saved-lesson-actions">
            <button className="primary-button" type="button" onClick={() => openCreateLesson(createdLessonDate, createdLesson)}>再排一节</button>
            <Link to={`/calendar?date=${createdLessonDate}&view=day`}>去课表看看 →</Link>
          </div>
        </section>
      )}
      {followUpQuery.isError && <p className="queue-note glass-inline-banner">待记录的课暂时没刷出来，<button className="text-button" type="button" onClick={() => followUpQuery.refetch()}>再试一次</button>，或去日历看看。</p>}

      {overdueLessons.length > 0 && (
        <section className="dashboard-queue overdue-queue">
          <div className="queue-heading">
            <h2>待记录</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>近 7 天 · {overdueLessons.length} 节</span>
              {overdueLessons.length > 1 && (
                <button
                  type="button"
                  className="secondary-button compact"
                  disabled={Boolean(quickConfirmingId) || quickConfirmingAll}
                  onClick={() => void quickConfirmAllPending()}
                >
                  {quickConfirmingAll ? '确认中…' : '全部按计划记课'}
                </button>
              )}
            </div>
          </div>
          <ul className="today-pending-list">
            {(showAllPending ? overdueLessons : overdueLessons.slice(0, 3)).map((lesson) => (
              <li className="today-pending-row" key={lesson.id}>
                <time dateTime={lesson.plannedStartAt}>
                  <b>{formatTimeRange(lesson.plannedStartAt, lesson.plannedDurationMinutes, dashboard.timezone, '-')}</b>
                  <small>{dateKeyFromInstant(lesson.plannedStartAt, dashboard.timezone).slice(5).replace('-', '/')} · {lesson.plannedDurationMinutes}分钟</small>
                </time>
                <button className="today-pending-detail text-button" type="button" onClick={() => setDetailLesson(lesson)}>
                  <b>{lesson.subject.name}</b>
                  <small>{lesson.participants.map((student) => student.displayName).join('、')} · {lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</small>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    className="primary-button compact"
                    type="button"
                    disabled={Boolean(quickConfirmingId) || quickConfirmingAll}
                    aria-label={`按计划一键完成${lesson.subject.name}`}
                    onClick={() => void quickConfirmLesson(lesson)}
                  >
                    {quickConfirmingId === lesson.id ? '记课中…' : '按计划完成'}
                  </button>
                  <button
                    className="today-pending-record secondary-button compact"
                    type="button"
                    disabled={Boolean(quickConfirmingId) || quickConfirmingAll}
                    aria-label={`修改明细并记录${lesson.subject.name}上课结果`}
                    onClick={() => setConfirmingLesson(lesson)}
                  >
                    改明细
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {overdueLessons.length > 3 && <button className="queue-more text-button" type="button" onClick={() => setShowAllPending((value) => !value)}>{showAllPending ? '收起' : `展开其余 ${overdueLessons.length - 3} 节`}</button>}
        </section>
      )}

      <section className="today-bento" aria-label="本月进度与今日统计">
        <div className="today-bento-left">
          <motion.div className="obligation-card" initial={reduceMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.24 }}>
            <div className="bento-metric-row">
              <span className="glass-circle-icon" aria-hidden="true">
                <Clock3 size={17} strokeWidth={1.9} />
              </span>
              {hasObligation ? (
                <strong>{formatCompactMinutes(month.obligationMinutes)}<small>/{formatCompactMinutes(month.obligationTargetMinutes)}</small></strong>
              ) : (
                <strong>{formatCompactMinutes(totalConfirmedMinutes)}</strong>
              )}
            </div>
            {hasObligation ? (
              <>
                <p>本月义务课时 · 剩余 {formatCompactMinutes(month.remainingObligationMinutes)}</p>
                <div className="progress-track" role="progressbar" aria-valuenow={obligationPercent} aria-label="本月义务课时进度"><i style={{ width: `${obligationPercent}%` }} /></div>
              </>
            ) : (
              <p>本月已确认有效课时（无义务课时门槛）</p>
            )}
          </motion.div>
          <Link className="today-salary-pill" to="/statistics">
            <span>
              {hasBaseSalary ? (
                <>
                  <b>{month.baseSalaryStatus === 'CONFIRMED' ? '本月底薪已确认' : '本月底薪待确认'}</b>
                  <small>{hasObligation ? `绩效 ${formatCompactMinutes(month.performanceMinutes)}` : `已确认 ${formatCompactMinutes(totalConfirmedMinutes)}`}</small>
                </>
              ) : (
                <>
                  <b>查看本月课时台账</b>
                  <small>{isHoursOnly ? '仅统计课时，不计金额' : '按每节确认课时实时汇总'}</small>
                </>
              )}
            </span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className="today-pay">
          <div className="bento-card-top">
            <span>{isHoursOnly ? '本月授课' : hasObligation ? '绩效课酬' : '本月课时费'}</span>
            <Link className="glass-inline-link" to="/statistics">台账<ArrowUpRight size={14} aria-hidden="true" /></Link>
          </div>
          <strong>{isHoursOnly ? formatCompactMinutes(totalConfirmedMinutes) : formatCurrencyFen(month.performancePayFen)}</strong>
          <div className="today-mini-stats" aria-label="今日统计">
            <div><span>今日计划</span><b>{dashboard.todaySummary.plannedLessonCount} 节</b></div>
            <div><span>实际授课</span><b>{formatCompactMinutes(dashboard.todaySummary.actualTeachingMinutes)}</b></div>
            <div><span>{isHoursOnly ? '本月计课' : hasObligation ? '今日绩效' : '今日课时费'}</span><b>{isHoursOnly ? `${lessons.length} 节` : formatCurrencyFen(dashboard.todaySummary.performancePayFen)}</b></div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-title">
          <h2>今日课程</h2>
          <Link className="glass-inline-link" to="/calendar"><CalendarDays size={14} aria-hidden="true" />查看日历</Link>
        </div>
        {lessons.length === 0 ? (
          <EmptyState title="今天没课，难得清闲" description="泡杯茶歇会儿吧，想加课随时点下面安排一节。" action={<button className="primary-button" type="button" onClick={() => openCreateLesson(date)}>排一节课</button>} />
        ) : (
          <div className="calendar-lesson-list compact-list">
            {lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={dashboard.timezone} onConfirm={setConfirmingLesson} onOpenDetails={setDetailLesson} key={lesson.id} />)}
          </div>
        )}
      </section>

      {upcomingLessons.length > 0 && (
        <section className="dashboard-queue upcoming-queue">
          <div className="queue-heading">
            <div><span>未来 7 天</span><h2>接下来要教</h2></div>
            <Link className="glass-inline-link" to="/calendar">看全部<ArrowUpRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="upcoming-list">
            {upcomingLessons.slice(0, 3).map((lesson) => (
              <button className="upcoming-row" type="button" key={lesson.id} onClick={() => setDetailLesson(lesson)}>
                <time>{dateKeyFromInstant(lesson.plannedStartAt, dashboard.timezone).slice(5).replace('-', '/')} · {formatTimeRange(lesson.plannedStartAt, lesson.plannedDurationMinutes, dashboard.timezone, '-')} · {lesson.plannedDurationMinutes}分钟</time>
                <div>
                  <b>{lesson.subject.name}</b>
                  <span>{lesson.participants.map((student) => student.displayName).join('、')}</span>
                </div>
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      <CreateLessonSheet
        open={createOpen}
        workspaceId={workspaceId}
        date={createDate ?? date}
        bootstrap={bootstrapQuery.data}
        templateLesson={createTemplate}
        onClose={() => setCreateOpen(false)}
        onCreated={setCreatedLesson}
        onCreatedRecurring={(result) => setRecordHint(`已按周固定排好 ${result.createdLessonCount} 节课，可在日历周视图查看。`)}
      />
      <ConfirmLessonSheet lesson={confirmingLesson} workspaceId={workspaceId} timeZone={dashboard.timezone} onClose={() => setConfirmingLesson(undefined)} />
      <LessonDetailSheet lesson={detailLesson} timeZone={dashboard.timezone} onClose={() => setDetailLesson(undefined)} onConfirm={setConfirmingLesson} />
    </>
  )
}
