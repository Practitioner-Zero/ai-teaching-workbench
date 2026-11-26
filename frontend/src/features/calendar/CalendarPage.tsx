import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck2, ChevronLeft, ChevronRight, Plus, Repeat, Search } from 'lucide-react'
import { SegmentedControl } from '@radix-ui/themes'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { lessonApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView, RecurringScheduleResponse } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { FilterPopover } from '../../components/FilterPopover'
import { LessonCard } from '../../components/LessonCard'
import { Header } from '../../components/Shell'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { addDays, dateKeyFromInstant, dateKeyInTimeZone, dateSpanToInstants, dayNumber, formatDateHeading, formatTime, monthBounds, startOfWeek, weekdayShort } from '../../lib/format'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { CancelLessonSheet } from '../lessons/CancelLessonSheet'
import { ConfirmLessonSheet } from '../lessons/ConfirmLessonSheet'
import { BatchConfirmLessonSheet } from '../lessons/BatchConfirmLessonSheet'
import { CreateLessonSheet } from '../lessons/CreateLessonSheet'
import { EditLessonSheet } from '../lessons/EditLessonSheet'
import { RecurringLessonSheet } from '../lessons/RecurringLessonSheet'
import { EndRecurringScheduleSheet } from '../lessons/EndRecurringScheduleSheet'
import { LessonDetailSheet } from '../lessons/LessonDetailSheet'
import { isCalendarDate } from '../../lib/navigationDate'
import { getLessonStage } from '../../lib/lessonPresentation'
import { useNow } from '../../lib/useNow'

type CalendarMode = 'day' | 'week' | 'month'

export function CalendarPage() {
  const { workspaceId } = useWorkspace()
  if (!workspaceId) return <WorkspaceRequired />
  return <CalendarContent workspaceId={workspaceId} />
}

