/** Multiple choices use a JSON string array; custom suggestions use other:. */
export interface ClarificationField {
  id: string
  label: string
  group?: string
  type: 'text' | 'date' | 'time' | 'number' | 'select' | 'multiselect'
  required: boolean
  source?: 'students' | 'subjects' | 'lessonType' | 'outcome' | 'weekdays' | 'suggestions'
  allowOther?: boolean
  options?: Array<{ value: string; label: string; grade?: string }>
}

const GRADE_PREFIX_RE = /^(小学[一二三四五六]年级|初[一二三]|高[一二三])/

export function extractGradePrefix(text?: string | null): string | undefined {
  if (!text) return undefined
  const m = text.trim().match(GRADE_PREFIX_RE)
  return m?.[1]
}

export function optionStudentGrade(option?: { label?: string; grade?: string }): string | undefined {
  if (!option) return undefined
  if (option.grade?.trim()) return option.grade.trim()
  if (!option.label) return undefined
  const parenMatch = option.label.match(/[（(]([^）)]+)[）)]/)
  if (parenMatch) {
    const inside = extractGradePrefix(parenMatch[1])
    if (inside) return inside
  }
  return undefined
}

export function selectedValues(value: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : undefined
  } catch { return undefined }
}

/** Infer effective lesson type for a group from explicit field value or contextual label/title. */
export function inferGroupLessonType(
  questionTitle: string,
  groupFields: ClarificationField[],
  values: Record<string, string>,
): 'ONE_TO_ONE' | 'GROUP' | undefined {
  const lessonTypeField = groupFields.find((f) => f.source === 'lessonType')
  if (lessonTypeField) {
    const chosen = (values[lessonTypeField.id] ?? '').trim()
    if (chosen === 'ONE_TO_ONE' || chosen === 'GROUP') return chosen
  }
  const hintText = [questionTitle, ...groupFields.map((f) => `${f.group ?? ''} ${f.label}`)].join(' ')
  const hasOneToOne = /一对一|1对1|ONE_TO_ONE/i.test(hintText)
  const hasGroup = /班课|小班|GROUP/i.test(hintText)
  if (hasOneToOne && !hasGroup) return 'ONE_TO_ONE'
  if (hasGroup && !hasOneToOne) return 'GROUP'
  return undefined
}

/** Return the set of ISO weekdays (1=Mon..7=Sun) present between two YYYY-MM-DD dates (inclusive). */
export function weekdaysInDateRange(startDate: string, endDate: string): Set<number> | undefined {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) return undefined
  const result = new Set<number>()
  const start = new Date(`${startDate}T12:00:00Z`)
  const end = new Date(`${endDate}T12:00:00Z`)
  for (let d = new Date(start); d <= end && result.size < 7; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.getUTCDay()
    result.add(day === 0 ? 7 : day)
  }
  return result
}

function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function isStartDateField(field: ClarificationField): boolean {
  return field.type === 'date' && /开始|起|from|start/i.test(`${field.id} ${field.label}`)
}

function isEndDateField(field: ClarificationField): boolean {
  return field.type === 'date' && /结束|止|until|end/i.test(`${field.id} ${field.label}`)
}

function isDurationField(field: ClarificationField): boolean {
  return /时长|duration/i.test(`${field.id} ${field.label}`)
}

