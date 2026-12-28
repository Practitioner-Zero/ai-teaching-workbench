import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck2, ChevronLeft, ChevronRight, Copy, Plus, Repeat, Search } from 'lucide-react'
import { SegmentedControl } from '@radix-ui/themes'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { lessonApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonView, RecurringScheduleResponse } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { MirrorPhotoShowcase } from '../../components/GlassArtwork'
import { OrbitalClock3D } from '../../components/Glass3DModels'
import { FilterPopover } from '../../components/FilterPopover'
import { LessonCard } from '../../components/LessonCard'
import { Header } from '../../components/Shell'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { addDays, dateKeyFromInstant, dateKeyInTimeZone, dateSpanToInstants, dayNumber, formatDateHeading, formatTime, monthBounds, startOfWeek, weekdayShort } from '../../lib/format'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { CancelLessonSheet } from '../lessons/CancelLessonSheet'
import { ConfirmLessonSheet } from '../lessons/ConfirmLessonSheet'
import { BatchConfirmLessonSheet } from '../lessons/BatchConfirmLessonSheet'
import { CopyLastWeekSheet } from '../lessons/CopyLastWeekSheet'
import { CreateLessonSheet } from '../lessons/CreateLessonSheet'
import { EditLessonSheet } from '../lessons/EditLessonSheet'
import { RecurringLessonSheet } from '../lessons/RecurringLessonSheet'
import { EndRecurringScheduleSheet } from '../lessons/EndRecurringScheduleSheet'
import { LessonDetailSheet } from '../lessons/LessonDetailSheet'
import { isCalendarDate } from '../../lib/navigationDate'
import { getLessonStage } from '../../lib/lessonPresentation'
import { useNow } from '../../lib/useNow'
import { WeekTimetableGrid, type WeekDisplayStyle } from './WeekTimetableGrid'

type CalendarMode = 'day' | 'week' | 'month'

interface CalendarSavedView {
  date?: string
  mode: CalendarMode
  keyword: string
  studentId: string
  subjectId: string
  lessonType: string
  status: string
}

