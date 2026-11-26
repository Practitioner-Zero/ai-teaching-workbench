import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { knowledgeRuleApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { KnowledgeRule } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { Header } from '../../components/Shell'
import { useWorkspace } from '../../workspace/WorkspaceContext'

export function KnowledgeRulesPage() {
  const { workspaceId } = useWorkspace()
  const [editing, setEditing] = useState<KnowledgeRule | null | undefined>(undefined)
  const rulesQuery = useQuery({
    queryKey: workspaceId ? queryKeys.knowledgeRules(workspaceId) : ['knowledge-rules', 'empty'],
    queryFn: () => knowledgeRuleApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })

  if (!workspaceId) return <ErrorState message="请先创建或连接教师工作区。" />
  if (rulesQuery.isPending) return <LoadingState label="正在读取规则库…" />
  if (rulesQuery.isError) {
    const error = getRequestError(rulesQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => rulesQuery.refetch()} />
  }

  const rules = rulesQuery.data ?? []
  const activeRules = rules.filter((item) => item.status === 'ACTIVE')
  const inactiveRules = rules.filter((item) => item.status !== 'ACTIVE')
  return <>
    <Header title="规则库" subtitle="记录口头约定，供 AI 检索解释；不直接改变账务" backTo="/settings" />
    <section className="catalog-summary catalog-summary-v3">
      <div><span>启用规则</span><b>{activeRules.length}</b><small>条约定可供助手检索解释</small></div>
      <button className="catalog-add-button" type="button" onClick={() => setEditing(null)}><Plus size={17} aria-hidden="true" />记录规则</button>
    </section>
    {rules.length === 0
      ? <EmptyState title="还没有规则条目" description="可手动记录口头约定，也可让 AI 生成候选后确认保存。规则只用于解释，不会替代薪资计算。" action={<button className="primary-button" type="button" onClick={() => setEditing(null)}>记录第一条规则</button>} />
      : <div className="catalog-groups">
        <KnowledgeRuleGroup title="当前启用" rules={activeRules} onEdit={setEditing} />
        <KnowledgeRuleGroup title="已停用" rules={inactiveRules} onEdit={setEditing} muted />
      </div>}
    <KnowledgeRuleEditor workspaceId={workspaceId} rule={editing} onClose={() => setEditing(undefined)} />
  </>
}

function KnowledgeRuleGroup({ title, rules, onEdit, muted = false }: { title: string; rules: KnowledgeRule[]; onEdit: (rule: KnowledgeRule) => void; muted?: boolean }) {
  if (rules.length === 0) return null
  return <section className={muted ? 'catalog-group is-muted' : 'catalog-group'}>
    <div className="catalog-group-heading"><div><span>{muted ? '历史约定' : '生效约定'}</span><h2>{title}</h2></div><b>{rules.length}</b></div>
    <div className="catalog-list catalog-list-v3 knowledge-capsule-list">{rules.map((rule) => <button type="button" key={rule.id} onClick={() => onEdit(rule)}>
      <span className="knowledge-rule-copy"><small>{rule.source === 'AGENT' ? 'AI 候选确认' : '手动记录'}</small><b>{rule.title}</b><span>{rule.content}</span></span>
      <span className="catalog-edit-label"><span>编辑</span><ChevronRight size={16} aria-hidden="true" /></span>
    </button>)}</div>
  </section>
}

function KnowledgeRuleEditor({ workspaceId, rule, onClose }: { workspaceId: string; rule: KnowledgeRule | null | undefined; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE')
  const [formError, setFormError] = useState<string>()
  useEffect(() => {
    setTitle(rule?.title ?? '')
    setContent(rule?.content ?? '')
    setStatus(rule?.status ?? 'ACTIVE')
    setFormError(undefined)
  }, [rule])

  const mutation = useMutation({
    mutationFn: async () => {
      const normalizedTitle = title.trim()
      const normalizedContent = content.trim()
      if (!normalizedTitle || !normalizedContent) throw new Error('请填写规则标题和具体内容')
      return rule
        ? knowledgeRuleApi.update(workspaceId, rule.id, { title: normalizedTitle, content: normalizedContent, status })
        : knowledgeRuleApi.create(workspaceId, { title: normalizedTitle, content: normalizedContent })
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.knowledgeRules(workspaceId) }); onClose() },
    onError: (error) => setFormError(getRequestError(error).message),
  })

  const isEditing = Boolean(rule)
  const submit = (event: FormEvent) => { event.preventDefault(); setFormError(undefined); mutation.mutate() }
  return <BottomSheet open={rule !== undefined} title={isEditing ? '编辑规则' : '记录规则'} description={isEditing ? '修改后将用于后续 AI 检索；不会重算历史课时或薪资' : '记录长期适用的口头约定，不要填写一次性课程事实'} onClose={mutation.isPending ? () => undefined : onClose} footer={<button className="primary-button" type="submit" form="knowledge-rule-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '保存规则'}</button>}>
    <form className="form-grid" id="knowledge-rule-form" onSubmit={submit} noValidate>
      <Field label="规则标题" error={!title.trim() && formError ? formError : undefined} hint="例如：学生请假与补课"><TextInput value={title} maxLength={120} placeholder="用一句话概括规则" onChange={(event) => { setTitle(event.target.value); setFormError(undefined) }} autoFocus /></Field>
      <Field label="具体约定" error={!content.trim() && formError ? formError : undefined} hint="记录事实与适用范围，AI 会按原文检索和引用。"><TextArea value={content} maxLength={2000} rows={6} placeholder="例如：学生提前 24 小时请假，可在当月安排一次补课；是否计入课时以薪资规则为准。" onChange={(event) => { setContent(event.target.value); setFormError(undefined) }} /></Field>
      {isEditing && <fieldset className="choice-field"><legend>使用状态</legend><div className="catalog-status-options"><button className={status === 'ACTIVE' ? 'active' : ''} type="button" onClick={() => setStatus('ACTIVE')}><b>启用</b><span>允许 AI 检索引用</span></button><button className={status === 'INACTIVE' ? 'active danger' : ''} type="button" onClick={() => setStatus('INACTIVE')}><b>停用</b><span>保留记录但不再引用</span></button></div></fieldset>}
      {formError && title.trim() && content.trim() && <p className="form-submit-error" role="alert">{formError}</p>}
    </form>
  </BottomSheet>
}
