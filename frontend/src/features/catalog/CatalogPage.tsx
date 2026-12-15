import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { catalogApi, workspaceApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { CatalogStatus, StudentOption, SubjectOption } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { ValueSelect } from '../../components/ThemedControls'
import { Header } from '../../components/Shell'
import { formatStudentMeta, GRADE_OPTIONS } from '../../lib/grades'
import { useWorkspace } from '../../workspace/WorkspaceContext'

type CatalogKind = 'students' | 'subjects'
type CatalogItem = StudentOption | SubjectOption

export function CatalogPage({ kind }: { kind: CatalogKind }) {
  const { workspaceId } = useWorkspace()
  const [editing, setEditing] = useState<CatalogItem | null | undefined>(undefined)
  const bootstrapQuery = useQuery({
    queryKey: workspaceId ? queryKeys.bootstrap(workspaceId) : ['catalog', kind, 'empty'],
    queryFn: () => workspaceApi.getBootstrap(workspaceId!),
    enabled: Boolean(workspaceId),
  })

  if (!workspaceId) return <ErrorState message="请先创建或连接教师工作区。" />
  if (bootstrapQuery.isPending) return <LoadingState label="正在读取教学资料…" />
  if (bootstrapQuery.isError) {
    const error = getRequestError(bootstrapQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} />
  }

  const items = kind === 'students' ? bootstrapQuery.data.students : bootstrapQuery.data.subjects
  const activeItems = items.filter((item) => item.status === 'ACTIVE')
  const inactiveItems = items.filter((item) => item.status !== 'ACTIVE')

  return (
    <>
      <Header title={kind === 'students' ? '学生管理' : '科目管理'} subtitle={kind === 'students' ? '维护排课名单，不删除历史课程' : '维护授课科目，停用后不再用于新排课'} backTo="/settings" />
      <section className="catalog-summary catalog-summary-v3">
        <div><span>{kind === 'students' ? '在教学生' : '启用科目'}</span><b>{activeItems.length}</b><small>{kind === 'students' ? '位学生可正常排课' : '个科目可用于排课'}</small></div>
        <button className="catalog-add-button" type="button" onClick={() => setEditing(null)}><Plus size={17} aria-hidden="true" />{kind === 'students' ? '新增学生' : '新增科目'}</button>
      </section>
      {items.length === 0 ? (
        <EmptyState title={kind === 'students' ? '先添加第一位学生' : '先添加第一个科目'} description="添加后即可在单次排课和周期排课中选择。" action={<button className="primary-button" type="button" onClick={() => setEditing(null)}>立即添加</button>} />
      ) : (
        <div className="catalog-groups">
          <CatalogGroup title={kind === 'students' ? '正在授课' : '正在使用'} items={activeItems} kind={kind} onEdit={setEditing} />
          {inactiveItems.length > 0 && <CatalogGroup title="已停用" items={inactiveItems} kind={kind} onEdit={setEditing} muted />}
        </div>
      )}
      <CatalogEditorSheet kind={kind} workspaceId={workspaceId} item={editing} onClose={() => setEditing(undefined)} />
    </>
  )
}

function CatalogGroup({ title, items, kind, onEdit, muted = false }: { title: string; items: CatalogItem[]; kind: CatalogKind; onEdit: (item: CatalogItem) => void; muted?: boolean }) {
  if (items.length === 0) return null
  return <section className={muted ? 'catalog-group is-muted' : 'catalog-group'}><div className="catalog-group-heading"><div><span>{muted ? '历史资料' : '当前名单'}</span><h2>{title}</h2></div><b>{items.length}</b></div><div className="catalog-list catalog-list-v3">{items.map((item) => {
    const student = kind === 'students' ? item as StudentOption : undefined
    const name = student ? student.displayName : (item as SubjectOption).name
    const studentMeta = student ? formatStudentMeta(student) : ''
    return <button type="button" key={item.id} onClick={() => onEdit(item)}><span className="catalog-monogram" aria-hidden="true">{name.slice(0, 1)}</span><span className="catalog-item-copy"><b>{name}</b><small>{studentMeta || (item.status === 'ACTIVE' ? '可用于新排课' : '保留历史记录')}</small></span><span className="catalog-edit-label"><span>编辑</span><ChevronRight size={16} aria-hidden="true" /></span></button>
  })}</div></section>
}

function CatalogEditorSheet({ kind, workspaceId, item, onClose }: { kind: CatalogKind; workspaceId: string; item: CatalogItem | null | undefined; onClose: () => void }) {
  const queryClient = useQueryClient()
  const student = kind === 'students' && item ? item as StudentOption : undefined
  const subject = kind === 'subjects' && item ? item as SubjectOption : undefined
  const [name, setName] = useState('')
  const [grade, setGrade] = useState('')
  const [note, setNote] = useState('')
  const [status, setStatus] = useState<CatalogStatus>('ACTIVE')
  const [formError, setFormError] = useState<string>()

  useEffect(() => {
    setName(student?.displayName ?? subject?.name ?? '')
    setGrade(student?.grade ?? '')
    setNote(student?.disambiguationNote ?? '')
    setStatus(item?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE')
    setFormError(undefined)
  }, [item, student?.disambiguationNote, student?.displayName, student?.grade, subject?.name])

  const mutation = useMutation({
    mutationFn: async () => {
      const normalizedName = name.trim()
      if (!normalizedName) throw new Error(kind === 'students' ? '请填写学生姓名' : '请填写科目名称')
      if (kind === 'students') {
        const request = { displayName: normalizedName, grade: grade.trim() || undefined, disambiguationNote: note.trim() || undefined }
        return student ? catalogApi.updateStudent(workspaceId, student.id, { ...request, status }) : catalogApi.createStudent(workspaceId, request)
      }
      return subject ? catalogApi.updateSubject(workspaceId, subject.id, { name: normalizedName, status }) : catalogApi.createSubject(workspaceId, { name: normalizedName })
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap(workspaceId) }); onClose() },
    onError: (error) => setFormError(getRequestError(error).message),
  })

  const isEditing = Boolean(item)
  const submit = (event: FormEvent) => { event.preventDefault(); setFormError(undefined); mutation.mutate() }
  return <BottomSheet open={item !== undefined} title={`${isEditing ? '编辑' : '新增'}${kind === 'students' ? '学生' : '科目'}`} description={isEditing ? '修改会同步到后续排课，历史课程继续保留原记录' : '保存后可立即用于排课'} onClose={mutation.isPending ? () => undefined : onClose} footer={<button className="primary-button" type="submit" form="catalog-editor-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '保存资料'}</button>}><form className="form-grid" id="catalog-editor-form" onSubmit={submit} noValidate><Field label={kind === 'students' ? '学生姓名' : '科目名称'} error={!name.trim() && formError ? formError : undefined}><TextInput value={name} maxLength={100} placeholder={kind === 'students' ? '例如：王同学' : '例如：英语 / 数学'} onChange={(event) => { setName(event.target.value); setFormError(undefined) }} autoFocus /></Field>{kind === 'students' && <Field label="年级（选填）" hint="设置年级后，班课与常用班组会自动按同年级约束，避免跨年级混班。"><ValueSelect value={grade} onValueChange={setGrade}><option value="">暂不设置年级</option>{GRADE_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}{grade && !GRADE_OPTIONS.includes(grade as (typeof GRADE_OPTIONS)[number]) && <option value={grade}>{grade}</option>}</ValueSelect></Field>}{kind === 'students' && <Field label="备注（可选）" hint="用于区分同名学生，例如班级或上课习惯。"><TextArea value={note} maxLength={255} placeholder="例如：周末班、实验班" onChange={(event) => setNote(event.target.value)} /></Field>}{isEditing && <fieldset className="choice-field"><legend>使用状态</legend><div className="catalog-status-options"><button className={status === 'ACTIVE' ? 'active' : ''} type="button" onClick={() => setStatus('ACTIVE')}><b>启用</b><span>可用于新排课</span></button><button className={status === 'INACTIVE' ? 'active danger' : ''} type="button" onClick={() => setStatus('INACTIVE')}><b>停用</b><span>仅保留历史记录</span></button></div></fieldset>}{formError && name.trim() && <p className="form-submit-error" role="alert">{formError}</p>}</form></BottomSheet>
}
