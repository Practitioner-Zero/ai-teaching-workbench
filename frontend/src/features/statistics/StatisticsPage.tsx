import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Download } from 'lucide-react'
import { SegmentedControl } from '@radix-ui/themes'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { lessonApi, salaryMonthApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView, SalaryMonthResponse } from '../../api/types'
import { ConfirmBaseSalarySheet } from './ConfirmBaseSalarySheet'
import { AdjustPerformancePaySheet } from './AdjustPerformancePaySheet'
import { AdjustWorkHourSheet } from './AdjustWorkHourSheet'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { CrystalPrism3D } from '../../components/Glass3DModels'
import { FilterPopover } from '../../components/FilterPopover'
import { Header } from '../../components/Shell'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import {
  dateKeyFromInstant,
  formatCompactMinutes,
  formatCurrencyFen,
  formatDateHeading,
  formatTime,
  formatTimeRange,
  dateKeyInTimeZone,
  dateSpanToInstants,
  startOfWeek,
  monthBounds,
  addDays,
  monthKeyInTimeZone,
} from '../../lib/format'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { isCalendarMonth } from '../../lib/navigationDate'
import { describeCompensationBlock } from '../../lib/confirmationPresentation'

const salaryStatusLabel = {
  CALCULATING: '计算中',
  PENDING_CONFIRMATION: '底薪待确认',
  CONFIRMED: '底薪已确认',
} as const

const calculationStatusLabel = {
  CALCULATED: '已计算',
  BLOCKED: '待处理',
  NOT_APPLICABLE: '无绩效课酬',
} as const

interface StatisticsSavedView {
  period: StatisticsPeriod
  selectedDate: string
  studentId: string
  subjectId: string
  lessonType: string
  headcount: string
}

const statisticsSavedViewByWorkspace = new Map<string, StatisticsSavedView>()

export function StatisticsPage() {
  const { workspaceId } = useWorkspace()
  if (!workspaceId) return <WorkspaceRequired />
  return <StatisticsContent workspaceId={workspaceId} />
}

