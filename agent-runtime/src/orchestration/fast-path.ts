import type { WorkerRole } from './teaching-coordinator.js';

const GREETING_RE = /^(你好|您好|hi|hello|hey|哈喽|嗨|在吗|在不在|早上好|上午好|中午好|下午好|晚上好|早安|晚安)[!！。.~～?？\s]*$/i;
const MULTI_TASK_RE = /(?:并且|同时|顺便|另外|再帮我|还要|以及|，再|然后帮我)/;
const PURE_SUMMARY_RE = /^(?:请|帮我|麻烦)?(?:查|看看|看|算|核对|统计)(?:一下|下)?(?:我)?(这周|本周|本月|这个月)[^，。！？\n]{0,18}(?:课时|课酬|工资|薪资|底薪|绩效)[?？。！\s]*$/;
const PURE_PENDING_RE = /^(?:请|帮我|麻烦)?(?:查|看看|看)(?:一下|下)?(?:今天|今日|最近)?[^，。！？\n]{0,16}(?:待记录|没记录|未记录|待确认|还没记录)[^，。！？\n]{0,8}(?:课|课程)?[?？。！\s]*$/;
const PURE_CATALOG_RE = /^(?:请|帮我|麻烦)?(?:查|看看|看|列出|列一下)?(?:一下|下)?(?:我|当前)?(?:有)?(?:哪些|什么|所有)?(学生名单|学生|科目列表|科目|课程科目)(?:列表|名单)?[?？。！\s]*$/;

export function matchCatalogListFastPath(message: string): 'students' | 'subjects' | undefined {
  const trimmed = message.trim();
  if (MULTI_TASK_RE.test(trimmed)) return undefined;
  const m = trimmed.match(PURE_CATALOG_RE);
  if (!m) return undefined;
  return m[1].startsWith('学生') ? 'students' : 'subjects';
}

export function matchGreetingFastPath(message: string): string | undefined {
  if (!GREETING_RE.test(message.trim())) return undefined;
  return '你好！我可以帮你排课、记录上课情况、核对课时和课酬，也能整理学生与科目资料。直接告诉我你想安排什么就行。';
}

export function matchSummaryFastPath(message: string): 'THIS_WEEK' | 'THIS_MONTH' | undefined {
  const trimmed = message.trim();
  if (MULTI_TASK_RE.test(trimmed)) return undefined;
  const m = trimmed.match(PURE_SUMMARY_RE);
  if (!m) return undefined;
  return m[1] === '这周' || m[1] === '本周' ? 'THIS_WEEK' : 'THIS_MONTH';
}

export function matchPendingLessonsFastPath(message: string): boolean {
  const trimmed = message.trim();
  if (MULTI_TASK_RE.test(trimmed)) return false;
  return PURE_PENDING_RE.test(trimmed);
}

/**
 * Deterministic single-request role classifier to skip the extra `handoff` LLM round-trip
 * when there is only 1 unambiguous task. Returns undefined when ambiguous so LLM handles it.
 */
export function inferSingleTaskRole(request: string): WorkerRole | undefined {
  const text = request.trim();
  if (!text || MULTI_TASK_RE.test(text)) return undefined;
  if (/(?:写代码|代码|编程|python|java|sql|股票|基金|天气|写诗|翻译成英文|帮我解题|解这道题)/i.test(text)) return undefined;
  if (/^(?:请)?(?:帮我)?(?:记住|记入规则|保存.{0,6}规则)/.test(text) && !/(?:回答风格|回复风格|简洁|详细)/.test(text)) {
    return 'knowledge';
  }
  const matches: WorkerRole[] = [];
  if (/(?:排课|排一节|排节|改课|调课|取消.*课|周期排课|连排|每周.*排|上节.{0,8}课|上一节.{0,8}课|要上.{0,6}课)/.test(text)) matches.push('schedule');
  if (/(?:记课|记录.*上课|已上完|到课|确认.*上课|实到|课后确认)/.test(text)) matches.push('records');
  if (/(?:课时|课酬|工资|薪资|底薪|绩效|义务课时)/.test(text)) matches.push('summary');
  if (/(?:新增学生|添加学生|改名|归档学生|停用学生|新增科目|添加科目|修改年级|学生名单|科目列表)/.test(text)) matches.push('catalog');
  if (/(?:记住.*规则|记入规则|口头约定|机构规则|请假政策|补课规则|退费规则)/.test(text)) matches.push('knowledge');
  if (/(?:记住.*回复|回答风格|简洁一点|详细一点|取消记住)/.test(text)) matches.push('preferences');
  return matches.length === 1 ? matches[0] : undefined;
}

export function buildSingleTaskHandoff(role: WorkerRole): { assignments: Array<{ requestIndex: number; role: WorkerRole }> } {
  return { assignments: [{ requestIndex: 0, role }] };
}

const UNSAFE_OUTPUT_RE = /```|SELECT\s+.+\s+FROM|Exception|Traceback|at\s+[a-zA-Z0-9_.]+\(.*:\d+\)|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Fast deterministic safety check for short, structured workbench replies so we can skip
 * the blocking end-of-turn `review` LLM call when the output is clearly clean.
 */
export function isDeterministicallySafeAnswer(answer: string, _hasStructuredPayload: boolean): boolean {
  const trimmed = answer.trim();
  if (!trimmed || trimmed.length > 600) return false;
  if (UNSAFE_OUTPUT_RE.test(trimmed)) return false;
  return true;
}

export function formatMinutesText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分钟`;
}
