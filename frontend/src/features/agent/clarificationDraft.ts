import type { AgentClarification } from '../../api/types'
import { selectedValues } from '../../../../shared/clarification'

export interface ClarificationDraft {
  fingerprint: string
  values: Record<string, string>
  otherFields: Record<string, boolean>
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Changing the question shape invalidates stale drafts; labels alone are not identity. */
export function draftFingerprint(question: AgentClarification): string {
  return JSON.stringify([question.questionId, question.fields.map((field) => [field.id, field.type,
    field.options?.map((option) => option.value) ?? []])])
}

export function readClarificationDraft(storage: StorageLike, key: string, question: AgentClarification): ClarificationDraft | undefined {
  let parsed: unknown
  try { parsed = JSON.parse(storage.getItem(key) ?? 'null') } catch { return undefined }
  const candidate = parsed as Partial<ClarificationDraft> | null
  if (!candidate || candidate.fingerprint !== draftFingerprint(question) || typeof candidate.values !== 'object') return undefined
  const ids = new Set(question.fields.map((field) => field.id))
  const values: Record<string, string> = {}
  for (const [id, value] of Object.entries(candidate.values)) {
    if (ids.has(id) && typeof value === 'string' && value.length <= 500) values[id] = value
  }
  const otherFields: Record<string, boolean> = {}
  for (const field of question.fields) {
    const value = values[field.id] ?? ''
    const hasOther = field.type === 'multiselect'
      ? selectedValues(value)?.some((item) => item.startsWith('other:')) === true
      : value.startsWith('other:')
    if (hasOther) otherFields[field.id] = true
  }
  return { fingerprint: candidate.fingerprint, values, otherFields }
}

export function writeClarificationDraft(storage: StorageLike, key: string, question: AgentClarification,
  values: Record<string, string>, otherFields: Record<string, boolean>) {
  try { storage.setItem(key, JSON.stringify({ fingerprint: draftFingerprint(question), values, otherFields })) }
  catch { /* The page keeps the input when storage is unavailable. */ }
}

export function clearClarificationDraft(storage: StorageLike, key: string) {
  try { storage.removeItem(key) } catch { /* Nothing to clear. */ }
}
