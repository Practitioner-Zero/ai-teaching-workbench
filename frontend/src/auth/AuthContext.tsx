import { createContext, useContext, useEffect, useState, type ReactNode, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { authApi, setUnauthorizedHandler } from '../api/client'
import { ApiRequestError } from '../api/client'
import { getRequestError } from '../api/errors'
import type { AuthCredentials, AuthMe } from '../api/types'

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
  async function logout() { await authApi.logout(); clearSession() }
  async function refreshMe() { const result = await query.refetch(); return result.data ?? undefined }
  if (query.isPending) return <div className="auth-loading">正在检查登录状态…</div>
  if (!me) return <LoginPage error={authError ?? (query.error instanceof ApiRequestError && query.error.status !== 401 ? query.error : undefined)} onLogin={(v) => complete(() => authApi.login(v))} onRegister={(v) => complete(() => authApi.register(v))} />
  return <AuthContext.Provider key={me.user.id} value={{ me, loading: false, login: (v) => complete(() => authApi.login(v)), register: (v) => complete(() => authApi.register(v)), refreshMe, logout }}>{children}</AuthContext.Provider>
}

function LoginPage({ onLogin, onRegister, error }: { onLogin: (v: AuthCredentials) => Promise<void>; onRegister: (v: AuthCredentials) => Promise<void>; error?: unknown }) {
  const [mode, setMode] = useState<'login' | 'register'>('login'); const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [passwordVisible, setPasswordVisible] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage('')
    const normalizedUsername = username.trim()
    if (normalizedUsername.length < 3) { setMessage('用户名至少需要 3 个字符。'); return }
    if (password.length < 8) { setMessage('密码至少需要 8 个字符。'); return }
    setBusy(true)
    try { await (mode === 'login' ? onLogin({ username: normalizedUsername, password }) : onRegister({ username: normalizedUsername, password })) }
    catch (requestError) { setMessage(authErrorMessage(requestError)) }
    finally { setBusy(false) }
  }
  const isLogin = mode === 'login'
  return (
    <main className="auth-page">
      <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
      <div className="auth-orbit auth-orbit-two" aria-hidden="true" />
      <section className="auth-card">
        <header className="auth-brand">
          <span className="auth-mark" aria-hidden="true"><i /><i /><i /></span>
          <div><span className="entry-kicker">TEACHER LEDGER</span><span className="auth-brand-name">教时账本</span></div>
        </header>
        <div className="auth-intro">
          <span className="auth-status"><i /> 个人教学工作台</span>
          <h1>{isLogin ? '今天的课，清楚记下。' : '从这份清楚开始。'}</h1>
          <p>{isLogin ? '排课、课时与每月课酬，集中在一个只属于你的工作台。' : '创建账号后，建立自己的课程、学生和课酬记录。'}</p>
        </div>
        <form onSubmit={submit} noValidate>
          <label className="auth-field"><span>账号名称</span><input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" placeholder="输入用户名" minLength={3} maxLength={100} required /></label>
          <label className="auth-field"><span>登录密码</span><span className="auth-password-wrap"><input type={passwordVisible ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete={isLogin ? 'current-password' : 'new-password'} placeholder="输入密码" minLength={8} maxLength={100} required /><button type="button" className="password-toggle" aria-label={passwordVisible ? '隐藏密码' : '显示密码'} onClick={() => setPasswordVisible(!passwordVisible)}>{passwordVisible ? '隐藏' : '显示'}</button></span>{!isLogin && <small>至少 8 个字符</small>}</label>
          {(message || error !== undefined) && <div className="inline-error" role="alert">{message || authErrorMessage(error)}</div>}
          <button className="primary-button auth-submit" disabled={busy}>{busy ? '正在进入…' : isLogin ? '进入工作台' : '创建并进入工作台'}<span aria-hidden="true">→</span></button>
        </form>
        <footer className="auth-footer"><span>{isLogin ? '还没有账号？' : '已经有账号？'}</span><button className="text-button" type="button" onClick={() => { setMode(isLogin ? 'register' : 'login'); setMessage(''); setPasswordVisible(false) }}>{isLogin ? '创建账号' : '返回登录'}</button></footer>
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
