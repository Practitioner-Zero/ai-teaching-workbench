import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { catalogApi, lessonApi, lessonGroupApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { BootstrapView, CreateLessonRequest, LessonType, LessonView, StudentOption, SubjectOption } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, SegmentedControl, TextInput } from '../../components/FormControls'
import { countStudentsByGrade, formatStudentMeta, GRADE_OPTIONS, isLoneGradeInGroup, isStudentAllowedByLock, resolveGradeLock, validateLessonGradeSelection } from '../../lib/grades'
import { formatTimeRangeFromClock, localDateTimeToIso, newIdempotencyKey } from '../../lib/format'
import { formatPastLessonWarning, isPastDateTime } from '../../lib/pastDate'

interface CreateLessonSheetProps {
  open: boolean
  workspaceId: string
  date: string
  bootstrap: BootstrapView
  templateLesson?: LessonView
  onClose: () => void
  onCreated?: (lesson: LessonView) => void
}

interface CreateLessonForm {
  lessonType: LessonType
  subjectId: string
  participantIds: string[]
  date: string
  time: string
  duration: string
}

type QuickCatalogKind = 'student' | 'subject'
type QuickCatalogResult = { kind: 'student'; item: StudentOption } | { kind: 'subject'; item: SubjectOption }

const defaultForm = (date: string, templateLesson?: LessonView): CreateLessonForm => ({
  lessonType: templateLesson?.lessonType ?? 'ONE_TO_ONE',
  subjectId: templateLesson?.subject.id ?? '',
  participantIds: templateLesson?.participants.map((student) => student.id) ?? [],
  date,
  time: templateLesson ? '' : '09:00',
  duration: String(templateLesson?.plannedDurationMinutes ?? 60),
})

