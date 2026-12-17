export type LessonType = 'ONE_TO_ONE' | 'GROUP'
export interface AuthCredentials { username: string; password: string; email?: string; emailCode?: string }
export interface AuthMe { user: { id: string; username: string; email?: string | null; emailVerified?: boolean }; workspaces: Array<{ id: string }> }
export interface AuthConfig { emailVerificationRequired: boolean }
export interface SendEmailCodeResponse { maskedEmail: string; cooldownSeconds: number; expiresInSeconds: number; devCode?: string | null }
export type LessonStatus = 'SCHEDULED' | 'CONFIRMED' | 'CANCELLED' | 'EXCEPTION_PENDING'
export type LessonOutcome = 'COMPLETED' | 'CANCELLED' | 'LEAVE' | 'ABSENT' | 'TRIAL' | 'MAKEUP'
export type PerformanceCalculationStatus = 'CALCULATED' | 'BLOCKED' | 'NOT_APPLICABLE'
export type BaseSalaryStatus = 'CALCULATING' | 'PENDING_CONFIRMATION' | 'CONFIRMED'
export type BottomSalaryStrategy = 'FULL' | 'PROPORTIONAL' | 'DEDUCT_BY_SHORTFALL_HOUR' | 'MANUAL'
export type DurationBasis = 'PLANNED' | 'ACTUAL'
export type ThresholdStrategy = 'SPLIT_BY_MINUTE' | 'WHOLE_LESSON_OBLIGATION' | 'WHOLE_LESSON_PERFORMANCE' | 'MANUAL'
export type HeadcountBasis = 'PLANNED' | 'ACTUAL_ATTENDANCE' | 'TEACHER_CONFIRMED'

export interface CompensationRuleRequest {
  effectiveFrom: string
  monthlyBaseSalaryFen: number
  monthlyObligationMinutes: number
  bottomSalaryStrategy: BottomSalaryStrategy
  shortfallDeductionPerHourFen: number
  durationBasis: DurationBasis
  thresholdStrategy: ThresholdStrategy
  headcountBasis: HeadcountBasis
  oneToOneHourlyRateFen: number
  groupRateBands: Array<{ minHeadcount: number; maxHeadcount: number; hourlyRateFen: number }>
  outcomePolicies: Array<{
    outcomeCode: Exclude<LessonOutcome, 'COMPLETED'>
    countsTowardObligation: boolean
    eligibleForPerformance: boolean
  }>
}

export interface CompensationRuleView extends CompensationRuleRequest {
  id: string
  versionNumber: number
  effectiveUntil?: string
  status: string
}

export interface CompensationRulesResponse {
  versions: CompensationRuleView[]
}

export interface StudentRef {
  id: string
  displayName: string
}

export interface StudentOption extends StudentRef {
  grade?: string | null
  disambiguationNote?: string
  status: string
}

export interface SubjectRef {
  id: string
  name: string
}

export interface SubjectOption extends SubjectRef {
  status: string
}

export type CatalogStatus = 'ACTIVE' | 'INACTIVE'
export type LessonGroupStatus = 'ACTIVE' | 'ARCHIVED'

export interface LessonGroupView {
  id: string
  name: string
  status: LessonGroupStatus
  students: StudentOption[]
}

export interface CreateLessonGroupRequest {
  name: string
  studentIds: string[]
}

export interface UpdateLessonGroupRequest extends CreateLessonGroupRequest {
  status: LessonGroupStatus
}

export interface CreateStudentRequest {
  displayName: string
  grade?: string
  disambiguationNote?: string
}

export interface UpdateStudentRequest extends CreateStudentRequest {
  status: CatalogStatus
}

export interface CreateSubjectRequest {
  name: string
}

export interface UpdateSubjectRequest extends CreateSubjectRequest {
  status: CatalogStatus
}

export interface LessonView {
  id: string
  recurringScheduleId?: string
  subject: SubjectRef
  lessonType: LessonType
  participants: StudentRef[]
  plannedStartAt: string
  plannedDurationMinutes: number
  status: LessonStatus
  source: 'MANUAL' | 'RECURRING'
  version: number
}

