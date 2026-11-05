import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { ConfirmLessonRequest, ConfirmLessonResponse, LessonOutcome, LessonView } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { formatCurrencyFen, formatDateTimeInput, formatMinutes, newIdempotencyKey, localDateTimeToIso } from '../../lib/format'
import { confirmationResultTitle, describeCompensationBlock } from '../../lib/confirmationPresentation'
import { getLessonStage } from '../../lib/lessonPresentation'

interface ConfirmLessonSheetProps {
  lesson?: LessonView
  workspaceId: string
  timeZone: string
  onClose: () => void
}

interface ConfirmLessonForm {
  outcomeCode: LessonOutcome
  actualDate: string
  actualTime: string
  actualDurationMinutes: string
  actualAttendeeStudentIds: string[]
  teacherConfirmedHeadcount: string
  note: string
}

const outcomeOptions: Array<{ value: LessonOutcome; label: string }> = [
  { value: 'COMPLETED', label: '正常完成' },
  { value: 'MAKEUP', label: '补课' },
  { value: 'TRIAL', label: '试听' },
  { value: 'LEAVE', label: '请假' },
  { value: 'ABSENT', label: '缺席' },
  { value: 'CANCELLED', label: '取消' },
]

const teachingOutcomes = new Set<LessonOutcome>(['COMPLETED', 'MAKEUP', 'TRIAL'])

function formFromLesson(lesson: LessonView, timeZone: string): ConfirmLessonForm {
  const start = formatDateTimeInput(lesson.plannedStartAt, timeZone)
  return {
    outcomeCode: 'COMPLETED',
    actualDate: start.date,
    actualTime: start.time,
    actualDurationMinutes: String(lesson.plannedDurationMinutes),
    actualAttendeeStudentIds: lesson.participants.map((student) => student.id),
    teacherConfirmedHeadcount: String(lesson.participants.length),
    note: '',
  }
}

