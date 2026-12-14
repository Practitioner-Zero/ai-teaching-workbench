import { ValueSelect } from "./components/ThemedControls"
import { useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Layers3, Library, LogOut, ShieldCheck, UsersRound } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { workspaceApi } from './api/client'
import { getRequestError } from './api/errors'
import { queryKeys } from './api/queryKeys'
import { ErrorState, LoadingState } from './components/AsyncStates'
import { FolioStack3D } from './components/Glass3DModels'
import { Header, Shell } from './components/Shell'
import { CalendarPage } from './features/calendar/CalendarPage'
import { CatalogPage } from './features/catalog/CatalogPage'
import { CompensationRulesPage } from './features/compensation/CompensationRulesPage'
import { TodayPage } from './features/dashboard/TodayPage'
import { AgentPage } from './features/agent/AgentPage'
import { KnowledgeRulesPage } from './features/agent/KnowledgeRulesPage'
import { LessonGroupsPage } from './features/catalog/LessonGroupsPage'
import { StatisticsPage } from './features/statistics/StatisticsPage'
import { CustomModelSettingsCard } from './features/settings/CustomModelSettingsCard'
import { formatCurrencyFen, formatMinutes } from './lib/format'
import { useWorkspace } from './workspace/WorkspaceContext'
import { useAuth } from './auth/AuthContext'

function SettingsPage() {
  return <><SettingsContent /><CustomModelSettingsCard /><AccountControls /></>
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
        <div><span>ACCOUNT</span><b>{me?.user.username}</b></div>
        <button className="settings-logout" type="button" disabled={busy} onClick={() => void handleLogout()}><LogOut size={15} aria-hidden="true" />{busy ? '正在退出…' : '退出'}</button>
      </div>
      {workspaceId && <label className="workspace-select"><b>当前工作区</b><ValueSelect aria-label="当前工作区" value={workspaceId} onValueChange={setWorkspaceId} disabled={busy}>{me?.workspaces.map((workspace, index) => <option key={workspace.id} value={workspace.id}>{me.workspaces.length === 1 ? '个人工作区' : '工作区 ' + (index + 1)}</option>)}</ValueSelect></label>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="settings-attribution">
        <span>课间 KEJIAN · Open Source under Apache-2.0</span>
        <a href="https://github.com/Practitioner-Zero/ai-teaching-workbench" target="_blank" rel="noreferrer">
          By Practitioner-Zero <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      </div>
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
  const activeStudentsCount = bootstrap.students.filter((item) => item.status === 'ACTIVE').length
  const activeSubjectsCount = bootstrap.subjects.filter((item) => item.status === 'ACTIVE').length

  return (
    <>
      <Header title="我的账本" subtitle={`薪资规则 V${rule.versionNumber} · ${rule.effectiveFrom.slice(0, 7).replace('-', '.')} 起生效`} />
      <section className="settings-overview">
        <div className="settings-overview-heading"><span>COMPENSATION / BASELINE</span><i>V{rule.versionNumber}</i></div>
        <div className="settings-overview-stage">
          <div className="settings-base-pay"><strong>{formatCurrencyFen(rule.monthlyBaseSalaryFen)}</strong><span>月度底薪</span></div>
          <FolioStack3D />
        </div>
        <dl className="settings-overview-facts">
          <div><dt>义务课时</dt><dd>{formatMinutes(rule.monthlyObligationMinutes)}</dd></div>
          <div><dt>一对一</dt><dd>{formatCurrencyFen(rule.oneToOneHourlyRateFen)}<small>/时</small></dd></div>
          <div><dt>时长口径</dt><dd>{rule.durationBasis === 'ACTUAL' ? '实际授课' : '计划排课'}</dd></div>
        </dl>
      </section>

      <section className="settings-group settings-rate-card">
        <div className="settings-group-heading">
          <div><span>GROUP RATES</span><h2>课酬标准</h2></div>
          <Link className="glass-inline-link" to="/settings/compensation">改标准<ArrowUpRight size={14} aria-hidden="true" /></Link>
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
          <div><span>DIRECTORY</span><h2>我的教学资料</h2></div>
        </div>
        <div className="settings-bento-grid">
          <Link className="settings-bento-tile" to="/settings/students">
            <div className="settings-bento-top">
              <i><UsersRound size={18} aria-hidden="true" /></i>
              <strong>{String(activeStudentsCount).padStart(2, '0')}</strong>
            </div>
            <span><b>学生名单</b><small>正在教的小伙伴</small></span>
          </Link>
          <Link className="settings-bento-tile" to="/settings/subjects">
            <div className="settings-bento-top">
              <i><BookOpen size={18} aria-hidden="true" /></i>
              <strong>{String(activeSubjectsCount).padStart(2, '0')}</strong>
            </div>
            <span><b>教的科目</b><small>排课时直接点选</small></span>
          </Link>
          <Link className="settings-bento-tile is-compact" to="/settings/lesson-groups">
            <div className="settings-bento-top">
              <i><Layers3 size={18} aria-hidden="true" /></i>
              <ArrowUpRight size={16} aria-hidden="true" />
            </div>
            <span><b>常用班组</b><small>熟班同学一键拉齐</small></span>
          </Link>
          <Link className="settings-bento-tile is-compact" to="/settings/knowledge-rules">
            <div className="settings-bento-top">
              <i><Library size={18} aria-hidden="true" /></i>
              <ArrowUpRight size={16} aria-hidden="true" />
            </div>
            <span><b>教学知识库</b><small>备忘约定 · 文档导入 · 问问看</small></span>
          </Link>
        </div>
      </section>
      <p className="settings-footnote"><ShieldCheck size={15} aria-hidden="true" />调薪只影响新月份，以前记好的课酬都会原样留着。</p>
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
        <Route path="/studio" element={<Navigate to="/settings/knowledge-rules" replace />} />
      </Routes>
    </Shell>
  )
}
