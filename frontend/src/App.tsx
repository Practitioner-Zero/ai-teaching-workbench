import { ValueSelect } from "./components/ThemedControls"
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Layers3, Library, LogOut, Mail, ShieldCheck, UsersRound } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { authApi, workspaceApi } from './api/client'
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
import { CommunityFeedbackCard } from './features/settings/CommunityFeedbackCard'
import { formatCurrencyFen, formatMinutes } from './lib/format'
import { detectPayMode, payModeLabel } from './lib/compensationMode'
import { useWorkspace } from './workspace/WorkspaceContext'
import { useAuth } from './auth/AuthContext'

function SettingsPage() {
  return <><SettingsContent /><CustomModelSettingsCard /><CommunityFeedbackCard /><AccountControls /></>
}

function AccountControls() {
  const { workspaceId, setWorkspaceId } = useWorkspace()
  const { me, refreshMe, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [bindingOpen, setBindingOpen] = useState(false)
  const [bindEmail, setBindEmail] = useState('')
  const [bindCode, setBindCode] = useState('')
  const [bindCooldown, setBindCooldown] = useState(0)
  const [bindBusy, setBindBusy] = useState(false)
  const [bindNotice, setBindNotice] = useState('')
  const pending = useRef(false)

  useEffect(() => {
    if (bindCooldown <= 0) return
    const timer = window.setInterval(() => setBindCooldown((c) => (c > 1 ? c - 1 : 0)), 1000)
    return () => window.clearInterval(timer)
  }, [bindCooldown])

  async function handleSendBindCode() {
    if (bindBusy || bindCooldown > 0) return
    const trimmed = bindEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('请填写有效的常用邮箱地址。')
      return
    }
    setBindBusy(true); setError(''); setBindNotice('')
    try {
      const res = await authApi.sendEmailCode(trimmed, 'BIND')
      setBindCooldown(res.cooldownSeconds)
      setBindNotice(res.devCode ? `验证码已生成（本地测试码：${res.devCode}）` : `验证码已发送至 ${res.maskedEmail}，10 分钟内有效。`)
    } catch (cause) {
      setError(getRequestError(cause).message)
    } finally {
      setBindBusy(false)
    }
  }

  async function handleConfirmBind() {
    if (bindBusy) return
    if (!/^\d{6}$/.test(bindCode.trim())) {
      setError('请输入 6 位数字验证码。')
      return
    }
    setBindBusy(true); setError('')
    try {
      await authApi.bindEmail(bindEmail.trim(), bindCode.trim())
      await refreshMe()
      setBindingOpen(false); setBindEmail(''); setBindCode(''); setBindNotice('邮箱绑定成功。')
    } catch (cause) {
      setError(getRequestError(cause).message)
    } finally {
      setBindBusy(false)
    }
  }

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
        <div>
          <span>ACCOUNT</span>
          <b>{me?.user.username}</b>
          {me?.user.emailVerified && me.user.email && (
            <small className="account-email-badge"><ShieldCheck size={12} aria-hidden="true" />已验证：{me.user.email}</small>
          )}
        </div>
        <button className="settings-logout" type="button" disabled={busy} onClick={() => void handleLogout()}><LogOut size={15} aria-hidden="true" />{busy ? '正在退出…' : '退出'}</button>
      </div>
      {!me?.user.emailVerified && (
        <div className="account-email-bind">
          {!bindingOpen ? (
            <button type="button" className="secondary-button compact" onClick={() => { setBindingOpen(true); setError(''); setBindNotice('') }}>
              <Mail size={14} aria-hidden="true" />绑定常用邮箱（防盗与安全验证）
            </button>
          ) : (
            <div className="account-email-bind-form">
              <input className="text-input" type="email" placeholder="输入 QQ / 163 等常用邮箱" value={bindEmail} onChange={(e) => setBindEmail(e.target.value)} />
              <div className="auth-code-row">
                <input className="text-input" inputMode="numeric" maxLength={6} placeholder="6 位验证码" value={bindCode} onChange={(e) => setBindCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                <button type="button" className="secondary-button compact auth-send-code" disabled={bindBusy || bindCooldown > 0} onClick={() => void handleSendBindCode()}>
                  {bindCooldown > 0 ? `${bindCooldown}s` : '获取验证码'}
                </button>
              </div>
              {bindNotice && <p className="field-hint">{bindNotice}</p>}
              <div className="account-email-bind-actions">
                <button type="button" className="secondary-button compact" disabled={bindBusy} onClick={() => setBindingOpen(false)}>取消</button>
                <button type="button" className="primary-button compact" disabled={bindBusy} onClick={() => void handleConfirmBind()}>{bindBusy ? '验证中…' : '确认绑定'}</button>
              </div>
            </div>
          )}
        </div>
      )}
      {workspaceId && <label className="workspace-select"><b>当前工作区</b><ValueSelect aria-label="当前工作区" value={workspaceId} onValueChange={setWorkspaceId} disabled={busy}>{me?.workspaces.map((workspace, index) => <option key={workspace.id} value={workspace.id}>{me.workspaces.length === 1 ? '个人工作区' : '工作区 ' + (index + 1)}</option>)}</ValueSelect></label>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="settings-attribution">
        <span>课序 KEXU · Open Source under Apache-2.0</span>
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
  const payMode = detectPayMode(rule)
  const activeStudentsCount = bootstrap.students.filter((item) => item.status === 'ACTIVE').length
  const activeSubjectsCount = bootstrap.subjects.filter((item) => item.status === 'ACTIVE').length

  return (
    <>
      <Header title="我的账本" subtitle={`薪资规则 V${rule.versionNumber} · ${payModeLabel(payMode)} · ${rule.effectiveFrom.slice(0, 7).replace('-', '.')} 起生效`} />
      <section className="settings-overview">
        <div className="settings-overview-heading"><span>COMPENSATION / {payModeLabel(payMode)}</span><i>V{rule.versionNumber}</i></div>
        <div className="settings-overview-stage">
          <div className="settings-base-pay">
            <strong>{payMode === 'HOURS_ONLY' ? '仅记课时' : rule.monthlyBaseSalaryFen > 0 ? formatCurrencyFen(rule.monthlyBaseSalaryFen) : '纯课时费'}</strong>
            <span>{payMode === 'HOURS_ONLY' ? '专注排课统计' : rule.monthlyBaseSalaryFen > 0 ? '月度底薪' : '无底薪模式'}</span>
          </div>
          <FolioStack3D />
        </div>
        <dl className="settings-overview-facts">
          <div><dt>{rule.monthlyObligationMinutes > 0 ? '义务课时' : '义务门槛'}</dt><dd>{rule.monthlyObligationMinutes > 0 ? formatMinutes(rule.monthlyObligationMinutes) : '无门槛'}</dd></div>
          <div><dt>一对一</dt><dd>{payMode === 'HOURS_ONLY' ? '不计金额' : <>{formatCurrencyFen(rule.oneToOneHourlyRateFen)}<small>/时</small></>}</dd></div>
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
  const location = useLocation()
  const { workspaceId } = useWorkspace()
  const [agentMounted, setAgentMounted] = useState(() => location.pathname === '/agent')

  useEffect(() => {
    if (location.pathname === '/agent') setAgentMounted(true)
  }, [location.pathname])

  return (
    <Shell persistentAgent={agentMounted && workspaceId ? <AgentPage key={workspaceId} /> : undefined}>
      <Routes>
        <Route path="/" element={<TodayPage />} />
        <Route path="/today" element={<TodayPage />} />
        <Route path="/statistics" element={<StatisticsPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/agent" element={null} />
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