export function ConfirmLessonSheet({ lesson, workspaceId, timeZone, onClose }: ConfirmLessonSheetProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<ConfirmLessonForm>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const [result, setResult] = useState<ConfirmLessonResponse>()
  const [editing, setEditing] = useState(false)
  const teachingFormRef = useRef<ConfirmLessonForm | undefined>(undefined)
  const idempotencyKeyRef = useRef(newIdempotencyKey())

  useEffect(() => {
    if (!lesson) return
    const initial = formFromLesson(lesson, timeZone)
    setForm(initial)
    teachingFormRef.current = initial
    setEditing(getLessonStage(lesson, Date.now()) === 'ongoing')
    setErrors({})
    setSubmitError(undefined)
    setResult(undefined)
    idempotencyKeyRef.current = newIdempotencyKey()
  }, [lesson, timeZone])

  const mutation = useMutation({
    mutationFn: (request: ConfirmLessonRequest) => {
      if (!lesson) throw new Error('缺少待确认课程。')
      return lessonApi.confirm(workspaceId, lesson.id, request, idempotencyKeyRef.current)
    },
    onSuccess: async (response) => {
      setResult(response)
      setSubmitError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'lessons'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'lessons-range'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'statistics-lessons'] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.salaryMonth(workspaceId, response.monthSummary.month) }),
      ])
    },
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  if (!lesson || !form) return null
  const activeLesson = lesson
  const activeForm = form

  function updateOutcome(outcomeCode: LessonOutcome) {
    const isTeaching = teachingOutcomes.has(outcomeCode)
    if (teachingOutcomes.has(activeForm.outcomeCode) && !isTeaching) teachingFormRef.current = activeForm
    setForm((current) => {
      if (!current) return current
      const restored = isTeaching && !teachingOutcomes.has(current.outcomeCode) ? teachingFormRef.current : undefined
      return {
        ...current,
        outcomeCode,
        actualDurationMinutes: isTeaching ? (restored?.actualDurationMinutes ?? current.actualDurationMinutes) : '0',
        actualAttendeeStudentIds: isTeaching ? (restored?.actualAttendeeStudentIds ?? current.actualAttendeeStudentIds) : [],
        teacherConfirmedHeadcount: isTeaching ? (restored?.teacherConfirmedHeadcount ?? current.teacherConfirmedHeadcount) : '0',
      }
    })
    setErrors({})
    setSubmitError(undefined)
    idempotencyKeyRef.current = newIdempotencyKey()
  }

  function toggleAttendee(studentId: string) {
    setForm((current) => {
      if (!current) return current
      const actualAttendeeStudentIds = current.actualAttendeeStudentIds.includes(studentId)
        ? current.actualAttendeeStudentIds.filter((id) => id !== studentId)
        : [...current.actualAttendeeStudentIds, studentId]
      return {
        ...current,
        actualAttendeeStudentIds,
        teacherConfirmedHeadcount: String(actualAttendeeStudentIds.length),
      }
    })
    setErrors((current) => ({ ...current, attendees: '', headcount: '' }))
    setSubmitError(undefined)
    idempotencyKeyRef.current = newIdempotencyKey()
  }

  function validate() {
    const nextErrors: Record<string, string> = {}
    const duration = Number(activeForm.actualDurationMinutes)
    const headcount = Number(activeForm.teacherConfirmedHeadcount)
    const isTeaching = teachingOutcomes.has(activeForm.outcomeCode)

    if (!Number.isInteger(duration) || duration < 0 || duration > 720 || (isTeaching && duration === 0)) {
      nextErrors.duration = isTeaching ? '授课结果需要填写 1–720 分钟的整数时长。' : '实际时长必须是 0–720 分钟的整数。'
    }
    if (isTeaching && activeForm.actualAttendeeStudentIds.length === 0) nextErrors.attendees = '请至少选择一名实际到课学生。'
    if (!Number.isInteger(headcount) || headcount < 0) nextErrors.headcount = '确认人数必须是大于或等于 0 的整数。'
    if (activeLesson.lessonType === 'ONE_TO_ONE' && headcount > 1) nextErrors.headcount = '一对一课程确认人数不能超过 1。'
    if (activeLesson.lessonType === 'GROUP' && headcount < activeForm.actualAttendeeStudentIds.length) nextErrors.headcount = '教师确认人数不能少于已选择的到课学生数。'
    if ((activeForm.actualDate && !activeForm.actualTime) || (!activeForm.actualDate && activeForm.actualTime)) nextErrors.actualStart = '实际日期和时间需要同时填写，或同时留空。'
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError(undefined)
    if (!validate()) return

    mutation.mutate({
      expectedVersion: activeLesson.version,
      outcomeCode: activeForm.outcomeCode,
      actualStartAt: activeForm.actualDate && activeForm.actualTime ? localDateTimeToIso(activeForm.actualDate, activeForm.actualTime, timeZone) : undefined,
      actualDurationMinutes: Number(activeForm.actualDurationMinutes),
      actualAttendeeStudentIds: activeForm.actualAttendeeStudentIds,
      teacherConfirmedHeadcount: Number(activeForm.teacherConfirmedHeadcount),
      note: activeForm.note.trim() || undefined,
    })
  }

  function closeAndClear() {
    if (mutation.isPending) return
    setForm(undefined)
    setResult(undefined)
    setErrors({})
    setSubmitError(undefined)
    onClose()
  }

  if (result) {
    return (
      <BottomSheet
        open
        title={confirmationResultTitle(result)}
        description={result.lesson.subject.name}
        onClose={closeAndClear}
        footer={<div className="record-result-actions"><Link className="primary-button" onClick={closeAndClear} to={`/statistics?month=${result.monthSummary.month}&lesson=${encodeURIComponent(result.lesson.id)}`}>查看这节课的明细</Link><button className="secondary-button" type="button" onClick={closeAndClear}>完成</button></div>}
      >
        <section className="result-card" aria-live="polite">
          <span className="result-mark" aria-hidden="true">✓</span>
          <h3>{result.workHourRecord.status === 'PENDING' ? '课时归属待核对' : `${formatMinutes(result.workHourRecord.countedMinutes)}已计入课时`}</h3>
          <dl>
            <div><dt>实际授课</dt><dd>{formatMinutes(result.workHourRecord.actualMinutes)}</dd></div>
            <div><dt>义务课时</dt><dd>{formatMinutes(result.workHourRecord.obligationMinutes)}</dd></div>
            <div><dt>绩效课时</dt><dd>{formatMinutes(result.workHourRecord.performanceMinutes)}</dd></div>
            <div><dt>计酬人数</dt><dd>{result.performancePay.billableHeadcount} 人</dd></div>
            <div><dt>本节绩效课酬</dt><dd>{result.performancePay.calculationStatus === 'CALCULATED' ? formatCurrencyFen(result.performancePay.amountFen) : result.performancePay.calculationStatus === 'BLOCKED' ? '待处理' : '无额外绩效课酬'}</dd></div>
          </dl>
          {result.performancePay.calculationStatus === 'BLOCKED' && <p className="result-warning">{describeCompensationBlock(result.performancePay.blockReason) ?? '课酬暂未算出，请在明细中核对。'}。记录已经保存，不需要重复提交。</p>}
          <div className="month-result">
            <span>{result.monthSummary.month} 义务进度</span>
            <b>{formatMinutes(result.monthSummary.obligationMinutes)} / {formatMinutes(result.monthSummary.obligationTargetMinutes)}</b>
          </div>
        </section>
      </BottomSheet>
    )
  }

  return (
    <BottomSheet
      open
      title="记录上课结果"
      description={`${lesson.subject.name} · ${lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}`}
      onClose={mutation.isPending ? () => undefined : closeAndClear}
      footer={<button className="primary-button" type="submit" form="confirm-lesson-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存并核算…' : editing ? '保存上课结果' : '确认按安排上完'}</button>}
    >
      <form className="form-grid" id="confirm-lesson-form" onSubmit={handleSubmit} noValidate>
        <section className="attendance-summary">
          <span className="eyebrow">请核对本次上课情况</span>
          <h3>{lesson.subject.name} · {lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</h3>
          <p>{form.actualDate} · {form.actualTime} · {form.actualDurationMinutes} 分钟</p>
          <p>{lesson.participants.filter((student) => form.actualAttendeeStudentIds.includes(student.id)).map((student) => student.displayName).join('、') || '无学生到课'}</p>
          {!editing && <small>正常完成，全部计划学生到课。只有点击确认后才会保存。</small>}
          {getLessonStage(lesson, Date.now()) === 'ongoing' && <small>课程尚在进行中，提前结束时请填写实际授课时长。</small>}
        </section>
        {!editing && <button className="secondary-button" type="button" onClick={() => setEditing(true)}>与安排不同，修改记录</button>}
        {editing && <>
        <Field label="授课结果">
          <ValueSelect value={form.outcomeCode} onValueChange={(next) => updateOutcome(next as LessonOutcome)}>
            {outcomeOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
          </ValueSelect>
        </Field>
        <div className="form-row">
          <Field label="实际日期" error={errors.actualStart}>
            <DateTimeControl type="date" value={form.actualDate} onValueChange={(next) => { setForm((current) => current ? { ...current, actualDate: next } : current); setErrors((current) => ({ ...current, actualStart: '' })); idempotencyKeyRef.current = newIdempotencyKey() }} />
          </Field>
          <Field label="实际开始">
            <DateTimeControl type="time" value={form.actualTime} onValueChange={(next) => { setForm((current) => current ? { ...current, actualTime: next } : current); setErrors((current) => ({ ...current, actualStart: '' })); idempotencyKeyRef.current = newIdempotencyKey() }} />
          </Field>
        </div>
        <Field label="实际授课时长（分钟）" error={errors.duration}>
          <TextInput type="number" min="0" max="720" inputMode="numeric" value={form.actualDurationMinutes} onChange={(event) => { setForm((current) => current ? { ...current, actualDurationMinutes: event.target.value } : current); setErrors((current) => ({ ...current, duration: '' })); idempotencyKeyRef.current = newIdempotencyKey() }} />
        </Field>
        <fieldset className={errors.attendees ? 'choice-field has-error' : 'choice-field'}>
          <legend>实际到课学生</legend>
          <div className="student-choice-list">
            {lesson.participants.map((student) => {
              const selected = form.actualAttendeeStudentIds.includes(student.id)
              return (
                <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} key={student.id} onClick={() => toggleAttendee(student.id)}>
                  <span className="choice-check" aria-hidden="true">{selected ? '✓' : ''}</span>
                  <span><b>{student.displayName}</b></span>
                </button>
              )
            })}
          </div>
          {errors.attendees && <span className="field-error" role="alert">{errors.attendees}</span>}
        </fieldset>
        {lesson.lessonType === 'GROUP' && <Field label="计酬确认人数" hint="若机构认定人数与到课不同，在这里修改；按确认人数计酬的规则会使用此值。" error={errors.headcount}>
          <TextInput type="number" min="0" inputMode="numeric" value={form.teacherConfirmedHeadcount} onChange={(event) => { setForm((current) => current ? { ...current, teacherConfirmedHeadcount: event.target.value } : current); setErrors((current) => ({ ...current, headcount: '' })); idempotencyKeyRef.current = newIdempotencyKey() }} />
        </Field>}
        <Field label="备注（可选）">
          <TextArea maxLength={500} value={form.note} onChange={(event) => { setForm((current) => current ? { ...current, note: event.target.value } : current); idempotencyKeyRef.current = newIdempotencyKey() }} placeholder="记录请假、补课或其他需要追溯的信息" />
        </Field>
        </>}
        {!editing && Object.values(errors).filter(Boolean).map((error) => <p className="field-error" role="alert" key={error}>{error}</p>)}
        {submitError && (
          <div className="inline-error" role="alert">
            <b>{submitError.message}</b>
            {submitError.traceId && <span>追踪编号：{submitError.traceId}</span>}
          </div>
        )}
      </form>
    </BottomSheet>
  )
}
