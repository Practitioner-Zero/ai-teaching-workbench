export const GRADE_OPTIONS = [
  '小学一年级',
  '小学二年级',
  '小学三年级',
  '小学四年级',
  '小学五年级',
  '小学六年级',
  '初一',
  '初二',
  '初三',
  '高一',
  '高二',
  '高三',
] as const

const GRADE_PREFIX_RE = /^(小学[一二三四五六]年级|初[一二三]|高[一二三])/

export function normalizeGrade(grade?: string | null): string | undefined {
  const trimmed = grade?.trim()
  return trimmed ? trimmed : undefined
}

export function extractSubjectGrade(subjectName?: string | null): string | undefined {
  if (!subjectName) return undefined
  const match = subjectName.trim().match(GRADE_PREFIX_RE)
  return match?.[1]
}

export function formatStudentMeta(student: { grade?: string | null; disambiguationNote?: string | null }): string {
  return [normalizeGrade(student.grade), student.disambiguationNote?.trim()].filter(Boolean).join(' · ')
}

export type GradeLock =
  | { kind: 'grade'; grade: string; source: 'subject' | 'group' }
  | { kind: 'unassigned'; source: 'group' }

export function resolveGradeLock(
  selectedIds: string[],
  students: Array<{ id: string; grade?: string | null }>,
  options: { isGroup: boolean; subjectName?: string | null },
): GradeLock | undefined {
  const subjectGrade = extractSubjectGrade(options.subjectName)
  if (subjectGrade) {
    return { kind: 'grade', grade: subjectGrade, source: 'subject' }
  }
  if (!options.isGroup || selectedIds.length === 0) return undefined
  const selected = selectedIds
    .map((id) => students.find((s) => s.id === id))
    .filter((s): s is { id: string; grade?: string | null } => Boolean(s))
  if (selected.length === 0) return undefined
  const firstGrade = selected.map((s) => normalizeGrade(s.grade)).find(Boolean)
  if (firstGrade) return { kind: 'grade', grade: firstGrade, source: 'group' }
  return { kind: 'unassigned', source: 'group' }
}

export function isStudentAllowedByLock(
  studentGrade: string | null | undefined,
  lock: GradeLock | undefined,
): boolean {
  if (!lock) return true
  const g = normalizeGrade(studentGrade)
  if (lock.kind === 'grade') {
    if (lock.source === 'subject') return !g || g === lock.grade
    return g === lock.grade
  }
  return !g
}

export function countStudentsByGrade(students: Array<{ grade?: string | null }>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const s of students) {
    const key = normalizeGrade(s.grade) ?? '__UNASSIGNED__'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export function isLoneGradeInGroup(
  studentGrade: string | null | undefined,
  gradeCounts: Map<string, number>,
): boolean {
  const key = normalizeGrade(studentGrade) ?? '__UNASSIGNED__'
  return (gradeCounts.get(key) ?? 0) < 2
}

export function validateLessonGradeSelection(
  selectedIds: string[],
  students: Array<{ id: string; displayName: string; grade?: string | null }>,
  options: { isGroup: boolean; subjectName?: string | null; contextLabel?: string },
): string | undefined {
  const selected = selectedIds
    .map((id) => students.find((s) => s.id === id))
    .filter((s): s is { id: string; displayName: string; grade?: string | null } => Boolean(s))
  if (options.isGroup && selected.length >= 2) {
    const grades = new Set<string>()
    let hasUnassigned = false
    for (const s of selected) {
      const g = normalizeGrade(s.grade)
      if (g) grades.add(g)
      else hasUnassigned = true
    }
    const label = options.contextLabel ?? '班课'
    if (grades.size > 1) {
      return `${label}不支持跨年级合班（当前包含：${[...grades].join('、')}），请选择同年级学生。`
    }
    if (grades.size === 1 && hasUnassigned) {
      return `${label}仅限同年级学生一起上课，请先为未设置年级的学生补充年级。`
    }
  }
  const subjectGrade = extractSubjectGrade(options.subjectName)
  if (subjectGrade) {
    const mismatched = selected.find((s) => {
      const g = normalizeGrade(s.grade)
      return Boolean(g && g !== subjectGrade)
    })
    if (mismatched) {
      return `科目「${options.subjectName}」与学生${mismatched.displayName}的年级（${normalizeGrade(mismatched.grade)}）不一致。`
    }
  }
  return undefined
}