export interface CreateLessonRequest {
  subjectId: string
  lessonType: LessonType
  participantIds: string[]
  plannedStartAt: string
  plannedDurationMinutes: number
}

export interface UpdateLessonRequest extends CreateLessonRequest {
  expectedVersion: number
}

export interface CancelLessonRequest {
  expectedVersion: number
  reason: string
}

export interface RecurringScheduleRequest {
  subjectId: string
  lessonType: LessonType
  participantIds: string[]
  effectiveFrom: string
  effectiveUntil: string
  plannedStartTime: string
  plannedDurationMinutes: number
  weekdays: number[]
}

export interface RecurringSchedulePreview {
  effectiveFrom: string
  effectiveUntil: string
  weekdays: number[]
  occurrenceCount: number
  occurrences: Array<{ plannedStartAt: string; plannedDurationMinutes: number }>
  conflicts: Array<{
    plannedStartAt: string
    conflictingLessonId: string
    conflictingLessonStartAt: string
  }>
}

export interface RecurringScheduleResponse {
  recurringScheduleId: string
  createdLessonCount: number
  lessons: LessonView[]
}

export interface EndRecurringScheduleResponse {
  recurringScheduleId: string
  effectiveUntil: string
  cancelledLessonCount: number
  status: 'ENDED'
}

export interface BootstrapRequest {
  teacherExternalId: string
  timezone: string
  weekStartsOn: number
  students: Array<{ displayName: string; disambiguationNote?: string }>
  subjects: Array<{ name: string }>
  compensationRule: CompensationRuleRequest
}

export interface ConfirmLessonRequest {
  expectedVersion: number
  outcomeCode: LessonOutcome
  actualStartAt?: string
  actualDurationMinutes: number
  actualAttendeeStudentIds: string[]
  teacherConfirmedHeadcount: number
  note?: string
}

export interface BatchConfirmLessonItem {
  lessonId: string
  command: ConfirmLessonRequest
}

export interface BatchConfirmLessonsRequest {
  items: BatchConfirmLessonItem[]
}

export interface PerformancePayView {
  id?: string
  calculationStatus: PerformanceCalculationStatus
  billableHeadcount: number
  performanceMinutes: number
  hourlyRateFen?: number
  amountFen?: number
  blockReason?: string
  status: string
}

export interface SalaryMonthSummary {
  month: string
  configuredBaseSalaryFen: number
  baseSalaryCandidateFen: number
  confirmedBaseSalaryFen?: number
  baseSalaryStatus: BaseSalaryStatus
  obligationTargetMinutes: number
  confirmedEffectiveMinutes: number
  obligationMinutes: number
  remainingObligationMinutes: number
  performanceMinutes: number
  performancePayFen: number
  estimatedTotalFen?: number
  version: number
}

export interface ConfirmBaseSalaryRequest {
  confirmedBaseSalaryFen: number
  expectedVersion: number
  note?: string
}

export interface AdjustPerformancePayRequest {
  performancePayId: string
  expectedSalaryMonthVersion: number
  adjustedAmountFen: number
  reason: string
}

export interface AdjustWorkHourRequest {
  workHourRecordId: string
  expectedSalaryMonthVersion: number
  adjustedCountedMinutes: number
  reason: string
}

export interface SalaryMonthResponse {
  summary: SalaryMonthSummary
  details: Array<{
    lesson: LessonView
    workHourRecord: ConfirmLessonResponse['workHourRecord']
    performancePay: PerformancePayView
  }>
}

export interface ConfirmLessonResponse {
  lesson: LessonView
  confirmation: {
    id: string
    outcomeCode: LessonOutcome
    actualStartAt?: string
    actualDurationMinutes: number
    actualAttendeeStudentIds: string[]
    actualAttendanceHeadcount: number
    teacherConfirmedHeadcount: number
    note?: string
    createdAt: string
  }
  workHourRecord: {
    id: string
    accountingOccurredAt: string
    salaryMonth: string
    plannedMinutes: number
    actualMinutes: number
    countedMinutes: number
    obligationMinutes: number
    performanceMinutes: number
    status: string
  }
  performancePay: PerformancePayView
  monthSummary: SalaryMonthSummary
}

