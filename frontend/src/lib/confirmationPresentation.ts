import type { ConfirmLessonResponse } from '../api/types'

const blockReasonLabels: Record<string, string> = {
  OUTCOME_POLICY_MISSING: '这类上课结果尚未配置课时与计酬规则',
  MANUAL_THRESHOLD_CONFIRMATION_REQUIRED: '跨越义务课时门槛，需要人工核对课时归属',
  GROUP_RATE_BANDS_MISSING: '尚未配置班课人数费率',
  GROUP_RATE_BANDS_OVERLAP: '班课人数费率区间重叠',
  GROUP_RATE_BAND_NOT_UNIQUE: '当前计酬人数没有唯一匹配的费率',
  INVALID_RATE: '课酬费率无效，需要核对规则',
}

export function describeCompensationBlock(reason?: string) {
  if (!reason || reason === 'NONE') return undefined
  return blockReasonLabels[reason] ?? `核算返回待处理原因：${reason}`
}

export function confirmationResultTitle(result: ConfirmLessonResponse) {
  if (result.workHourRecord.status === 'PENDING') return '记录已保存，课时待核对'
  if (result.performancePay.calculationStatus === 'BLOCKED') return '课时已记录，课酬待处理'
  return '上课结果已记录'
}
