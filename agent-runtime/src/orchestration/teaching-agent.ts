import { tool } from "@langchain/core/tools";
import { createTeachingGraph } from './teaching-graph.js';
import { workerCanUse, type WorkerRole } from './teaching-coordinator.js';
import { z } from "zod";
import { clarificationInputSchema } from '../agent/stream-contract.js';
import { prepareClarification } from '../agent/clarification-policy.js';
import { DOMAIN_BOUNDARY } from '../domain/domain-policy.js';
import type { createModelRuntime } from '../models/model-runtime.js';
import { candidateKey } from './tool-results.js';
import type { createRuleRetriever } from '../retrieval/knowledge-retrieval.js';
import type { AgentCandidate, AgentMemoryContext, LessonCandidate } from "../agent/agent.contracts.js";

import type { BackendRequest } from '../infrastructure/backend-client.js';
import type { createTeachingData } from '../infrastructure/teaching-data.js';
import type { createModelFactory } from '../models/model-factory.js';
import { observeTool } from '../infrastructure/telemetry.js';
import { messageText } from '../domain/message-text.js';
import { requireResolvedParticipants, resolveStudent, resolveStudentTool } from './schedule-student.js';
import {
  renderOntologyPromptContract,
  resolveStudentByOntology,
} from '../../../shared/ontology/teaching-ontology.js';
import {
  confirmLessonActionSchema,
  createKnowledgeRuleActionSchema,
  createLessonActionSchema,
  createRecurringActionSchema,
  createStudentActionSchema,
  createSubjectActionSchema,
  mutateLessonActionSchema,
  updateStudentActionSchema,
  updateSubjectActionSchema,
} from '../ontology/action-schemas.js';
type LessonCandidatePayload = Omit<LessonCandidate, "kind">;

type ConfirmationCandidatePayload = {
  id: string;
  status: "READY_FOR_CONFIRMATION";
  preview: Extract<AgentCandidate, { kind: "CONFIRMATION" }>["preview"];
  expiresAt: string;
};

type RecurringScheduleCandidatePayload = Omit<Extract<AgentCandidate, { kind: "RECURRING" }>, "kind">;

type CatalogMutationCandidatePayload = Omit<Extract<AgentCandidate, { kind: "CATALOG" }>, "kind">;

type KnowledgeRuleCandidatePayload = Omit<Extract<AgentCandidate, { kind: "KNOWLEDGE_RULE" }>, "kind">;

type LessonMutationCandidatePayload = Omit<Extract<AgentCandidate, { kind: "LESSON_MUTATION" }>, "kind">;