export interface ConfirmationPreview {
  lesson: LessonView
  outcomeCode: LessonOutcome
  actualDurationMinutes: number
  actualAttendeeStudentIds: string[]
  teacherConfirmedHeadcount: number
  countedMinutes: number
  obligationMinutes: number
  performanceMinutes: number
  performancePay: PerformancePayView
}

export interface BatchConfirmationPreviewResponse {
  items: Array<{ lessonId: string; preview: ConfirmationPreview }>
}

export interface BatchConfirmationResponse {
  confirmations: ConfirmLessonResponse[]
}

export interface BootstrapView {
  workspace: {
    id: string
    teacherExternalId: string
    timezone: string
    weekStartsOn: number
  }
  students: StudentOption[]
  subjects: SubjectOption[]
  compensationRule: CompensationRuleView
}

export interface DashboardView {
  date: string
  timezone: string
  lessons: LessonView[]
  counts: {
    scheduled: number
    confirmed: number
    cancelled: number
    pendingConfirmation: number
  }
  todaySummary: {
    plannedLessonCount: number
    confirmedLessonCount: number
    actualTeachingMinutes: number
    studentAttendanceCount: number
    performancePayFen: number
  }
  monthSummary: SalaryMonthSummary
}

export interface AgentChatRequest {
  workspaceId: string
  conversationId: string
  requestId: string
  message: string
  clarification?: { questionId: string; values: Record<string, string> }
}

export interface AgentClarification {
  questionId: string
  title: string
  fields: Array<{
    id: string
    label: string
    group?: string
    type: 'text' | 'date' | 'time' | 'number' | 'select' | 'multiselect'
    required: boolean
    source?: 'students' | 'subjects' | 'lessonType' | 'outcome' | 'weekdays' | 'suggestions'
    allowOther?: boolean
    studentResolution?: { type: 'CHOOSE_STUDENT'; name: string } | { type: 'WAIT_FOR_STUDENT'; candidateId: string; name: string }
    options?: Array<{ value: string; label: string }>
  }>
}

export interface AgentChatResponse {
  answer: string
  mode: 'QUERY_OR_CANDIDATE'
  candidate?: AgentCandidate
  candidates?: AgentCandidate[]
  steps?: Array<{
    id: string
    label: string
    status: 'NEEDS_INPUT' | 'AWAITING_CONFIRMATION' | 'RESULT_RETURNED' | 'NEEDS_REVIEW'
    candidateIds: string[]
  }>
  clarification?: AgentClarification
  knowledgeSources?: Array<{ ruleId: string; title: string; content: string; updatedAt: string; retrievedAt: string }>
  notices?: Array<'MEMORY_READ_UNAVAILABLE' | 'MEMORY_SAVE_UNAVAILABLE'>
  durationMs?: number
  traceId: string
}

export type AgentRunIdentity = Pick<AgentChatRequest, 'workspaceId' | 'conversationId' | 'requestId'>
export interface AgentConversationSummary { conversationId: string; title: string; updatedAt: string }
export interface AgentHistoryTurn {
  requestId: string; conversationId: string; message: string
  state: 'RUNNING' | 'COMPLETED' | 'FAILED'
  response: AgentChatResponse | null; createdAt: string
}
export interface AgentHistoryPage<T> { items: T[]; nextOffset: number | null }
export interface AgentRunSnapshot {
  requestId: string
  conversationId: string
  state: 'RUNNING' | 'STOPPING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN' | 'NOT_FOUND'
  reasonCode?: string
  response?: AgentChatResponse
  resumable?: boolean
}

export interface AgentLessonCandidate {
  kind: 'LESSON'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: {
    subject: SubjectRef
    lessonType: LessonType
    participants: StudentRef[]
    plannedStartAt: string
    plannedDurationMinutes: number
  }
  expiresAt: string
  executedLesson?: LessonView
}

export interface AgentConfirmationCandidate {
  kind: 'CONFIRMATION'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: {
    lesson: LessonView
    outcomeCode: LessonOutcome
    actualDurationMinutes: number
    actualAttendeeStudentIds: string[]
    teacherConfirmedHeadcount: number
    countedMinutes: number
    obligationMinutes: number
    performanceMinutes: number
    performancePay: PerformancePayView
  }
  expiresAt: string
  executedConfirmation?: ConfirmLessonResponse
}