export function CreateLessonSheet({ open, workspaceId, date, bootstrap, templateLesson, onClose, onCreated }: CreateLessonSheetProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<CreateLessonForm>(() => defaultForm(date))
  const [selectedLessonGroupId, setSelectedLessonGroupId] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const [quickCatalogKind, setQuickCatalogKind] = useState<QuickCatalogKind>()
  const [quickCatalogName, setQuickCatalogName] = useState('')
  const [quickStudentGrade, setQuickStudentGrade] = useState('')
  const [quickStudentNote, setQuickStudentNote] = useState('')
  const [quickCatalogError, setQuickCatalogError] = useState('')
  const [quickCatalogNotice, setQuickCatalogNotice] = useState('')
  const [createdStudents, setCreatedStudents] = useState<StudentOption[]>([])
  const [createdSubjects, setCreatedSubjects] = useState<SubjectOption[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const [confirmingPast, setConfirmingPast] = useState(false)
  const idempotencyKeyRef = useRef(newIdempotencyKey())

  useEffect(() => {
    if (!open) return
    setForm(defaultForm(date, templateLesson))
    setSelectedLessonGroupId('')
    setStudentSearch('')
    setQuickCatalogKind(undefined)
    setQuickCatalogName('')
    setQuickStudentGrade('')
    setQuickStudentNote('')
    setQuickCatalogError('')
    setQuickCatalogNotice('')
    setCreatedStudents([])
    setCreatedSubjects([])
    setErrors({})
    setSubmitError(undefined)
    setConfirmingPast(false)
    idempotencyKeyRef.current = newIdempotencyKey()
  }, [date, open, templateLesson])

  const activeStudents = useMemo(() => mergeOptions(bootstrap.students.filter((student) => student.status === 'ACTIVE'), createdStudents), [bootstrap.students, createdStudents])
  const studentGradeCounts = useMemo(() => countStudentsByGrade(activeStudents), [activeStudents])
  const activeSubjects = useMemo(() => mergeOptions(bootstrap.subjects.filter((subject) => subject.status === 'ACTIVE'), createdSubjects), [bootstrap.subjects, createdSubjects])
  const selectedSubjectName = useMemo(() => activeSubjects.find((s) => s.id === form.subjectId)?.name, [activeSubjects, form.subjectId])
  const gradeLock = useMemo(
    () => resolveGradeLock(form.participantIds, activeStudents, { isGroup: form.lessonType === 'GROUP', subjectName: selectedSubjectName }),
    [activeStudents, form.lessonType, form.participantIds, selectedSubjectName],
  )
  const unavailableSubject = form.subjectId !== '' && !activeSubjects.some((subject) => subject.id === form.subjectId)
  const unavailableStudents = form.participantIds.filter((id) => !activeStudents.some((student) => student.id === id))
  const lessonGroupsQuery = useQuery({
    queryKey: queryKeys.lessonGroups(workspaceId),
    queryFn: () => lessonGroupApi.list(workspaceId),
    enabled: open,
  })
  const availableGroups = useMemo(() => (lessonGroupsQuery.data ?? []).filter((group) => group.status === 'ACTIVE' && group.students.filter((student) => student.status === 'ACTIVE').length >= 2), [lessonGroupsQuery.data])

  const mutation = useMutation({
    mutationFn: (request: CreateLessonRequest) => lessonApi.create(workspaceId, request, idempotencyKeyRef.current),
    onSuccess: async (response) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.lessons(workspaceId, form.date) }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'lessons-range'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'statistics-lessons'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'salary-month'] }),
      ])
      setForm(defaultForm(date))
      setErrors({})
      setSubmitError(undefined)
      idempotencyKeyRef.current = newIdempotencyKey()
      onClose()
      onCreated?.(response)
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
      participantIds: lessonType === 'ONE_TO_ONE'
        ? current.participantIds.slice(0, 1)
        : current.participantIds.filter((id) => {
            const st = activeStudents.find((s) => s.id === id)
            return !st || !isLoneGradeInGroup(st.grade, studentGradeCounts)
          }),
    }))
    setErrors((current) => ({ ...current, participants: '' }))
  }

  function toggleParticipant(studentId: string) {
    setSelectedLessonGroupId('')
    setForm((current) => {
      if (current.lessonType === 'ONE_TO_ONE') return { ...current, participantIds: [studentId] }
      const participantIds = current.participantIds.includes(studentId)
        ? current.participantIds.filter((id) => id !== studentId)
        : [...current.participantIds, studentId]
      return { ...current, participantIds }
    })
    setErrors((current) => ({ ...current, participants: '' }))
  }

  function applyLessonGroup(groupId: string) {
    setSelectedLessonGroupId(groupId)
    if (!groupId) return
    const group = availableGroups.find((item) => item.id === groupId)
    if (!group) return
    setForm((current) => ({ ...current, lessonType: 'GROUP', participantIds: group.students.filter((student) => student.status === 'ACTIVE').map((student) => student.id) }))
    setErrors((current) => ({ ...current, participants: '' }))
  }

  function validate() {
    const nextErrors: Record<string, string> = {}
    if (!form.subjectId) nextErrors.subjectId = '请选择科目。'
    else if (unavailableSubject) nextErrors.subjectId = '原科目已停用或不可用，请重新选择。'
    if (form.lessonType === 'ONE_TO_ONE' && form.participantIds.length !== 1) nextErrors.participants = '一对一课程必须选择 1 名学生。'
    if (form.lessonType === 'GROUP' && form.participantIds.length < 2) nextErrors.participants = '班课至少选择 2 名学生。'
    if (unavailableStudents.length > 0) nextErrors.participants = '请移除不可用的学生，再选择当前学生。'
    if (!nextErrors.participants) {
      const gradeError = validateLessonGradeSelection(form.participantIds, activeStudents, {
        isGroup: form.lessonType === 'GROUP',
        subjectName: selectedSubjectName,
      })
      if (gradeError) nextErrors.participants = gradeError
    }
    const duration = Number(form.duration)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 720) nextErrors.duration = '请输入 1–720 分钟的整数时长。'
    if (!form.date) nextErrors.date = '请选择日期。'
    if (!form.time) nextErrors.time = '请选择开始时间。'
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const isPastSchedule = useMemo(
    () => isPastDateTime(form.date, form.time, bootstrap.workspace.timezone),
    [bootstrap.workspace.timezone, form.date, form.time],
  )

  function submitLesson() {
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
    if (!validate()) return
    if (isPastSchedule && !confirmingPast) {
      setConfirmingPast(true)
      return
    }
    submitLesson()
  }

  return (
    <BottomSheet
      open={open}
      title="排一节课"
      description="选好学生和时间，保存后就能在日历看到安排"
      onClose={mutation.isPending || quickCatalogMutation.isPending ? () => undefined : onClose}
      footer={<button className="primary-button" type="submit" form="create-lesson-form" disabled={mutation.isPending || quickCatalogMutation.isPending}>{mutation.isPending ? '正在保存…' : '保存排课'}</button>}
    >
      <form className="form-grid create-lesson-form" id="create-lesson-form" onSubmit={handleSubmit} noValidate>
        {templateLesson && <p className="continued-lesson-notice" role="status">已带入课程资料，请确认日期并设置新的开始时间。</p>}
        {quickCatalogNotice && <p className="quick-catalog-notice" role="status">{quickCatalogNotice}</p>}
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
          <ValueSelect value={form.subjectId} onValueChange={(next) => { setForm((current) => ({ ...current, subjectId: next })); setErrors((current) => ({ ...current, subjectId: '' })) }}>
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
          <legend>{form.lessonType === 'ONE_TO_ONE' ? '选择学生' : '选择班课学生（同年级 · 至少 2 人）'}</legend>
          <div className="create-student-row">
            <TextInput aria-label="搜索学生" placeholder="搜索学生姓名" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} />
            <button className="inline-create-trigger" type="button" onClick={() => openQuickCatalog('student')}>新增学生</button>
          </div>
          <p className="selection-summary">
            {form.participantIds.length ? `已选 ${form.participantIds.length} 人：${form.participantIds.map((id) => activeStudents.find((student) => student.id === id)?.displayName ?? templateLesson?.participants.find((student) => student.id === id)?.displayName ?? '不可用学生').join('、')}` : '还没有选择学生'}
            {gradeLock?.kind === 'grade' ? ` · 仅限${gradeLock.grade}` : gradeLock?.kind === 'unassigned' ? ' · 仅限未设年级' : ''}
          </p>
          <div className="student-choice-list">
            {unavailableStudents.map((id) => <button className="student-choice selected" type="button" aria-label={`移除不可用学生${templateLesson?.participants.find((student) => student.id === id)?.displayName ?? ''}`} key={id} onClick={() => { setForm((current) => ({ ...current, participantIds: current.participantIds.filter((studentId) => studentId !== id) })); setErrors((current) => ({ ...current, participants: '' })) }}>
              <span className="choice-check" aria-hidden="true">×</span>
              <span><b>{templateLesson?.participants.find((student) => student.id === id)?.displayName}</b><small>已停用或不可用，点击移除</small></span>
            </button>)}
            {activeStudents.filter((student) => student.displayName.includes(studentSearch.trim())).map((student) => {
              const selected = form.participantIds.includes(student.id)
              const loneGrade = !selected && form.lessonType === 'GROUP' && isLoneGradeInGroup(student.grade, studentGradeCounts)
              const incompatible = !selected && (loneGrade || !isStudentAllowedByLock(student.grade, gradeLock))
              const meta = formatStudentMeta(student)
              return (
                <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} disabled={incompatible} key={student.id} onClick={() => toggleParticipant(student.id)}>
                  <span className="choice-check" aria-hidden="true">{selected ? '✓' : ''}</span>
                  <span><b>{student.displayName}</b>{(meta || incompatible) && <small>{loneGrade ? `${meta || '未设年级'} · 该年级仅1人` : incompatible ? `${meta || '未设年级'} · 仅限同年级` : meta}</small>}</span>
                </button>
              )
            })}
          </div>
          {activeStudents.length === 0 && <p className="queue-note">还没有可用学生，点击“新增学生”即可添加。</p>}
          {activeStudents.length > 0 && !activeStudents.some((student) => student.displayName.includes(studentSearch.trim())) && <p className="queue-note">没有匹配的学生，试试其他姓名。</p>}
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
        <div className="form-row">
          <Field label="日期" error={errors.date}>
            <DateTimeControl type="date" value={form.date} onValueChange={(next) => { setForm((current) => ({ ...current, date: next })); setConfirmingPast(false) }} />
          </Field>
          <Field label="开始时间" error={errors.time}>
            <DateTimeControl type="time" value={form.time} onValueChange={(next) => { setForm((current) => ({ ...current, time: next })); setConfirmingPast(false) }} />
          </Field>
        </div>
        {isPastSchedule && (
          <div className="glass-confirm-inline is-warning" role="region" aria-label="补录过往课程二次确认">
            <b>{confirmingPast ? '请二次确认：补录过往课程' : '提醒：所选时间早于当前时间'}</b>
            <p>{formatPastLessonWarning(form.date, form.time, bootstrap.workspace.timezone)}</p>
            {confirmingPast && (
              <div>
                <button className="secondary-button compact" type="button" disabled={mutation.isPending} onClick={() => setConfirmingPast(false)}>返回修改日期</button>
                <button className="primary-button compact" type="button" disabled={mutation.isPending} onClick={submitLesson}>{mutation.isPending ? '正在保存…' : '确认补录过往课程'}</button>
              </div>
            )}
          </div>
        )}
        <Field label="计划时长（分钟）" error={errors.duration}>
          <TextInput type="number" min="1" max="720" inputMode="numeric" value={form.duration} onChange={(event) => setForm((current) => ({ ...current, duration: event.target.value }))} />
          <div className="duration-shortcuts" aria-label="常用时长">{[45, 60, 90, 120].map((duration) => <button type="button" key={duration} aria-pressed={form.duration === String(duration)} onClick={() => { setForm((current) => ({ ...current, duration: String(duration) })); setErrors((current) => ({ ...current, duration: '' })) }}>{duration} 分钟</button>)}</div>
        </Field>
        {formatTimeRangeFromClock(form.time, Number(form.duration)) && (
          <div className="lesson-time-preview" role="status">
            <span>预计上课时段</span>
            <b>{formatTimeRangeFromClock(form.time, Number(form.duration))}</b>
            <span>（{Number(form.duration)} 分钟）</span>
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
    {kind === 'student' && <Field label="年级（选填）" hint="仅 K12 同年级分班时需要；艺术、编程等混龄班不填年级即可自由合班。"><ValueSelect value={grade} onValueChange={onGradeChange}><option value="">暂不设置年级</option>{GRADE_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}</ValueSelect></Field>}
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