function CalendarContent({ workspaceId }: { workspaceId: string }) {
  const top = useRef<HTMLDivElement>(null)
  const [searchParams] = useSearchParams()
  const linkedDate = searchParams.get('date')
  const linkedView = searchParams.get('view')
  const now = useNow()
  const [date, setDate] = useState<string>()
  const [mode, setMode] = useState<CalendarMode>('week')
  const [createOpen, setCreateOpen] = useState(false)
  const [createTemplate, setCreateTemplate] = useState<LessonView>()
  const [recurringOpen, setRecurringOpen] = useState(false)
  const [confirmingLesson, setConfirmingLesson] = useState<LessonView>()
  const [editingLesson, setEditingLesson] = useState<LessonView>()
  const [savedLesson, setSavedLesson] = useState<LessonView>()
  const [savedRecurring, setSavedRecurring] = useState<RecurringScheduleResponse>()
  const [cancellingLesson, setCancellingLesson] = useState<LessonView>()
  const [endingRecurringLesson, setEndingRecurringLesson] = useState<LessonView>()
  const [detailLesson, setDetailLesson] = useState<LessonView>()
  const [batchSelection, setBatchSelection] = useState<string[]>([])
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [studentId, setStudentId] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [lessonType, setLessonType] = useState('')
  const [status, setStatus] = useState('')
  function openCreateLesson(templateLesson?: LessonView) {
    setCreateTemplate(templateLesson)
    setCreateOpen(true)
  }
  useEffect(() => {
    if (linkedDate && isCalendarDate(linkedDate)) setDate(linkedDate)
    if (linkedView === 'day' || linkedView === 'week' || linkedView === 'month') setMode(linkedView)
  }, [linkedDate, linkedView])
  useEffect(() => {
    if (savedLesson || savedRecurring) top.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [savedLesson, savedRecurring])

  const bootstrapQuery = useQuery({ queryKey: queryKeys.bootstrap(workspaceId), queryFn: () => workspaceApi.getBootstrap(workspaceId) })
  const timeZone = bootstrapQuery.data?.workspace.timezone
  const selectedDate = date ?? (timeZone ? dateKeyInTimeZone(new Date(), timeZone) : undefined)
  const visibleRange = useMemo(() => selectedDate && timeZone ? rangeForMode(selectedDate, timeZone, mode, bootstrapQuery.data?.workspace.weekStartsOn ?? 1) : undefined, [bootstrapQuery.data?.workspace.weekStartsOn, mode, selectedDate, timeZone])
  const lessonsQuery = useQuery({
    queryKey: visibleRange ? queryKeys.lessonRange(workspaceId, visibleRange.from, visibleRange.to) : ['workspace', workspaceId, 'lessons-range', 'waiting'],
    queryFn: () => lessonApi.list(workspaceId, visibleRange!.from, visibleRange!.to),
    enabled: Boolean(visibleRange) && (!linkedDate || isCalendarDate(linkedDate)),
  })

  if (bootstrapQuery.isPending) return <LoadingState label="正在读取学生、科目和工作区时区…" />
  if (linkedDate && !isCalendarDate(linkedDate)) return <ErrorState message="链接中的课程日期无效，请从首页重新打开安排。" />
  if (bootstrapQuery.isError) { const error = getRequestError(bootstrapQuery.error); return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} /> }
  if (!bootstrapQuery.data || !selectedDate || !timeZone || !visibleRange) return <ErrorState message="工作区基础数据为空，暂时无法排课。" />
  const lessons = [...(lessonsQuery.data ?? [])].sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))
  const normalizedKeyword = keyword.trim().toLocaleLowerCase()
  const visibleLessons = lessons.filter((lesson) => {
    const matchesKeyword = !normalizedKeyword || lesson.subject.name.toLocaleLowerCase().includes(normalizedKeyword) || lesson.participants.some((student) => student.displayName.toLocaleLowerCase().includes(normalizedKeyword))
    return matchesKeyword && (!studentId || lesson.participants.some((student) => student.id === studentId)) && (!subjectId || lesson.subject.id === subjectId) && (!lessonType || lesson.lessonType === lessonType) && (!status || lesson.status === status)
  })
  const grouped = groupByDate(visibleLessons, timeZone)
  const selectedLessons = grouped.get(selectedDate) ?? []
  const step = mode === 'day' ? 1 : mode === 'week' ? 7 : 31
  const activeFilterCount = [studentId, subjectId, lessonType, status].filter(Boolean).length

  function clearFilters() {
    setStudentId('')
    setSubjectId('')
    setLessonType('')
    setStatus('')
    setBatchSelection([])
  }

  return <>
    <div ref={top}><Header title="排课日历" /></div>
    {savedLesson && <section className="saved-lesson-notice" role="status"><div><b>排课已调整</b><p>{dateKeyFromInstant(savedLesson.plannedStartAt, timeZone)} · {formatTime(savedLesson.plannedStartAt, timeZone)} · {savedLesson.subject.name} · {savedLesson.participants.map((student) => student.displayName).join('、')}</p></div><button className="secondary-button" type="button" onClick={() => setSavedLesson(undefined)}>知道了</button></section>}
    {savedRecurring && <section className="saved-lesson-notice" role="status"><div><b>周期排课已生成 {savedRecurring.createdLessonCount} 节课</b><p>已定位到首节课所在周，可切换日、周、月查看安排。</p></div><button className="secondary-button" type="button" onClick={() => setSavedRecurring(undefined)}>知道了</button></section>}
    <section className="calendar-command-bar">
      <SegmentedControl.Root className="calendar-period-control" value={mode} onValueChange={(value) => setMode(value as CalendarMode)} size="2" aria-label="日历视图">
        {([['day', '日'], ['week', '周'], ['month', '月']] as const).map(([value, label]) => <SegmentedControl.Item key={value} value={value}>{label}</SegmentedControl.Item>)}
      </SegmentedControl.Root>
      <div className="calendar-command-actions"><button className="secondary-button" type="button" onClick={() => { setSelectionMode((current) => !current); setBatchSelection([]) }}>{selectionMode ? '退出选择' : '批量确认'}</button><button className="calendar-add-button" type="button" onClick={() => openCreateLesson()}><Plus size={16} strokeWidth={2.3} aria-hidden="true" />排一节课</button></div>
    </section>
    <div className="calendar-tools">
    <section className="date-navigator ledger-navigator" aria-label="选择日期">
      <button type="button" aria-label="上一段时间" onClick={() => setDate(addDays(selectedDate, -step))}><ChevronLeft size={19} strokeWidth={2.2} aria-hidden="true" /></button>
      <div className="calendar-date-heading"><span>{modeHeading(selectedDate, mode, bootstrapQuery.data.workspace.weekStartsOn)}</span><small>{visibleLessons.length} 节安排</small><DateTimeControl aria-label="跳转日期" type="date" commitValidOnly value={selectedDate} onValueChange={(next) => { if (isCalendarDate(next)) setDate(next) }} /></div>
      <button type="button" aria-label="下一段时间" onClick={() => setDate(addDays(selectedDate, step))}><ChevronRight size={19} strokeWidth={2.2} aria-hidden="true" /></button>
    </section>
    <section className="calendar-filter-panel" aria-label="日历搜索与筛选">
      <label className="calendar-search"><Search size={16} strokeWidth={2.2} aria-hidden="true" /><input aria-label="搜索学生或科目" value={keyword} onChange={(event) => { setKeyword(event.target.value); setBatchSelection([]) }} placeholder="搜索学生或科目" /></label>
      <FilterPopover activeCount={activeFilterCount} onClear={clearFilters}>
        <div className="calendar-filter-row">
        <ValueSelect value={studentId} onValueChange={(next) => { setStudentId(next); setBatchSelection([]) }}><option value="">全部学生</option>{bootstrapQuery.data.students.filter((student) => student.status === 'ACTIVE').map((student) => <option key={student.id} value={student.id}>{student.displayName}</option>)}</ValueSelect>
        <ValueSelect value={subjectId} onValueChange={(next) => { setSubjectId(next); setBatchSelection([]) }}><option value="">全部科目</option>{bootstrapQuery.data.subjects.filter((subject) => subject.status === 'ACTIVE').map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</ValueSelect>
        <ValueSelect value={lessonType} onValueChange={(next) => { setLessonType(next); setBatchSelection([]) }}><option value="">全部形式</option><option value="ONE_TO_ONE">一对一</option><option value="GROUP">班课</option></ValueSelect>
        <ValueSelect value={status} onValueChange={(next) => { setStatus(next); setBatchSelection([]) }}><option value="">全部状态</option><option value="SCHEDULED">未记录</option><option value="CONFIRMED">已记录</option><option value="EXCEPTION_PENDING">待处理</option><option value="CANCELLED">已取消</option></ValueSelect>
        </div>
      </FilterPopover>
    </section>
    </div>
    {lessonsQuery.isPending ? <LoadingState label="正在整理课程账本…" /> : lessonsQuery.isError ? <ErrorState message={getRequestError(lessonsQuery.error).message} onRetry={() => lessonsQuery.refetch()} /> : <>
      {mode === 'day' && <DayView lessons={selectedLessons} selectedDate={selectedDate} timeZone={timeZone} selectionMode={selectionMode} selectedIds={batchSelection} onToggleSelection={(lesson) => setBatchSelection((current) => current.includes(lesson.id) ? current.filter((id) => id !== lesson.id) : [...current, lesson.id])} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onOpenDetails={setDetailLesson} onCreate={() => openCreateLesson()} />}
      {mode === 'week' && <WeekView startDate={visibleRange.fromDate} selectedDate={selectedDate} grouped={grouped} timeZone={timeZone} selectionMode={selectionMode} selectedIds={batchSelection} onToggleSelection={(lesson) => setBatchSelection((current) => current.includes(lesson.id) ? current.filter((id) => id !== lesson.id) : [...current, lesson.id])} onSelect={setDate} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onOpenDetails={setDetailLesson} />}
      {mode === 'month' && <MonthView selectedDate={selectedDate} grouped={grouped} timeZone={timeZone} weekStartsOn={bootstrapQuery.data.workspace.weekStartsOn} onSelect={(nextDate) => { setDate(nextDate); setMode('day') }} />}
    </>}
    {selectionMode && <div className="batch-selection-bar"><span>已选择 {batchSelection.length} 节</span><button className="primary-button" type="button" disabled={batchSelection.length === 0} onClick={() => setBatchConfirmOpen(true)}>继续确认</button></div>}
    <section className="calendar-secondary-actions"><button type="button" onClick={() => setRecurringOpen(true)}><span className="bento-icon-pill" aria-hidden="true"><Repeat size={16} /></span><b>周期排课</b><small>先预览，再整批生成</small></button><button type="button" onClick={() => { setDate(dateKeyInTimeZone(new Date(), timeZone)); setMode('day') }}><span className="bento-icon-pill" aria-hidden="true"><CalendarCheck2 size={16} /></span><b>回到今天</b><small>查看待确认课程</small></button></section>
    <CreateLessonSheet open={createOpen} workspaceId={workspaceId} date={selectedDate} bootstrap={bootstrapQuery.data} templateLesson={createTemplate} onClose={() => setCreateOpen(false)} onCreated={(lesson) => { setDate(dateKeyFromInstant(lesson.plannedStartAt, timeZone)); setMode('day'); setKeyword(''); setStudentId(''); setSubjectId(''); setLessonType(''); setStatus(''); setSelectionMode(false); setBatchSelection([]) }} />
    <RecurringLessonSheet open={recurringOpen} workspaceId={workspaceId} date={selectedDate} bootstrap={bootstrapQuery.data} onClose={() => setRecurringOpen(false)} onCreated={(result) => { setSavedLesson(undefined); setSavedRecurring(result); const first = [...result.lessons].sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))[0]; if (first) setDate(dateKeyFromInstant(first.plannedStartAt, timeZone)); setMode('week'); setKeyword(''); setStudentId(''); setSubjectId(''); setLessonType(''); setStatus(''); setSelectionMode(false); setBatchSelection([]) }} />
    <EditLessonSheet lesson={editingLesson} workspaceId={workspaceId} bootstrap={bootstrapQuery.data} onClose={() => setEditingLesson(undefined)} onSaved={(lesson) => { setSavedRecurring(undefined); setSavedLesson(lesson); setDate(dateKeyFromInstant(lesson.plannedStartAt, timeZone)); setMode('day'); setKeyword(''); setStudentId(''); setSubjectId(''); setLessonType(''); setStatus(''); setSelectionMode(false); setBatchSelection([]) }} />
    <CancelLessonSheet lesson={cancellingLesson} workspaceId={workspaceId} onClose={() => setCancellingLesson(undefined)} onSaved={() => undefined} />
    <EndRecurringScheduleSheet lesson={endingRecurringLesson} workspaceId={workspaceId} defaultUntil={endingRecurringLesson ? dateKeyFromInstant(endingRecurringLesson.plannedStartAt, timeZone) : selectedDate} onClose={() => setEndingRecurringLesson(undefined)} />
    <ConfirmLessonSheet lesson={confirmingLesson} workspaceId={workspaceId} timeZone={timeZone} onClose={() => setConfirmingLesson(undefined)} />
    <LessonDetailSheet lesson={detailLesson} timeZone={timeZone} onClose={() => setDetailLesson(undefined)} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onCopy={openCreateLesson} />
    {batchConfirmOpen && <BatchConfirmLessonSheet lessons={visibleLessons.filter((lesson) => batchSelection.includes(lesson.id) && getLessonStage(lesson, now) === 'awaitingRecord')} workspaceId={workspaceId} timeZone={timeZone} onClose={() => { setBatchConfirmOpen(false); setSelectionMode(false); setBatchSelection([]) }} />}
  </>
}

