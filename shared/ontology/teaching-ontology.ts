/**
 * KEXU Lightweight Operational Ontology (Zero-dependency Shared Core)
 * ---------------------------------------------------------------------------
 * Single source of truth for Objects, Links, Invariants, Entity Grounding,
 * and Prompt Contract — safe to import from both frontend and agent-runtime.
 */

export const ONTOLOGY_VERSION = '1.0.0' as const;

export interface OntologyStudent {
  id: string;
  displayName: string;
  grade?: string;
  disambiguationNote?: string;
  status: string;
}

export interface OntologySubject {
  id: string;
  name: string;
  status: string;
}

export const ONTOLOGY_OBJECTS = {
  Student: {
    label: '学生',
    key: 'id',
    attributes: ['displayName', 'grade?', 'disambiguationNote?', 'status(ACTIVE|INACTIVE)'],
    links: ['participatesIn -> Lesson[]', 'belongsTo -> LessonGroup[]'],
  },
  Subject: {
    label: '科目',
    key: 'id',
    attributes: ['name', 'status(ACTIVE|INACTIVE)'],
    links: ['taughtIn -> Lesson[]'],
  },
  Lesson: {
    label: '课程',
    key: 'id',
    attributes: ['subjectId', 'lessonType(ONE_TO_ONE|GROUP)', 'participantIds[]', 'plannedStartAt(ISO+offset)', 'plannedDurationMinutes(1..720)', 'status(SCHEDULED|CONFIRMED|CANCELLED)', 'version'],
    links: ['subject -> Subject', 'participants -> Student[]'],
    invariants: [
      'ONE_TO_ONE 必须且仅选 1 名 ACTIVE 学生；GROUP 至少选 2 名 ACTIVE 学生（支持跨年级/混龄自由合班，不强制同年级）',
      '同一教师时间区间 [start, end) 不可与已有 SCHEDULED/CONFIRMED 课程重叠',
      '仅 SCHEDULED 课程可改课/取消/课后确认；变更必须携带最新 expectedVersion',
    ],
  },
  RecurringSchedule: {
    label: '周期排课',
    key: 'id',
    attributes: ['subjectId', 'lessonType', 'participantIds[]', 'effectiveFrom(YYYY-MM-DD)', 'effectiveUntil(YYYY-MM-DD)', 'weekdays(1..7[])', 'plannedStartTime(HH:mm)', 'plannedDurationMinutes(1..720)'],
    links: ['generates -> Lesson[]'],
    invariants: [
      'effectiveUntil >= effectiveFrom；weekdays 至少 1 天（1=周一..7=周日）',
      '人数规则与 Lesson 相同（支持混龄/跨年级班课）',
    ],
  },
  KnowledgeRule: {
    label: '教学规则/知识库',
    key: 'id',
    attributes: ['title', 'content', 'status(ACTIVE|INACTIVE)'],
    links: ['informs -> AgentReasoning (只读参考，不直接改写计薪公式或课程)'],
  },
} as const;

export type OntologyStudentResolution =
  | { status: 'RESOLVED'; student: OntologyStudent }
  | { status: 'AMBIGUOUS'; matches: OntologyStudent[] }
  | { status: 'NOT_FOUND'; query: string };

/**
 * Resolves a student mention using both displayName and disambiguating object
 * attributes (grade / disambiguationNote).
 */
export function resolveStudentByOntology(
  nameQuery: string,
  students: OntologyStudent[],
  contextText?: string,
): OntologyStudentResolution {
  const cleanName = nameQuery.trim();
  const active = students.filter((s) => s.status === 'ACTIVE');
  const exactMatches = active.filter((s) => s.displayName === cleanName);

  if (exactMatches.length === 1) {
    return { status: 'RESOLVED', student: exactMatches[0] };
  }
  if (exactMatches.length > 1) {
    const haystack = `${nameQuery} ${contextText ?? ''}`;
    const narrowed = exactMatches.filter((s) => {
      const gradeHit = Boolean(s.grade && haystack.includes(s.grade));
      const noteHit = Boolean(s.disambiguationNote && haystack.includes(s.disambiguationNote));
      return gradeHit || noteHit;
    });
    if (narrowed.length === 1) {
      return { status: 'RESOLVED', student: narrowed[0] };
    }
    return { status: 'AMBIGUOUS', matches: narrowed.length > 1 ? narrowed : exactMatches };
  }
  return { status: 'NOT_FOUND', query: cleanName };
}

/**
 * Generates a compact, structured Ontology Contract for the LLM system prompt.
 */
export function renderOntologyPromptContract(): string {
  const objectLines = Object.entries(ONTOLOGY_OBJECTS)
    .map(([name, def]) => `- ${name}(${def.label}): 属性[${def.attributes.join(', ')}]; 关系[${def.links.join(', ')}]${'invariants' in def ? `; 约束[${def.invariants.join('；')}]` : ''}`)
    .join('\n');

  return [
    `【领域本体契约 Ontology v${ONTOLOGY_VERSION}】`,
    objectLines,
    '【执行铁律】',
    '1. 先查后写：排课前必查目录(get_workspace_catalog)与目标时段已排课(get_scheduled_lessons)核对真实区间重叠；改课/取消前必查 get_scheduled_lessons（近两周跨月课优先用 THIS_WEEK/NEXT_WEEK），改课(UPDATE)须传完整字段（未改字段保留原值）；记课前必查 get_pending_lessons；问课时/课酬必查 get_teaching_summary；涉及规则目录必查 get_knowledge_rules 并标注「依据：规则《标题》」。',
    '2. 实体接地：只能使用工具返回的稳定 UUID 与 expectedVersion；班课支持跨年级/混龄合班，不强制同年级；学生重名时结合用户提到的年级/备注唯一定位，无法唯一定位或不在目录时调用 resolve_schedule_student。',
    '3. 缺参不脑补：必填参数不全时，一次性用 request_clarification 生成受约束表单补齐（相对日期如明天/周X和口语时间如晚上7点直接换算，勿重复追问）。',
    '4. 安全门控：所有写操作仅生成待确认候选（绝不声称已执行）；取消必须有明确原因；禁止暴露 UUID/错误码；超出教师个人工作台边界（学生课包/收退款/多教师排班/家长端）直接礼貌拒绝。',
  ].join('\n');
}
