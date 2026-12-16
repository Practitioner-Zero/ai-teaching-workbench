import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, TextField } from '@radix-ui/themes'
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react'
import { authApi, setUnauthorizedHandler, workspaceApi } from '../api/client'
import { ApiRequestError } from '../api/client'
import { getRequestError } from '../api/errors'
import type { AuthCredentials, AuthMe, BootstrapRequest } from '../api/types'
import { AmbientBackdrop, AuthShowcaseArt } from '../components/GlassArtwork'
import { BrandMark, ThemePopoverButton } from '../components/Shell'
import { newIdempotencyKey } from '../lib/format'
import { useTheme } from '../theme'

type AuthContextValue = { me?: AuthMe; loading: boolean; login: (input: AuthCredentials) => Promise<void>; register: (input: AuthCredentials) => Promise<void>; refreshMe: () => Promise<AuthMe | undefined>; logout: () => Promise<void> }
const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [authError, setAuthError] = useState<unknown>()
  const query = useQuery<AuthMe | null>({ queryKey: ['auth', 'me'], queryFn: ({ signal }) => authApi.me(signal), retry: false })
  const me = query.data
  function clearSession() {
    // Ignore late unauthorized replies from requests belonging to the previous session.
    setUnauthorizedHandler(clearSession)
    void client.cancelQueries()
    client.setQueryData<AuthMe | null>(['auth', 'me'], null)
    client.removeQueries({ predicate: (entry) => entry.queryKey[0] !== 'auth' })
    client.getMutationCache().clear()
  }
  useEffect(() => {
    setUnauthorizedHandler(clearSession)
    return () => setUnauthorizedHandler()
  }, [client])
  async function complete(fn: () => Promise<AuthMe>) {
    setAuthError(undefined)
    await client.cancelQueries()
    setUnauthorizedHandler(clearSession)
    const next = await fn()
    client.removeQueries({ predicate: (entry) => entry.queryKey[0] !== 'auth' })
    client.setQueryData(['auth', 'me'], next)
  }
  const [theme] = useTheme()
  async function logout() { await authApi.logout(); clearSession() }
  async function refreshMe() { const result = await query.refetch(); return result.data ?? undefined }
  if (query.isPending) return <div className={`auth-loading theme-${theme}`}>正在检查登录状态…</div>
  if (!me) return <LoginPage theme={theme} error={authError ?? (query.error instanceof ApiRequestError && query.error.status !== 401 ? query.error : undefined)} onLogin={(v) => complete(() => authApi.login(v))} onRegister={(v) => complete(() => authApi.register(v))} />
  return <AuthContext.Provider key={me.user.id} value={{ me, loading: false, login: (v) => complete(() => authApi.login(v)), register: (v) => complete(() => authApi.register(v)), refreshMe, logout }}>{children}</AuthContext.Provider>
}

