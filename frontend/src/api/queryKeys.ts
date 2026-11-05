export const queryKeys = {
  bootstrap: (workspaceId: string) => ['workspace', workspaceId, 'bootstrap'] as const,
  dashboard: (workspaceId: string, date: string) => ['workspace', workspaceId, 'dashboard', date] as const,
  lessons: (workspaceId: string, date: string) => ['workspace', workspaceId, 'lessons', date] as const,
  lessonRange: (workspaceId: string, from: string, to: string) => ['workspace', workspaceId, 'lessons-range', from, to] as const,
  salaryMonth: (workspaceId: string, month: string) => ['workspace', workspaceId, 'salary-month', month] as const,
  compensationRules: (workspaceId: string) => ['workspace', workspaceId, 'compensation-rules'] as const,
  knowledgeRules: (workspaceId: string) => ['workspace', workspaceId, 'knowledge-rules'] as const,
  lessonGroups: (workspaceId: string) => ['workspace', workspaceId, 'lesson-groups'] as const,
}
