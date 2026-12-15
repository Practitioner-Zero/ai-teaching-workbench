import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { lessonGroupApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { LessonGroupStatus, LessonGroupView, StudentOption } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextInput } from '../../components/FormControls'
import { Header } from '../../components/Shell'
import { countStudentsByGrade, formatStudentMeta, isLoneGradeInGroup, isStudentAllowedByLock, resolveGradeLock, validateLessonGradeSelection } from '../../lib/grades'
import { useWorkspace } from '../../workspace/WorkspaceContext'

export function LessonGroupsPage() {
  const { workspaceId } = useWorkspace()
  const [editing, setEditing] = useState<LessonGroupView | null | undefined>(undefined)
  const groupsQuery = useQuery({
    queryKey: workspaceId ? queryKeys.lessonGroups(workspaceId) : ['lesson-groups', 'empty'],
    queryFn: () => lessonGroupApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })
  const bootstrapQuery = useQuery({
    queryKey: workspaceId ? queryKeys.bootstrap(workspaceId) : ['lesson-groups', 'bootstrap', 'empty'],
    queryFn: () => workspaceApi.getBootstrap(workspaceId!),
    enabled: Boolean(workspaceId),
  })

  if (!workspaceId) return <ErrorState message="请先创建或连接教师工作区。" />
  if (groupsQuery.isPending || bootstrapQuery.isPending) return <LoadingState label="正在读取常用班组…" />
  if (groupsQuery.isError || bootstrapQuery.isError) {
    const error = getRequestError(groupsQuery.error ?? bootstrapQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => { void groupsQuery.refetch(); void bootstrapQuery.refetch() }} />
  }

  const groups = groupsQuery.data ?? []
  const activeGroups = groups.filter((group) => group.status === 'ACTIVE')
  const archivedGroups = groups.filter((group) => group.status === 'ARCHIVED')
  return (
    <>
      <Header title="常用班组" subtitle="保存固定学生组合，排课时一键带入后仍可调整" backTo="/settings" />
      <section className="catalog-summary catalog-summary-v3">
        <div><span>可用班组</span><b>{activeGroups.length}</b><small>组固定班课名单可直接套用</small></div>
        <button className="catalog-add-button" type="button" onClick={() => setEditing(null)}><Plus size={17} aria-hidden="true" />新增班组</button>
      </section>
      {groups.length === 0 ? (
        <EmptyState title="先保存一个常用班组" description="为固定班课组合命名后，单次排课和周期排课都可一键带入学生。" action={<button className="primary-button" type="button" onClick={() => setEditing(null)}>新增班组</button>} />
      ) : (
        <div className="catalog-groups">
          <LessonGroupSection title="正在使用" groups={activeGroups} onEdit={setEditing} />
          <LessonGroupSection title="已归档" groups={archivedGroups} onEdit={setEditing} muted />
        </div>
      )}
      <LessonGroupEditorSheet workspaceId={workspaceId} students={bootstrapQuery.data?.students ?? []} group={editing} onClose={() => setEditing(undefined)} />
    </>
  )
}

function LessonGroupSection({ title, groups, onEdit, muted = false }: { title: string; groups: LessonGroupView[]; onEdit: (group: LessonGroupView) => void; muted?: boolean }) {
  if (groups.length === 0) return null
  return <section className={muted ? 'catalog-group is-muted' : 'catalog-group'}>
    <div className="catalog-group-heading"><div><span>{muted ? '历史组合' : '当前组合'}</span><h2>{title}</h2></div><b>{groups.length}</b></div>
    <div className="catalog-list catalog-list-v3">
      {groups.map((group) => <button type="button" key={group.id} onClick={() => onEdit(group)}>
        <span className="catalog-monogram group-monogram" aria-hidden="true">{group.students.length}</span>
        <span className="catalog-item-copy"><b>{group.name}</b><small>{group.students.map((student) => student.displayName).join('、')}</small></span>
        <span className="catalog-edit-label"><span>编辑</span><ChevronRight size={16} aria-hidden="true" /></span>
      </button>)}
    </div>
  </section>
}

