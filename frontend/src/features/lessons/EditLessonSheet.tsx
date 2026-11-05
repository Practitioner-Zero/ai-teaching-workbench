import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { BootstrapView, LessonType, LessonView, UpdateLessonRequest } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, SegmentedControl, TextInput } from '../../components/FormControls'
import { formatDateTimeInput, localDateTimeToIso } from '../../lib/format'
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
  }, [bootstrap.workspace.timezone, lesson])

  const activeStudents = useMemo(() => bootstrap.students.filter((student) => student.status === 'ACTIVE'), [bootstrap.students])
  const activeSubjects = useMemo(() => bootstrap.subjects.filter((subject) => subject.status === 'ACTIVE'), [bootstrap.subjects])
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

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!lesson || !form || mutation.isPending) return
    const nextErrors: Record<string, string> = {}
    if (!isCalendarDate(form.date)) nextErrors.date = '请选择有效日期。'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)) nextErrors.time = '请选择开始时间。'
    if (!form.subjectId) nextErrors.subjectId = '请选择科目。'
    if (form.lessonType === 'ONE_TO_ONE' && form.participantIds.length !== 1) nextErrors.participants = '一对一课程必须选择 1 名学生。'
    if (form.lessonType === 'GROUP' && form.participantIds.length < 2) nextErrors.participants = '班课至少选择 2 名学生。'
    const duration = Number(form.duration)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 720) nextErrors.duration = '请输入 1–720 分钟的整数时长。'
    setErrors(nextErrors)
    setSubmitError(undefined)
    if (Object.keys(nextErrors).length > 0) return
    mutation.mutate({
      expectedVersion: lesson.version,
      subjectId: form.subjectId,
      lessonType: form.lessonType,
      participantIds: form.participantIds,
      plannedStartAt: localDateTimeToIso(form.date, form.time, bootstrap.workspace.timezone),
      plannedDurationMinutes: duration,
    })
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
            <legend>{form.lessonType === 'ONE_TO_ONE' ? '选择学生' : '选择班课学生'}</legend>
            <div className="student-choice-list">
              {activeStudents.map((student) => {
                const selected = form.participantIds.includes(student.id)
                return <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} key={student.id} onClick={() => toggleParticipant(student.id)}><span className="choice-check">{selected ? '✓' : ''}</span><span><b>{student.displayName}</b>{student.disambiguationNote && <small>{student.disambiguationNote}</small>}</span></button>
              })}
            </div>
            {errors.participants && <span className="field-error">{errors.participants}</span>}
          </fieldset>
          <div className="form-row">
            <Field label="日期" error={errors.date}><DateTimeControl type="date" value={form.date} onValueChange={(next) => setForm((current) => current ? ({ ...current, date: next }) : current)} /></Field>
            <Field label="开始时间" error={errors.time}><DateTimeControl type="time" value={form.time} onValueChange={(next) => setForm((current) => current ? ({ ...current, time: next }) : current)} /></Field>
          </div>
          <Field label="计划时长（分钟）" error={errors.duration}><TextInput type="number" min="1" max="720" value={form.duration} onChange={(event) => setForm((current) => current ? ({ ...current, duration: event.target.value }) : current)} /></Field>
          {submitError && <div className="inline-error" role="alert"><b>{submitError.message}</b>{submitError.traceId && <span>追踪编号：{submitError.traceId}</span>}</div>}
        </form>
      )}
    </BottomSheet>
  )
}
