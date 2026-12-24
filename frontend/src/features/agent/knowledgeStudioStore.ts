import { useSyncExternalStore } from 'react'
import { knowledgeRuleApi, knowledgeStudioApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { KnowledgeSearchTestResult } from '../../api/types'
import { chunkDocumentText, type DraftKnowledgeChunk } from '../studio/documentChunker'

export type KnowledgeModuleTab = 'library' | 'import' | 'search'
export type KnowledgeLibraryFilter = 'ALL' | 'ACTIVE' | 'INACTIVE' | 'AGENT'
export type KnowledgeVisionMode = 'ocr' | 'vlm'

export interface KnowledgeStudioState {
  tab: KnowledgeModuleTab
  filter: KnowledgeLibraryFilter
  keyword: string
  docName: string
  rawDocText: string
  maxChunkChars: number
  overlapChars: number
  draftChunks: DraftKnowledgeChunk[]
  visionMode: KnowledgeVisionMode
  parsingFile: boolean
  parsingFileName: string
  parsingStartedAt: number | null
  importing: boolean
  syncing: boolean
  searching: boolean
  searchQuery: string
  searchResult: KnowledgeSearchTestResult | null
  toast: { tone: 'ok' | 'err'; text: string } | null
}

function createInitialState(): KnowledgeStudioState {
  return {
    tab: 'library',
    filter: 'ALL',
    keyword: '',
    docName: '',
    rawDocText: '',
    maxChunkChars: 650,
    overlapChars: 80,
    draftChunks: [],
    // 默认走本地 RapidOCR（秒级完成），复杂图表可手动切多模态读图
    visionMode: 'ocr',
    parsingFile: false,
    parsingFileName: '',
    parsingStartedAt: null,
    importing: false,
    syncing: false,
    searching: false,
    searchQuery: '',
    searchResult: null,
    toast: null,
  }
}

const stateByWorkspace = new Map<string, KnowledgeStudioState>()
const listenersByWorkspace = new Map<string, Set<() => void>>()
const toastTimerByWorkspace = new Map<string, number>()

function getState(workspaceId: string): KnowledgeStudioState {
  let state = stateByWorkspace.get(workspaceId)
  if (!state) {
    state = createInitialState()
    stateByWorkspace.set(workspaceId, state)
  }
  return state
}

function emit(workspaceId: string) {
  const listeners = listenersByWorkspace.get(workspaceId)
  if (!listeners) return
  for (const listener of listeners) listener()
}

function updateState(workspaceId: string, updater: (prev: KnowledgeStudioState) => KnowledgeStudioState) {
  const prev = getState(workspaceId)
  const next = updater(prev)
  if (next === prev) return
  stateByWorkspace.set(workspaceId, next)
  emit(workspaceId)
}

export function showKnowledgeToast(workspaceId: string, tone: 'ok' | 'err', text: string) {
  const prevTimer = toastTimerByWorkspace.get(workspaceId)
  if (prevTimer) window.clearTimeout(prevTimer)
  updateState(workspaceId, (prev) => ({ ...prev, toast: { tone, text } }))
  const timer = window.setTimeout(() => {
    toastTimerByWorkspace.delete(workspaceId)
    updateState(workspaceId, (prev) => (prev.toast?.text === text ? { ...prev, toast: null } : prev))
  }, 4500)
  toastTimerByWorkspace.set(workspaceId, timer)
}

function recomputeChunks(state: KnowledgeStudioState): DraftKnowledgeChunk[] {
  if (!state.rawDocText.trim()) return []
  return chunkDocumentText(state.rawDocText, {
    documentName: state.docName || '导入文档',
    maxChunkChars: state.maxChunkChars,
    overlapChars: state.overlapChars,
  })
}

export function setKnowledgeTab(workspaceId: string, tab: KnowledgeModuleTab) {
  updateState(workspaceId, (prev) => ({ ...prev, tab }))
}

export function setKnowledgeFilter(workspaceId: string, filter: KnowledgeLibraryFilter) {
  updateState(workspaceId, (prev) => ({ ...prev, filter }))
}

export function setKnowledgeKeyword(workspaceId: string, keyword: string) {
  updateState(workspaceId, (prev) => ({ ...prev, keyword }))
}

export function setKnowledgeVisionMode(workspaceId: string, visionMode: KnowledgeVisionMode) {
  updateState(workspaceId, (prev) => ({ ...prev, visionMode }))
}

export function setKnowledgeDocField(
  workspaceId: string,
  patch: Partial<Pick<KnowledgeStudioState, 'docName' | 'rawDocText' | 'maxChunkChars' | 'overlapChars'>>,
) {
  updateState(workspaceId, (prev) => {
    const merged = { ...prev, ...patch }
    return { ...merged, draftChunks: recomputeChunks(merged) }
  })
}

export function updateKnowledgeDraftChunks(
  workspaceId: string,
  updater: (prev: DraftKnowledgeChunk[]) => DraftKnowledgeChunk[],
) {
  updateState(workspaceId, (prev) => ({ ...prev, draftChunks: updater(prev.draftChunks) }))
}

export function setKnowledgeSearchQuery(workspaceId: string, searchQuery: string) {
  updateState(workspaceId, (prev) => ({ ...prev, searchQuery }))
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export async function parseKnowledgeFileInBackground(workspaceId: string, file: File): Promise<void> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const plainTextExts = ['md', 'markdown', 'txt', 'csv', 'json']
  const richExts = ['pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg', 'webp', 'bmp']
  if (!plainTextExts.includes(ext) && !richExts.includes(ext)) {
    showKnowledgeToast(workspaceId, 'err', '支持 PDF / Word / Excel / 图片截图，以及 .md / .txt / .csv')
    return
  }
  if (file.size > 15 * 1024 * 1024) {
    showKnowledgeToast(workspaceId, 'err', '文件请控制在 15MB 以内')
    return
  }
  if (plainTextExts.includes(ext)) {
    const text = await file.text()
    setKnowledgeDocField(workspaceId, { docName: file.name, rawDocText: text })
    showKnowledgeToast(workspaceId, 'ok', `已读入《${file.name}》，自动拆好了段落`)
    return
  }

  const visionMode = getState(workspaceId).visionMode
  updateState(workspaceId, (prev) => ({
    ...prev,
    tab: 'import',
    parsingFile: true,
    parsingFileName: file.name,
    parsingStartedAt: Date.now(),
  }))

  try {
    const contentBase64 = await fileToBase64(file)
    const parsed = await knowledgeStudioApi.parseFile(workspaceId, file.name, contentBase64, visionMode)
    if (!parsed.markdown.trim()) {
      showKnowledgeToast(workspaceId, 'err', '没有从文件里识别出可读内容，请确认图片清晰或 PDF 未加密')
      return
    }
    setKnowledgeDocField(workspaceId, { docName: file.name, rawDocText: parsed.markdown })
    const engineHint = parsed.stats.visionEngine?.includes('qwen2.5vl')
      ? '多模态理解完成'
      : parsed.stats.visionEngine?.includes('rapidocr')
        ? 'OCR 识别完成'
        : '解析完成'
    const extras = [
      parsed.stats.tables > 0 ? `${parsed.stats.tables} 张表格` : '',
      parsed.stats.ocrImages > 0 ? `${parsed.stats.ocrImages} 张图表/图片` : '',
    ].filter(Boolean).join('、')
    showKnowledgeToast(workspaceId, 'ok', `《${file.name}》${engineHint}${extras ? `（含 ${extras}）` : ''}，可微调后入库`)
  } catch (err) {
    showKnowledgeToast(workspaceId, 'err', getRequestError(err).message)
  } finally {
    updateState(workspaceId, (prev) => ({
      ...prev,
      parsingFile: false,
      parsingFileName: '',
      parsingStartedAt: null,
    }))
  }
}

export async function syncKnowledgeInBackground(
  workspaceId: string,
  onDone?: () => Promise<void> | void,
): Promise<void> {
  if (getState(workspaceId).syncing) return
  updateState(workspaceId, (prev) => ({ ...prev, syncing: true }))
  try {
    const res = await knowledgeStudioApi.sync(workspaceId)
    await onDone?.()
    if (res.mode === 'LEXICAL_ONLY') {
      showKnowledgeToast(workspaceId, 'ok', `已刷新，${res.totalActiveCount} 条备忘随时可查`)
    } else {
      showKnowledgeToast(workspaceId, 'ok', `记忆已更新：新记住 ${res.syncedCount} 条，已有 ${res.alreadyIndexedCount} 条`)
    }
  } catch (err) {
    showKnowledgeToast(workspaceId, 'err', getRequestError(err).message)
  } finally {
    updateState(workspaceId, (prev) => ({ ...prev, syncing: false }))
  }
}

export async function batchImportKnowledgeInBackground(
  workspaceId: string,
  semanticEnabled: boolean,
  onDone?: () => Promise<void> | void,
): Promise<void> {
  const current = getState(workspaceId)
  if (current.importing) return
  const chosen = current.draftChunks.filter((c) => c.selected && c.title.trim() && c.content.trim())
  if (!chosen.length) {
    showKnowledgeToast(workspaceId, 'err', '请至少勾选一条有效切片')
    return
  }
  updateState(workspaceId, (prev) => ({ ...prev, importing: true }))
  try {
    const created = await knowledgeRuleApi.createBatch(
      workspaceId,
      chosen.map((c) => ({ title: c.title.trim(), content: c.content.trim() })),
    )
    let syncNote = ''
    if (semanticEnabled) {
      try {
        const synced = await knowledgeStudioApi.sync(workspaceId)
        syncNote = `，已同步向量 ${synced.syncedCount} 条`
      } catch {
        syncNote = '（可稍后点击同步向量）'
      }
    }
    updateState(workspaceId, (prev) => ({
      ...prev,
      docName: '',
      rawDocText: '',
      draftChunks: [],
      tab: 'library',
    }))
    await onDone?.()
    showKnowledgeToast(workspaceId, 'ok', `已导入 ${created.length} 条知识切片${syncNote}`)
  } catch (err) {
    showKnowledgeToast(workspaceId, 'err', getRequestError(err).message)
  } finally {
    updateState(workspaceId, (prev) => ({ ...prev, importing: false }))
  }
}

export async function searchKnowledgeInBackground(workspaceId: string, query: string): Promise<void> {
  const trimmed = query.trim()
  if (!trimmed) {
    showKnowledgeToast(workspaceId, 'err', '请输入要测试的问题')
    return
  }
  updateState(workspaceId, (prev) => ({ ...prev, searching: true }))
  try {
    const res = await knowledgeStudioApi.search(workspaceId, trimmed)
    updateState(workspaceId, (prev) => ({ ...prev, searchResult: res }))
  } catch (err) {
    showKnowledgeToast(workspaceId, 'err', getRequestError(err).message)
  } finally {
    updateState(workspaceId, (prev) => ({ ...prev, searching: false }))
  }
}

export function useKnowledgeStudioState(workspaceId: string | undefined): KnowledgeStudioState {
  const key = workspaceId ?? '__empty__'
  return useSyncExternalStore(
    (onStoreChange) => {
      let set = listenersByWorkspace.get(key)
      if (!set) {
        set = new Set()
        listenersByWorkspace.set(key, set)
      }
      set.add(onStoreChange)
      return () => {
        set?.delete(onStoreChange)
      }
    },
    () => getState(key),
    () => getState(key),
  )
}