function LessonGroupEditorSheet({ workspaceId, students, group, onClose }: { workspaceId: string; students: StudentOption[]; group: LessonGroupView | null | undefined; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [studentIds, setStudentIds] = useState<string[]>([])
  const [status, setStatus] = useState<LessonGroupStatus>('ACTIVE')
  const [confirmingArchive, setConfirmingArchive] = useState(false)
  const [formError, setFormError] = useState<string>()
  const selectedIds = group?.students.map((student) => student.id) ?? []

  useEffect(() => {
    setName(group?.name ?? '')
    setStudentIds(selectedIds)
    setStatus(group?.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE')
    setConfirmingArchive(false)
    setFormError(undefined)
  }, [group, selectedIds.join(',')])

  const selectableStudents = useMemo(() => students.filter((student) => student.status === 'ACTIVE' || studentIds.includes(student.id)), [studentIds, students])
  const studentGradeCounts = useMemo(() => countStudentsByGrade(selectableStudents.filter((s) => s.status === 'ACTIVE')), [selectableStudents])
  const gradeLock = useMemo(() => resolveGradeLock(studentIds, selectableStudents, { isGroup: true }), [selectableStudents, studentIds])
  const saveMutation = useMutation({
    mutationFn: async () => {
      const normalizedName = name.trim()
      if (!normalizedName) throw new Error('请填写班组名称')
      if (studentIds.length < 2) throw new Error('常用班组至少需要选择 2 名学生')
      const gradeError = validateLessonGradeSelection(studentIds, selectableStudents, { isGroup: true, contextLabel: '常用班组' })
      if (gradeError) throw new Error(gradeError)
      if (group) return lessonGroupApi.update(workspaceId, group.id, { name: normalizedName, studentIds, status })
      return lessonGroupApi.create(workspaceId, { name: normalizedName, studentIds })
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.lessonGroups(workspaceId) }); onClose() },
    onError: (error) => setFormError(getRequestError(error).message),
  })
  const archiveMutation = useMutation({
    mutationFn: () => lessonGroupApi.archive(workspaceId, group!.id),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.lessonGroups(workspaceId) }); onClose() },
    onError: (error) => setFormError(getRequestError(error).message),
  })
  const isBusy = saveMutation.isPending || archiveMutation.isPending
  const isEditing = Boolean(group)
  function toggleStudent(studentId: string) {
    setStudentIds((current) => current.includes(studentId) ? current.filter((id) => id !== studentId) : [...current, studentId])
    setFormError(undefined)
  }

  return <BottomSheet open={group !== undefined} title={isEditing ? '编辑常用班组' : '新增常用班组'} description="班组只保存学生组合；每次排课仍可临时增删学生" onClose={isBusy ? () => undefined : onClose} footer={<button className="primary-button" type="submit" form="lesson-group-editor-form" disabled={isBusy}>{isBusy ? '正在保存…' : '保存班组'}</button>}>
    <form className="form-grid" id="lesson-group-editor-form" onSubmit={(event: FormEvent) => { event.preventDefault(); setFormError(undefined); saveMutation.mutate() }} noValidate>
      <Field label="班组名称" error={!name.trim() && formError ? formError : undefined} hint="例如：周六高二数学小班"><TextInput value={name} maxLength={100} placeholder="填写便于识别的名称" autoFocus onChange={(event) => { setName(event.target.value); setFormError(undefined) }} /></Field>
      <fieldset className={formError && studentIds.length < 2 ? 'choice-field has-error' : 'choice-field'}>
        <legend>班组学生（至少 2 人 · 同年级）</legend>
        {gradeLock && <p className="selection-summary">{gradeLock.kind === 'grade' ? `已锁定「${gradeLock.grade}」同年级合班，取消勾选后可切换其他年级` : '已选未设置年级学生，仅可与同样未设年级的学生合班'}</p>}
        <div className="student-choice-list">{selectableStudents.map((student) => {
          const selected = studentIds.includes(student.id)
          const archived = student.status !== 'ACTIVE'
          const loneGrade = !selected && !archived && isLoneGradeInGroup(student.grade, studentGradeCounts)
          const incompatible = !selected && (loneGrade || !isStudentAllowedByLock(student.grade, gradeLock))
          const meta = formatStudentMeta(student)
          return <button className={selected ? 'student-choice selected' : 'student-choice'} type="button" aria-pressed={selected} disabled={incompatible} key={student.id} onClick={() => toggleStudent(student.id)}>
            <span className="choice-check" aria-hidden="true">{selected ? '✓' : ''}</span><span><b>{student.displayName}</b><small>{archived ? '已归档，请移出班组后再保存' : loneGrade ? `${meta || '未设年级'} · 该年级仅1人` : incompatible ? `${meta || '未设年级'} · 仅限同年级合班` : meta || '在教学生'}</small></span>
          </button>
        })}</div>
        {formError && studentIds.length < 2 && <span className="field-error" role="alert">{formError}</span>}
      </fieldset>
      {isEditing && <fieldset className="choice-field"><legend>使用状态</legend><div className="catalog-status-options"><button className={status === 'ACTIVE' ? 'active' : ''} type="button" onClick={() => setStatus('ACTIVE')}><b>启用</b><span>可用于新排课</span></button><button className={status === 'ARCHIVED' ? 'active danger' : ''} type="button" onClick={() => setStatus('ARCHIVED')}><b>已归档</b><span>仅保留组合记录</span></button></div></fieldset>}
      {isEditing && group?.status === 'ACTIVE' && (
        confirmingArchive ? (
          <div className="glass-confirm-inline" role="region" aria-label="确认归档班组">
            <p>归档“{group.name}”后，已排课程不受影响，之后不再出现在快捷带入中。</p>
            <div>
              <button className="secondary-button compact" type="button" disabled={isBusy} onClick={() => setConfirmingArchive(false)}>取消</button>
              <button className="secondary-button danger-button compact" type="button" disabled={isBusy} onClick={() => { setFormError(undefined); archiveMutation.mutate() }}>{archiveMutation.isPending ? '正在归档…' : '确认归档'}</button>
            </div>
          </div>
        ) : (
          <button className="archive-group-button" type="button" disabled={isBusy} onClick={() => setConfirmingArchive(true)}>归档此班组</button>
        )
      )}
      {formError && name.trim() && studentIds.length >= 2 && <p className="form-submit-error" role="alert">{formError}</p>}
    </form>
  </BottomSheet>
}
