import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lessonGroupApi, recurringScheduleApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { BootstrapView, LessonType, RecurringSchedulePreview, RecurringScheduleRequest, RecurringScheduleResponse } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, SegmentedControl, TextInput } from '../../components/FormControls'
import { addDays, formatTimeRange, formatTimeRangeFromClock, newIdempotencyKey } from '../../lib/format'
import { countStudentsByGrade, formatStudentMeta, isLoneGradeInGroup, isStudentAllowedByLock, resolveGradeLock, validateLessonGradeSelection } from '../../lib/grades'
import { currentDateTimeInTimeZone, isPastDateTime, isPastIso } from '../../lib/pastDate'
import { isCalendarDate } from '../../lib/navigationDate'

const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']

export interface RecurringForm {
  lessonType: LessonType
  subjectId: string
  participantIds: string[]
  effectiveFrom: string
  effectiveUntil: string
  plannedStartTime: string
  plannedDurationMinutes: string
  weekdays: number[]
}

export function RecurringLessonSheet({
  open,
  workspaceId,
  date,
  bootstrap,
  initialDraft,
  onClose,
  onCreated,
}: {
  open: boolean
  workspaceId: string
  date: string
  bootstrap: BootstrapView
  initialDraft?: Partial<RecurringForm>
  onClose: () => void
  onCreated: (result: RecurringScheduleResponse) => void
}) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<RecurringForm>(() => ({ ...defaultForm(date), ...initialDraft }))
  const [selectedLessonGroupId, setSelectedLessonGroupId] = useState('')
  const [preview, setPreview] = useState<RecurringSchedulePreview>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const [confirmingPast, setConfirmingPast] = useState(false)
  const keyRef = useRef(newIdempotencyKey())
  useEffect(() => {
    if (!open) return
    setForm({ ...defaultForm(date), ...initialDraft }); setSelectedLessonGroupId(''); setPreview(undefined); setErrors({}); setSubmitError(undefined); setConfirmingPast(false); keyRef.current = newIdempotencyKey()
  }, [date, initialDraft, open])
  const activeStudents = useMemo(() => bootstrap.students.filter((student) => student.status === 'ACTIVE'), [bootstrap.students])
  const studentGradeCounts = useMemo(() => countStudentsByGrade(activeStudents), [activeStudents])
  const activeSubjects = useMemo(() => bootstrap.subjects.filter((subject) => subject.status === 'ACTIVE'), [bootstrap.subjects])
  const selectedSubjectName = useMemo(() => activeSubjects.find((s) => s.id === form.subjectId)?.name, [activeSubjects, form.subjectId])
  const gradeLock = useMemo(
    () => resolveGradeLock(form.participantIds, activeStudents, { isGroup: form.lessonType === 'GROUP', subjectName: selectedSubjectName }),
    [activeStudents, form.lessonType, form.participantIds, selectedSubjectName],
  )
  const lessonGroupsQuery = useQuery({ queryKey: queryKeys.lessonGroups(workspaceId), queryFn: () => lessonGroupApi.list(workspaceId), enabled: open })
  const availableGroups = useMemo(() => (lessonGroupsQuery.data ?? []).filter((group) => group.status === 'ACTIVE' && group.students.filter((student) => student.status === 'ACTIVE').length >= 2), [lessonGroupsQuery.data])
  const previewMutation = useMutation({ mutationFn: (request: RecurringScheduleRequest) => recurringScheduleApi.preview(workspaceId, request), onSuccess: setPreview, onError: (error) => setSubmitError(getRequestError(error)) })
  const createMutation = useMutation({
    mutationFn: (request: RecurringScheduleRequest) => recurringScheduleApi.create(workspaceId, request, keyRef.current),
    onSuccess: async (result) => { await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }); onCreated(result); onClose() },
    onError: (error) => setSubmitError(getRequestError(error)),
  })
  function requestFromForm() {
    const nextErrors: Record<string, string> = {}
    if (!form.subjectId) nextErrors.subjectId = '请选择科目。'
    if (form.lessonType === 'ONE_TO_ONE' && form.participantIds.length !== 1) nextErrors.participants = '一对一课程必须选择 1 名学生。'
    if (form.lessonType === 'GROUP' && form.participantIds.length < 2) nextErrors.participants = '班课至少选择 2 名学生。'
    if (!nextErrors.participants) {
      const gradeError = validateLessonGradeSelection(form.participantIds, activeStudents, {
        isGroup: form.lessonType === 'GROUP',
        subjectName: selectedSubjectName,
      })
      if (gradeError) nextErrors.participants = gradeError
    }
    if (!isCalendarDate(form.effectiveFrom) || !isCalendarDate(form.effectiveUntil) || form.effectiveUntil < form.effectiveFrom) nextErrors.range = '请选择有效的开始和结束日期。'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.plannedStartTime)) nextErrors.time = '请选择开始时间。'
    if (form.weekdays.length === 0) nextErrors.weekdays = '至少选择一个星期。'
    const duration = Number(form.plannedDurationMinutes)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 720) nextErrors.duration = '请输入 1–720 分钟的整数时长。'
    setErrors(nextErrors); setSubmitError(undefined)
    if (Object.keys(nextErrors).length > 0) return undefined
    return { subjectId: form.subjectId, lessonType: form.lessonType, participantIds: form.participantIds, effectiveFrom: form.effectiveFrom, effectiveUntil: form.effectiveUntil, plannedStartTime: form.plannedStartTime, plannedDurationMinutes: duration, weekdays: form.weekdays }
  }
  const pastOccurrenceCount = useMemo(() => preview ? preview.occurrences.filter((item) => isPastIso(item.plannedStartAt)).length : 0, [preview])
  const hasPastDates = useMemo(() => isPastDateTime(form.effectiveFrom, form.plannedStartTime, bootstrap.workspace.timezone) || pastOccurrenceCount > 0, [bootstrap.workspace.timezone, form.effectiveFrom, form.plannedStartTime, pastOccurrenceCount])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const request = requestFromForm()
    if (!request) return
    if (!preview) { previewMutation.mutate(request); return }
    if (preview.conflicts.length > 0 || preview.occurrenceCount === 0) return
    if (hasPastDates && !confirmingPast) {
      setConfirmingPast(true)
      return
    }
    createMutation.mutate(request)
  }
  function touch() { setPreview(undefined); setSubmitError(undefined); setConfirmingPast(false); keyRef.current = newIdempotencyKey() }
  function toggleParticipant(id: string) { setSelectedLessonGroupId(''); setForm((current) => ({ ...current, participantIds: current.lessonType === 'ONE_TO_ONE' ? [id] : current.participantIds.includes(id) ? current.participantIds.filter((item) => item !== id) : [...current.participantIds, id] })); touch() }
  function applyLessonGroup(groupId: string) {
    setSelectedLessonGroupId(groupId)
    const group = availableGroups.find((item) => item.id === groupId)
    if (!group) return
    setForm((current) => ({ ...current, lessonType: 'GROUP', participantIds: group.students.filter((student) => student.status === 'ACTIVE').map((student) => student.id) }))
    touch()
  }
  function toggleWeekday(day: number) { setForm((current) => ({ ...current, weekdays: current.weekdays.includes(day) ? current.weekdays.filter((item) => item !== day) : [...current.weekdays, day].sort() })); touch() }
  const busy = previewMutation.isPending || createMutation.isPending
  return <BottomSheet open={open} title="新增周期课" description="先预览将生成的日期和冲突，再一次性确认" onClose={busy ? () => undefined : onClose} footer={<button className="primary-button" type="submit" form="recurring-lesson-form" disabled={busy || Boolean(preview && (preview.conflicts.length > 0 || preview.occurrenceCount === 0))}>{previewMutation.isPending ? '正在预览…' : createMutation.isPending ? '正在生成…' : preview ? `确认生成 ${preview.occurrenceCount} 节课` : '预览排课'}</button>}>
    <form className="form-grid" id="recurring-lesson-form" onSubmit={submit} noValidate>
      <fieldset className="recurring-form-fields" disabled={busy} aria-label="周期排课设置">
      <SegmentedControl label="授课形式" options={[{ value: 'ONE_TO_ONE', label: '一对一' }, { value: 'GROUP', label: '班课' }]} value={form.lessonType} onChange={(value) => { setSelectedLessonGroupId(''); setForm((current) => ({ ...current, lessonType: value as LessonType, participantIds: value === 'ONE_TO_ONE' ? current.participantIds.slice(0, 1) : current.participantIds })); touch() }} />
      {form.lessonType === 'GROUP' && availableGroups.length > 0 && <Field label="常用班组" hint="带入后仍可手动增删学生"><ValueSelect value={selectedLessonGroupId} onValueChange={(next) => applyLessonGroup(next)}><option value="">选择一个班组快速带入</option>{availableGroups.map((group) => <option value={group.id} key={group.id}>{group.name} · {group.students.filter((student) => student.status === 'ACTIVE').length} 人</option>)}</ValueSelect></Field>}
      <Field label="科目" error={errors.subjectId}><ValueSelect value={form.subjectId} onValueChange={(next) => { setForm((current) => ({ ...current, subjectId: next })); touch() }}><option value="">请选择科目</option>{activeSubjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name}</option>)}</ValueSelect></Field>
      <fieldset className="choice-field"><legend>{form.lessonType === 'ONE_TO_ONE' ? '选择学生' : '选择班课学生（同年级 · 至少 2 人）'}</legend><div className="student-choice-list">{activeStudents.map((student) => { const selected = form.participantIds.includes(student.id); const loneGrade = !selected && form.lessonType === 'GROUP' && isLoneGradeInGroup(student.grade, studentGradeCounts); const incompatible = !selected && (loneGrade || !isStudentAllowedByLock(student.grade, gradeLock)); const meta = formatStudentMeta(student); return <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} disabled={incompatible} key={student.id} onClick={() => toggleParticipant(student.id)}><span className="choice-check">{selected ? '✓' : ''}</span><span><b>{student.displayName}</b>{(meta || incompatible) && <small>{loneGrade ? `${meta || '未设年级'} · 该年级仅1人` : incompatible ? `${meta || '未设年级'} · 仅限同年级` : meta}</small>}</span></button> })}</div>{errors.participants && <span className="field-error">{errors.participants}</span>}</fieldset>
      <fieldset className="weekday-field"><legend>每周重复</legend><div className="weekday-buttons">{weekdayLabels.map((label, index) => <button className={form.weekdays.includes(index + 1) ? 'active' : ''} type="button" aria-pressed={form.weekdays.includes(index + 1)} key={label} onClick={() => toggleWeekday(index + 1)}>周{label}</button>)}</div>{errors.weekdays && <span className="field-error">{errors.weekdays}</span>}</fieldset>
      <div className="form-row"><Field label="开始日期" error={errors.range}><DateTimeControl type="date" value={form.effectiveFrom} onValueChange={(next) => { setForm((current) => ({ ...current, effectiveFrom: next })); touch() }} /></Field><Field label="结束日期"><DateTimeControl type="date" value={form.effectiveUntil} onValueChange={(next) => { setForm((current) => ({ ...current, effectiveUntil: next })); touch() }} /></Field></div>
      <div className="form-row"><Field label="开始时间" error={errors.time}><DateTimeControl type="time" value={form.plannedStartTime} onValueChange={(next) => { setForm((current) => ({ ...current, plannedStartTime: next })); touch() }} /></Field><Field label="时长（分钟）" error={errors.duration}><TextInput type="number" value={form.plannedDurationMinutes} onChange={(event) => { setForm((current) => ({ ...current, plannedDurationMinutes: event.target.value })); touch() }} /></Field></div>
      {formatTimeRangeFromClock(form.plannedStartTime, Number(form.plannedDurationMinutes)) && (
        <div className="lesson-time-preview" role="status">
          <span>每次上课时段</span>
          <b>{formatTimeRangeFromClock(form.plannedStartTime, Number(form.plannedDurationMinutes))}</b>
          <span>（{Number(form.plannedDurationMinutes)} 分钟）</span>
        </div>
      )}
      </fieldset>
      {preview && <section className={preview.conflicts.length ? 'recurring-preview has-conflicts' : 'recurring-preview'}><div><span>预览结果</span><b>{preview.occurrenceCount} 节课</b></div>{preview.conflicts.length ? <p>发现 {preview.conflicts.length} 处时间冲突，请调整日期或时间。</p> : <p>{formatPreviewRange(preview, bootstrap.workspace.timezone)}</p>}<div className="preview-dates">{preview.occurrences.slice(0, 6).map((item) => <span key={item.plannedStartAt}>{new Date(item.plannedStartAt).toLocaleDateString('zh-CN', { timeZone: bootstrap.workspace.timezone, month: 'numeric', day: 'numeric' })} {formatTimeRange(item.plannedStartAt, item.plannedDurationMinutes, bootstrap.workspace.timezone, '-')}</span>)}{preview.occurrenceCount > 6 && <span>另有 {preview.occurrenceCount - 6} 节</span>}</div></section>}
      {hasPastDates && (() => {
        const now = currentDateTimeInTimeZone(bootstrap.workspace.timezone)
        return (
          <div className="glass-confirm-inline is-warning" role="region" aria-label="周期排课包含过往时间二次确认">
            <b>{confirmingPast ? '请二次确认：补录包含过往时间的周期课' : `提醒：早于当前时间（今天 ${now.date} ${now.time}）`}</b>
            <p>{pastOccurrenceCount > 0 ? `本次预览中有 ${pastOccurrenceCount} 节课早于当前时间（今天 ${now.date} ${now.time}）；如果是补录往期课程，请确认无误后再生成，避免填错开始日期或时间。` : `所选开始时间（${form.effectiveFrom} ${form.plannedStartTime}）早于当前时间（今天 ${now.date} ${now.time}），请确认不是填错日期或时间。`}</p>
            {confirmingPast && preview && (
              <div>
                <button className="secondary-button compact" type="button" disabled={busy} onClick={() => setConfirmingPast(false)}>返回修改日期</button>
                <button className="primary-button compact" type="button" disabled={busy} onClick={() => { const req = requestFromForm(); if (req) createMutation.mutate(req) }}>{createMutation.isPending ? '正在生成…' : `确认补录并生成 ${preview.occurrenceCount} 节课`}</button>
              </div>
            )}
          </div>
        )
      })()}
      {submitError && <div className="inline-error" role="alert"><b>{submitError.message}</b>{submitError.traceId && <span>追踪编号：{submitError.traceId}</span>}</div>}
    </form>
  </BottomSheet>
}

function defaultForm(date: string): RecurringForm { return { lessonType: 'ONE_TO_ONE', subjectId: '', participantIds: [], effectiveFrom: date, effectiveUntil: addDays(date, 28), plannedStartTime: '18:00', plannedDurationMinutes: '60', weekdays: [] } }
function formatPreviewRange(preview: RecurringSchedulePreview, timeZone: string) { const first = preview.occurrences[0]; const last = preview.occurrences.at(-1); if (!first || !last) return ''; return `${new Date(first.plannedStartAt).toLocaleDateString('zh-CN', { timeZone, month: 'long', day: 'numeric' })} 至 ${new Date(last.plannedStartAt).toLocaleDateString('zh-CN', { timeZone, month: 'long', day: 'numeric' })}` }
