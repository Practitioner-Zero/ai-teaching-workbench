import { ApiRequestError } from './client'

const userMessages: Record<string, string> = {
  USERNAME_EXISTS: '这个用户名已被使用，请换一个或直接登录。',
  INVALID_CREDENTIALS: '用户名或密码不正确，请重新填写。',
  UNAUTHENTICATED: '登录已失效，请重新登录。',
  WORKSPACE_FORBIDDEN: '你暂时不能访问这个工作台，请切换后再试。',
  LESSON_TIME_CONFLICT: '这个时间已有课程，请换个时间。',
  LESSON_VERSION_CONFLICT: '课程刚刚有更新，请刷新后再操作。',
  LESSON_ALREADY_CONFIRMED: '这节课已经记录过了，请查看课时明细。',
  LESSON_STATUS_CHANGED: '课程状态已变化，请刷新后查看。',
  LESSON_NOT_EDITABLE: '这节课暂时不能修改，请查看当前状态。',
  SUBJECT_NAME_DUPLICATED: '已有同名科目，请直接选择或换个名称。',
  SUBJECT_NOT_ACTIVE: '这个科目已停用，请重新选择。',
  STUDENT_NOT_ACTIVE: '这位学生已归档，请重新选择。',
  LESSON_PARTICIPANTS_REQUIRED: '请选择上课学生。',
  ONE_TO_ONE_PARTICIPANT_INVALID: '一对一课程只能选择一位学生。',
  GROUP_PARTICIPANTS_INVALID: '请核对班课的学生人数。',
  ATTENDEE_NOT_IN_LESSON: '到课学生需要来自本节课的学生名单。',
  ACTUAL_DURATION_REQUIRED: '请填写实际授课时长。',
  ACTUAL_ATTENDEE_REQUIRED: '请选择实际到课学生。',
  ONE_TO_ONE_ATTENDANCE_INVALID: '请核对这节一对一课程的到课记录。',
  RECURRING_SCHEDULE_CONFLICT: '周期内有课程时间冲突，请调整后再试。',
  RECURRING_DATE_RANGE_INVALID: '结束日期不能早于开始日期。',
  RECURRING_DATE_RANGE_TOO_LONG: '排课跨度过长，请分段安排。',
  RECURRING_WEEKDAY_REQUIRED: '请选择每周上课日。',
  RECURRING_OCCURRENCES_TOO_MANY: '本次课程数量过多，请分段安排。',
  RECURRING_OCCURRENCE_EMPTY: '所选日期内没有可生成的课程，请调整日期或上课日。',
  RECURRING_END_DATE_INVALID: '请核对周期结束日期。',
  RECURRING_SCHEDULE_ALREADY_ENDED: '这个周期已经结束，无需再次结束。',
  INVALID_DATE_RANGE: '请核对开始和结束日期。',
  COMPENSATION_RULE_NOT_FOUND: '这个月份还没有适用的薪资规则，请先补充规则。',
  COMPENSATION_RULE_NOT_UNIQUE: '有多条薪资规则同时生效，请核对生效日期。',
  SALARY_MONTH_VERSION_CONFLICT: '本月账目已更新，请刷新后再确认。',
  BASE_SALARY_STATUS_CHANGED: '底薪确认状态已变化，请刷新后查看。',
  BASE_SALARY_ADJUSTMENT_REASON_REQUIRED: '请填写调整底薪的原因。',
  PERFORMANCE_PAY_NOT_ADJUSTABLE: '这条课酬暂时不能调整，请核对记录状态。',
  PERFORMANCE_PAY_MONTH_MISMATCH: '这条课酬不属于当前月份，请切换月份。',
  WORK_HOUR_RECALCULATION_BLOCKED: '相关课酬已经调整，请先核对后续记录再修改课时。',
  WORK_HOUR_ADJUSTMENT_NO_CHANGE: '调整前后的课时相同，无需保存。',
  WORK_HOUR_ADJUSTMENT_NEGATIVE: '调整后的课时不能小于零。',
  RULE_EFFECTIVE_DATE_INVALID: '请核对薪资规则的生效日期。',
  RULE_EFFECTIVE_DATE_NOT_AFTER_LATEST: '新规则需要在现有规则之后生效。',
  RULE_CONFIRMED_HISTORY_EXISTS: '已有课程按当前规则确认，请从后续日期建立新规则。',
  GROUP_RATE_BANDS_OVERLAP: '班课人数档位有重叠，请调整范围。',
  SHORTFALL_DEDUCTION_REQUIRED: '请补充义务课时不足时的扣减方式。',
  OUTCOME_POLICY_INVALID: '请核对请假、缺席等情况的计课方式。',
  LESSON_GROUP_MEMBERS_INVALID: '请核对班级中的学生名单。',
  LESSON_GROUP_NAME_DUPLICATED: '已有同名班级，请换个名称。',
  CATALOG_NAME_REQUIRED: '请填写学生或科目名称。',
  BATCH_CONFIRMATION_DUPLICATE_LESSON: '选中的课程有重复，请重新选择。',
  LATE_CONFIRMATION_REQUIRES_ADJUSTMENT: '这节课需要通过课时调整补录，请到明细中处理。',
  AGENT_REQUEST_CONFLICT: '本次请求内容已变化，请重新发送。',
  AGENT_RUN_NOT_REPLAYABLE: '这次处理尚未确认结束，暂未重复执行。请先核对待确认操作，再重新发起需求。',
  AGENT_RECOVERY_UNAVAILABLE: '暂时无法找回这次处理的状态，请稍后再试，避免重复安排。',
  AGENT_CONVERSATION_BUSY: '上一条请求仍在处理，请稍后再试。',
  AGENT_RATE_LIMITED: '刚才问得有点密，稍等一会儿再试吧。',
  AGENT_CONCURRENCY_LIMITED: '助手正在处理其他安排，请稍等片刻再试。',
  AGENT_CONTROL_UNAVAILABLE: '助手暂时中断了处理，请先核对已有结果，再继续安排。',
  AGENT_CLARIFICATION_EXPIRED: '这个补充问题已过期，请重新告诉助手你的安排。',
  AGENT_CLARIFICATION_INVALID: '还有几处需要补充，已填写的内容都在，改好就能继续。',
  AGENT_STUDENT_ACTION_REQUIRED: '请先用上面的卡片确认学生，原排课信息已保留。',
  AGENT_STUDENT_APPROVAL_REQUIRED: '请先确认新增学生，学生可用后就能继续排课。',
  AGENT_STUDENT_RECEIPT_UNAVAILABLE: '暂时无法核对学生新增结果，请稍后继续排课。',
  AGENT_CANDIDATE_NOT_FOUND: '这项待确认操作已找不到，请重新准备。',
  AGENT_CANDIDATE_NOT_EXECUTABLE: '这项操作已过期或状态已变化，请重新准备。',
  AGENT_REQUEST_TIMEOUT: '这次思考等待时间较长，为避免久等已自动停下；课表与课酬记录未受影响。',
  AGENT_CONTEXT_EXCEEDED: '本次查询涉及的对话与课表信息较多，建议点右上角「+ 新对话」或缩小时间范围后再试。',
  AGENT_CLARIFICATION_LIMIT: '这项需求已补充多次，请拆成较小的安排后重新发送。',
  AGENT_BUDGET_EXCEEDED: '这句话包含的安排步骤较多，建议拆成一两句更具体的指令再试。',
  AGENT_DAILY_LIMIT_REACHED: '今日公开演示体验额度已用完，可明天再试，或在「我的 → 自定义模型 API」填入个人密钥继续使用。',
  AGENT_MODEL_AUTH_FAILED: '当前自定义模型密钥未通过校验或余额不足，请到「我的 → 自定义模型 API」核对后再试。',
  AGENT_MODEL_UNAVAILABLE: '模型通道暂时繁忙或网络波动，回复未能完整送达；课表与账单均未改动。',
  AGENT_QUERY_FAILED: '刚才网络或模型通道出现波动，回复未能完整送达；课表与账单均未改动。',
  AGENT_CANCELLED: '你已暂停本次回复，课表与课酬账目未发生改动。',
}