function StatisticsContent({ workspaceId }: { workspaceId: string }) {
  const [searchParams] = useSearchParams()
  const linkedMonth = searchParams.get('month')
  const saved = statisticsSavedViewByWorkspace.get(workspaceId)
  const [period, setPeriod] = useState<StatisticsPeriod>(() => saved?.period ?? 'month')
  const [selectedDate, setSelectedDate] = useState(() => linkedMonth && isCalendarMonth(linkedMonth) ? `${linkedMonth}-01` : (saved?.selectedDate ?? new Date().toISOString().slice(0, 10)))
  const [studentId, setStudentId] = useState(() => saved?.studentId ?? '')
  const [subjectId, setSubjectId] = useState(() => saved?.subjectId ?? '')
  const [lessonType, setLessonType] = useState(() => saved?.lessonType ?? '')
  const [headcount, setHeadcount] = useState(() => saved?.headcount ?? '')
  useEffect(() => {
    statisticsSavedViewByWorkspace.set(workspaceId, { period, selectedDate, studentId, subjectId, lessonType, headcount })
  }, [workspaceId, period, selectedDate, studentId, subjectId, lessonType, headcount])
  useEffect(() => {
    if (linkedMonth && isCalendarMonth(linkedMonth)) {
      setSelectedDate(`${linkedMonth}-01`)
      setPeriod('month')
      setStudentId(''); setSubjectId(''); setLessonType(''); setHeadcount('')
    }
  }, [linkedMonth, searchParams])
  const [confirmingSalary, setConfirmingSalary] = useState(false)
  const [adjustingDetail, setAdjustingDetail] = useState<SalaryMonthResponse['details'][number]>()
  const [adjustingWorkHour, setAdjustingWorkHour] = useState<SalaryMonthResponse['details'][number]>()
  const bootstrapQuery = useQuery({ queryKey: queryKeys.bootstrap(workspaceId), queryFn: () => workspaceApi.getBootstrap(workspaceId) })
  const currentMonth = bootstrapQuery.data ? monthKeyInTimeZone(new Date(), bootstrapQuery.data.workspace.timezone) : undefined
  const month = selectedDate.slice(0, 7)
  const salaryQuery = useQuery({
    queryKey: month ? queryKeys.salaryMonth(workspaceId, month) : ['workspace', workspaceId, 'salary-month', 'waiting'],
    queryFn: () => salaryMonthApi.getSummary(workspaceId, month!),
    enabled: Boolean(month) && (!linkedMonth || isCalendarMonth(linkedMonth)),
  })
  const bounds = bootstrapQuery.data ? getPeriodBounds(selectedDate, period, bootstrapQuery.data.workspace.weekStartsOn, bootstrapQuery.data.workspace.timezone) : undefined
  const lessonsQuery = useQuery({
    queryKey: bounds ? ['workspace', workspaceId, 'statistics-lessons', bounds.fromInstant, bounds.toInstant] : ['workspace', workspaceId, 'statistics-lessons', 'waiting'],
    queryFn: () => lessonApi.list(workspaceId, bounds!.fromInstant, bounds!.toInstant),
    enabled: Boolean(bounds),
  })

  if (bootstrapQuery.isPending) return <LoadingState label="正在翻开本月课酬账单…" />
  if (linkedMonth && !isCalendarMonth(linkedMonth)) return <ErrorState message="这个月份链接不太对，重新选个月份看看吧。" />
  if (bootstrapQuery.isError) {
    const error = getRequestError(bootstrapQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} />
  }
  if (!bootstrapQuery.data || !month || !currentMonth) return <ErrorState message="账单资料暂时没拉下来，点重试看看。" />
  const activeFilterCount = [studentId, subjectId, lessonType, headcount].filter(Boolean).length

  return (
    <>
      <Header title="课时与课酬" subtitle="每一节课都算数，月底对账不费神" />
      <StatisticsPeriodBar period={period} selectedDate={selectedDate} onPeriodChange={setPeriod} onDateChange={setSelectedDate} onPrevious={() => setSelectedDate((value) => period === 'month' ? shiftMonthDate(value, -1) : addDays(value, period === 'week' ? -7 : -1))} onNext={() => setSelectedDate((value) => period === 'month' ? shiftMonthDate(value, 1) : addDays(value, period === 'week' ? 7 : 1))} onCurrent={() => setSelectedDate(dateKeyInTimeZone(new Date(), bootstrapQuery.data.workspace.timezone))} />
      <StatisticsFilters activeCount={activeFilterCount} onClear={() => { setStudentId(''); setSubjectId(''); setLessonType(''); setHeadcount('') }} bootstrap={bootstrapQuery.data} studentId={studentId} subjectId={subjectId} lessonType={lessonType} headcount={headcount} onStudentChange={setStudentId} onSubjectChange={setSubjectId} onLessonTypeChange={setLessonType} onHeadcountChange={setHeadcount} />
      {salaryQuery.isPending ? <LoadingState label="正在核算本月课时和课酬…" /> : null}
      {salaryQuery.isError ? (
        <SalaryError error={salaryQuery.error} onRetry={() => salaryQuery.refetch()} />
      ) : null}
      {salaryQuery.data ? (
        <>
          {searchParams.get('lesson') && !salaryQuery.data.details.some((item) => item.lesson.id === searchParams.get('lesson')) && <p className="result-warning" role="status">这个月里暂时没找到这节课的明细，切个月份或刷新看看。</p>}
          <StatisticsBody data={salaryQuery.data} lessons={lessonsQuery.data ?? []} period={period} bounds={bounds} timezone={bootstrapQuery.data.workspace.timezone} filters={{ studentId, subjectId, lessonType, headcount }} onConfirmBaseSalary={() => setConfirmingSalary(true)} onAdjustPerformancePay={setAdjustingDetail} onAdjustWorkHour={setAdjustingWorkHour} />
          {period === 'month' && <div className="statistics-export-bar"><span>发薪前导出一份明细，对工资条心里更有底</span><button className="secondary-button compact" type="button" onClick={() => downloadLedgerCsv(salaryQuery.data!, bootstrapQuery.data.workspace.timezone)}><Download size={14} aria-hidden="true" />导出 {month} 账单</button></div>}
          <ConfirmBaseSalarySheet workspaceId={workspaceId} data={confirmingSalary ? salaryQuery.data : undefined} onClose={() => setConfirmingSalary(false)} />
          <AdjustPerformancePaySheet workspaceId={workspaceId} monthVersion={salaryQuery.data.summary.version} detail={adjustingDetail} onClose={() => setAdjustingDetail(undefined)} />
          <AdjustWorkHourSheet workspaceId={workspaceId} monthVersion={salaryQuery.data.summary.version} detail={adjustingWorkHour} onClose={() => setAdjustingWorkHour(undefined)} />
        </>
      ) : null}
    </>
  )
}

