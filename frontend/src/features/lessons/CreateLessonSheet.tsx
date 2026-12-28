import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { catalogApi, lessonApi, lessonGroupApi, recurringScheduleApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type {
  BootstrapView,
  CreateLessonRequest,
  LessonType,
  LessonView,
  RecurringSchedulePreview,
  RecurringScheduleRequest,
  RecurringScheduleResponse,
  StudentOption,
  SubjectOption,
} from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, SegmentedControl, TextInput } from '../../components/FormControls'
import { formatStudentMeta, GRADE_OPTIONS, validateLessonGradeSelection } from '../../lib/grades'
import { addDays, formatTimeRange, formatTimeRangeFromClock, localDateTimeToIso, newIdempotencyKey } from '../../lib/format'
import { formatPastLessonWarning, isPastDateTime, isPastIso } from '../../lib/pastDate'
import { isCalendarDate } from '../../lib/navigationDate'

interface CreateLessonSheetProps {
  open: boolean
  workspaceId: string
  date: string
  initialTime?: string
  bootstrap: BootstrapView
  templateLesson?: LessonView
  onClose: () => void
  onCreated?: (lesson: LessonView) => void
  onCreatedRecurring?: (result: RecurringScheduleResponse) => void
}

type ScheduleFrequency = 'ONCE' | 'WEEKLY'

interface CreateLessonForm {
  frequency: ScheduleFrequency
  lessonType: LessonType
  subjectId: string
  participantIds: string[]
  date: string
  effectiveUntil: string
  weekdays: number[]
  time: string
  duration: string
}

type QuickCatalogKind = 'student' | 'subject'
type QuickCatalogResult = { kind: 'student'; item: StudentOption } | { kind: 'subject'; item: SubjectOption }
type StudentLessonPref = { subjectId: string; duration: string }

const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']

function isoWeekdayOf(dateStr: string): number {
  const day = new Date(`${dateStr}T12:00:00Z`).getUTCDay()
  return day === 0 ? 7 : day
}

function prefStorageKey(workspaceId: string) {
  return `kexu-student-lesson-pref:${workspaceId}`
}

function readStudentPref(workspaceId: string, studentId: string): StudentLessonPref | undefined {
  try {
    const raw = localStorage.getItem(prefStorageKey(workspaceId))
    if (!raw) return undefined
    const map = JSON.parse(raw) as Record<string, StudentLessonPref>
    return map[studentId]
  } catch {
    return undefined
  }
}

function saveStudentPref(workspaceId: string, studentIds: string[], pref: StudentLessonPref) {
  try {
    const raw = localStorage.getItem(prefStorageKey(workspaceId))
    const map: Record<string, StudentLessonPref> = raw ? (JSON.parse(raw) as Record<string, StudentLessonPref>) : {}
    studentIds.forEach((id) => {
      map[id] = pref
    })
    localStorage.setItem(prefStorageKey(workspaceId), JSON.stringify(map))
  } catch {
    // Ignore storage quota errors
  }
}

const defaultForm = (date: string, initialTime?: string, templateLesson?: LessonView): CreateLessonForm => ({
  frequency: 'ONCE',
  lessonType: templateLesson?.lessonType ?? 'ONE_TO_ONE',
  subjectId: templateLesson?.subject.id ?? '',
  participantIds: templateLesson?.participants.map((student) => student.id) ?? [],
  date,
  effectiveUntil: addDays(date, 28),
  weekdays: [isoWeekdayOf(date)],
  time: initialTime ?? (templateLesson ? '' : '09:00'),
  duration: String(templateLesson?.plannedDurationMinutes ?? 60),
})