function DayView({ lessons, selectedDate, timeZone, selectionMode, selectedIds, onToggleSelection, onConfirm, onEdit, onCancel, onEndRecurring, onOpenDetails, onCreate }: { lessons: LessonView[]; selectedDate: string; timeZone: string; selectionMode: boolean; selectedIds: string[]; onToggleSelection: (lesson: LessonView) => void; onConfirm: (lesson: LessonView) => void; onEdit: (lesson: LessonView) => void; onCancel: (lesson: LessonView) => void; onEndRecurring: (lesson: LessonView) => void; onOpenDetails: (lesson: LessonView) => void; onCreate: () => void }) {
  return <section className="calendar-day-section"><div className="calendar-section-heading"><div><span>当天安排</span><h2>{formatDateHeading(selectedDate)}</h2></div><b>{lessons.filter((lesson) => lesson.status !== 'CANCELLED').length} 节</b></div>{lessons.length === 0 ? <EmptyState title="这一天还没有排课" description="新增一节课，保存后会立即出现在日、周、月视图。" action={<button className="primary-button" type="button" onClick={onCreate}>新增单次课</button>} /> : <div className="calendar-lesson-list">{lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={timeZone} selectionMode={selectionMode} selected={selectedIds.includes(lesson.id)} onToggleSelection={onToggleSelection} onConfirm={onConfirm} onEdit={onEdit} onCancel={onCancel} onEndRecurring={onEndRecurring} onOpenDetails={onOpenDetails} key={lesson.id} />)}</div>}</section>
}

