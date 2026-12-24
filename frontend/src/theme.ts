import { useSyncExternalStore } from 'react'

export type Theme = 'a' | 'b' | 'c' | 'd' | 'e'

export const THEME_STORAGE_KEY = 'teacher-workbench.theme'

export const THEMES: ReadonlyArray<{ value: Theme; label: string; description: string }> = [
  { value: 'a', label: '冰川雾蓝', description: '清冷雾蓝 · 冰晶透景' },
  { value: 'b', label: '冷杉青岚', description: '峡湾青雾 · 薄荷冰透' },
  { value: 'c', label: '月影星灰', description: '冷调星蓝 · 银雾折射' },
  { value: 'd', label: '晴野青禾', description: '阳光明朗 · 清新嫩绿透光' },
  { value: 'e', label: '晴昼校园', description: '青春校园 · 暖阳林荫' },
]

const listeners = new Set<() => void>()

export function normalizeTheme(value: string | null | undefined): Theme {
  return value === 'b' || value === 'c' || value === 'd' || value === 'e' ? value : 'a'
}

export function readTheme(): Theme {
  if (typeof window === 'undefined') return 'a'
  try {
    const queryTheme = new URLSearchParams(window.location.search).get('theme')
    if (queryTheme === 'a' || queryTheme === 'b' || queryTheme === 'c' || queryTheme === 'd' || queryTheme === 'e') {
      return queryTheme
    }
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'a'
  }
}

function applyDocumentTheme(theme: Theme) {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme
}

let currentTheme: Theme = readTheme()
applyDocumentTheme(currentTheme)

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return
    const next = readTheme()
    if (next === currentTheme) return
    currentTheme = next
    applyDocumentTheme(currentTheme)
    listeners.forEach((listener) => listener())
  })
}

export function setTheme(next: Theme) {
  const normalized = normalizeTheme(next)
  currentTheme = normalized
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, normalized)
  } catch {
    // Keep in-memory and DOM theme active when storage is unavailable.
  }
  applyDocumentTheme(normalized)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): Theme {
  const stored = readTheme()
  if (stored !== currentTheme) {
    currentTheme = stored
    applyDocumentTheme(currentTheme)
  }
  return currentTheme
}

export function useTheme(): [Theme, (next: Theme) => void] {
  const theme = useSyncExternalStore<Theme>(subscribe, getSnapshot, (): Theme => 'a')
  applyDocumentTheme(theme)
  return [theme, setTheme]
}