export function createTeachingAgentFactory(dependencies: ReturnType<typeof createTeachingData> & { backendRequest: BackendRequest; ruleRetriever: ReturnType<typeof createRuleRetriever>; requestSignal: () => AbortSignal | undefined; createModel: ReturnType<typeof createModelFactory> }) {
const { backendRequest, ruleRetriever, requestSignal, createModel, loadWorkspaceCatalog, loadTeachingSummary, loadPendingLessons, loadScheduledLessons } = dependencies;
async function createTeachingQueryAgent(
  workspaceId: string,
  sourceMessage: string,
  requestId: string,
  traceId: string,
  memory: AgentMemoryContext,
  persistence?: import('./teaching-graph.js').GraphPersistence,
  runtime?: ReturnType<typeof createModelRuntime>,
  role?: WorkerRole,
  onProgress?: (stage: string, label: string) => Promise<void> | void,
) {
  const requestClarificationInputSchema = z.object({
    title: z.string().trim().min(1).max(100),
    fields: z.array(z.object({
      id: z.string().trim().min(1).max(60),
      label: z.string().trim().min(1).max(80),
      group: z.string().trim().min(1).max(100).optional(),
      type: z.enum(['text', 'date', 'time', 'number', 'select', 'multiselect']),
      required: z.boolean().optional(),
      source: z.enum(['students', 'subjects', 'lessonType', 'outcome', 'weekdays', 'suggestions']).optional(),
      allowOther: z.boolean().optional(),
      options: z.array(z.object({
        value: z.string().trim().min(1).max(120),
        label: z.string().trim().min(1).max(120).optional(),
      })).max(60).optional(),
    })).min(1).max(48),
  });
  const requestClarification = tool(async (rawQuestion) => {
    const usedIds = new Set<string>();
    const normalizedFields = rawQuestion.fields.map((field, index) => {
      let safeId = field.id.replace(/[^a-zA-Z0-9_]/g, '_');
      if (!/^[a-zA-Z]/.test(safeId)) safeId = `f_${safeId || index + 1}`;
      safeId = safeId.slice(0, 36);
      let uniqueId = safeId;
      let suffix = 2;
      while (usedIds.has(uniqueId)) { uniqueId = `${safeId}_${suffix++}`.slice(0, 40); }
      usedIds.add(uniqueId);

      const hint = `${field.id} ${field.label}`;
      let type = field.type;
      let source = field.source;
      if ((type === 'select' || type === 'multiselect') && !source) {
        if (/科目|subject/i.test(hint)) source = 'subjects';
        else if (/学生|student/i.test(hint)) source = 'students';
        else if (/授课形式|课型|lessonType|形式/i.test(hint)) source = 'lessonType';
        else if (/重复日|周几|星期|weekday/i.test(hint)) source = 'weekdays';
        else if (/结果|出勤|outcome/i.test(hint)) source = 'outcome';
        else if (field.options?.length) source = 'suggestions';
      }

      const seenValues = new Set<string>();
      const cleanedOptions = field.options
        ?.map((opt) => ({ value: opt.value.trim(), label: (opt.label ?? opt.value).trim() }))
        .filter((opt) => opt.value && opt.label && !opt.value.startsWith('other:') && opt.value !== '__other__' && !seenValues.has(opt.value) && (seenValues.add(opt.value), true));

      if ((type === 'select' || type === 'multiselect') && source === 'suggestions' && !cleanedOptions?.length) {
        type = /时长|分钟|duration|人数/i.test(hint) ? 'number' : 'text';
        source = undefined;
      } else if ((type === 'select' || type === 'multiselect') && !source) {
        type = 'text';
      }

      const allowOther = field.allowOther && source === 'suggestions' && (type === 'select' || type === 'multiselect')
        ? true
        : undefined;

      return {
        id: uniqueId,
        label: field.label,
        ...(field.group ? { group: field.group } : {}),
        type,
        required: field.required ?? true,
        ...(source ? { source } : {}),
        ...(allowOther ? { allowOther } : {}),
        ...(cleanedOptions?.length && (type === 'select' || type === 'multiselect') ? { options: cleanedOptions } : {}),
      };
    });
    const catalog = await loadWorkspaceCatalog(workspaceId);
    const prepared = prepareClarification({ title: rawQuestion.title, fields: normalizedFields }, catalog);
    return JSON.stringify({ kind: 'CLARIFICATION', question: { ...prepared, questionId: crypto.randomUUID() } });
  }, {
    name: 'request_clarification',
    description: '缺信息时生成补充表单，保留全部原需求。有限选项优先select，多学生/重复日用multiselect；每个选择字段显式标source。students/subjects使用目录稳定ID；lessonType值ONE_TO_ONE/GROUP；outcome值COMPLETED/CANCELLED/LEAVE/ABSENT/TRIAL/MAKEUP；weekdays值1到7（周一到周日）。普通原因或安排建议用suggestions，可allowOther=true允许其他答案；suggestions不得代替资源ID或固定枚举。仅日期/时间/数字/确实自由内容用date/time/number/text。澄清不是批准执行。',
    schema: requestClarificationInputSchema,
  });
  const resolveScheduleStudent = tool(async ({ name }) => {
    const catalog = await loadWorkspaceCatalog(workspaceId);
    const ontologyMatch = resolveStudentByOntology(name, catalog.students, sourceMessage);
    if (ontologyMatch.status === 'RESOLVED') {
      return JSON.stringify({
        kind: 'SCHEDULE_STUDENT_RESOLUTION',
        status: 'RESOLVED',
        student: {
          id: ontologyMatch.student.id,
          displayName: ontologyMatch.student.displayName,
          ...(ontologyMatch.student.grade ? { grade: ontologyMatch.student.grade } : {}),
          ...(ontologyMatch.student.disambiguationNote ? { disambiguationNote: ontologyMatch.student.disambiguationNote } : {}),
        },
      });
    }
    return JSON.stringify(resolveStudent(name, catalog.students));
  }, { name: resolveStudentTool, description: '按学生姓名结合年级/备注精确定位学生 ID。排课前目录查不到该姓名或存在同名时调用；返回唯一学生 ID 或让老师选择，不会创建学生。',
    schema: z.object({ name: z.string().trim().min(1).max(100) }) });
  const getKnowledgeRules = tool(
    async ({ query }) => JSON.stringify(await observeTool(traceId, workspaceId, 'load_knowledge_rules',
      () => ruleRetriever.retrieve(workspaceId, (query?.trim() ? `${query.trim()} ${sourceMessage}` : sourceMessage), requestSignal()))),
    {
      name: 'get_knowledge_rules',
      description: '读取教师已确认的知识库规则正文，用于核对请假、补课、取消、排课约束、学生特殊约定或任何命中规则目录的事项；可传 query 指定关键词或规则标题以提高召回精度；读取失败不代表没有规则。',
      schema: z.object({ query: z.string().trim().max(200).optional() }),
    },
  );
  const getTeachingSummary = tool(
    async ({ range }) => JSON.stringify(await observeTool(traceId, workspaceId, "get_teaching_summary", () => loadTeachingSummary(workspaceId, range))),
    {
      name: "get_teaching_summary",
      description: "查询当前教师本周或本月已确认的有效课时、义务课时、绩效课时、绩效课酬和逐课明细。任何金额或课时数字必须先调用此工具。",
      schema: z.object({ range: z.enum(["THIS_WEEK", "THIS_MONTH"]) }),
    },
  );
  const getWorkspaceCatalog = tool(
    async () => JSON.stringify(await observeTool(traceId, workspaceId, "get_workspace_catalog", () => loadWorkspaceCatalog(workspaceId))),
    {
      name: "get_workspace_catalog",
      description: "读取当前工作区可用于排课的学生、科目、时区和今天日期。生成排课候选前必须调用，且只能使用返回的稳定 ID。",
      schema: z.object({}),
    },
  );
  const createLessonCandidate = tool(
    async (command) => {
      requireResolvedParticipants(command.participantIds, persistence?.checkpoint?.resolvedStudentIds ?? []);
      return JSON.stringify({
      kind: "LESSON_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_lesson_candidate", () => backendRequest<LessonCandidatePayload>(`/api/workspaces/${workspaceId}/agent/lesson-candidates`, {
        method: "POST",
        body: JSON.stringify({ command, sourceMessage, idempotencyKey: candidateKey(requestId, "lesson", command) }),
      })),
      });
    },
    {
      name: "create_lesson_candidate",
      description: "为信息完整、无冲突的单次排课生成待确认候选（不会直接创建）。调用前必先核对目录与目标时段冲突。",
      schema: createLessonActionSchema,
    },
  );
  const getPendingLessons = tool(
    async () => JSON.stringify(await observeTool(traceId, workspaceId, "get_pending_lessons", () => loadPendingLessons(workspaceId))),
    {
      name: "get_pending_lessons",
      description: "读取今天待确认课程的稳定课程 ID、版本号、计划学生和计划时长。生成课后确认候选前必须调用；只能使用返回的课程 ID、版本号和学生 ID。",
      schema: z.object({}),
    },
  );
  const getScheduledLessons = tool(
    async (args) => JSON.stringify(await observeTool(traceId, workspaceId, "get_scheduled_lessons", () => loadScheduledLessons(workspaceId, args))),
    {
      name: "get_scheduled_lessons",
      description: "查询仍可编辑的待确认课程（返回稳定 ID、版本、学生、科目、时间和时长）。已知具体日期时优先传 date(YYYY-MM-DD) 或 fromDate/toDate 精准查询，也可传 range(THIS_WEEK|NEXT_WEEK|THIS_MONTH)。排课查冲突、改课或取消前必须调用。",
      schema: z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        range: z.enum(["THIS_WEEK", "NEXT_WEEK", "THIS_MONTH"]).optional(),
      }),
    },
  );
  const createLessonMutationCandidate = tool(
    async (command) => JSON.stringify({
      kind: "LESSON_MUTATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_lesson_mutation_candidate", () => backendRequest<LessonMutationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/lesson-mutation-candidates`, {
          method: "POST",
          body: JSON.stringify({ command, sourceMessage, idempotencyKey: candidateKey(requestId, "lesson-mutation", command) }),
        },
      )),
    }),
    {
      name: "create_lesson_mutation_candidate",
      description: "为一节 SCHEDULED 课程生成改课(UPDATE)或取消(CANCEL)候选（不会直接修改）。调用前必查 get_scheduled_lessons。",
      schema: mutateLessonActionSchema,
    },
    );
  const createConfirmationCandidate = tool(
    async ({ lessonId, command }) => JSON.stringify({
      kind: "CONFIRMATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_confirmation_candidate", () => backendRequest<ConfirmationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/lesson-confirmation-candidates/${lessonId}`, {
          method: "POST",
          body: JSON.stringify({ command, sourceMessage, idempotencyKey: candidateKey(requestId, "confirmation", { lessonId, command }) }),
        },
      )),
    }),
    {
      name: "create_confirmation_candidate",
      description: "为一节待确认课程生成课后事实与计薪预览候选（不会直接确认）。调用前必查 get_pending_lessons。",
      schema: confirmLessonActionSchema,
    },
  );
  const createRecurringScheduleCandidate = tool(
    async (command) => {
      requireResolvedParticipants(command.participantIds, persistence?.checkpoint?.resolvedStudentIds ?? []);
      return JSON.stringify({
      kind: "RECURRING_SCHEDULE_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_recurring_schedule_candidate", () => backendRequest<RecurringScheduleCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/recurring-schedule-candidates`, {
          method: "POST",
          body: JSON.stringify({ command, sourceMessage, idempotencyKey: candidateKey(requestId, "recurring", command) }),
        },
      )),
      });
    },
    {
      name: "create_recurring_schedule_candidate",
      description: "生成周期排课候选并返回预览与冲突（不会直接创建）。仅在全部必填字段明确时调用。",
      schema: createRecurringActionSchema,
    },
  );
  const createStudentCandidate = tool(
    async ({ displayName, grade, disambiguationNote }) => JSON.stringify({
      kind: "CATALOG_MUTATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_student_candidate", () => backendRequest<CatalogMutationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/catalog-mutation-candidates`, {
          method: "POST",
          body: JSON.stringify({ command: { type: "CREATE_STUDENT", displayName, grade, disambiguationNote }, sourceMessage, idempotencyKey: candidateKey(requestId, "create-student", { displayName, grade, disambiguationNote }) }),
        },
      )),
    }),
    {
      name: "create_student_candidate",
      description: "为新增学生生成待确认候选（不会直接创建）。调用前必查 get_workspace_catalog。",
      schema: createStudentActionSchema,
    },
  );
  const updateStudentCandidate = tool(
    async ({ studentId, displayName, grade, disambiguationNote, status }) => JSON.stringify({
      kind: "CATALOG_MUTATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "update_student_candidate", () => backendRequest<CatalogMutationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/catalog-mutation-candidates`, {
          method: "POST",
          body: JSON.stringify({ command: { type: "UPDATE_STUDENT", targetId: studentId, displayName, grade, disambiguationNote, status }, sourceMessage, idempotencyKey: candidateKey(requestId, "update-student", { studentId, displayName, grade, disambiguationNote, status }) }),
        },
      )),
    }),
    {
      name: "update_student_candidate",
      description: "为修改学生信息或状态生成待确认候选。调用前必查 get_workspace_catalog。",
      schema: updateStudentActionSchema,
    },
  );
  const createSubjectCandidate = tool(
    async ({ name }) => JSON.stringify({
      kind: "CATALOG_MUTATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_subject_candidate", () => backendRequest<CatalogMutationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/catalog-mutation-candidates`, {
          method: "POST",
          body: JSON.stringify({ command: { type: "CREATE_SUBJECT", subjectName: name }, sourceMessage, idempotencyKey: candidateKey(requestId, "create-subject", { name }) }),
        },
      )),
    }),
    {
      name: "create_subject_candidate",
      description: "为新增科目生成待确认候选（不会直接创建）。调用前必查 get_workspace_catalog。",
      schema: createSubjectActionSchema,
    },
  );
  const updateSubjectCandidate = tool(
    async ({ subjectId, name, status }) => JSON.stringify({
      kind: "CATALOG_MUTATION_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "update_subject_candidate", () => backendRequest<CatalogMutationCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/catalog-mutation-candidates`, {
          method: "POST",
          body: JSON.stringify({ command: { type: "UPDATE_SUBJECT", targetId: subjectId, subjectName: name, status }, sourceMessage, idempotencyKey: candidateKey(requestId, "update-subject", { subjectId, name, status }) }),
        },
      )),
    }),
    {
      name: "update_subject_candidate",
      description: "为修改科目名称或状态生成待确认候选。调用前必查 get_workspace_catalog。",
      schema: updateSubjectActionSchema,
    },
  );
  const createKnowledgeRuleCandidate = tool(
    async ({ title, content }) => JSON.stringify({
      kind: "KNOWLEDGE_RULE_CANDIDATE",
      candidate: await observeTool(traceId, workspaceId, "create_knowledge_rule_candidate", () => backendRequest<KnowledgeRuleCandidatePayload>(
        `/api/workspaces/${workspaceId}/agent/knowledge-rule-candidates`, {
          method: "POST",
          body: JSON.stringify({ command: { title, content }, sourceMessage, idempotencyKey: candidateKey(requestId, "knowledge", { title, content }) }),
        },
      )),
    }),
    {
      name: "create_knowledge_rule_candidate",
      description: "仅在教师明确要求保存长期规则到知识库时生成待确认候选，须忠实表达原话。",
      schema: createKnowledgeRuleActionSchema,
    },
  );
  const rememberResponseStyle = tool(
    async ({ value }) => JSON.stringify(await observeTool(traceId, workspaceId, "remember_response_style", () => backendRequest(
      `/api/workspaces/${workspaceId}/agent/memory/preferences/response-style`, {
        method: "PUT",
        body: JSON.stringify({ value }),
      },
    ))),
    {
      name: "remember_response_style",
      description: "仅在教师明确要求记住回答风格时保存偏好。只允许 CONCISE（简洁）或 DETAILED（详细），不会影响排课、课时或薪资。",
      schema: z.object({ value: z.enum(["CONCISE", "DETAILED"]) }),
    },
  );
  const forgetResponseStyle = tool(
    async () => JSON.stringify(await observeTool(traceId, workspaceId, "forget_response_style", () => backendRequest(
      `/api/workspaces/${workspaceId}/agent/memory/preferences/response-style`, { method: "DELETE" },
    ))),
    {
      name: "forget_response_style",
      description: "教师明确要求取消回答风格记忆时使用。",
      schema: z.object({}),
    },
  );
  const model = createModel();
  const tools = [requestClarification, ...(!role || role === 'schedule' ? [resolveScheduleStudent] : []), getKnowledgeRules, getTeachingSummary, getWorkspaceCatalog, getPendingLessons, getScheduledLessons, createLessonCandidate, createLessonMutationCandidate, createConfirmationCandidate, createRecurringScheduleCandidate, createStudentCandidate, updateStudentCandidate, createSubjectCandidate, updateSubjectCandidate, createKnowledgeRuleCandidate, rememberResponseStyle, forgetResponseStyle];
  const allowedTools = role ? tools.filter(item => workerCanUse(role, item.name)) : tools;
  const bound = model.bindTools(allowedTools);
  const supervised = { invoke: (messages: Parameters<typeof bound.invoke>[0], config?: Parameters<typeof bound.invoke>[1]) =>
    runtime ? runtime.invoke('reason', () => bound.invoke(messages, config)) : bound.invoke(messages, config) };
  const activeRuleTitles = await (
    typeof ruleRetriever.listActiveTitles === 'function'
      ? ruleRetriever.listActiveTitles(workspaceId).catch(() => [])
      : Promise.resolve([])
  );
  const ruleDirectoryHint = activeRuleTitles.length > 0
    ? `当前教师知识库已录入的生效规则标题目录（仅标题，不含正文）：${activeRuleTitles.map((title) => `《${title}》`).join('、')}。无论教师是在排课、改课、记课、问课酬还是日常咨询，只要本次请求可能涉及上述任意一条规则标题，必须第一时间主动调用 get_knowledge_rules（可传相关规则标题作为 query）核对正文细则，并在回复中按‘依据：规则《标题》’明确说明；若与目录完全无关且未询问政策约定，则无需检索。`
    : '当前教师知识库暂无已录入的生效规则标题；若教师明确询问机构政策或约定仍可调用 get_knowledge_rules 核对。';
  const now = new Date();
  const timeZone = 'Asia/Shanghai';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone, weekday: 'long' }).format(now);
  const currentTime = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return createTeachingGraph(supervised, allowedTools, [
      role ? '你只负责当前task，originalRequest仅用于理解依赖和约束；不得代办其他子任务，缺少依赖时生成澄清表单。' : '',
      '你是教师与个人导师的智能教学助手「小序」。简体中文回复，先给结论再列必要依据，自然简短；金额以元展示，分钟可换算小时。',
      `当前时间参考：今天是 ${today}（${weekday}），当前时间约 ${currentTime}（${timeZone}，以目录返回为准）。`,
      DOMAIN_BOUNDARY,
      renderOntologyPromptContract(),
      ruleDirectoryHint,
      `上下文摘要（非实时事实）：${memory.summary.slice(0, 1_500) || "无"}`,
      `回答偏好（仅影响表达，CONCISE简短/DETAILED详细）：${memory.preferences.map((item) => `${item.key}=${item.value}`).join(", ") || "无"}`,
    ].filter(Boolean).join("\n"), persistence, onProgress);
}

