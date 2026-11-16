import { useEffect, useMemo, useState } from 'react'
import type { AgentClarification } from '../../api/types'
import { clarificationErrors, selectedValues } from '../../../../shared/clarification'
import { DateTimeControl, ValueSelect } from '../../components/ThemedControls'
import { clearClarificationDraft, draftFingerprint, readClarificationDraft, writeClarificationDraft } from './clarificationDraft'

export function ClarificationForm({ question, disabled, rejected, draftKey, accepted, onReply }: {
  question: AgentClarification
  disabled: boolean
  rejected?: string[]
  draftKey: string
  accepted: boolean
  onReply: (values: Record<string, string>) => void
}) {
  const storage = typeof sessionStorage === 'undefined' ? undefined : sessionStorage
  // The question object identity changes on re-render; only its stable shape should re-read storage.
  const fingerprint = useMemo(() => draftFingerprint(question), [question])
  const [values, setValues] = useState<Record<string, string>>(() => storage ? readClarificationDraft(storage, draftKey, question)?.values ?? {} : {})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [otherFields, setOtherFields] = useState<Record<string, boolean>>(() => storage ? readClarificationDraft(storage, draftKey, question)?.otherFields ?? {} : {})
  useEffect(() => {
    if (!storage) return
    if (accepted) clearClarificationDraft(storage, draftKey)
    else writeClarificationDraft(storage, draftKey, question, values, otherFields)
    // Deliberately keyed by the shape fingerprint so identical state rewrites stay quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted, draftKey, fingerprint, otherFields, storage, values])
  function update(id: string, value: string) {
    setValues((current) => ({ ...current, [id]: value }))
    setErrors((current) => { const next = { ...current }; delete next[id]; return next })
  }
  return <form className="agent-clarification" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (disabled) return
    const invalid = clarificationErrors(question, values)
    setErrors(invalid)
    if (!Object.keys(invalid).length) onReply(values)
  }}>
    <h3>{question.title}</h3><p>{accepted ? '这次补充已经收到，接着处理原来的安排。' : '点一点、补一补，接着帮你办，不用从头再说。'}</p>
    <fieldset disabled={disabled}>
      {question.fields.map((field, index) => {
        const value = values[field.id] ?? ''
        const choices = field.type === 'multiselect' ? selectedValues(value) ?? [] : []
        const hasOther = otherFields[field.id] ?? false
        const error = errors[field.id] ?? (rejected?.includes(field.id) ? '这项还需要核对一下，调整后再试试。' : undefined)
        const otherValue = field.type === 'multiselect' ? choices.find((item) => item.startsWith('other:'))?.slice(6) ?? '' : value.startsWith('other:') ? value.slice(6) : ''
        const setOther = (text: string) => update(field.id, field.type === 'multiselect'
          ? JSON.stringify([...choices.filter((item) => !item.startsWith('other:')), 'other:' + text]) : 'other:' + text)
        return <div key={field.id}>
          {field.group && question.fields[index - 1]?.group !== field.group && <h4 className="agent-clarification-group">{field.group}</h4>}
          <div className="form-field" role="group" aria-label={field.label} aria-invalid={!!error}>
          <span className="field-label">{field.label}{field.required ? '（必填）' : ''}</span>
          {field.type === 'multiselect' ? <div className="agent-choice-list">
            {field.options?.map((option) => <label className="agent-choice" key={option.value}>
              <input type="checkbox" checked={choices.includes(option.value)} onChange={(event) => update(field.id, JSON.stringify(event.target.checked ? [...choices, option.value] : choices.filter((item) => item !== option.value)))} />{option.label}
            </label>)}
            {field.allowOther && <label className="agent-choice"><input type="checkbox" checked={hasOther} onChange={(event) => {
              setOtherFields((current) => ({ ...current, [field.id]: event.target.checked }))
              update(field.id, JSON.stringify([...choices.filter((item) => !item.startsWith('other:')), ...(event.target.checked ? ['other:'] : [])]))
            }} />其他答案</label>}
          </div> : field.type === 'select' ? <ValueSelect aria-label={field.label} value={hasOther ? '__other__' : value} onValueChange={(selected) => {
            setOtherFields((current) => ({ ...current, [field.id]: selected === '__other__' }))
            update(field.id, selected === '__other__' ? 'other:' : selected)
          }}><option value="">请选择</option>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}{field.allowOther && <option value="__other__">其他答案</option>}</ValueSelect>
            : field.type === 'date' || field.type === 'time' ? <DateTimeControl type={field.type} aria-label={field.label} value={value} onValueChange={(next) => update(field.id, next)} />
              : <input className="text-input" aria-label={field.label} aria-invalid={!!error} type={field.type} step={field.type === 'number' ? 'any' : undefined} inputMode={field.type === 'number' ? 'decimal' : undefined} maxLength={500} value={value} onChange={(event) => update(field.id, event.target.value)} />}
          {hasOther && <input className="text-input" aria-label={field.label + '：其他答案'} placeholder="说说你的其他安排" maxLength={400} value={otherValue} onChange={(event) => setOther(event.target.value)} />}
          {error && <span className="field-error" role="alert">{error}</span>}
          </div>
        </div>
      })}
      <button className="primary-button" type="submit">补充并继续</button>
    </fieldset>
  </form>
}
