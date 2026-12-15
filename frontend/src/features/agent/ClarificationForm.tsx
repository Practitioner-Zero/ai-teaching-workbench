import { useEffect, useMemo, useState } from 'react'
import type { AgentClarification } from '../../api/types'
import { clarificationErrors, extractGradePrefix, inferGroupLessonType, optionStudentGrade, selectedValues, weekdaysInDateRange } from '../../../../shared/clarification'
import { currentDateTimeInTimeZone, isPastDate, isPastDateTime } from '../../lib/pastDate'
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
  const [confirmingPast, setConfirmingPast] = useState(false)
  const [pendingReply, setPendingReply] = useState<Record<string, string>>()
  const [otherFields, setOtherFields] = useState<Record<string, boolean>>(() => storage ? readClarificationDraft(storage, draftKey, question)?.otherFields ?? {} : {})
  const approvalFields = question.fields.filter(field => field.studentResolution?.type === 'WAIT_FOR_STUDENT')
  useEffect(() => {
    if (!storage) return
    if (accepted) clearClarificationDraft(storage, draftKey)
    else writeClarificationDraft(storage, draftKey, question, values, otherFields)
    // Deliberately keyed by the shape fingerprint so identical state rewrites stay quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted, draftKey, fingerprint, otherFields, storage, values])

  const orderedFields = useMemo(() => {
    const rank = (field: AgentClarification['fields'][number]) => {
      if (field.source === 'lessonType') return 10
      if (field.source === 'subjects') return 20
      if (field.source === 'students') return 30
      if (field.type === 'date') return /结束|止|until|end/i.test(`${field.id} ${field.label}`) ? 42 : 40
      if (field.source === 'weekdays') return 50
      if (field.type === 'time') return 60
      if (/时长|duration/i.test(`${field.id} ${field.label}`)) return 70
      return 80
    }
    const groupOrder: string[] = []
    const byGroup = new Map<string, AgentClarification['fields']>()
    for (const f of question.fields) {
      const k = f.group ?? '__default__'
      if (!byGroup.has(k)) { groupOrder.push(k); byGroup.set(k, []) }
      byGroup.get(k)!.push(f)
    }
    return groupOrder.flatMap((k) =>
      byGroup.get(k)!
        .map((f, idx) => ({ f, idx }))
        .sort((a, b) => rank(a.f) - rank(b.f) || a.idx - b.idx)
        .map((item) => item.f),
    )
  }, [question.fields])

  const fieldsByGroup = useMemo(() => {
    const map = new Map<string, AgentClarification['fields']>()
    for (const field of orderedFields) {
      const key = field.group ?? '__default__'
      const list = map.get(key)
      if (list) list.push(field)
      else map.set(key, [field])
    }
    return map
  }, [orderedFields])

  function update(id: string, value: string) {
    setValues((current) => {
      const next = { ...current, [id]: value }
      // If lessonType switches to ONE_TO_ONE, trim any multi-selected students in the same group to 1.
      const changedField = question.fields.find((f) => f.id === id)
      if (changedField?.source === 'lessonType' && value === 'ONE_TO_ONE') {
        const siblings = fieldsByGroup.get(changedField.group ?? '__default__') ?? []
        for (const sibling of siblings) {
          if (sibling.source === 'students' && !sibling.studentResolution && next[sibling.id]) {
            const chosen = selectedValues(next[sibling.id])
            if (chosen && chosen.length > 1) {
              next[sibling.id] = JSON.stringify([chosen[0]])
            }
          }
        }
      } else if (changedField?.source === 'lessonType' && value === 'GROUP') {
        // When switching to GROUP, drop any pre-selected student whose grade has < 2 students to prevent a 1-person deadlock.
        const siblings = fieldsByGroup.get(changedField.group ?? '__default__') ?? []
        for (const sibling of siblings) {
          if (sibling.source === 'students' && !sibling.studentResolution && sibling.options?.length && next[sibling.id]) {
            const buckets = new Map<string, number>()
            for (const opt of sibling.options) {
              const g = optionStudentGrade(opt) ?? '__UNASSIGNED__'
              buckets.set(g, (buckets.get(g) ?? 0) + 1)
            }
            const chosen = selectedValues(next[sibling.id]) ?? [next[sibling.id]]
            const viable = chosen.filter((studentId) => {
              const opt = sibling.options?.find((o) => o.value === studentId)
              const g = optionStudentGrade(opt) ?? '__UNASSIGNED__'
              return (buckets.get(g) ?? 0) >= 2
            })
            if (viable.length !== chosen.length) {
              next[sibling.id] = viable.length ? JSON.stringify(viable) : ''
            }
          }
        }
      }
      return next
    })
    setErrors((current) => { const next = { ...current }; delete next[id]; return next })
    setConfirmingPast(false)
    setPendingReply(undefined)
  }

  const pastTimeEntries = useMemo(() => {
    const entries: Array<{ label: string; isEarlierDay: boolean }> = []
    for (const groupFields of fieldsByGroup.values()) {
      const dateFields = groupFields.filter((f) => f.type === 'date')
      const timeField = groupFields.find((f) => f.type === 'time')
      const timeVal = timeField ? (values[timeField.id] ?? '').trim() : ''
      for (const df of dateFields) {
        const dateVal = (values[df.id] ?? '').trim()
        if (!dateVal) continue
        if (isPastDate(dateVal)) {
          entries.push({ label: timeVal ? `${dateVal} ${timeVal}` : dateVal, isEarlierDay: true })
        } else if (timeVal && isPastDateTime(dateVal, timeVal)) {
          entries.push({ label: `${dateVal} ${timeVal}`, isEarlierDay: false })
        }
      }
    }
    return entries
  }, [fieldsByGroup, values])

  return <form className="agent-clarification" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (disabled) return
    const reply = { ...Object.fromEntries(approvalFields.map(field => [field.id, 'CONTINUE'])), ...values }
    const invalid = clarificationErrors(question, reply)
    setErrors(invalid)
    if (Object.keys(invalid).length) {
      const formEl = event.currentTarget
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
      return
    }
    if (pastTimeEntries.length > 0 && !confirmingPast) {
      setPendingReply(reply)
      setConfirmingPast(true)
      return
    }
    onReply(reply)
  }}>
    <h3>{question.title}</h3><p>{accepted ? '这次补充已经收到，接着处理原来的安排。' : '点一点、补一补，接着帮你办，不用从头再说。'}</p>
    <fieldset disabled={disabled}>
      {orderedFields.map((field, index) => {
        if (orderedFields.length === 1 && field.studentResolution?.type === 'WAIT_FOR_STUDENT') return null
        const groupKey = field.group ?? '__default__'
        const groupFields = fieldsByGroup.get(groupKey) ?? []
        const groupLessonType = inferGroupLessonType(question.title, groupFields, values)
        const groupStudentField = groupFields.find((f) => f.source === 'students')
        const groupSubjectField = groupFields.find((f) => f.source === 'subjects')
        const selectedSubjectOpt = groupSubjectField?.options?.find((o) => o.value === (values[groupSubjectField.id] ?? '').trim())
        const subjectGrade = extractGradePrefix(selectedSubjectOpt?.label)
        const canGroupByGrade = (() => {
          const opts = groupStudentField?.options
          if (!opts) return true
          if (opts.length < 2) return false
          const buckets = new Map<string, number>()
          for (const opt of opts) {
            const g = optionStudentGrade(opt) ?? '__UNASSIGNED__'
            const next = (buckets.get(g) ?? 0) + 1
            if (next >= 2) return true
            buckets.set(g, next)
          }
          return false
        })()
        const groupHasLessonTypeField = groupFields.some((f) => f.source === 'lessonType')
        const renderAsMultiselect = field.type === 'multiselect'
          || (field.source === 'students' && !field.studentResolution && (groupLessonType === 'GROUP' || groupHasLessonTypeField))
        const isOneToOneStudent = field.source === 'students' && renderAsMultiselect && groupLessonType === 'ONE_TO_ONE'
        const isGroupStudent = field.source === 'students' && groupLessonType === 'GROUP'

        const startField = groupFields.find((f) => f.type === 'date' && /开始|起|from|start/i.test(`${f.id} ${f.label}`))
        const endField = groupFields.find((f) => f.type === 'date' && /结束|止|until|end/i.test(`${f.id} ${f.label}`))
        const validWeekdays = field.source === 'weekdays' && startField && endField
          ? weekdaysInDateRange((values[startField.id] ?? '').trim(), (values[endField.id] ?? '').trim())
          : undefined

        const value = values[field.id] ?? (field.studentResolution?.type === 'WAIT_FOR_STUDENT' ? 'CONTINUE' : '')
        const choices = renderAsMultiselect
          ? (selectedValues(value) ?? (value && !value.startsWith('[') ? [value] : []))
          : []
        const hasOther = otherFields[field.id] ?? false
        const error = errors[field.id] ?? (rejected?.includes(field.id) ? '这项还需要核对一下，调整后再试试。' : undefined)
        const otherValue = renderAsMultiselect ? choices.find((item) => item.startsWith('other:'))?.slice(6) ?? '' : value.startsWith('other:') ? value.slice(6) : ''
        const setOther = (text: string) => update(field.id, renderAsMultiselect
          ? JSON.stringify([...choices.filter((item) => !item.startsWith('other:')), 'other:' + text]) : 'other:' + text)

        const lockedGroupGrade = (() => {
          if (field.source !== 'students') return undefined
          if (subjectGrade) return { kind: 'grade' as const, grade: subjectGrade, fromSubject: true }
          if (!isGroupStudent || !choices.length || !field.options?.length) return undefined
          const selectedOpts = choices.map((id) => field.options?.find((o) => o.value === id)).filter(Boolean)
          if (!selectedOpts.length) return undefined
          const g = selectedOpts.map((o) => optionStudentGrade(o)).find(Boolean)
          return g ? { kind: 'grade' as const, grade: g, fromSubject: false } : { kind: 'unassigned' as const, fromSubject: false }
        })()

        const constraintHint = isOneToOneStudent
          ? '一对一限选 1 人'
          : isGroupStudent
            ? (lockedGroupGrade?.kind === 'grade' ? `班课至少选 2 人 · 仅限${lockedGroupGrade.grade}` : '班课至少选 2 人 · 同年级')
            : field.source === 'lessonType' && !canGroupByGrade
              ? '当前暂无同年级≥2人，仅可排一对一'
              : undefined

        return <div key={field.id}>
          {field.group && orderedFields[index - 1]?.group !== field.group && <h4 className="agent-clarification-group">{field.group}</h4>}
          <div className="form-field" role="group" aria-label={field.label} aria-invalid={!!error}>
          <span className="field-label">
            {field.label}{field.required ? '（必填）' : ''}
            {constraintHint && <small className="field-constraint-hint"> · {constraintHint}</small>}
          </span>
          {renderAsMultiselect ? <div className="agent-choice-list">
            {field.options?.map((option) => {
              const weekdayBlocked = Boolean(validWeekdays && !validWeekdays.has(Number(option.value)))
              const checked = choices.includes(option.value)
              const optGrade = field.source === 'students' ? optionStudentGrade(option) : undefined
              const gradeBucketCount = field.source === 'students' && isGroupStudent
                ? (field.options ?? []).filter((o) => (optionStudentGrade(o) ?? '__UNASSIGNED__') === (optGrade ?? '__UNASSIGNED__')).length
                : 2
              const loneGradeBlocked = Boolean(!checked && field.source === 'students' && isGroupStudent && gradeBucketCount < 2)
              const gradeBlocked = Boolean(!checked && lockedGroupGrade && (
                lockedGroupGrade.kind === 'grade'
                  ? (lockedGroupGrade.fromSubject ? Boolean(optGrade && optGrade !== lockedGroupGrade.grade) : optGrade !== lockedGroupGrade.grade)
                  : Boolean(optGrade)
              ))
              const optionDisabled = weekdayBlocked || gradeBlocked || loneGradeBlocked
              const disabledTitle = loneGradeBlocked ? '该年级当前仅 1 名学生，无法组班课' : gradeBlocked ? '班课仅限同年级合班' : undefined
              return <label className={`agent-choice${optionDisabled ? ' is-disabled' : ''}`} key={option.value} title={disabledTitle}>
                <input
                  type={isOneToOneStudent ? 'radio' : 'checkbox'}
                  name={isOneToOneStudent ? `radio_${field.id}` : undefined}
                  disabled={optionDisabled}
                  checked={checked}
                  onChange={(event) => {
                    if (isOneToOneStudent) {
                      update(field.id, JSON.stringify(event.target.checked ? [option.value] : []))
                    } else {
                      update(field.id, JSON.stringify(event.target.checked ? [...choices, option.value] : choices.filter((item) => item !== option.value)))
                    }
                  }}
                />{option.label}{loneGradeBlocked ? '（仅1人）' : ''}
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
            const disableGroup = field.source === 'lessonType' && option.value === 'GROUP' && !canGroupByGrade
            return <option key={option.value} value={option.value} disabled={disableGroup}>{option.label}{disableGroup ? '（需同年级≥2人）' : ''}</option>
          })}{field.allowOther && <option value="__other__">其他答案</option>}</ValueSelect>
            : field.type === 'date' || field.type === 'time' ? <DateTimeControl type={field.type} aria-label={field.label} value={value} onValueChange={(next) => update(field.id, next)} />
              : <input className="text-input" aria-label={field.label} aria-invalid={!!error} type={field.type} step={field.type === 'number' ? 'any' : undefined} inputMode={field.type === 'number' ? 'decimal' : undefined} maxLength={500} value={value} onChange={(event) => update(field.id, event.target.value)} />}
          {hasOther && <input className="text-input" aria-label={field.label + '：其他答案'} placeholder="说说你的其他安排" maxLength={400} value={otherValue} onChange={(event) => setOther(event.target.value)} />}
          {error && <span className="field-error" role="alert">{error}</span>}
          </div>
        </div>
      })}
      {approvalFields.length > 0 && <p>确认对应的新增学生卡片后，就能接着排课。</p>}
      {pastTimeEntries.length > 0 && (() => {
        const now = currentDateTimeInTimeZone()
        const anyEarlierDay = pastTimeEntries.some((item) => item.isEarlierDay)
        return (
          <div className="glass-confirm-inline is-warning" role="region" aria-label="过往时间二次确认">
            <b>{confirmingPast ? '请二次确认：按过往时间补充排课' : anyEarlierDay ? `提醒：所选日期早于今天（${now.date}）` : `提醒：所选时间早于当前时间（今天 ${now.date} ${now.time}）`}</b>
            <p>你选择的时间（{pastTimeEntries.map((item) => item.label).join('、')}）早于当前时间（今天 {now.date} {now.time}），请确认不是填错日期或时间；如果是补录已上完的课程，请二次确认后继续。</p>
            {confirmingPast && pendingReply && (
              <div>
                <button className="secondary-button compact" type="button" onClick={() => { setConfirmingPast(false); setPendingReply(undefined) }}>返回修改时间</button>
                <button className="primary-button compact" type="button" onClick={() => onReply(pendingReply)}>确认补录并继续</button>
              </div>
            )}
          </div>
        )
      })()}
      <button className="primary-button" type="submit">{approvalFields.length === question.fields.length ? '继续排课' : '补充并继续'}</button>
      {question.fields.length === 1 && approvalFields.length === 1 && !accepted && <button className="text-button" type="button"
        onClick={() => onReply({ [approvalFields[0].id]: 'CANCEL' })}>取消这项排课</button>}
    </fieldset>
  </form>
}