export function clarificationErrors(question: { title?: string; fields: ClarificationField[] }, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const key of Object.keys(values)) if (!question.fields.some((field) => field.id === key)) errors[key] = '这项补充不属于当前问题，请重新选择。'
  for (const field of question.fields) {
    const raw = values[field.id] ?? ''
    const value = raw.trim()
    if (!value) { if (field.required) errors[field.id] = '这项还没填好，请补充一下。'; continue }
    if (raw.length > 500) { errors[field.id] = '内容有点长，请控制在 500 字以内。'; continue }
    const validChoice = (choice: string) => field.options?.some((option) => option.value === choice) || (field.allowOther === true && field.source === 'suggestions' && choice.startsWith('other:') && choice.slice(6).trim().length > 0)
    if (field.type === 'select') {
      const multiStudentFallback = field.source === 'students' ? selectedValues(raw) : undefined
      if (multiStudentFallback) {
        if ((field.required && !multiStudentFallback.length) || new Set(multiStudentFallback).size !== multiStudentFallback.length || multiStudentFallback.some((choice) => !validChoice(choice))) {
          errors[field.id] = '请勾选可用学生。'
        }
      } else if (!validChoice(raw)) {
        errors[field.id] = '请选一个可用选项，选“其他”时也要补充答案。'
      }
    }
    if (field.type === 'multiselect') {
      const choices = selectedValues(raw)
      if (!choices || (field.required && !choices.length) || new Set(choices).size !== choices.length || choices.some((choice) => !validChoice(choice))) errors[field.id] = '请勾选可用选项，选“其他”时也要补充答案。'
    }
    if (field.type === 'number' && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value)))) errors[field.id] = '请填写有效数字，可以带小数。'
    if (field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) errors[field.id] = '请按“09:30”这样的格式填写时间。'
    if (field.type === 'date' && !isValidIsoDate(value)) errors[field.id] = '请填写有效日期，例如 2026-10-22。'

    // Duration integer bounds check (1..720 minutes)
    if (!errors[field.id] && isDurationField(field)) {
      const numText = raw.startsWith('other:') ? raw.slice(6).trim().replace(/分钟$/u, '') : value
      const minutes = Number(numText)
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) {
        errors[field.id] = '上课时长需为 1–720 分钟的整数。'
      }
    }
  }

  // Cross-field business constraints per group
  const groups = new Map<string, ClarificationField[]>()
  for (const field of question.fields) {
    const key = field.group ?? '__default__'
    const list = groups.get(key)
    if (list) list.push(field)
    else groups.set(key, [field])
  }

  for (const groupFields of groups.values()) {
    const lessonType = inferGroupLessonType(question.title ?? '', groupFields, values)
    const studentField = groupFields.find((f) => f.source === 'students')
    const subjectField = groupFields.find((f) => f.source === 'subjects')
    if (studentField && !errors[studentField.id]) {
      const raw = values[studentField.id] ?? ''
      const parsedMulti = selectedValues(raw)
      const chosenIds = parsedMulti ?? (raw.trim() ? [raw.trim()] : [])
      const count = chosenIds.length
      if (lessonType === 'ONE_TO_ONE' && count > 1) {
        errors[studentField.id] = '一对一课程只能选择 1 名学生。'
      } else if (lessonType === 'GROUP' && count > 0 && count < 2) {
        errors[studentField.id] = '班课至少需要选择 2 名学生。'
      } else if (lessonType === 'GROUP' && count >= 2 && studentField.options?.length) {
        const grades = new Set<string>()
        let hasUnassigned = false
        for (const id of chosenIds) {
          const opt = studentField.options.find((o) => o.value === id)
          const g = optionStudentGrade(opt)
          if (g) grades.add(g)
          else hasUnassigned = true
        }
        if (grades.size > 1) {
          errors[studentField.id] = `班课不支持跨年级合班（当前包含：${[...grades].join('、')}），请选择同年级学生。`
        } else if (grades.size === 1 && hasUnassigned) {
          errors[studentField.id] = '班课仅限同年级学生一起上课，请先为未设置年级的学生补充年级。'
        }
      }
      if (!errors[studentField.id] && count > 0 && subjectField && studentField.options?.length) {
        const subjectVal = (values[subjectField.id] ?? '').trim()
        const subjectOpt = subjectField.options?.find((o) => o.value === subjectVal)
        const subjectGrade = extractGradePrefix(subjectOpt?.label)
        if (subjectGrade) {
          const mismatch = chosenIds.some((id) => {
            const g = optionStudentGrade(studentField.options?.find((o) => o.value === id))
            return Boolean(g && g !== subjectGrade)
          })
          if (mismatch) {
            errors[studentField.id] = `所选科目「${subjectOpt?.label}」与所选学生年级不一致，请调整学生或科目。`
          }
        }
      }
    }

    const startField = groupFields.find(isStartDateField)
    const endField = groupFields.find(isEndDateField)
    if (startField && endField && !errors[startField.id] && !errors[endField.id]) {
      const startVal = (values[startField.id] ?? '').trim()
      const endVal = (values[endField.id] ?? '').trim()
      if (isValidIsoDate(startVal) && isValidIsoDate(endVal)) {
        if (endVal < startVal) {
          errors[endField.id] = '结束日期不能早于开始日期。'
        } else {
          const weekdaysField = groupFields.find((f) => f.source === 'weekdays')
          if (weekdaysField && !errors[weekdaysField.id]) {
            const available = weekdaysInDateRange(startVal, endVal)
            const rawDays = values[weekdaysField.id] ?? ''
            const chosenDays = weekdaysField.type === 'multiselect' ? (selectedValues(rawDays) ?? []) : (rawDays ? [rawDays] : [])
            if (available && chosenDays.length > 0 && !chosenDays.some((d) => available.has(Number(d)))) {
              errors[weekdaysField.id] = '所选起止日期范围内不包含该星期，请调整日期或重复日。'
            }
          }
        }
      }
    }
  }

  return errors
}