return createTeachingQueryAgent;
}
function extractCandidate(messages: Array<{ content: unknown }>): AgentCandidate | undefined {
  for (const message of [...messages].reverse()) {
    const text = messageText(message.content);
    try {
      const payload = JSON.parse(text) as { kind?: string; candidate?: LessonCandidatePayload | ConfirmationCandidatePayload | RecurringScheduleCandidatePayload | CatalogMutationCandidatePayload | KnowledgeRuleCandidatePayload | LessonMutationCandidatePayload };
      if (payload.kind === "LESSON_CANDIDATE" && payload.candidate) return { ...(payload.candidate as LessonCandidatePayload), kind: "LESSON" };
      if (payload.kind === "CONFIRMATION_CANDIDATE" && payload.candidate) return { ...(payload.candidate as ConfirmationCandidatePayload), kind: "CONFIRMATION" };
      if (payload.kind === "RECURRING_SCHEDULE_CANDIDATE" && payload.candidate) return { ...(payload.candidate as RecurringScheduleCandidatePayload), kind: "RECURRING" };
      if (payload.kind === "CATALOG_MUTATION_CANDIDATE" && payload.candidate) return { ...(payload.candidate as CatalogMutationCandidatePayload), kind: "CATALOG" };
      if (payload.kind === "KNOWLEDGE_RULE_CANDIDATE" && payload.candidate) return { ...(payload.candidate as KnowledgeRuleCandidatePayload), kind: "KNOWLEDGE_RULE" };
      if (payload.kind === "LESSON_MUTATION_CANDIDATE" && payload.candidate) return { ...(payload.candidate as LessonMutationCandidatePayload), kind: "LESSON_MUTATION" };
    } catch {
      // 普通模型文本不是 JSON，继续寻找工具结果。
    }
  }
  return undefined;
}
