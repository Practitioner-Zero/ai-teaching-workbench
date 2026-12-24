import type { CompensationRuleRequest } from '../api/types'

export type PayMode = 'BASE_PLUS_OBLIGATION' | 'BASE_PLUS_HOURLY' | 'HOURLY_ONLY' | 'HOURS_ONLY'

export interface PayModeOption {
  id: PayMode
  title: string
  subtitle: string
  badge: string
}

export const PAY_MODE_OPTIONS: ReadonlyArray<PayModeOption> = [
  {
    id: 'BASE_PLUS_OBLIGATION',
    title: '底薪 + 义务课时',
    subtitle: '完成月度义务课时后，超出部分按小时算超额课酬',
    badge: '机构全职',
  },
  {
    id: 'BASE_PLUS_HOURLY',
    title: '底薪 + 节节算课时费',
    subtitle: '无义务课时门槛，除底薪外每上一节课都算课时费',
    badge: '底薪+提成',
  },
  {
    id: 'HOURLY_ONLY',
    title: '纯按课时计费',
    subtitle: '无底薪、无义务课时，上一节课算一节课的课时费',
    badge: '兼职 / 自由',
  },
  {
    id: 'HOURS_ONLY',
    title: '仅排课与记课时',
    subtitle: '暂不统计薪资金额，专注清爽排课与课时核对',
    badge: '轻量课表',
  },
]

export function detectPayMode(
  rule?: Pick<CompensationRuleRequest, 'monthlyBaseSalaryFen' | 'monthlyObligationMinutes' | 'oneToOneHourlyRateFen' | 'groupRateBands'> | null,
): PayMode {
  if (!rule) return 'BASE_PLUS_OBLIGATION'
  const hasBase = rule.monthlyBaseSalaryFen > 0
  const hasObligation = rule.monthlyObligationMinutes > 0
  const hasRate = rule.oneToOneHourlyRateFen > 0 || rule.groupRateBands.some((b) => b.hourlyRateFen > 0)
  if (hasObligation) return 'BASE_PLUS_OBLIGATION'
  if (hasBase) return 'BASE_PLUS_HOURLY'
  if (hasRate) return 'HOURLY_ONLY'
  return 'HOURS_ONLY'
}

export function payModeLabel(mode: PayMode): string {
  return PAY_MODE_OPTIONS.find((item) => item.id === mode)?.title ?? '底薪 + 义务课时'
}