function LoginPage({ theme, onLogin, onRegister, error }: { theme: import('../theme').Theme; onLogin: (v: AuthCredentials) => Promise<void>; onRegister: (v: AuthCredentials) => Promise<void>; error?: unknown }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [sendingCode, setSendingCode] = useState(false)
  const [codeNotice, setCodeNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string; email?: string; emailCode?: string }>({})
  const [passwordVisible, setPasswordVisible] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const configQuery = useQuery({ queryKey: ['auth', 'config'], queryFn: ({ signal }) => authApi.config(signal), retry: false, staleTime: 60_000 })
  const emailRequired = configQuery.data?.emailVerificationRequired === true

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => setCooldown((c) => (c > 1 ? c - 1 : 0)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  async function handleSendCode() {
    if (sendingCode || cooldown > 0) return
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFieldErrors((current) => ({ ...current, email: '请填写有效的 QQ / 163 等常用邮箱。' }))
      return
    }
    setSendingCode(true)
    setMessage('')
    setCodeNotice('')
    setFieldErrors((current) => ({ ...current, email: undefined, emailCode: undefined }))
    try {
      const res = await authApi.sendEmailCode(trimmedEmail, 'REGISTER')
      setCooldown(res.cooldownSeconds)
      setCodeNotice(res.devCode
        ? `验证码已生成（本地测试码：${res.devCode}）`
        : `6 位验证码已发送至 ${res.maskedEmail}，10 分钟内有效。`)
    } catch (requestError) {
      setMessage(authErrorMessage(requestError))
    } finally {
      setSendingCode(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage(''); setFieldErrors({})
    const normalizedUsername = username.trim()
    const normalizedEmail = email.trim()
    const normalizedCode = emailCode.trim()
    const needEmailCheck = mode === 'register' && (emailRequired || normalizedEmail.length > 0)
    const nextErrors: { username?: string; password?: string; email?: string; emailCode?: string } = {
      ...(normalizedUsername.length < 3 ? { username: '用户名至少需要 3 个字符。' } : {}),
      ...(password.length < 8 ? { password: '密码至少需要 8 个字符。' } : {}),
      ...(needEmailCheck && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ? { email: '请填写有效的常用邮箱地址。' } : {}),
      ...(needEmailCheck && !/^\d{6}$/.test(normalizedCode) ? { emailCode: '请输入 6 位数字邮箱验证码。' } : {}),
    }
    if (nextErrors.username || nextErrors.password || nextErrors.email || nextErrors.emailCode) {
      setFieldErrors(nextErrors)
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus())
      return
    }
    setBusy(true)
    try {
      await (mode === 'login'
        ? onLogin({ username: normalizedUsername, password })
        : onRegister({
            username: normalizedUsername,
            password,
            ...(normalizedEmail ? { email: normalizedEmail, emailCode: normalizedCode } : {}),
          }))
    }
    catch (requestError) { setMessage(authErrorMessage(requestError)) }
    finally { setBusy(false) }
  }
  async function handleDemoEntry() {
    if (busy) return
    setMessage('')
    setFieldErrors({})
    setBusy(true)
    const demoCreds: AuthCredentials = { username: 'demo_teacher', password: 'KejianDemo2026!' }
    try {
      try {
        await onLogin(demoCreds)
      } catch (loginErr) {
        if (loginErr instanceof ApiRequestError && (loginErr.status === 401 || loginErr.status === 404)) {
          await onRegister(demoCreds)
        } else {
          throw loginErr
        }
      }
      const meNow = await authApi.me()
      if (meNow && meNow.workspaces.length === 0) {
        const now = new Date()
        const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
        const demoBootstrap: BootstrapRequest = {
          teacherExternalId: newIdempotencyKey(),
          timezone: 'Asia/Shanghai',
          weekStartsOn: 1,
          students: [
            { displayName: '张小明', disambiguationNote: '高二数学' },
            { displayName: '李思思', disambiguationNote: '初三英语' },
            { displayName: '陈浩然', disambiguationNote: '高一物理' },
          ],
          subjects: [{ name: '高中数学' }, { name: '初中物理' }],
          compensationRule: {
            effectiveFrom: monthStart,
            monthlyBaseSalaryFen: 400000,
            monthlyObligationMinutes: 2400,
            bottomSalaryStrategy: 'FULL',
            shortfallDeductionPerHourFen: 0,
            durationBasis: 'ACTUAL',
            thresholdStrategy: 'SPLIT_BY_MINUTE',
            headcountBasis: 'ACTUAL_ATTENDANCE',
            oneToOneHourlyRateFen: 18000,
            groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 24000 }],
            outcomePolicies: (['CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP'] as const).map((outcomeCode) => ({
              outcomeCode,
              countsTowardObligation: false,
              eligibleForPerformance: false,
            })),
          },
        }
        await workspaceApi.bootstrap(demoBootstrap, newIdempotencyKey())
        await onLogin(demoCreds)
      }
    } catch (requestError) {
      setMessage(authErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }
  const isLogin = mode === 'login'
  return (
    <main className={`auth-page theme-${theme}`}>
      <AmbientBackdrop section="entry" />
      <div className="auth-top-bar">
        <ThemePopoverButton />
      </div>
      <section className="auth-card">
        <header className="auth-brand">
          <BrandMark />
          <span className="auth-brand-name">课间</span>
        </header>
        <AuthShowcaseArt />
        <div className="auth-intro">
          <h1>{isLogin ? '欢迎回来' : '开启课间'}</h1>
          <p>{isLogin ? '排课、记课时、算课酬，顺手理清每一天。' : '三步建好专属课表与课酬账本，课后不再手算。'}</p>
        </div>
        <form ref={form} onSubmit={submit} noValidate>
          <label className={fieldErrors.username ? 'auth-field has-error' : 'auth-field'}>
            <span className="auth-field-label">账号名称</span>
            <TextField.Root
              className="auth-text-field"
              value={username}
              onChange={event => { setUsername(event.target.value); setFieldErrors(current => ({ ...current, username: undefined })) }}
              autoComplete="username"
              placeholder="怎么称呼你，比如：林老师"
              minLength={3}
              maxLength={100}
              required
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? 'auth-username-error' : undefined}
            />
            {fieldErrors.username && <small className="auth-field-error" id="auth-username-error" role="alert">{fieldErrors.username}</small>}
          </label>
          <label className={fieldErrors.password ? 'auth-field has-error' : 'auth-field'}>
            <span className="auth-field-label">登录密码</span>
            <span className="auth-password-wrap">
              <TextField.Root
                className="auth-text-field"
                type={passwordVisible ? 'text' : 'password'}
                value={password}
                onChange={event => { setPassword(event.target.value); setFieldErrors(current => ({ ...current, password: undefined })) }}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                placeholder="输入登录密码"
                minLength={8}
                maxLength={100}
                required
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
              />
              <button type="button" className="password-toggle" aria-label={passwordVisible ? '隐藏密码' : '显示密码'} onClick={() => setPasswordVisible(!passwordVisible)}>{passwordVisible ? '隐藏' : '显示'}</button>
            </span>
            {fieldErrors.password
              ? <small className="auth-field-error" id="auth-password-error" role="alert">{fieldErrors.password}</small>
              : <small className="auth-field-hint">{isLogin ? '至少 8 位字符' : '设一个 8 位以上的顺手密码'}</small>}
          </label>
          {!isLogin && (
            <>
              <label className={fieldErrors.email ? 'auth-field has-error' : 'auth-field'}>
                <span className="auth-field-label">常用邮箱{emailRequired ? '（必填）' : '（推荐绑定）'}</span>
                <TextField.Root
                  className="auth-text-field"
                  type="email"
                  value={email}
                  onChange={event => { setEmail(event.target.value); setFieldErrors(current => ({ ...current, email: undefined })) }}
                  autoComplete="email"
                  placeholder="支持 QQ / 163 等常用邮箱（不支持临时邮箱）"
                  maxLength={255}
                  aria-invalid={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email && <small className="auth-field-error" role="alert">{fieldErrors.email}</small>}
              </label>
              {(emailRequired || email.trim().length > 0) && (
                <label className={fieldErrors.emailCode ? 'auth-field has-error' : 'auth-field'}>
                  <span className="auth-field-label">邮箱验证码</span>
                  <span className="auth-code-row">
                    <TextField.Root
                      className="auth-text-field"
                      inputMode="numeric"
                      value={emailCode}
                      onChange={event => { setEmailCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setFieldErrors(current => ({ ...current, emailCode: undefined })) }}
                      placeholder="6 位数字验证码"
                      maxLength={6}
                      aria-invalid={Boolean(fieldErrors.emailCode)}
                    />
                    <button
                      type="button"
                      className="secondary-button compact auth-send-code"
                      disabled={sendingCode || cooldown > 0 || busy}
                      onClick={() => void handleSendCode()}
                    >
                      {sendingCode ? '发送中…' : cooldown > 0 ? `${cooldown}s 后重发` : '获取验证码'}
                    </button>
                  </span>
                  {fieldErrors.emailCode
                    ? <small className="auth-field-error" role="alert">{fieldErrors.emailCode}</small>
                    : codeNotice ? <small className="auth-field-hint">{codeNotice}</small> : null}
                </label>
              )}
            </>
          )}
          {(message || error !== undefined) && <div className="inline-error" role="alert">{message || authErrorMessage(error)}</div>}
          <Button type="submit" className="primary-button auth-submit" disabled={busy}>{busy ? '正在打开…' : isLogin ? '进入课间' : '建好账号，马上开始'}<span aria-hidden="true"><ArrowRight size={16} strokeWidth={2.3} /></span></Button>
        </form>
        <button type="button" className="secondary-button auth-demo-entry" disabled={busy} onClick={() => void handleDemoEntry()}>
          <Sparkles size={15} aria-hidden="true" />
          <span>一键免注册体验（演示工作台）</span>
        </button>
        <p className="auth-privacy"><ShieldCheck size={14} aria-hidden="true" />排课与收入明细仅自己可见，安心记录</p>
        <footer className="auth-footer"><span>{isLogin ? '还没有账号？' : '已经有账号？'}</span><button className="text-button" type="button" onClick={() => { setMode(isLogin ? 'register' : 'login'); setMessage(''); setCodeNotice(''); setFieldErrors({}); setPasswordVisible(false) }}>{isLogin ? '创建账号' : '返回登录'}</button></footer>
      </section>
    </main>
  )
}

function authErrorMessage(error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.code === 'VALIDATION_FAILED') return '用户名至少 3 个字符，密码至少 8 个字符。'
    return getRequestError(error).message
  }
  return getRequestError(error).message
}

export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用'); return context }