export interface AgentInterruptionExplanation {
  title: string
  detail: string
  tone: 'paused' | 'warn'
}

export function describeAgentInterruption(
  code?: string,
  runState?: 'RUNNING' | 'STOPPING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN' | 'NOT_FOUND',
): AgentInterruptionExplanation {
  const effectiveCode = code || (runState === 'CANCELLED' || runState === 'NOT_FOUND' ? 'AGENT_CANCELLED' : runState === 'UNKNOWN' ? 'AGENT_RECOVERY_UNAVAILABLE' : undefined)
  switch (effectiveCode) {
    case 'AGENT_CANCELLED':
      return {
        title: '本次回复已暂停',
        detail: '你刚刚停止了生成或离开了当前页面，你的课表与课酬账单没有发生任何改动。',
        tone: 'paused',
      }
    case 'AGENT_REQUEST_TIMEOUT':
      return {
        title: '思考等待超时，已自动停下',
        detail: '这次推理耗时较长（可能遇上模型繁忙或网络波动），为免久等已自动中止；课表与课酬记录未受影响。',
        tone: 'warn',
      }
    case 'AGENT_DAILY_LIMIT_REACHED':
      return {
        title: '今日体验额度已用完',
        detail: '公开演示通道今日次数已达上限；可明天继续，或前往「我的 → 自定义模型 API」填入个人密钥不限次使用。',
        tone: 'warn',
      }
    case 'AGENT_MODEL_AUTH_FAILED':
      return {
        title: '自定义模型密钥未通过校验',
        detail: '当前填写的自定义密钥可能有误或额度不足，请前往「我的 → 自定义模型 API」核对后再试。',
        tone: 'warn',
      }
    case 'AGENT_MODEL_UNAVAILABLE':
      return {
        title: '模型通道暂时未响应',
        detail: '刚才网络轻微波动或模型服务正忙，回复未完整送达；课表与账单均未改动，可直接重新生成。',
        tone: 'warn',
      }
    case 'AGENT_RATE_LIMITED':
    case 'AGENT_CONCURRENCY_LIMITED':
      return {
        title: '当前提问较密集，稍缓片刻',
        detail: '小序正在收尾上一笔课务或通道暂时繁忙，等几秒钟点下方「重新生成」即可。',
        tone: 'paused',
      }
    case 'AGENT_CONTEXT_EXCEEDED':
      return {
        title: '本次涉及的信息较多',
        detail: '当前对话叠加的课表数据已超出单轮上限，点右上角「+ 新对话」或缩小查询日期范围就能顺畅继续。',
        tone: 'warn',
      }
    case 'AGENT_BUDGET_EXCEEDED':
    case 'AGENT_CLARIFICATION_LIMIT':
      return {
        title: '安排事项较多，建议拆分发送',
        detail: '这句话里包含多项排课或核算步骤，拆成一两句更具体的指令会更稳妥。',
        tone: 'warn',
      }
    case 'AGENT_RECOVERY_UNAVAILABLE':
    case 'AGENT_CONTROL_UNAVAILABLE':
      return {
        title: '连接曾短暂断开，状态待核对',
        detail: '刚才页面切换或网络断开，未能确认最后一步是否完成；建议先看一眼课表避免重复排课，或直接重新生成。',
        tone: 'warn',
      }
    case 'STREAM_INCOMPLETE':
      return {
        title: '回复传输中途断开',
        detail: '刚才网络连接出现波动，未能收齐完整内容；课表与账单均未自动改动，可直接重新生成。',
        tone: 'warn',
      }
    default:
      return {
        title: '回复中途中断',
        detail: '刚才网络波动或模型通道繁忙导致未能完成回复；你的课表和课酬账目未受影响，可直接重新生成。',
        tone: 'warn',
      }
  }
}

export function getRequestError(error: unknown) {
  if (error instanceof ApiRequestError) {
    return {
      message: userMessages[error.code] ?? (error.status === 401 ? '登录已失效，请重新登录。'
        : error.status === 403 ? '暂时不能进行这项操作，请检查所选工作台。'
          : error.status === 409 ? '资料或安排已变化，请刷新核对后再试。'
            : error.status === 400 || error.status === 422 ? '填写的信息不符合要求，请核对后再试。'
              : '暂时无法完成，请稍后重试。'),
      traceId: error.traceId,
      code: error.code,
    }
  }

  return {
    message: '暂时无法完成，请检查网络后重试。',
    traceId: undefined,
    code: 'UNKNOWN_ERROR',
  }
}
