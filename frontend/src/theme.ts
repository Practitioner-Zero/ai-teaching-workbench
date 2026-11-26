import { useSyncExternalStore } from 'react'

export type Theme = 'a' | 'b' | 'c'

export const THEME_STORAGE_KEY = 'teacher-workbench.theme'

export const THEMES: ReadonlyArray<{ value: Theme; label: string; description: string }> = [
  { value: 'a', label: '蓝灰', description: '雾霭蓝灰 · 柔光乳白玻璃' },
  { value: 'b', label: '海松', description: '雾霭海松 · 青瓷透景玻璃' },
  { value: 'c', label: '暖檀', description: '雾霭暖檀 · 香槟柔雾玻璃' },
]

const listeners = new Set<() => void>()

export function normalizeTheme(value: string | null | undefined): Theme {
  return value === 'b' || value === 'c' ? value : 'a'
}

export function readTheme(): Theme {
  if (typeof window === 'undefined') return 'a'
  try {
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