export interface AgentRecurringScheduleCandidate {
  kind: 'RECURRING'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: {
    subject: SubjectRef
    lessonType: LessonType
    participants: StudentRef[]
    schedule: RecurringSchedulePreview
  }
  expiresAt: string
  executedSchedule?: RecurringScheduleResponse
}

export interface AgentCatalogMutationCandidate {
  kind: 'CATALOG'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: {
    type: 'CREATE_STUDENT' | 'UPDATE_STUDENT' | 'CREATE_SUBJECT' | 'UPDATE_SUBJECT'
    entityLabel: string
    beforeDisplay?: string
    afterDisplay: string
    beforeStatus?: string
    afterStatus: string
  }
  expiresAt: string
  executedEntityId?: string | null
}

export interface KnowledgeRule {
  id: string
  title: string
  content: string
  source: 'MANUAL' | 'AGENT'
  status: 'ACTIVE' | 'INACTIVE'
  createdAt: string
  updatedAt: string
}

export interface CreateKnowledgeRuleRequest {
  title: string
  content: string
}

export interface UpdateKnowledgeRuleRequest extends CreateKnowledgeRuleRequest {
  status: 'ACTIVE' | 'INACTIVE'
}

export interface AgentKnowledgeRuleCandidate {
  kind: 'KNOWLEDGE_RULE'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: CreateKnowledgeRuleRequest
  expiresAt: string
  executedRule?: KnowledgeRule
}

export interface AgentLessonMutationCandidate {
  kind: 'LESSON_MUTATION'
  id: string
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTED'
  preview?: {
    type: 'UPDATE' | 'CANCEL'
    before: LessonView
    after?: {
      subject: SubjectRef
      lessonType: LessonType
      participants: StudentRef[]
      plannedStartAt: string
      plannedDurationMinutes: number
    }
    reason?: string
  }
  expiresAt: string
  executedLesson?: LessonView
}

export type AgentCandidate = AgentLessonCandidate | AgentConfirmationCandidate | AgentRecurringScheduleCandidate | AgentCatalogMutationCandidate | AgentKnowledgeRuleCandidate | AgentLessonMutationCandidate

export interface AgentCandidateStatus {
  id: string
  kind: AgentCandidate['kind']
  status: 'READY_FOR_CONFIRMATION' | 'EXECUTING' | 'EXECUTED' | 'EXPIRED'
  expiresAt: string | null
}

export interface KnowledgeIndexItemStatus {
  ruleId: string
  vectorId: string
  indexStatus: 'INDEXED' | 'PENDING' | 'LEXICAL_ONLY' | 'INACTIVE' | 'UNAVAILABLE'
}

export interface KnowledgeIndexStatus {
  mode: 'HYBRID' | 'LEXICAL_ONLY'
  semanticEnabled: boolean
  semanticHealthy: boolean
  rerankEnabled: boolean
  lexicalMode: 'llama' | 'builtin'
  embeddingModel?: string
  totalRules: number
  activeRules: number
  inactiveRules: number
  indexedCount: number
  pendingCount: number
  items: KnowledgeIndexItemStatus[]
}

export interface KnowledgeSyncResult {
  mode: 'HYBRID' | 'LEXICAL_ONLY'
  syncedCount: number
  alreadyIndexedCount: number
  totalActiveCount: number
}

export interface KnowledgeSearchTestHit {
  rank: number
  ruleId: string
  title: string
  content: string
  updatedAt: string
  retrievedAt: string
}

export interface KnowledgeSearchTestResult {
  query: string
  mode: 'HYBRID' | 'LEXICAL_ONLY'
  rerankEnabled: boolean
  elapsedMs: number
  hits: KnowledgeSearchTestHit[]
}

export interface KnowledgeDocumentParseResult {
  filename: string
  format: string
  markdown: string
  stats: {
    pages: number
    tables: number
    ocrImages: number
    chars: number
    elapsedMs: number
    visionEngine?: string
  }
}
