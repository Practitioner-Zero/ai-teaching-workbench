/** Multiple choices use a JSON string array; custom suggestions use other:. */
export interface ClarificationField {
  id: string
  label: string
  group?: string
  type: 'text' | 'date' | 'time' | 'number' | 'select' | 'multiselect'
  required: boolean
  source?: 'students' | 'subjects' | 'lessonType' | 'outcome' | 'weekdays' | 'suggestions'
  allowOther?: boolean
  options?: Array<{ value: string; label: string }>
}

export function selectedValues(value: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : undefined
  } catch { return undefined }
}

export function clarificationErrors(question: { fields: ClarificationField[] }, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const key of Object.keys(values)) if (!question.fields.some((field) => field.id === key)) errors[key] = '这项补充不属于当前问题，请重新选择。'
  for (const field of question.fields) {
    const raw = values[field.id] ?? ''
    const value = raw.trim()
    if (!value) { if (field.required) errors[field.id] = '这项还没填好，请补充一下。'; continue }
    if (raw.length > 500) { errors[field.id] = '内容有点长，请控制在 500 字以内。'; continue }
    const validChoice = (choice: string) => field.options?.some((option) => option.value === choice) || (field.allowOther === true && field.source === 'suggestions' && choice.startsWith('other:') && choice.slice(6).trim().length > 0)
    if (field.type === 'select' && !validChoice(raw)) errors[field.id] = '请选一个可用选项，选“其他”时也要补充答案。'
    if (field.type === 'multiselect') {
      const choices = selectedValues(raw)
      if (!choices || (field.required && !choices.length) || new Set(choices).size !== choices.length || choices.some((choice) => !validChoice(choice))) errors[field.id] = '请勾选可用选项，选“其他”时也要补充答案。'
    }
    if (field.type === 'number' && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value)))) errors[field.id] = '请填写有效数字，可以带小数。'
    if (field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) errors[field.id] = '请按“09:30”这样的格式填写时间。'
    if (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) errors[field.id] = '请填写有效日期，例如 2026-10-22。'
  }
  return errors
}
