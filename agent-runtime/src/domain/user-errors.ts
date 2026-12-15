const messages: Record<string, string> = {
  KNOWLEDGE_RETRIEVAL_UNAVAILABLE: '暂时没能核对机构规则，请稍后再试；这不代表没有相关规定。',
  KNOWLEDGE_EVIDENCE_STALE: '机构规则刚有变化，请重新查询后再确认。',
  LESSON_TIME_CONFLICT: '这个时间已有课程，请换个时间。',
  GROUP_GRADE_MISMATCH: '班课不支持跨年级合班，请选择同年级学生。',
  SUBJECT_GRADE_MISMATCH: '所选科目与学生年级不一致，请核对科目或学生。',
  STUDENT_NOT_FOUND: '这位学生已不存在，请重新选择。',
  SUBJECT_NOT_FOUND: '这个科目已不存在，请重新选择。',
  AGENT_CANDIDATE_NOT_FOUND: '这项待确认操作已找不到，请重新准备。',
  AGENT_CANDIDATE_NOT_EXECUTABLE: '这项操作已过期或已发生变化，请重新准备。',
  AGENT_CANDIDATE_STATUS_CHANGED: '这项操作的状态已变化，请刷新后查看。',
  AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT: '这次操作的内容已变化，请重新准备。',
  COMPENSATION_RULE_NOT_FOUND: '还没有适用的薪资规则，请先到薪资设置中补充。',
  COMPENSATION_RULE_NOT_UNIQUE: '有多条薪资规则同时生效，请先核对适用日期。',
  INVALID_CATALOG_CANDIDATE: '学生或科目的信息不完整，请补充后再试。',
  INVALID_LESSON_MUTATION_CANDIDATE: '课程调整的信息不完整，请补充后再试。',
  KNOWLEDGE_RULE_REQUIRED: '请补充要记住的规则标题和内容。',
};

/** Never forward upstream exception text or details to the model. */
export function businessFailureMessage(status: number, code?: string) {
  if (status === 401) return '登录已失效，请重新登录后继续。';
  if (status === 403) return '你暂时不能访问这些资料，请检查所选工作台。';
  return (code && messages[code]) || (status === 409 ? '这项操作与现有安排或最新状态冲突，请核对后再试。'
    : status === 400 || status === 422 ? '这项操作的信息不符合要求，请核对课程、学生和时间后再试。'
      : '暂时无法读取或保存资料，请稍后再试；本次没有完成该项操作。');
}