function WeekView({ startDate, selectedDate, grouped, timeZone, selectionMode, selectedIds, onToggleSelection, onSelect, onConfirm, onEdit, onCancel, onEndRecurring, onOpenDetails }: { startDate: string; selectedDate: string; grouped: Map<string, LessonView[]>; timeZone: string; selectionMode: boolean; selectedIds: string[]; onToggleSelection: (lesson: LessonView) => void; onSelect: (date: string) => void; onConfirm: (lesson: LessonView) => void; onEdit: (lesson: LessonView) => void; onCancel: (lesson: LessonView) => void; onEndRecurring: (lesson: LessonView) => void; onOpenDetails: (lesson: LessonView) => void }) {
  const dates = Array.from({ length: 7 }, (_, index) => addDays(startDate, index))
  return <section className="week-ledger"><div className="week-strip">{dates.map((date) => <button className={date === selectedDate ? 'active' : ''} type="button" key={date} onClick={() => onSelect(date)}><span>{weekdayShort(date)}</span><b>{dayNumber(date)}</b><i>{(grouped.get(date) ?? []).filter((lesson) => lesson.status !== 'CANCELLED').length || ''}</i></button>)}</div><div className="week-day-list">{dates.map((date) => { const lessons = grouped.get(date) ?? []; if (lessons.length === 0) return null; return <article className="week-day-group" key={date}><header><div><span>{weekdayShort(date)}</span><b>{date.slice(5).replace('-', '.')}</b></div><small>{lessons.length} 节</small></header><div className="calendar-lesson-list compact-list">{lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={timeZone} selectionMode={selectionMode} selected={selectedIds.includes(lesson.id)} onToggleSelection={onToggleSelection} onConfirm={onConfirm} onEdit={onEdit} onCancel={onCancel} onEndRecurring={onEndRecurring} onOpenDetails={onOpenDetails} key={lesson.id} />)}</div></article> })}{grouped.size === 0 && <EmptyState title="本周还没有课程" description="可以排一节单次课，或使用周期排课生成固定安排。" />}</div></section>
}

