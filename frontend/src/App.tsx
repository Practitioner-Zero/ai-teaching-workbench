import { ValueSelect } from "./components/ThemedControls"
import { useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Layers3, Library, LogOut, ShieldCheck, UsersRound } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, Route, Routes } from 'react-router-dom'
import { workspaceApi } from './api/client'
import { getRequestError } from './api/errors'
import { queryKeys } from './api/queryKeys'
import { ErrorState, LoadingState } from './components/AsyncStates'
import { Header, Shell } from './components/Shell'
import { CalendarPage } from './features/calendar/CalendarPage'
import { CatalogPage } from './features/catalog/CatalogPage'
import { CompensationRulesPage } from './features/compensation/CompensationRulesPage'
import { TodayPage } from './features/dashboard/TodayPage'
import { AgentPage } from './features/agent/AgentPage'
import { KnowledgeRulesPage } from './features/agent/KnowledgeRulesPage'
import { LessonGroupsPage } from './features/catalog/LessonGroupsPage'
import { StatisticsPage } from './features/statistics/StatisticsPage'
import { formatCurrencyFen, formatMinutes } from './lib/format'
import { useWorkspace } from './workspace/WorkspaceContext'
import { useAuth } from './auth/AuthContext'

function SettingsPage() {
  return <><SettingsContent /><AccountControls /></>
}

function AccountControls() {
  const { workspaceId, setWorkspaceId } = useWorkspace()
  const { me, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  async function handleLogout() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try { await logout() }
    catch (cause) { setError(getRequestError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  return (
    <section className="settings-account" aria-label="账号与工作区">
      <div className="settings-account-heading">
        <div><span>当前账号</span><b>{me?.user.username}</b></div>
        <button className="settings-logout" type="button" disabled={busy} onClick={() => void handleLogout()}><LogOut size={16} aria-hidden="true" />{busy ? '正在退出…' : '退出'}</button>
      </div>
      {workspaceId && <label className="workspace-select"><b>当前工作区</b><ValueSelect aria-label="当前工作区" value={workspaceId} onValueChange={setWorkspaceId} disabled={busy}>{me?.workspaces.map((workspace, index) => <option key={workspace.id} value={workspace.id}>{me.workspaces.length === 1 ? '个人工作区' : '工作区 ' + (index + 1)}</option>)}</ValueSelect></label>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </section>
  )
}

function SettingsContent() {
  const { workspaceId } = useWorkspace()
  const bootstrapQuery = useQuery({
    queryKey: workspaceId ? queryKeys.bootstrap(workspaceId) : ['workspace', 'settings', 'empty'],
    queryFn: () => workspaceApi.getBootstrap(workspaceId!),
    enabled: Boolean(workspaceId),
  })

  if (!workspaceId) return <TodayPage />
  if (bootstrapQuery.isPending) return <LoadingState label="正在读取薪资规则…" />
  if (bootstrapQuery.isError) {
    const error = getRequestError(bootstrapQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => bootstrapQuery.refetch()} />
  }
  if (!bootstrapQuery.data) return <ErrorState message="薪资规则返回了空数据。" />

  const bootstrap = bootstrapQuery.data
  const rule = bootstrap.compensationRule
  return (
    <>
      <Header title="我的工作区" subtitle={`规则 V${rule.versionNumber} · ${rule.effectiveFrom.slice(0, 7).replace('-', '.')} 起生效`} backTo="/" />
      <section className="settings-overview">
        <div className="settings-overview-heading"><span>当前生效</span><b>本月薪资基线</b><i>V{rule.versionNumber}</i></div>
        <div className="settings-base-pay"><strong>{formatCurrencyFen(rule.monthlyBaseSalaryFen)}</strong><span>月度底薪</span></div>
        <dl className="settings-overview-facts">
          <div><dt>义务课时</dt><dd>{formatMinutes(rule.monthlyObligationMinutes)}</dd></div>
          <div><dt>一对一</dt><dd>{formatCurrencyFen(rule.oneToOneHourlyRateFen)}<small>/时</small></dd></div>
          <div><dt>时长口径</dt><dd>{rule.durationBasis === 'ACTUAL' ? '实际授课' : '计划排课'}</dd></div>
        </dl>
      </section>
      <section className="settings-group">
        <div className="settings-group-heading">
          <div><span>课酬</span><h2>计费规则</h2></div>
          <Link to="/settings/compensation">调整规则<ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
        <div className="settings-basis"><span>班课人数按</span><b>{headcountBasisLabel(rule.headcountBasis)}</b></div>
        <div className="settings-rate-strip" aria-label="班课费率">
          {rule.groupRateBands.map((band) => (
            <div key={`${band.minHeadcount}-${band.maxHeadcount}`}><span>{band.minHeadcount}–{band.maxHeadcount} 人</span><strong>{formatCurrencyFen(band.hourlyRateFen)}<small>/时</small></strong></div>
          ))}
        </div>
      </section>
      <section className="settings-group">
        <div className="settings-group-heading">
          <div><span>排课基础</span><h2>教学资料</h2></div>
        </div>
        <div className="settings-link-list">
          <Link to="/settings/students"><i><UsersRound size={18} aria-hidden="true" /></i><span><b>学生管理</b><small>{bootstrap.students.filter((item) => item.status === 'ACTIVE').length} 位在教学生</small></span><ArrowUpRight size={16} aria-hidden="true" /></Link>
          <Link to="/settings/subjects"><i><BookOpen size={18} aria-hidden="true" /></i><span><b>科目管理</b><small>{bootstrap.subjects.filter((item) => item.status === 'ACTIVE').length} 个启用科目</small></span><ArrowUpRight size={16} aria-hidden="true" /></Link>
          <Link to="/settings/lesson-groups"><i><Layers3 size={18} aria-hidden="true" /></i><span><b>常用班组</b><small>固定学生组合，排课时一键带入</small></span><ArrowUpRight size={16} aria-hidden="true" /></Link>
          <Link to="/settings/knowledge-rules"><i><Library size={18} aria-hidden="true" /></i><span><b>规则库</b><small>记录口头约定，供助手检索解释</small></span><ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
      </section>
      <p className="settings-footnote"><ShieldCheck size={15} aria-hidden="true" />薪资规则按自然月生成版本；历史课时继续使用确认时对应的规则。</p>
    </>
  )
}

function headcountBasisLabel(value: 'PLANNED' | 'ACTUAL_ATTENDANCE' | 'TEACHER_CONFIRMED') {
  if (value === 'PLANNED') return '计划排课人数'
  if (value === 'TEACHER_CONFIRMED') return '教师确认人数'
  return '实际到课人数'
}

export default function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<TodayPage />} />
        <Route path="/statistics" element={<StatisticsPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/agent" element={<AgentPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/students" element={<CatalogPage kind="students" />} />
        <Route path="/settings/subjects" element={<CatalogPage kind="subjects" />} />
        <Route path="/settings/lesson-groups" element={<LessonGroupsPage />} />
        <Route path="/settings/compensation" element={<CompensationRulesPage />} />
        <Route path="/settings/knowledge-rules" element={<KnowledgeRulesPage />} />
      </Routes>
    </Shell>
  )
}
