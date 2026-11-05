import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'

const STORAGE_KEY = 'teacher-workbench.workspace-id'

interface WorkspaceContextValue {
  workspaceId?: string
  setWorkspaceId: (workspaceId: string) => void
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  const [workspaceId, setWorkspaceIdState] = useState<string | undefined>(() => window.localStorage.getItem(STORAGE_KEY)?.trim() || undefined)
  const allowed = me?.workspaces.map(item => item.id) ?? []
  const allowedRef = useRef(allowed)
  allowedRef.current = allowed
  const effectiveWorkspaceId = workspaceId && allowed.includes(workspaceId) ? workspaceId : allowed[0]
  const value = useMemo<WorkspaceContextValue>(() => ({
    workspaceId: effectiveWorkspaceId,
    setWorkspaceId: (nextWorkspaceId) => {
      const normalized = nextWorkspaceId.trim()
      if (!allowedRef.current.includes(normalized)) return
      window.localStorage.setItem(STORAGE_KEY, normalized); setWorkspaceIdState(normalized)
    },
  }), [effectiveWorkspaceId])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error('useWorkspace 必须在 WorkspaceProvider 内使用')
  return context
}