const calendarSavedViewByWorkspace = new Map<string, CalendarSavedView>()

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
  const saved = calendarSavedViewByWorkspace.get(workspaceId)
  const [date, setDate] = useState<string | undefined>(() => saved?.date)
  const [mode, setMode] = useState<CalendarMode>(() => saved?.mode ?? 'week')
  const [createOpen, setCreateOpen] = useState(false)
  const [createTemplate, setCreateTemplate] = useState<LessonView>()
  const [createInitialDate, setCreateInitialDate] = useState<string>()
  const [createInitialTime, setCreateInitialTime] = useState<string>()
  const [copyLastWeekOpen, setCopyLastWeekOpen] = useState(false)
  const [copiedNoticeCount, setCopiedNoticeCount] = useState<number>()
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
  const [keyword, setKeyword] = useState(() => saved?.keyword ?? '')
  const [studentId, setStudentId] = useState(() => saved?.studentId ?? '')
  const [subjectId, setSubjectId] = useState(() => saved?.subjectId ?? '')
  const [lessonType, setLessonType] = useState(() => saved?.lessonType ?? '')
  const [status, setStatus] = useState(() => saved?.status ?? '')
  useEffect(() => {
    calendarSavedViewByWorkspace.set(workspaceId, { date, mode, keyword, studentId, subjectId, lessonType, status })
  }, [workspaceId, date, mode, keyword, studentId, subjectId, lessonType, status])
  function openCreateLesson(templateLesson?: LessonView, targetDate?: string, targetTime?: string) {
    setCreateTemplate(templateLesson)
    setCreateInitialDate(targetDate)
    setCreateInitialTime(targetTime)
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

  if (bootstrapQuery.isPending) return <LoadingState label="正在翻开你的课表…" />
  if (linkedDate && !isCalendarDate(linkedDate)) return <ErrorState message="这个日期链接好像失效了，回首页重新打开吧。" />
  if (bootstrapQuery.isError) { const error = getRequestError(bootstrapQuery.error); return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} /> }
  if (!bootstrapQuery.data || !selectedDate || !timeZone || !visibleRange) return <ErrorState message="课表资料还没准备好，稍后再试一次。" />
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
    <MirrorPhotoShowcase
      photo={mode === 'month' ? 'alpine-lake' : mode === 'week' ? 'campus-lawn' : 'sky-trees'}
      kicker="SCHEDULE / HORIZON"
      title={modeHeading(selectedDate, mode, bootstrapQuery.data.workspace.weekStartsOn)}
      meta={visibleLessons.length > 0 ? `这期间排了 ${visibleLessons.length} 节课，轻点卡片随时微调` : '这段时间还没排课，给自己留了点空档'}
      trailing={<OrbitalClock3D size={72} />}
    />
    {savedLesson && <section className="saved-lesson-notice" role="status"><div><b>课表已更新</b><p>{dateKeyFromInstant(savedLesson.plannedStartAt, timeZone)} · {formatTime(savedLesson.plannedStartAt, timeZone)} · {savedLesson.subject.name} · {savedLesson.participants.map((student) => student.displayName).join('、')}</p></div><button className="secondary-button" type="button" onClick={() => setSavedLesson(undefined)}>好的</button></section>}
    {savedRecurring && <section className="saved-lesson-notice" role="status"><div><b>一口气排好了 {savedRecurring.createdLessonCount} 节课</b><p>已帮你跳到首节课那一周，日/周/月视图都能随时看。</p></div><button className="secondary-button" type="button" onClick={() => setSavedRecurring(undefined)}>好的</button></section>}
    {copiedNoticeCount !== undefined && <section className="saved-lesson-notice" role="status"><div><b>已从上周复制 {copiedNoticeCount} 节课到本周</b><p>有临时变动直接点课块微调即可。</p></div><button className="secondary-button" type="button" onClick={() => setCopiedNoticeCount(undefined)}>好的</button></section>}
    <section className="calendar-command-bar">
      <SegmentedControl.Root className="calendar-period-control" value={mode} onValueChange={(value) => setMode(value as CalendarMode)} size="2" aria-label="日历视图">
        {([['day', '日'], ['week', '周'], ['month', '月']] as const).map(([value, label]) => <SegmentedControl.Item key={value} value={value}>{label}</SegmentedControl.Item>)}
      </SegmentedControl.Root>
      <div className="calendar-command-actions">
        {mode === 'week' && <button className="secondary-button" type="button" onClick={() => setCopyLastWeekOpen(true)}><Copy size={14} aria-hidden="true" />复制上周</button>}
        <button className="secondary-button" type="button" onClick={() => { setSelectionMode((current) => !current); setBatchSelection([]) }}>{selectionMode ? '退出多选' : '批量记课'}</button>
        <button className="calendar-add-button" type="button" onClick={() => openCreateLesson()}><Plus size={16} strokeWidth={2.3} aria-hidden="true" />排一节课</button>
      </div>
    </section>
    <div className="calendar-tools">
    <section className="date-navigator ledger-navigator" aria-label="选择日期">
      <button type="button" aria-label="上一段时间" onClick={() => setDate(addDays(selectedDate, -step))}><ChevronLeft size={19} strokeWidth={2.2} aria-hidden="true" /></button>
      <div className="calendar-date-heading"><span>{modeHeading(selectedDate, mode, bootstrapQuery.data.workspace.weekStartsOn)}</span><small>{visibleLessons.length} 节课</small><DateTimeControl aria-label="跳转日期" type="date" commitValidOnly value={selectedDate} onValueChange={(next) => { if (isCalendarDate(next)) setDate(next) }} /></div>
      <button type="button" aria-label="下一段时间" onClick={() => setDate(addDays(selectedDate, step))}><ChevronRight size={19} strokeWidth={2.2} aria-hidden="true" /></button>
    </section>
    <section className="calendar-filter-panel" aria-label="日历搜索与筛选">
      <label className="calendar-search"><Search size={16} strokeWidth={2.2} aria-hidden="true" /><input aria-label="搜索学生或科目" value={keyword} onChange={(event) => { setKeyword(event.target.value); setBatchSelection([]) }} placeholder="找学生、找科目…" /></label>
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
    {lessonsQuery.isPending ? <LoadingState label="正在对齐课表…" /> : lessonsQuery.isError ? <ErrorState message={getRequestError(lessonsQuery.error).message} onRetry={() => lessonsQuery.refetch()} /> : <>
      {mode === 'day' && <DayView lessons={selectedLessons} selectedDate={selectedDate} timeZone={timeZone} selectionMode={selectionMode} selectedIds={batchSelection} onToggleSelection={(lesson) => setBatchSelection((current) => current.includes(lesson.id) ? current.filter((id) => id !== lesson.id) : [...current, lesson.id])} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onOpenDetails={setDetailLesson} onCreate={() => openCreateLesson()} />}
      {mode === 'week' && <WeekView startDate={visibleRange.fromDate} selectedDate={selectedDate} grouped={grouped} timeZone={timeZone} selectionMode={selectionMode} selectedIds={batchSelection} onToggleSelection={(lesson) => setBatchSelection((current) => current.includes(lesson.id) ? current.filter((id) => id !== lesson.id) : [...current, lesson.id])} onSelect={setDate} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onOpenDetails={setDetailLesson} onSlotClick={(slotDate, slotTime) => openCreateLesson(undefined, slotDate, slotTime)} />}
      {mode === 'month' && <MonthView selectedDate={selectedDate} grouped={grouped} timeZone={timeZone} weekStartsOn={bootstrapQuery.data.workspace.weekStartsOn} selectionMode={selectionMode} selectedIds={batchSelection} onToggleSelection={(lesson) => setBatchSelection((current) => current.includes(lesson.id) ? current.filter((id) => id !== lesson.id) : [...current, lesson.id])} onSelect={setDate} onOpenDay={() => setMode('day')} onConfirm={setConfirmingLesson} onEdit={setEditingLesson} onCancel={setCancellingLesson} onEndRecurring={setEndingRecurringLesson} onOpenDetails={setDetailLesson} onCreate={() => openCreateLesson()} />}
    </>}
    {selectionMode && (() => {
      const selectableCount = visibleLessons.filter((lesson) => getLessonStage(lesson, now) === 'awaitingRecord').length
      return (
        <div className="batch-selection-bar">
          <span>
            {selectableCount === 0
              ? '当前范围没有「已结束待记录」的课程（未开课或已确认的课不可批量记课）'
              : `已选 ${batchSelection.length} / ${selectableCount} 节待记录课程`}
          </span>
          <button className="primary-button" type="button" disabled={batchSelection.length === 0} onClick={() => setBatchConfirmOpen(true)}>一起确认</button>
        </div>
      )
    })()}
    <section className="calendar-secondary-actions"><button type="button" onClick={() => setRecurringOpen(true)}><span className="bento-icon-pill" aria-hidden="true"><Repeat size={16} /></span><b>周期排课</b><small>每周固定课一键排齐</small></button><button type="button" onClick={() => { setDate(dateKeyInTimeZone(new Date(), timeZone)); setMode('day') }}><span className="bento-icon-pill" aria-hidden="true"><CalendarCheck2 size={16} /></span><b>回到今天</b><small>一键跳回今日课表</small></button></section>
    <CreateLessonSheet
      open={createOpen}
      workspaceId={workspaceId}
      date={createInitialDate ?? selectedDate}
      initialTime={createInitialTime}
      bootstrap={bootstrapQuery.data}
      templateLesson={createTemplate}
      onClose={() => setCreateOpen(false)}
      onCreated={(lesson) => { setDate(dateKeyFromInstant(lesson.plannedStartAt, timeZone)); setKeyword(''); setStudentId(''); setSubjectId(''); setLessonType(''); setStatus(''); setSelectionMode(false); setBatchSelection([]) }}
      onCreatedRecurring={(result) => { setSavedLesson(undefined); setSavedRecurring(result); const first = [...result.lessons].sort((left, right) => left.plannedStartAt.localeCompare(right.plannedStartAt))[0]; if (first) setDate(dateKeyFromInstant(first.plannedStartAt, timeZone)); setMode('week'); setKeyword(''); setStudentId(''); setSubjectId(''); setLessonType(''); setStatus(''); setSelectionMode(false); setBatchSelection([]) }}
    />
    <CopyLastWeekSheet
      open={copyLastWeekOpen}
      workspaceId={workspaceId}
      weekStartDate={startOfWeek(selectedDate, bootstrapQuery.data.workspace.weekStartsOn)}
      timeZone={timeZone}
      currentWeekLessons={lessons}
      onClose={() => setCopyLastWeekOpen(false)}
      onCopied={(count) => { setSavedLesson(undefined); setSavedRecurring(undefined); setCopiedNoticeCount(count) }}
    />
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
  return <section className="calendar-day-section"><div className="calendar-section-heading"><div><span>当天安排</span><h2>{formatDateHeading(selectedDate)}</h2></div><b>{lessons.filter((lesson) => lesson.status !== 'CANCELLED').length} 节</b></div>{lessons.length === 0 ? <EmptyState title="这一天空着呢" description="没有排课的日子也挺好，想临时加课随时记一笔。" action={<button className="primary-button" type="button" onClick={onCreate}>排一节课</button>} /> : <div className="calendar-lesson-list">{lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={timeZone} selectionMode={selectionMode} selected={selectedIds.includes(lesson.id)} onToggleSelection={onToggleSelection} onConfirm={onConfirm} onEdit={onEdit} onCancel={onCancel} onEndRecurring={onEndRecurring} onOpenDetails={onOpenDetails} key={lesson.id} />)}</div>}</section>
}