function downloadLedgerCsv(data: SalaryMonthResponse, timezone: string) {
  const quote = (value: string | number | undefined) => `"${String(value ?? '').replaceAll('"', '""')}"`
  const rows = [
    ['日期', '时间', '科目', '授课形式', '学生', '实际时长(分钟)', '计入课时(分钟)', '义务课时(分钟)', '绩效课时(分钟)', '计费人数', '课酬状态', '绩效课酬(元)'],
    ...data.details
      .slice()
      .sort((left, right) => left.lesson.plannedStartAt.localeCompare(right.lesson.plannedStartAt))
      .map((item) => [
        dateKeyFromInstant(item.lesson.plannedStartAt, timezone),
        formatTime(item.lesson.plannedStartAt, timezone),
        item.lesson.subject.name,
        item.lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课',
        item.lesson.participants.map((student) => student.displayName).join('、'),
        item.workHourRecord.actualMinutes,
        item.workHourRecord.countedMinutes,
        item.workHourRecord.obligationMinutes,
        item.workHourRecord.performanceMinutes,
        item.performancePay.billableHeadcount,
        calculationStatusLabel[item.performancePay.calculationStatus],
        item.performancePay.amountFen === undefined ? '' : (item.performancePay.amountFen / 100).toFixed(2),
      ]),
  ]
  const csv = `\uFEFF${rows.map((row) => row.map(quote).join(',')).join('\r\n')}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `教师工作台-${data.summary.month}-课时台账.csv`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

type StatisticsPeriod = 'day' | 'week' | 'month'
type StatisticsFiltersValue = { studentId: string; subjectId: string; lessonType: string; headcount: string }

function StatisticsPeriodBar({ period, selectedDate, onPeriodChange, onDateChange, onPrevious, onNext, onCurrent }: { period: StatisticsPeriod; selectedDate: string; onPeriodChange: (value: StatisticsPeriod) => void; onDateChange: (value: string) => void; onPrevious: () => void; onNext: () => void; onCurrent: () => void }) {
  return <section className="statistics-period-bar">
    <SegmentedControl.Root className="statistics-period-control" value={period} onValueChange={(value) => onPeriodChange(value as StatisticsPeriod)} size="2" aria-label="统计周期">
      {([['day', '日'], ['week', '周'], ['month', '月']] as const).map(([value, label]) => <SegmentedControl.Item key={value} value={value}>{label}</SegmentedControl.Item>)}
    </SegmentedControl.Root>
    <div className="statistics-period-nav">
      <button type="button" onClick={onPrevious} aria-label="上一周期"><ChevronLeft size={18} strokeWidth={2.2} aria-hidden="true" /></button>
      {period === 'month'
        ? <button className="statistics-period-current" type="button" onClick={onCurrent}><b>{formatMonthHeading(selectedDate.slice(0, 7))}</b><small>轻触回到本月</small></button>
        : <DateTimeControl aria-label="统计日期" type="date" commitValidOnly value={selectedDate} onValueChange={onDateChange} />}
      <button type="button" onClick={onNext} aria-label="下一周期"><ChevronRight size={18} strokeWidth={2.2} aria-hidden="true" /></button>
    </div>
  </section>
}

function StatisticsFilters({ bootstrap, activeCount, onClear, studentId, subjectId, lessonType, headcount, onStudentChange, onSubjectChange, onLessonTypeChange, onHeadcountChange }: { bootstrap: { students: Array<{ id: string; displayName: string; status: string }>; subjects: Array<{ id: string; name: string; status: string }> }; activeCount: number; onClear: () => void; studentId: string; subjectId: string; lessonType: string; headcount: string; onStudentChange: (value: string) => void; onSubjectChange: (value: string) => void; onLessonTypeChange: (value: string) => void; onHeadcountChange: (value: string) => void }) {
  return <section className="statistics-filter-toolbar" aria-label="统计筛选">
    <div><b>{activeCount ? '已筛选课时' : '全部课时'}</b><span>{activeCount ? `启用 ${activeCount} 个条件` : '学生、科目、形式与人数'}</span></div>
    <FilterPopover activeCount={activeCount} onClear={onClear}>
      <div className="statistics-filters">
        <ValueSelect value={studentId} onValueChange={(next) => onStudentChange(next)}><option value="">全部学生</option>{bootstrap.students.filter((item) => item.status === 'ACTIVE').map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</ValueSelect>
        <ValueSelect value={subjectId} onValueChange={(next) => onSubjectChange(next)}><option value="">全部科目</option>{bootstrap.subjects.filter((item) => item.status === 'ACTIVE').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</ValueSelect>
        <ValueSelect value={lessonType} onValueChange={(next) => onLessonTypeChange(next)}><option value="">全部形式</option><option value="ONE_TO_ONE">一对一</option><option value="GROUP">班课</option></ValueSelect>
        <ValueSelect value={headcount} onValueChange={(next) => onHeadcountChange(next)}><option value="">全部人数</option><option value="1">1 人</option><option value="2">2 人</option><option value="3+">3 人及以上</option></ValueSelect>
      </div>
    </FilterPopover>
  </section>
}

function StatisticsBody({ data, lessons, period, bounds, timezone, filters, onConfirmBaseSalary, onAdjustPerformancePay, onAdjustWorkHour }: { data: SalaryMonthResponse; lessons: LessonView[]; period: StatisticsPeriod; bounds?: PeriodBounds; timezone: string; filters: StatisticsFiltersValue; onConfirmBaseSalary: () => void; onAdjustPerformancePay: (detail: SalaryMonthResponse['details'][number]) => void; onAdjustWorkHour: (detail: SalaryMonthResponse['details'][number]) => void }) {
  const filterLesson = (lesson: LessonView) => (!filters.studentId || lesson.participants.some((item) => item.id === filters.studentId)) && (!filters.subjectId || lesson.subject.id === filters.subjectId) && (!filters.lessonType || lesson.lessonType === filters.lessonType) && (!filters.headcount || (filters.headcount === '3+' ? lesson.participants.length >= 3 : lesson.participants.length === Number(filters.headcount)))
  const periodLessons = lessons.filter((lesson) => filterLesson(lesson))
  const periodDetails = data.details.filter((item) => filterLesson(item.lesson) && (!bounds || (dateKeyFromInstant(item.lesson.plannedStartAt, timezone) >= bounds.fromDate && dateKeyFromInstant(item.lesson.plannedStartAt, timezone) < bounds.toDate)))
  const isFullMonth = period === 'month' && !filters.studentId && !filters.subjectId && !filters.lessonType && !filters.headcount
  return isFullMonth ? (
    <SalaryLedger data={data} lessons={periodLessons} timezone={timezone} onConfirmBaseSalary={onConfirmBaseSalary} onAdjustPerformancePay={onAdjustPerformancePay} onAdjustWorkHour={onAdjustWorkHour} />
  ) : (
    <>
      <PeriodOverview lessons={periodLessons} details={periodDetails} period={period} />
      <FilteredLedger details={periodDetails} timezone={timezone} onAdjustPerformancePay={onAdjustPerformancePay} onAdjustWorkHour={onAdjustWorkHour} />
    </>
  )
}

function FilteredLedger({ details, timezone, onAdjustPerformancePay, onAdjustWorkHour }: { details: SalaryMonthResponse['details']; timezone: string; onAdjustPerformancePay: (detail: SalaryMonthResponse['details'][number]) => void; onAdjustWorkHour: (detail: SalaryMonthResponse['details'][number]) => void }) {
  const groupedDetails = groupDetailsByDate(details, timezone)
  return <section className="salary-ledger-section"><div className="ledger-heading"><span><small>当前筛选</small><h2>课时明细</h2></span><b>{details.length} 节已确认</b></div>{details.length === 0 ? <div className="ledger-empty"><Clock3 size={22} strokeWidth={1.75} aria-hidden="true" /><b>当前周期没有匹配的已确认课程</b><p>调整筛选条件，或先到日历完成课后确认。</p></div> : <div className="ledger-groups">{groupedDetails.map(([date, items]) => <section className="ledger-day" key={date}><div className="ledger-date"><b>{formatDateHeading(date)}</b><span>{formatCompactMinutes(items.reduce((total, item) => total + item.workHourRecord.countedMinutes, 0))}</span></div><div className="ledger-list">{items.map((item) => <LessonLedgerItem key={item.lesson.id} item={item} timezone={timezone} onAdjustPerformancePay={onAdjustPerformancePay} onAdjustWorkHour={onAdjustWorkHour} />)}</div></section>)}</div>}</section>
}

function PeriodOverview({ lessons, details, period }: { lessons: LessonView[]; details: SalaryMonthResponse['details']; period: StatisticsPeriod }) {
  const scheduled = lessons.filter((item) => item.status === 'SCHEDULED').length
  const cancelled = lessons.filter((item) => item.status === 'CANCELLED').length
  const actualMinutes = details.reduce((sum, item) => sum + item.workHourRecord.actualMinutes, 0)
  const countedMinutes = details.reduce((sum, item) => sum + item.workHourRecord.countedMinutes, 0)
  const payFen = details.reduce((sum, item) => sum + (item.performancePay.amountFen ?? 0), 0)
  return <section className="range-metrics salary-metrics" aria-label="周期统计"><div className="metric blue"><span>{period === 'day' ? '今日' : period === 'week' ? '本周' : '本月'}已排</span><strong>{scheduled}</strong></div><div className="metric green"><span>实际授课</span><strong>{formatCompactMinutes(actualMinutes)}</strong></div><div className="metric amber"><span>计入课时 / 课酬</span><strong>{formatCompactMinutes(countedMinutes)}</strong><small>{formatCurrencyFen(payFen)}</small></div><div className="statistics-period-note">已确认 {details.length} 节 · 已取消 {cancelled} 节</div></section>
}

type PeriodBounds = { fromDate: string; toDate: string; fromInstant: string; toInstant: string }
function getPeriodBounds(date: string, period: StatisticsPeriod, weekStartsOn: number, timezone: string): PeriodBounds {
  const fromDate = period === 'day' ? date : period === 'week' ? startOfWeek(date, weekStartsOn) : monthBounds(date).from
  const toDate = period === 'day' ? addDays(date, 1) : period === 'week' ? addDays(fromDate, 7) : monthBounds(date).to
  const span = dateSpanToInstants(fromDate, toDate, timezone)
  return { fromDate, toDate, fromInstant: span.from, toInstant: span.to }
}

function SalaryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const requestError = getRequestError(error)
  if (requestError.code === 'COMPENSATION_RULE_NOT_FOUND') {
    return (
      <EmptyState
        title="该月尚未建立薪资规则"
        description="这个月份不在当前薪资规则的生效范围内。你可以切换月份，或在“我的工作区”中查看规则生效日期。"
      />
    )
  }
  return <ErrorState message={requestError.message} traceId={requestError.traceId} onRetry={onRetry} />
}

function SalaryLedger({ data, lessons, timezone, onConfirmBaseSalary, onAdjustPerformancePay, onAdjustWorkHour }: { data: SalaryMonthResponse; lessons: LessonView[]; timezone: string; onConfirmBaseSalary: () => void; onAdjustPerformancePay: (detail: SalaryMonthResponse['details'][number]) => void; onAdjustWorkHour: (detail: SalaryMonthResponse['details'][number]) => void }) {
  const { summary, details } = data
  const scheduled = lessons.filter((item) => item.status === 'SCHEDULED').length
  const cancelled = lessons.filter((item) => item.status === 'CANCELLED').length
  const hasObligation = summary.obligationTargetMinutes > 0
  const hasBaseSalary = (summary.baseSalaryCandidateFen ?? 0) > 0 || (summary.confirmedBaseSalaryFen ?? 0) > 0
  const obligationPercent = hasObligation
    ? Math.min(100, Math.round(summary.obligationMinutes / summary.obligationTargetMinutes * 100))
    : 100
  const groupedDetails = groupDetailsByDate(details, timezone)

  return (
    <>
      <section className="salary-summary">
        <div className="salary-hero-kicker">
          <span>MONTHLY / LEDGER</span>
          {hasBaseSalary ? (
            <span className={`glass-status-pill ${summary.baseSalaryStatus === 'CONFIRMED' ? 'is-confirmed' : 'is-pending'}`}>
              {salaryStatusLabel[summary.baseSalaryStatus]}
            </span>
          ) : (
            <span className="glass-status-pill is-confirmed">按课时计费</span>
          )}
        </div>
        <div className="salary-hero-main">
          <div>
            <p className="salary-hero-label">{hasBaseSalary ? '预计本月合计' : '本月预计课时费'}</p>
            <strong className={`salary-hero-total${summary.estimatedTotalFen == null ? ' is-text' : ''}`}>{formatCurrencyFen(summary.estimatedTotalFen)}</strong>
            {hasBaseSalary && summary.baseSalaryStatus === 'PENDING_CONFIRMATION' && (
              <button className="primary-button compact salary-confirm-inline" type="button" onClick={onConfirmBaseSalary}>确认底薪</button>
            )}
          </div>
          <CrystalPrism3D progress={obligationPercent} size={96} />
        </div>
        {hasObligation && (
          <div className="salary-obligation-box">
            <div className="summary-head">
              <b>本月义务课时</b>
              <span><strong>{formatCompactMinutes(summary.obligationMinutes)}</strong> / {formatCompactMinutes(summary.obligationTargetMinutes)} · 剩余 {formatCompactMinutes(summary.remainingObligationMinutes)}</span>
            </div>
            <div className="progress-track light" aria-label={`义务课时完成 ${obligationPercent}%`}>
              <i style={{ width: `${obligationPercent}%` }} />
            </div>
          </div>
        )}
        <div className="summary-metrics">
          {hasBaseSalary && <span>底薪候选<b>{formatCurrencyFen(summary.baseSalaryCandidateFen)}</b></span>}
          <span>{hasObligation ? '绩效课时' : '有效课时'}<b>{formatCompactMinutes(hasObligation ? summary.performanceMinutes : summary.confirmedEffectiveMinutes)}</b></span>
          <span>{hasObligation ? '绩效课酬' : '本月课时费'}<b>{formatCurrencyFen(summary.performancePayFen)}</b></span>
        </div>
      </section>

      <section className="statistics-bento-row" aria-label="月度授课概览">
        <div className="statistics-bento-tile">
          <span>有效计入课时</span>
          <strong>{formatCompactMinutes(summary.confirmedEffectiveMinutes)}</strong>
          <small>已确认 {details.length} 节 · 已取消 {cancelled} 节</small>
        </div>
        <div className="statistics-bento-tile">
          <span>本月待上排课</span>
          <strong>{scheduled} <small>节</small></strong>
          <small>课后确认后自动入账</small>
        </div>
      </section>

      <section className="salary-ledger-section">
        <span className="glass-sheet-pill" aria-hidden="true" />
        <div className="ledger-heading">
          <span>
            <small>已确认记录</small>
            <h2>课时台账</h2>
          </span>
          <b>{details.length} 节已确认</b>
        </div>
        {details.length === 0 ? (
          <div className="ledger-empty">
            <Clock3 size={22} strokeWidth={1.75} aria-hidden="true" />
            <b>这个月还没有已确认课程</b>
            <p>排课不会直接计入薪资；确认上课结果后，课时拆分和课酬会出现在这里。</p>
          </div>
        ) : (
          <div className="ledger-groups">
            {groupedDetails.map(([date, items]) => (
              <section className="ledger-day" key={date}>
                <div className="ledger-date">
                  <b>{formatDateHeading(date)}</b>
                  <span>{formatCompactMinutes(items.reduce((total, item) => total + item.workHourRecord.countedMinutes, 0))}</span>
                </div>
                <div className="ledger-list">
                  {items.map((item) => <LessonLedgerItem key={item.lesson.id} item={item} timezone={timezone} onAdjustPerformancePay={onAdjustPerformancePay} onAdjustWorkHour={onAdjustWorkHour} />)}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>

      <section className="statistics-explainer">
        <div className="explainer-heading">
          <h2>月度核对</h2>
          {hasBaseSalary && summary.baseSalaryStatus === 'PENDING_CONFIRMATION' && <button className="primary-button compact" type="button" onClick={onConfirmBaseSalary}>确认本月底薪</button>}
        </div>
        <dl>
          <div><dt>底薪状态</dt><dd>{salaryStatusLabel[summary.baseSalaryStatus]}</dd></div>
          <div><dt>配置底薪</dt><dd>{formatCurrencyFen(summary.configuredBaseSalaryFen)}</dd></div>
          <div><dt>底薪候选</dt><dd>{formatCurrencyFen(summary.baseSalaryCandidateFen)}</dd></div>
          <div><dt>已确认底薪</dt><dd>{formatCurrencyFen(summary.confirmedBaseSalaryFen)}</dd></div>
          <div><dt>绩效课酬</dt><dd>{formatCurrencyFen(summary.performancePayFen)}</dd></div>
          <div className="explainer-total"><dt>预计合计</dt><dd>{formatCurrencyFen(summary.estimatedTotalFen)}</dd></div>
        </dl>
        <p>只有已确认课程进入台账。课时和金额由确定性规则计算；历史课程按确认当时生效的规则保留结果，不由 AI 直接决定。</p>
      </section>
    </>
  )
}

function LessonLedgerItem({
  item,
  timezone,
  onAdjustPerformancePay,
  onAdjustWorkHour,
}: {
  item: SalaryMonthResponse['details'][number]
  timezone: string
  onAdjustPerformancePay: (detail: SalaryMonthResponse['details'][number]) => void
  onAdjustWorkHour: (detail: SalaryMonthResponse['details'][number]) => void
}) {
  const [searchParams] = useSearchParams()
  const linkedLesson = searchParams.get('lesson')
  const detailsRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (linkedLesson === item.lesson.id && detailsRef.current) {
      detailsRef.current.open = true
      detailsRef.current.scrollIntoView({ block: 'center' })
    }
  }, [linkedLesson, item.lesson.id])
  const { lesson, workHourRecord, performancePay } = item
  const students = lesson.participants.map((student) => student.displayName).join('、')
  const isBlocked = performancePay.calculationStatus === 'BLOCKED'

  return (
    <details ref={detailsRef} className={`ledger-item ${isBlocked ? 'blocked' : ''} ${linkedLesson === lesson.id ? 'is-highlighted' : ''}`}>
      <summary>
        <span className="ledger-time">
          <b>{formatTimeRange(lesson.plannedStartAt, lesson.plannedDurationMinutes, timezone, '-')}</b>
          <small>{lesson.lessonType === 'ONE_TO_ONE' ? '1 对 1' : `${lesson.participants.length} 人班课`}</small>
        </span>
        <span className="ledger-main">
          <b>{lesson.subject.name}</b>
          <small>{students || '未记录学生'}</small>
        </span>
        <span className="ledger-result">
          <b>{isBlocked ? '待处理' : formatCurrencyFen(performancePay.amountFen ?? 0)}</b>
          <small>{formatCompactMinutes(workHourRecord.countedMinutes)} 计入</small>
        </span>
        <ChevronDown size={16} className="ledger-chevron" aria-hidden="true" />
      </summary>
      <div className="ledger-detail">
        <div className="ledger-split" aria-label="本节课时拆分">
          <span><small>义务课时</small><b>{formatCompactMinutes(workHourRecord.obligationMinutes)}</b></span>
          <span><small>绩效课时</small><b>{formatCompactMinutes(workHourRecord.performanceMinutes)}</b></span>
        </div>
        <dl>
          <div><dt>计划时长</dt><dd>{formatCompactMinutes(workHourRecord.plannedMinutes)}</dd></div>
          <div><dt>实际时长</dt><dd>{formatCompactMinutes(workHourRecord.actualMinutes)}</dd></div>
          <div><dt>计入时长</dt><dd>{formatCompactMinutes(workHourRecord.countedMinutes)}</dd></div>
          <div><dt>绩效计费人数</dt><dd>{performancePay.billableHeadcount} 人</dd></div>
          <div><dt>绩效小时费率</dt><dd>{formatCurrencyFen(performancePay.hourlyRateFen)} / 小时</dd></div>
          <div><dt>本节绩效课酬</dt><dd>{formatCurrencyFen(performancePay.amountFen ?? 0)}</dd></div>
        </dl>
        <div className={`ledger-calculation-status ${isBlocked ? 'blocked' : ''}`}>
          <b>{calculationStatusLabel[performancePay.calculationStatus]}</b>
          <span>{describeCompensationBlock(performancePay.blockReason) ?? (isBlocked ? '课酬暂未算出，请核对本节记录。' : '本节结果已写入课时与课酬台账。')}</span>
        </div>
        <div className="ledger-actions">
          <button className="secondary-button compact" type="button" onClick={() => onAdjustWorkHour(item)}>调整有效课时</button>
          {!isBlocked && performancePay.id && <button className="secondary-button compact" type="button" onClick={() => onAdjustPerformancePay(item)}>调整本节课酬</button>}
        </div>
      </div>
    </details>
  )
}

function groupDetailsByDate(details: SalaryMonthResponse['details'], timezone: string) {
  const sorted = [...details].sort((left, right) => left.lesson.plannedStartAt.localeCompare(right.lesson.plannedStartAt))
  const groups = new Map<string, SalaryMonthResponse['details']>()
  sorted.forEach((item) => {
    const date = dateKeyFromInstant(item.lesson.plannedStartAt, timezone)
    groups.set(date, [...(groups.get(date) ?? []), item])
  })
  return Array.from(groups.entries())
}

function shiftMonthDate(dateKey: string, amount: number) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + amount, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

function formatMonthHeading(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number)
  return `${year} 年 ${month} 月`
}