function MonthView({ selectedDate, grouped, timeZone, weekStartsOn, onSelect }: { selectedDate: string; grouped: Map<string, LessonView[]>; timeZone: string; weekStartsOn: number; onSelect: (date: string) => void }) {
  const bounds = monthBounds(selectedDate); const gridStart = startOfWeek(bounds.from, weekStartsOn); const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index)); const currentMonth = selectedDate.slice(0, 7)
  return <section className="month-ledger"><div className="month-weekdays">{Array.from({ length: 7 }, (_, index) => weekdayShort(addDays(gridStart, index))).map((label) => <span key={label}>{label}</span>)}</div><div className="month-grid">{days.map((date) => { const lessons = grouped.get(date) ?? []; const active = lessons.filter((lesson) => lesson.status !== 'CANCELLED'); return <button className={`${date.startsWith(currentMonth) ? '' : 'outside'} ${date === selectedDate ? 'selected' : ''}`} type="button" key={date} onClick={() => onSelect(date)}><b>{dayNumber(date)}</b>{active.length > 0 && <span>{active.length} 节</span>}<i>{active.slice(0, 3).map((lesson) => <em className={`dot ${lesson.lessonType === 'GROUP' ? 'group' : ''}`} key={lesson.id} />)}</i></button> })}</div><div className="month-selected"><div><span>已选日期</span><b>{formatDateHeading(selectedDate)}</b></div><small>{(grouped.get(selectedDate) ?? []).length} 节课程 · 点击切换到日视图可管理</small></div></section>
}

function rangeForMode(date: string, timeZone: string, mode: CalendarMode, weekStartsOn: number) { let fromDate = date; let toDate = addDays(date, 1); if (mode === 'week') { fromDate = startOfWeek(date, weekStartsOn); toDate = addDays(fromDate, 7) } if (mode === 'month') { const bounds = monthBounds(date); fromDate = startOfWeek(bounds.from, weekStartsOn); toDate = addDays(fromDate, 42) } return { ...dateSpanToInstants(fromDate, toDate, timeZone), fromDate, toDate } }
function groupByDate(lessons: LessonView[], timeZone: string) { const groups = new Map<string, LessonView[]>(); lessons.forEach((lesson) => { const date = dateKeyFromInstant(lesson.plannedStartAt, timeZone); groups.set(date, [...(groups.get(date) ?? []), lesson]) }); return groups }
function modeHeading(date: string, mode: CalendarMode, weekStartsOn: number) { if (mode === 'day') return formatDateHeading(date); if (mode === 'week') { const start = startOfWeek(date, weekStartsOn); return `${start.slice(5).replace('-', '.')} 至 ${addDays(start, 6).slice(5).replace('-', '.')}` } return `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月` }