function WeekView({ startDate, selectedDate, grouped, timeZone, selectionMode, selectedIds, onToggleSelection, onSelect, onConfirm, onEdit, onCancel, onEndRecurring, onOpenDetails, onSlotClick }: { startDate: string; selectedDate: string; grouped: Map<string, LessonView[]>; timeZone: string; selectionMode: boolean; selectedIds: string[]; onToggleSelection: (lesson: LessonView) => void; onSelect: (date: string) => void; onConfirm: (lesson: LessonView) => void; onEdit: (lesson: LessonView) => void; onCancel: (lesson: LessonView) => void; onEndRecurring: (lesson: LessonView) => void; onOpenDetails: (lesson: LessonView) => void; onSlotClick?: (date: string, time: string) => void }) {
  const [displayStyle, setDisplayStyle] = useState<WeekDisplayStyle>('grid')
  const dates = Array.from({ length: 7 }, (_, index) => addDays(startDate, index))
  return (
    <section className="week-ledger">
      <WeekTimetableGrid
        startDate={startDate}
        selectedDate={selectedDate}
        grouped={grouped}
        timeZone={timeZone}
        displayStyle={displayStyle}
        onDisplayStyleChange={setDisplayStyle}
        selectionMode={selectionMode}
        selectedIds={selectedIds}
        onToggleSelection={onToggleSelection}
        onSelectDate={onSelect}
        onOpenDetails={onOpenDetails}
        onSlotClick={onSlotClick}
      />
      {displayStyle === 'list' && (
        <>
          <div className="week-strip">{dates.map((date) => <button className={date === selectedDate ? 'active' : ''} type="button" key={date} onClick={() => onSelect(date)}><span>{weekdayShort(date)}</span><b>{dayNumber(date)}</b><i>{(grouped.get(date) ?? []).filter((lesson) => lesson.status !== 'CANCELLED').length || ''}</i></button>)}</div>
          <div className="week-day-list">{dates.map((date) => { const lessons = grouped.get(date) ?? []; if (lessons.length === 0) return null; return <article className="week-day-group" key={date}><header><div><span>{weekdayShort(date)}</span><b>{date.slice(5).replace('-', '.')}</b></div><small>{lessons.length} 节</small></header><div className="calendar-lesson-list compact-list">{lessons.map((lesson) => <LessonCard lesson={lesson} timeZone={timeZone} selectionMode={selectionMode} selected={selectedIds.includes(lesson.id)} onToggleSelection={onToggleSelection} onConfirm={onConfirm} onEdit={onEdit} onCancel={onCancel} onEndRecurring={onEndRecurring} onOpenDetails={onOpenDetails} key={lesson.id} />)}</div></article> })}{grouped.size === 0 && <EmptyState title="这周课表还是空的" description="点上方排单次课，或者用周期排课把每周固定课一次排齐。" />}</div>
        </>
      )}
    </section>
  )
}

