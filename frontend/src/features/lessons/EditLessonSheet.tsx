import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { BootstrapView, LessonType, LessonView, UpdateLessonRequest } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, SegmentedControl, TextInput } from '../../components/FormControls'
import { formatDateTimeInput, formatTimeRangeFromClock, localDateTimeToIso } from '../../lib/format'
import { countStudentsByGrade, formatStudentMeta, isLoneGradeInGroup, isStudentAllowedByLock, resolveGradeLock, validateLessonGradeSelection } from '../../lib/grades'
import { formatPastLessonWarning, isPastDateTime } from '../../lib/pastDate'
import { isCalendarDate } from '../../lib/navigationDate'

interface EditLessonSheetProps {
  lesson?: LessonView
  workspaceId: string
  bootstrap: BootstrapView
  onClose: () => void
  onSaved: (lesson: LessonView) => void
}

interface EditLessonForm {
  lessonType: LessonType
  subjectId: string
  participantIds: string[]
  date: string
  time: string
  duration: string
}

export function EditLessonSheet({ lesson, workspaceId, bootstrap, onClose, onSaved }: EditLessonSheetProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<EditLessonForm>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const [confirmingPast, setConfirmingPast] = useState(false)

  useEffect(() => {
    if (!lesson) return
    const local = formatDateTimeInput(lesson.plannedStartAt, bootstrap.workspace.timezone)
    setForm({
      lessonType: lesson.lessonType,
      subjectId: lesson.subject.id,
      participantIds: lesson.participants.map((student) => student.id),
      date: local.date,
      time: local.time,
      duration: String(lesson.plannedDurationMinutes),
    })
    setErrors({})
    setSubmitError(undefined)
    setConfirmingPast(false)
  }, [bootstrap.workspace.timezone, lesson])

  const activeStudents = useMemo(() => bootstrap.students.filter((student) => student.status === 'ACTIVE'), [bootstrap.students])
  const studentGradeCounts = useMemo(() => countStudentsByGrade(activeStudents), [activeStudents])
  const activeSubjects = useMemo(() => bootstrap.subjects.filter((subject) => subject.status === 'ACTIVE'), [bootstrap.subjects])
  const selectedSubjectName = useMemo(() => activeSubjects.find((s) => s.id === form?.subjectId)?.name, [activeSubjects, form?.subjectId])
  const gradeLock = useMemo(
    () => form ? resolveGradeLock(form.participantIds, activeStudents, { isGroup: form.lessonType === 'GROUP', subjectName: selectedSubjectName }) : undefined,
    [activeStudents, form, selectedSubjectName],
  )
  const mutation = useMutation({
    mutationFn: (request: UpdateLessonRequest) => lessonApi.update(workspaceId, lesson!.id, request),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      onSaved(saved)
      onClose()
    },
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  function toggleParticipant(studentId: string) {
    setForm((current) => {
      if (!current) return current
      if (current.lessonType === 'ONE_TO_ONE') return { ...current, participantIds: [studentId] }
      return {
        ...current,
        participantIds: current.participantIds.includes(studentId)
          ? current.participantIds.filter((id) => id !== studentId)
          : [...current.participantIds, studentId],
      }
    })
    setErrors((current) => ({ ...current, participants: '' }))
  }

  const isPastSchedule = useMemo(
    () => Boolean(form && isPastDateTime(form.date, form.time, bootstrap.workspace.timezone)),
    [bootstrap.workspace.timezone, form],
  )

  function submitUpdate() {
    if (!lesson || !form) return
    mutation.mutate({
      expectedVersion: lesson.version,
      subjectId: form.subjectId,
      lessonType: form.lessonType,
      participantIds: form.participantIds,
      plannedStartAt: localDateTimeToIso(form.date, form.time, bootstrap.workspace.timezone),
      plannedDurationMinutes: Number(form.duration),
    })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!lesson || !form || mutation.isPending) return
    const nextErrors: Record<string, string> = {}
    if (!isCalendarDate(form.date)) nextErrors.date = '请选择有效日期。'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)) nextErrors.time = '请选择开始时间。'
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
    const duration = Number(form.duration)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 720) nextErrors.duration = '请输入 1–720 分钟的整数时长。'
    setErrors(nextErrors)
    setSubmitError(undefined)
    if (Object.keys(nextErrors).length > 0) return
    if (isPastSchedule && !confirmingPast) {
      setConfirmingPast(true)
      return
    }
    submitUpdate()
  }

  return (
    <BottomSheet
      open={Boolean(lesson && form)}
      title="调整排课"
      description="调整这节课的学生、科目或时间。保存后会显示调整后的安排。"
      onClose={mutation.isPending ? () => undefined : onClose}
      footer={<button className="primary-button" type="submit" form="edit-lesson-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '保存调整'}</button>}
    >
      {form && (
        <form className="form-grid" id="edit-lesson-form" onSubmit={handleSubmit} noValidate>
          <SegmentedControl label="授课形式" options={[{ value: 'ONE_TO_ONE', label: '一对一' }, { value: 'GROUP', label: '班课' }]} value={form.lessonType} onChange={(value) => setForm((current) => current ? ({ ...current, lessonType: value as LessonType, participantIds: value === 'ONE_TO_ONE' ? current.participantIds.slice(0, 1) : current.participantIds }) : current)} />
          <Field label="科目" error={errors.subjectId}>
            <ValueSelect value={form.subjectId} onValueChange={(next) => setForm((current) => current ? ({ ...current, subjectId: next }) : current)}>
              {activeSubjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name}</option>)}
            </ValueSelect>
          </Field>
          <fieldset className="choice-field">
            <legend>{form.lessonType === 'ONE_TO_ONE' ? '选择学生' : '选择班课学生（同年级 · 至少 2 人）'}</legend>
            <div className="student-choice-list">
              {activeStudents.map((student) => {
                const selected = form.participantIds.includes(student.id)
                const loneGrade = !selected && form.lessonType === 'GROUP' && isLoneGradeInGroup(student.grade, studentGradeCounts)
                const incompatible = !selected && (loneGrade || !isStudentAllowedByLock(student.grade, gradeLock))
                const meta = formatStudentMeta(student)
                return <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} disabled={incompatible} key={student.id} onClick={() => toggleParticipant(student.id)}><span className="choice-check">{selected ? '✓' : ''}</span><span><b>{student.displayName}</b>{(meta || incompatible) && <small>{loneGrade ? `${meta || '未设年级'} · 该年级仅1人` : incompatible ? `${meta || '未设年级'} · 仅限同年级` : meta}</small>}</span></button>
              })}
            </div>
            {errors.participants && <span className="field-error">{errors.participants}</span>}
          </fieldset>
          <div className="form-row">
            <Field label="日期" error={errors.date}><DateTimeControl type="date" value={form.date} onValueChange={(next) => { setForm((current) => current ? ({ ...current, date: next }) : current); setConfirmingPast(false) }} /></Field>
            <Field label="开始时间" error={errors.time}><DateTimeControl type="time" value={form.time} onValueChange={(next) => { setForm((current) => current ? ({ ...current, time: next }) : current); setConfirmingPast(false) }} /></Field>
          </div>
          {isPastSchedule && (
            <div className="glass-confirm-inline is-warning" role="region" aria-label="调整至过往时间二次确认">
              <b>{confirmingPast ? '请二次确认：保存为过往时间' : '提醒：调整后的时间早于当前时间'}</b>
              <p>{formatPastLessonWarning(form.date, form.time, bootstrap.workspace.timezone)}</p>
              {confirmingPast && (
                <div>
                  <button className="secondary-button compact" type="button" disabled={mutation.isPending} onClick={() => setConfirmingPast(false)}>返回修改日期</button>
                  <button className="primary-button compact" type="button" disabled={mutation.isPending} onClick={submitUpdate}>{mutation.isPending ? '正在保存…' : '确认保存调整'}</button>
                </div>
              )}
            </div>
          )}
          <Field label="计划时长（分钟）" error={errors.duration}><TextInput type="number" min="1" max="720" value={form.duration} onChange={(event) => setForm((current) => current ? ({ ...current, duration: event.target.value }) : current)} /></Field>
          {formatTimeRangeFromClock(form.time, Number(form.duration)) && (
            <div className="lesson-time-preview" role="status">
              <span>调整后时段</span>
              <b>{formatTimeRangeFromClock(form.time, Number(form.duration))}</b>
              <span>（{Number(form.duration)} 分钟）</span>
            </div>
          )}
          {submitError && <div className="inline-error" role="alert"><b>{submitError.message}</b>{submitError.traceId && <span>追踪编号：{submitError.traceId}</span>}</div>}
        </form>
      )}
    </BottomSheet>
  )
}