export function CreateLessonSheet({
  open,
  workspaceId,
  date,
  initialTime,
  bootstrap,
  templateLesson,
  onClose,
  onCreated,
  onCreatedRecurring,
}: CreateLessonSheetProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<CreateLessonForm>(() => defaultForm(date, initialTime, templateLesson))
  const [selectedLessonGroupId, setSelectedLessonGroupId] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const [quickCatalogKind, setQuickCatalogKind] = useState<QuickCatalogKind>()
  const [quickCatalogName, setQuickCatalogName] = useState('')
  const [quickStudentGrade, setQuickStudentGrade] = useState('')
  const [quickStudentNote, setQuickStudentNote] = useState('')
  const [quickCatalogError, setQuickCatalogError] = useState('')
  const [quickCatalogNotice, setQuickCatalogNotice] = useState('')
  const [autoFillNotice, setAutoFillNotice] = useState('')
  const [createdStudents, setCreatedStudents] = useState<StudentOption[]>([])
  const [createdSubjects, setCreatedSubjects] = useState<SubjectOption[]>([])
  const [recurringPreview, setRecurringPreview] = useState<RecurringSchedulePreview>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const [confirmingPast, setConfirmingPast] = useState(false)
  const idempotencyKeyRef = useRef(newIdempotencyKey())

  useEffect(() => {
    if (!open) return
    setForm(defaultForm(date, initialTime, templateLesson))
    setSelectedLessonGroupId('')
    setStudentSearch('')
    setQuickCatalogKind(undefined)
    setQuickCatalogName('')
    setQuickStudentGrade('')
    setQuickStudentNote('')
    setQuickCatalogError('')
    setQuickCatalogNotice('')
    setAutoFillNotice('')
    setCreatedStudents([])
    setCreatedSubjects([])
    setRecurringPreview(undefined)
    setErrors({})
    setSubmitError(undefined)
    setConfirmingPast(false)
    idempotencyKeyRef.current = newIdempotencyKey()
  }, [date, initialTime, open, templateLesson])

  const activeStudents = useMemo(
    () => mergeOptions(bootstrap.students.filter((student) => student.status === 'ACTIVE'), createdStudents),
    [bootstrap.students, createdStudents],
  )
  const activeSubjects = useMemo(
    () => mergeOptions(bootstrap.subjects.filter((subject) => subject.status === 'ACTIVE'), createdSubjects),
    [bootstrap.subjects, createdSubjects],
  )
  const selectedSubjectName = useMemo(
    () => activeSubjects.find((s) => s.id === form.subjectId)?.name,
    [activeSubjects, form.subjectId],
  )
  const gradeAdvisory = useMemo(
    () => validateLessonGradeSelection(form.participantIds, activeStudents, {
      isGroup: form.lessonType === 'GROUP',
      subjectName: selectedSubjectName,
    }),
    [activeStudents, form.lessonType, form.participantIds, selectedSubjectName],
  )
  const unavailableSubject = form.subjectId !== '' && !activeSubjects.some((subject) => subject.id === form.subjectId)
  const unavailableStudents = form.participantIds.filter((id) => !activeStudents.some((student) => student.id === id))
  const lessonGroupsQuery = useQuery({
    queryKey: queryKeys.lessonGroups(workspaceId),
    queryFn: () => lessonGroupApi.list(workspaceId),
    enabled: open,
  })
  const availableGroups = useMemo(
    () => (lessonGroupsQuery.data ?? []).filter((group) => group.status === 'ACTIVE' && group.students.filter((student) => student.status === 'ACTIVE').length >= 2),
    [lessonGroupsQuery.data],
  )

  const mutation = useMutation({
    mutationFn: (request: CreateLessonRequest) => lessonApi.create(workspaceId, request, idempotencyKeyRef.current),
    onSuccess: async (response) => {
      saveStudentPref(workspaceId, form.participantIds, { subjectId: form.subjectId, duration: form.duration })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.lessons(workspaceId, form.date) }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'lessons-range'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'statistics-lessons'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'salary-month'] }),
      ])
      setForm(defaultForm(date, initialTime))
      setErrors({})
      setSubmitError(undefined)
      idempotencyKeyRef.current = newIdempotencyKey()
      onClose()
      onCreated?.(response)
    },
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  const recurringPreviewMutation = useMutation({
    mutationFn: (request: RecurringScheduleRequest) => recurringScheduleApi.preview(workspaceId, request),
    onSuccess: setRecurringPreview,
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  const recurringCreateMutation = useMutation({
    mutationFn: (request: RecurringScheduleRequest) => recurringScheduleApi.create(workspaceId, request, idempotencyKeyRef.current),
    onSuccess: async (result) => {
      saveStudentPref(workspaceId, form.participantIds, { subjectId: form.subjectId, duration: form.duration })
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      onClose()
      if (onCreatedRecurring) {
        onCreatedRecurring(result)
      } else if (result.lessons[0]) {
        onCreated?.(result.lessons[0])
      }
    },
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  const quickCatalogMutation = useMutation({
    mutationFn: async ({ kind, name, grade, note }: { kind: QuickCatalogKind; name: string; grade?: string; note?: string }): Promise<QuickCatalogResult> => {
      if (kind === 'student') {
        const item = await catalogApi.createStudent(workspaceId, { displayName: name, grade, disambiguationNote: note })
        return { kind, item }
      }
      const item = await catalogApi.createSubject(workspaceId, { name })
      return { kind, item }
    },
    onSuccess: async (result) => {
      if (result.kind === 'student') {
        setCreatedStudents((current) => mergeOptions(current, [result.item]))
        setSelectedLessonGroupId('')
        setForm((current) => ({
          ...current,
          participantIds: current.lessonType === 'ONE_TO_ONE'
            ? [result.item.id]
            : [...new Set([...current.participantIds, result.item.id])],
        }))
        setQuickCatalogNotice(`已添加并选中“${result.item.displayName}”`)
      } else {
        setCreatedSubjects((current) => mergeOptions(current, [result.item]))
        setForm((current) => ({ ...current, subjectId: result.item.id }))
        setQuickCatalogNotice(`已添加并选中“${result.item.name}”`)
      }
      setRecurringPreview(undefined)
      setQuickCatalogKind(undefined)
      setQuickCatalogName('')
      setQuickStudentGrade('')
      setQuickStudentNote('')
      setQuickCatalogError('')
      setErrors((current) => ({ ...current, subjectId: '', participants: '' }))
      await queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap(workspaceId) })
    },
    onError: (error) => setQuickCatalogError(getRequestError(error).message),
  })

  function touchRecurring() {
    setRecurringPreview(undefined)
    setSubmitError(undefined)
    setConfirmingPast(false)
    idempotencyKeyRef.current = newIdempotencyKey()
  }

  function openQuickCatalog(kind: QuickCatalogKind) {
    if (quickCatalogMutation.isPending) return
    setQuickCatalogKind(kind)
    setQuickCatalogName('')
    setQuickStudentGrade('')
    setQuickStudentNote('')
    setQuickCatalogError('')
    setQuickCatalogNotice('')
  }

  function saveQuickCatalog() {
    if (!quickCatalogKind) return
    const name = quickCatalogName.trim()
    if (!name) {
      setQuickCatalogError(quickCatalogKind === 'student' ? '请填写学生姓名。' : '请填写科目名称。')
      return
    }
    setQuickCatalogError('')
    quickCatalogMutation.mutate({ kind: quickCatalogKind, name, grade: quickStudentGrade.trim() || undefined, note: quickStudentNote.trim() || undefined })
  }

  function updateLessonType(lessonType: string) {
    setSelectedLessonGroupId('')
    setForm((current) => ({
      ...current,
      lessonType: lessonType as LessonType,
      participantIds: lessonType === 'ONE_TO_ONE' ? current.participantIds.slice(0, 1) : current.participantIds,
    }))
    setErrors((current) => ({ ...current, participants: '' }))
    touchRecurring()
  }

  function toggleParticipant(studentId: string) {
    setSelectedLessonGroupId('')
    setAutoFillNotice('')
    setForm((current) => {
      const nextIds = current.lessonType === 'ONE_TO_ONE'
        ? [studentId]
        : current.participantIds.includes(studentId)
          ? current.participantIds.filter((id) => id !== studentId)
          : [...current.participantIds, studentId]

      let nextSubjectId = current.subjectId
      let nextDuration = current.duration
      if (nextIds.length === 1 && !templateLesson) {
        const pref = readStudentPref(workspaceId, nextIds[0])
        if (pref) {
          const matchedSubject = activeSubjects.find((s) => s.id === pref.subjectId)
          const appliedParts: string[] = []
          if (!nextSubjectId && matchedSubject) {
            nextSubjectId = pref.subjectId
            appliedParts.push(matchedSubject.name)
          }
          if (current.duration === '60' && pref.duration && pref.duration !== '60') {
            nextDuration = pref.duration
            appliedParts.push(`${pref.duration}分钟`)
          }
          if (appliedParts.length > 0) {
            setAutoFillNotice(`已自动带出该生上次排课习惯：${appliedParts.join(' · ')}`)
          }
        }
      }
      return { ...current, participantIds: nextIds, subjectId: nextSubjectId, duration: nextDuration }
    })
    setErrors((current) => ({ ...current, participants: '' }))
    touchRecurring()
  }

  function applyLessonGroup(groupId: string) {
    setSelectedLessonGroupId(groupId)
    if (!groupId) return
    const group = availableGroups.find((item) => item.id === groupId)
    if (!group) return
    setForm((current) => ({
      ...current,
      lessonType: 'GROUP',
      participantIds: group.students.filter((student) => student.status === 'ACTIVE').map((student) => student.id),
    }))
    setErrors((current) => ({ ...current, participants: '' }))
    touchRecurring()
  }

  function toggleWeekday(day: number) {
    setForm((current) => ({
      ...current,
      weekdays: current.weekdays.includes(day)
        ? current.weekdays.filter((item) => item !== day)
        : [...current.weekdays, day].sort(),
    }))
    setErrors((current) => ({ ...current, weekdays: '' }))
    touchRecurring()
  }

  function validateCommon(): boolean {
    const nextErrors: Record<string, string> = {}
    if (!form.subjectId) nextErrors.subjectId = '请选择科目。'
    else if (unavailableSubject) nextErrors.subjectId = '原科目已停用或不可用，请重新选择。'
    if (form.lessonType === 'ONE_TO_ONE' && form.participantIds.length !== 1) nextErrors.participants = '一对一课程必须选择 1 名学生。'
    if (form.lessonType === 'GROUP' && form.participantIds.length < 2) nextErrors.participants = '班课至少选择 2 名学生。'
    if (unavailableStudents.length > 0) nextErrors.participants = '请移除不可用的学生，再选择当前学生。'
    const duration = Number(form.duration)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 720) nextErrors.duration = '请输入 1–720 分钟的整数时长。'
    if (!form.date) nextErrors.date = '请选择日期。'
    if (!form.time) nextErrors.time = '请选择开始时间。'
    if (form.frequency === 'WEEKLY') {
      if (form.weekdays.length === 0) nextErrors.weekdays = '请至少选择一个重复的星期。'
      if (!isCalendarDate(form.date) || !isCalendarDate(form.effectiveUntil) || form.effectiveUntil < form.date) {
        nextErrors.range = '结束日期不能早于开始日期。'
      }
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const pastOccurrenceCount = useMemo(
    () => recurringPreview ? recurringPreview.occurrences.filter((item) => isPastIso(item.plannedStartAt)).length : 0,
    [recurringPreview],
  )
  const isPastSchedule = useMemo(
    () => isPastDateTime(form.date, form.time, bootstrap.workspace.timezone) || (form.frequency === 'WEEKLY' && pastOccurrenceCount > 0),
    [bootstrap.workspace.timezone, form.date, form.frequency, form.time, pastOccurrenceCount],
  )

  function buildRecurringRequest(): RecurringScheduleRequest {
    return {
      subjectId: form.subjectId,
      lessonType: form.lessonType,
      participantIds: form.participantIds,
      effectiveFrom: form.date,
      effectiveUntil: form.effectiveUntil,
      plannedStartTime: form.time,
      plannedDurationMinutes: Number(form.duration),
      weekdays: form.weekdays,
    }
  }

  function submitLesson() {
    if (form.frequency === 'WEEKLY') {
      recurringCreateMutation.mutate(buildRecurringRequest())
      return
    }
    mutation.mutate({
      subjectId: form.subjectId,
      lessonType: form.lessonType,
      participantIds: form.participantIds,
      plannedStartAt: localDateTimeToIso(form.date, form.time, bootstrap.workspace.timezone),
      plannedDurationMinutes: Number(form.duration),
    })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError(undefined)
    if (!validateCommon()) return
    if (form.frequency === 'WEEKLY') {
      if (!recurringPreview) {
        recurringPreviewMutation.mutate(buildRecurringRequest())
        return
      }
      if (recurringPreview.conflicts.length > 0 || recurringPreview.occurrenceCount === 0) return
    }
    if (isPastSchedule && !confirmingPast) {
      setConfirmingPast(true)
      return
    }
    submitLesson()
  }

  const busy = mutation.isPending || quickCatalogMutation.isPending || recurringPreviewMutation.isPending || recurringCreateMutation.isPending
  const submitDisabled = busy || (form.frequency === 'WEEKLY' && Boolean(recurringPreview && (recurringPreview.conflicts.length > 0 || recurringPreview.occurrenceCount === 0)))
  const submitLabel = form.frequency === 'WEEKLY'
    ? (recurringPreviewMutation.isPending ? '正在预览…' : recurringCreateMutation.isPending ? '正在生成…' : recurringPreview ? `确认生成 ${recurringPreview.occurrenceCount} 节课` : '预览每周排课')
    : (mutation.isPending ? '正在保存…' : '保存排课')

  return (
    <BottomSheet
      open={open}
      title={form.frequency === 'WEEKLY' ? '按周固定排课' : '排一节课'}
      description={form.frequency === 'WEEKLY' ? '选好每周几与起止日期，一键排齐整月或整学期课表' : '选好学生和时间，保存后就能在日历看到安排'}
      onClose={busy ? () => undefined : onClose}
      footer={<button className="primary-button" type="submit" form="create-lesson-form" disabled={submitDisabled}>{submitLabel}</button>}
    >
      <form className="form-grid create-lesson-form" id="create-lesson-form" onSubmit={handleSubmit} noValidate>
        {templateLesson && <p className="continued-lesson-notice" role="status">已带入课程资料，请确认日期并设置新的开始时间。</p>}
        {quickCatalogNotice && <p className="quick-catalog-notice" role="status">{quickCatalogNotice}</p>}
        {autoFillNotice && <p className="quick-catalog-notice" role="status">{autoFillNotice}</p>}

        <SegmentedControl
          label="排课方式"
          options={[{ value: 'ONCE', label: '单次课' }, { value: 'WEEKLY', label: '每周固定课' }]}
          value={form.frequency}
          onChange={(value) => {
            setForm((current) => ({
              ...current,
              frequency: value as ScheduleFrequency,
              weekdays: current.weekdays.length > 0 ? current.weekdays : [isoWeekdayOf(current.date)],
            }))
            touchRecurring()
          }}
        />

        <SegmentedControl
          label="授课形式"
          options={[{ value: 'ONE_TO_ONE', label: '一对一' }, { value: 'GROUP', label: '班课' }]}
          value={form.lessonType}
          onChange={updateLessonType}
        />

        {form.lessonType === 'GROUP' && availableGroups.length > 0 && <Field label="常用班组" hint="带入后仍可手动增删学生">
          <ValueSelect value={selectedLessonGroupId} onValueChange={(next) => applyLessonGroup(next)}>
            <option value="">选择一个班组快速带入</option>
            {availableGroups.map((group) => <option value={group.id} key={group.id}>{group.name} · {group.students.filter((student) => student.status === 'ACTIVE').length} 人</option>)}
          </ValueSelect>
        </Field>}

        <div className="create-subject-row">
          <Field label="科目" error={errors.subjectId}>
            <ValueSelect value={form.subjectId} onValueChange={(next) => { setForm((current) => ({ ...current, subjectId: next })); setErrors((current) => ({ ...current, subjectId: '' })); touchRecurring() }}>
              <option value="">请选择科目</option>
              {unavailableSubject && <option value={form.subjectId} disabled>{templateLesson?.subject.name}（不可用，请重新选择）</option>}
              {activeSubjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name}</option>)}
            </ValueSelect>
          </Field>
          <button className="inline-create-trigger" type="button" onClick={() => openQuickCatalog('subject')}>新增科目</button>
        </div>
        {unavailableSubject && <p className="field-error" role="alert">原科目已停用或不可用，请重新选择。</p>}
        {quickCatalogKind === 'subject' && <QuickCatalogEditor
          kind="subject"
          name={quickCatalogName}
          grade={quickStudentGrade}
          note={quickStudentNote}
          error={quickCatalogError}
          pending={quickCatalogMutation.isPending}
          onNameChange={(value) => { setQuickCatalogName(value); setQuickCatalogError('') }}
          onGradeChange={setQuickStudentGrade}
          onNoteChange={setQuickStudentNote}
          onClose={() => setQuickCatalogKind(undefined)}
          onSave={saveQuickCatalog}
        />}

        <fieldset className={errors.participants ? 'choice-field has-error' : 'choice-field'}>
          <legend>{form.lessonType === 'ONE_TO_ONE' ? '选择学生' : '选择班课学生（至少 2 人，支持自由合班）'}</legend>
          <div className="create-student-row">
            <TextInput aria-label="搜索学生" placeholder="搜索学生姓名" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} />
            <button className="inline-create-trigger" type="button" onClick={() => openQuickCatalog('student')}>新增学生</button>
          </div>
          <p className="selection-summary">
            {form.participantIds.length ? `已选 ${form.participantIds.length} 人：${form.participantIds.map((id) => activeStudents.find((student) => student.id === id)?.displayName ?? templateLesson?.participants.find((student) => student.id === id)?.displayName ?? '不可用学生').join('、')}` : '还没有选择学生'}
          </p>
          <div className="student-choice-list">
            {unavailableStudents.map((id) => <button className="student-choice selected" type="button" aria-label={`移除不可用学生${templateLesson?.participants.find((student) => student.id === id)?.displayName ?? ''}`} key={id} onClick={() => { setForm((current) => ({ ...current, participantIds: current.participantIds.filter((studentId) => studentId !== id) })); setErrors((current) => ({ ...current, participants: '' })) }}>
              <span className="choice-check" aria-hidden="true">×</span>
              <span><b>{templateLesson?.participants.find((student) => student.id === id)?.displayName}</b><small>已停用或不可用，点击移除</small></span>
            </button>)}
            {activeStudents.filter((student) => student.displayName.includes(studentSearch.trim())).map((student) => {
              const selected = form.participantIds.includes(student.id)
              const meta = formatStudentMeta(student)
              return (
                <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} key={student.id} onClick={() => toggleParticipant(student.id)}>
                  <span className="choice-check" aria-hidden="true">{selected ? '✓' : ''}</span>
                  <span><b>{student.displayName}</b>{meta && <small>{meta}</small>}</span>
                </button>
              )
            })}
          </div>
          {activeStudents.length === 0 && <p className="queue-note">还没有可用学生，点击“新增学生”即可添加。</p>}
          {activeStudents.length > 0 && !activeStudents.some((student) => student.displayName.includes(studentSearch.trim())) && <p className="queue-note">没有匹配的学生，试试其他姓名。</p>}
          {gradeAdvisory && <p className="queue-note" role="status">提示：{gradeAdvisory}（如为混龄班/选修班可直接继续保存）</p>}
          {errors.participants && <span className="field-error" role="alert">{errors.participants}</span>}
        </fieldset>

        {quickCatalogKind === 'student' && <QuickCatalogEditor
          kind="student"
          name={quickCatalogName}
          grade={quickStudentGrade}
          note={quickStudentNote}
          error={quickCatalogError}
          pending={quickCatalogMutation.isPending}
          onNameChange={(value) => { setQuickCatalogName(value); setQuickCatalogError('') }}
          onGradeChange={setQuickStudentGrade}
          onNoteChange={setQuickStudentNote}
          onClose={() => setQuickCatalogKind(undefined)}
          onSave={saveQuickCatalog}
        />}

        {form.frequency === 'WEEKLY' && (
          <>
            <fieldset className="weekday-field">
              <legend>每周重复</legend>
              <div className="weekday-buttons">
                {weekdayLabels.map((label, index) => (
                  <button
                    className={form.weekdays.includes(index + 1) ? 'active' : ''}
                    type="button"
                    aria-pressed={form.weekdays.includes(index + 1)}
                    key={label}
                    onClick={() => toggleWeekday(index + 1)}
                  >
                    周{label}
                  </button>
                ))}
              </div>
              {errors.weekdays && <span className="field-error">{errors.weekdays}</span>}
            </fieldset>
            <div className="form-row">
              <Field label="开始日期" error={errors.date || errors.range}>
                <DateTimeControl type="date" value={form.date} onValueChange={(next) => { setForm((current) => ({ ...current, date: next })); touchRecurring() }} />
              </Field>
              <Field label="结束日期">
                <DateTimeControl type="date" value={form.effectiveUntil} onValueChange={(next) => { setForm((current) => ({ ...current, effectiveUntil: next })); touchRecurring() }} />
              </Field>
            </div>
            <div className="duration-shortcuts" aria-label="快捷周期">
              {[{ label: '排 4 周', days: 28 }, { label: '排 8 周', days: 56 }, { label: '一学期 (16周)', days: 112 }].map((preset) => (
                <button
                  type="button"
                  key={preset.days}
                  aria-pressed={form.effectiveUntil === addDays(form.date, preset.days)}
                  onClick={() => { setForm((current) => ({ ...current, effectiveUntil: addDays(current.date, preset.days) })); touchRecurring() }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="form-row">
          {form.frequency === 'ONCE' && (
            <Field label="日期" error={errors.date}>
              <DateTimeControl type="date" value={form.date} onValueChange={(next) => { setForm((current) => ({ ...current, date: next })); setConfirmingPast(false) }} />
            </Field>
          )}
          <Field label="开始时间" error={errors.time}>
            <DateTimeControl type="time" value={form.time} onValueChange={(next) => { setForm((current) => ({ ...current, time: next })); touchRecurring() }} />
          </Field>
          {form.frequency === 'WEEKLY' && (
            <Field label="时长（分钟）" error={errors.duration}>
              <TextInput type="number" min="1" max="720" inputMode="numeric" value={form.duration} onChange={(event) => { setForm((current) => ({ ...current, duration: event.target.value })); touchRecurring() }} />
            </Field>
          )}
        </div>

        {form.frequency === 'ONCE' && (
          <Field label="计划时长（分钟）" error={errors.duration}>
            <TextInput type="number" min="1" max="720" inputMode="numeric" value={form.duration} onChange={(event) => setForm((current) => ({ ...current, duration: event.target.value }))} />
            <div className="duration-shortcuts" aria-label="常用时长">
              {[45, 60, 90, 120].map((duration) => (
                <button type="button" key={duration} aria-pressed={form.duration === String(duration)} onClick={() => { setForm((current) => ({ ...current, duration: String(duration) })); setErrors((current) => ({ ...current, duration: '' })) }}>
                  {duration} 分钟
                </button>
              ))}
            </div>
          </Field>
        )}

        {form.frequency === 'WEEKLY' && (
          <div className="duration-shortcuts" aria-label="常用时长">
            {[45, 60, 90, 120].map((duration) => (
              <button type="button" key={duration} aria-pressed={form.duration === String(duration)} onClick={() => { setForm((current) => ({ ...current, duration: String(duration) })); setErrors((current) => ({ ...current, duration: '' })); touchRecurring() }}>
                {duration} 分钟
              </button>
            ))}
          </div>
        )}

        {formatTimeRangeFromClock(form.time, Number(form.duration)) && (
          <div className="lesson-time-preview" role="status">
            <span>{form.frequency === 'WEEKLY' ? '每次上课时段' : '预计上课时段'}</span>
            <b>{formatTimeRangeFromClock(form.time, Number(form.duration))}</b>
            <span>（{Number(form.duration)} 分钟）</span>
          </div>
        )}

        {form.frequency === 'WEEKLY' && recurringPreview && (
          <section className={recurringPreview.conflicts.length ? 'recurring-preview has-conflicts' : 'recurring-preview'}>
            <div><span>预览结果</span><b>{recurringPreview.occurrenceCount} 节课</b></div>
            {recurringPreview.conflicts.length ? (
              <p>发现 {recurringPreview.conflicts.length} 处时间冲突，请调整日期或时间。</p>
            ) : (
              <p>将按每周{form.weekdays.map((d) => weekdayLabels[d - 1]).join('、')}自动生成 {recurringPreview.occurrenceCount} 节课</p>
            )}
            <div className="preview-dates">
              {recurringPreview.occurrences.slice(0, 6).map((item) => (
                <span key={item.plannedStartAt}>
                  {new Date(item.plannedStartAt).toLocaleDateString('zh-CN', { timeZone: bootstrap.workspace.timezone, month: 'numeric', day: 'numeric' })}{' '}
                  {formatTimeRange(item.plannedStartAt, item.plannedDurationMinutes, bootstrap.workspace.timezone, '-')}
                </span>
              ))}
              {recurringPreview.occurrenceCount > 6 && <span>另有 {recurringPreview.occurrenceCount - 6} 节</span>}
            </div>
          </section>
        )}

        {isPastSchedule && (
          <div className="glass-confirm-inline is-warning" role="region" aria-label="补录过往课程二次确认">
            <b>{confirmingPast ? '请二次确认：补录过往课程' : '提醒：所选时间早于当前时间'}</b>
            <p>{formatPastLessonWarning(form.date, form.time, bootstrap.workspace.timezone)}</p>
            {confirmingPast && (
              <div>
                <button className="secondary-button compact" type="button" disabled={busy} onClick={() => setConfirmingPast(false)}>返回修改日期</button>
                <button className="primary-button compact" type="button" disabled={busy} onClick={submitLesson}>{busy ? '正在保存…' : '确认补录'}</button>
              </div>
            )}
          </div>
        )}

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

function QuickCatalogEditor({ kind, name, grade, note, error, pending, onNameChange, onGradeChange, onNoteChange, onClose, onSave }: {
  kind: QuickCatalogKind
  name: string
  grade: string
  note: string
  error: string
  pending: boolean
  onNameChange: (value: string) => void
  onGradeChange: (value: string) => void
  onNoteChange: (value: string) => void
  onClose: () => void
  onSave: () => void
}) {
  const label = kind === 'student' ? '学生' : '科目'
  return <section className="quick-catalog-editor" aria-label={`新增${label}`}>
    <header><div><span>排课资料</span><b>新增{label}</b></div><button type="button" aria-label={`收起新增${label}`} disabled={pending} onClick={onClose}>×</button></header>
    <Field label={kind === 'student' ? '学生姓名' : '科目名称'}>
      <TextInput aria-label={kind === 'student' ? '新学生姓名' : '新科目名称'} value={name} maxLength={100} placeholder={kind === 'student' ? '例如：王同学' : '例如：英语 / 数学'} onChange={(event) => onNameChange(event.target.value)} autoFocus />
    </Field>
    {kind === 'student' && <Field label="年级（选填）" hint="选填；不设年级也可自由组班。"><ValueSelect value={grade} onValueChange={onGradeChange}><option value="">暂不设置年级</option>{GRADE_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}</ValueSelect></Field>}
    {kind === 'student' && <Field label="备注（可选）" hint="用于区分同名学生，例如班级或习惯。"><TextInput aria-label="学生备注" value={note} maxLength={255} placeholder="例如：周末班" onChange={(event) => onNoteChange(event.target.value)} /></Field>}
    {error && <p className="form-submit-error" role="alert">{error}</p>}
    <button className="primary-button" type="button" disabled={pending} onClick={onSave}>{pending ? '正在添加…' : '添加并选中'}</button>
  </section>
}

function mergeOptions<T extends { id: string }>(base: T[], additions: T[]) {
  const merged = new Map(base.map((item) => [item.id, item]))
  additions.forEach((item) => merged.set(item.id, item))
  return [...merged.values()]
}