function MonthView({ selectedDate, grouped, timeZone, weekStartsOn, selectionMode, selectedIds, onToggleSelection, onSelect, onOpenDay, onConfirm, onEdit, onCancel, onEndRecurring, onOpenDetails, onCreate }: { selectedDate: string; grouped: Map<string, LessonView[]>; timeZone: string; weekStartsOn: number; selectionMode: boolean; selectedIds: string[]; onToggleSelection: (lesson: LessonView) => void; onSelect: (date: string) => void; onOpenDay: () => void; onConfirm: (lesson: LessonView) => void; onEdit: (lesson: LessonView) => void; onCancel: (lesson: LessonView) => void; onEndRecurring: (lesson: LessonView) => void; onOpenDetails: (lesson: LessonView) => void; onCreate: () => void }) {
  const bounds = monthBounds(selectedDate); const gridStart = startOfWeek(bounds.from, weekStartsOn); const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index)); const currentMonth = selectedDate.slice(0, 7)
  const dayLessons = grouped.get(selectedDate) ?? []
  const activeDayCount = dayLessons.filter((lesson) => lesson.status !== 'CANCELLED').length
  return <section className="month-ledger">
    <div className="month-weekdays">{Array.from({ length: 7 }, (_, index) => weekdayShort(addDays(gridStart, index))).map((label) => <span key={label}>{label}</span>)}</div>
    <div className="month-grid">{days.map((date) => { const lessons = grouped.get(date) ?? []; const active = lessons.filter((lesson) => lesson.status !== 'CANCELLED'); return <button className={`${date.startsWith(currentMonth) ? '' : 'outside'} ${date === selectedDate ? 'selected' : ''}`} type="button" key={date} onClick={() => onSelect(date)}><b>{dayNumber(date)}</b>{active.length > 0 && <span>{active.length} 节</span>}<i>{active.slice(0, 3).map((lesson) => <em className={`dot ${lesson.lessonType === 'GROUP' ? 'group' : ''}`} key={lesson.id} />)}</i></button> })}</div>
    <div className="month-selected">
      <div><span>已选日期</span><b>{formatDateHeading(selectedDate)}</b></div>
      <button type="button" className="text-button" onClick={onOpenDay}>{activeDayCount} 节课 · 切到日视图</button>
    </div>
    <div className="calendar-day-section">
      {dayLessons.length === 0 ? (
        <EmptyState title="这一天空着呢" description="没有排课的日子也挺好，想临时加课随时记一笔。" action={<button className="primary-button" type="button" onClick={onCreate}>排一节课</button>} />
      ) : (
        <div className="calendar-lesson-list compact-list">
          {dayLessons.map((lesson) => (
            <LessonCard lesson={lesson} timeZone={timeZone} selectionMode={selectionMode} selected={selectedIds.includes(lesson.id)} onToggleSelection={onToggleSelection} onConfirm={onConfirm} onEdit={onEdit} onCancel={onCancel} onEndRecurring={onEndRecurring} onOpenDetails={onOpenDetails} key={lesson.id} />
          ))}
        </div>
      )}
    </div>
  </section>
}

function rangeForMode(date: string, timeZone: string, mode: CalendarMode, weekStartsOn: number) { let fromDate = date; let toDate = addDays(date, 1); if (mode === 'week') { fromDate = startOfWeek(date, weekStartsOn); toDate = addDays(fromDate, 7) } if (mode === 'month') { const bounds = monthBounds(date); fromDate = startOfWeek(bounds.from, weekStartsOn); toDate = addDays(fromDate, 42) } return { ...dateSpanToInstants(fromDate, toDate, timeZone), fromDate, toDate } }
function groupByDate(lessons: LessonView[], timeZone: string) { const groups = new Map<string, LessonView[]>(); lessons.forEach((lesson) => { const date = dateKeyFromInstant(lesson.plannedStartAt, timeZone); groups.set(date, [...(groups.get(date) ?? []), lesson]) }); return groups }
function modeHeading(date: string, mode: CalendarMode, weekStartsOn: number) { if (mode === 'day') return formatDateHeading(date); if (mode === 'week') { const start = startOfWeek(date, weekStartsOn); return `${start.slice(5).replace('-', '.')} 至 ${addDays(start, 6).slice(5).replace('-', '.')}` } return `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月` }
