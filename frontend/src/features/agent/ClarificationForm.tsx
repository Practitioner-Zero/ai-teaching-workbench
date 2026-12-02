import { useEffect, useMemo, useState } from 'react'
import type { AgentClarification } from '../../api/types'
import { clarificationErrors, inferGroupLessonType, selectedValues, weekdaysInDateRange } from '../../../../shared/clarification'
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
  const approvalFields = question.fields.filter(field => field.studentResolution?.type === 'WAIT_FOR_STUDENT')
  useEffect(() => {
    if (!storage) return
    if (accepted) clearClarificationDraft(storage, draftKey)
    else writeClarificationDraft(storage, draftKey, question, values, otherFields)
    // Deliberately keyed by the shape fingerprint so identical state rewrites stay quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted, draftKey, fingerprint, otherFields, storage, values])

  const fieldsByGroup = useMemo(() => {
    const map = new Map<string, AgentClarification['fields']>()
    for (const field of question.fields) {
      const key = field.group ?? '__default__'
      const list = map.get(key)
      if (list) list.push(field)
      else map.set(key, [field])
    }
    return map
  }, [question.fields])

  function update(id: string, value: string) {
    setValues((current) => {
      const next = { ...current, [id]: value }
      // If lessonType switches to ONE_TO_ONE, trim any multi-selected students in the same group to 1.
      const changedField = question.fields.find((f) => f.id === id)
      if (changedField?.source === 'lessonType' && value === 'ONE_TO_ONE') {
        const siblings = fieldsByGroup.get(changedField.group ?? '__default__') ?? []
        for (const sibling of siblings) {
          if (sibling.source === 'students' && sibling.type === 'multiselect' && next[sibling.id]) {
            const chosen = selectedValues(next[sibling.id])
            if (chosen && chosen.length > 1) {
              next[sibling.id] = JSON.stringify([chosen[0]])
            }
          }
        }
      }
      return next
    })
    setErrors((current) => { const next = { ...current }; delete next[id]; return next })
  }

  return <form className="agent-clarification" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (disabled) return
    const reply = { ...Object.fromEntries(approvalFields.map(field => [field.id, 'CONTINUE'])), ...values }
    const invalid = clarificationErrors(question, reply)
    setErrors(invalid)
    if (!Object.keys(invalid).length) onReply(reply)
  }}>
    <h3>{question.title}</h3><p>{accepted ? '这次补充已经收到，接着处理原来的安排。' : '点一点、补一补，接着帮你办，不用从头再说。'}</p>
    <fieldset disabled={disabled}>
      {question.fields.map((field, index) => {
        if (question.fields.length === 1 && field.studentResolution?.type === 'WAIT_FOR_STUDENT') return null
        const groupKey = field.group ?? '__default__'
        const groupFields = fieldsByGroup.get(groupKey) ?? []
        const groupLessonType = inferGroupLessonType(question.title, groupFields, values)
        const groupStudentField = groupFields.find((f) => f.source === 'students')
        const groupStudentCount = groupStudentField?.options?.length ?? 2
        const isOneToOneStudent = field.source === 'students' && field.type === 'multiselect' && groupLessonType === 'ONE_TO_ONE'
        const isGroupStudent = field.source === 'students' && groupLessonType === 'GROUP'

        const startField = groupFields.find((f) => f.type === 'date' && /开始|起|from|start/i.test(`${f.id} ${f.label}`))
        const endField = groupFields.find((f) => f.type === 'date' && /结束|止|until|end/i.test(`${f.id} ${f.label}`))
        const validWeekdays = field.source === 'weekdays' && startField && endField
          ? weekdaysInDateRange((values[startField.id] ?? '').trim(), (values[endField.id] ?? '').trim())
          : undefined

        const value = values[field.id] ?? (field.studentResolution?.type === 'WAIT_FOR_STUDENT' ? 'CONTINUE' : '')
        const choices = field.type === 'multiselect' ? selectedValues(value) ?? [] : []
        const hasOther = otherFields[field.id] ?? false
        const error = errors[field.id] ?? (rejected?.includes(field.id) ? '这项还需要核对一下，调整后再试试。' : undefined)
        const otherValue = field.type === 'multiselect' ? choices.find((item) => item.startsWith('other:'))?.slice(6) ?? '' : value.startsWith('other:') ? value.slice(6) : ''
        const setOther = (text: string) => update(field.id, field.type === 'multiselect'
          ? JSON.stringify([...choices.filter((item) => !item.startsWith('other:')), 'other:' + text]) : 'other:' + text)

        const constraintHint = isOneToOneStudent
          ? '一对一限选 1 人'
          : isGroupStudent
            ? '班课至少选 2 人'
            : field.source === 'lessonType' && groupStudentCount < 2
              ? '当前不足 2 名学生，仅可排一对一'
              : undefined

        return <div key={field.id}>
          {field.group && question.fields[index - 1]?.group !== field.group && <h4 className="agent-clarification-group">{field.group}</h4>}
          <div className="form-field" role="group" aria-label={field.label} aria-invalid={!!error}>
          <span className="field-label">
            {field.label}{field.required ? '（必填）' : ''}
            {constraintHint && <small className="field-constraint-hint"> · {constraintHint}</small>}
          </span>
          {field.type === 'multiselect' ? <div className="agent-choice-list">
            {field.options?.map((option) => {
              const weekdayBlocked = Boolean(validWeekdays && !validWeekdays.has(Number(option.value)))
              const checked = choices.includes(option.value)
              return <label className={`agent-choice${weekdayBlocked ? ' is-disabled' : ''}`} key={option.value}>
                <input
                  type={isOneToOneStudent ? 'radio' : 'checkbox'}
                  name={isOneToOneStudent ? `radio_${field.id}` : undefined}
                  disabled={weekdayBlocked}
                  checked={checked}
                  onChange={(event) => {
                    if (isOneToOneStudent) {
                      update(field.id, JSON.stringify(event.target.checked ? [option.value] : []))
                    } else {
                      update(field.id, JSON.stringify(event.target.checked ? [...choices, option.value] : choices.filter((item) => item !== option.value)))
                    }
                  }}
                />{option.label}
              </label>
            })}
            {field.allowOther && <label className="agent-choice"><input type="checkbox" checked={hasOther} onChange={(event) => {
              setOtherFields((current) => ({ ...current, [field.id]: event.target.checked }))
              update(field.id, JSON.stringify([...choices.filter((item) => !item.startsWith('other:')), ...(event.target.checked ? ['other:'] : [])]))
            }} />其他答案</label>}
          </div> : field.type === 'select' ? <ValueSelect aria-label={field.label} value={hasOther ? '__other__' : value} onValueChange={(selected) => {
            setOtherFields((current) => ({ ...current, [field.id]: selected === '__other__' }))
            update(field.id, selected === '__other__' ? 'other:' : selected)
          }}><option value="">请选择</option>{field.options?.map((option) => {
            const disableGroup = field.source === 'lessonType' && option.value === 'GROUP' && groupStudentCount < 2
            return <option key={option.value} value={option.value} disabled={disableGroup}>{option.label}{disableGroup ? '（需≥2名学生）' : ''}</option>
          })}{field.allowOther && <option value="__other__">其他答案</option>}</ValueSelect>
            : field.type === 'date' || field.type === 'time' ? <DateTimeControl type={field.type} aria-label={field.label} value={value} onValueChange={(next) => update(field.id, next)} />
              : <input className="text-input" aria-label={field.label} aria-invalid={!!error} type={field.type} step={field.type === 'number' ? 'any' : undefined} inputMode={field.type === 'number' ? 'decimal' : undefined} maxLength={500} value={value} onChange={(event) => update(field.id, event.target.value)} />}
          {hasOther && <input className="text-input" aria-label={field.label + '：其他答案'} placeholder="说说你的其他安排" maxLength={400} value={otherValue} onChange={(event) => setOther(event.target.value)} />}
          {error && <span className="field-error" role="alert">{error}</span>}
          </div>
        </div>
      })}
      {approvalFields.length > 0 && <p>确认对应的新增学生卡片后，就能接着排课。</p>}
      <button className="primary-button" type="submit">{approvalFields.length === question.fields.length ? '继续排课' : '补充并继续'}</button>
      {question.fields.length === 1 && approvalFields.length === 1 && !accepted && <button className="text-button" type="button"
        onClick={() => onReply({ [approvalFields[0].id]: 'CANCEL' })}>取消这项排课</button>}
    </fieldset>
  </form>
}
