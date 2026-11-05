import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { salaryMonthApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { SalaryMonthResponse } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { formatCurrencyFen } from '../../lib/format'

type Detail = SalaryMonthResponse['details'][number]

export function AdjustPerformancePaySheet({ workspaceId, monthVersion, detail, onClose }: { workspaceId: string; monthVersion: number; detail?: Detail; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!detail) return
    setAmount(String((detail.performancePay.amountFen ?? 0) / 100))
    setReason('')
    setError('')
  }, [detail])

  const mutation = useMutation({
    mutationFn: () => {
      if (!detail?.performancePay.id) throw new Error('缺少可调整的课酬记录。')
      const yuan = Number(amount)
      if (!Number.isFinite(yuan) || yuan < 0) throw new Error('请输入有效的课酬金额。')
      if (!reason.trim()) throw new Error('请填写调整原因。')
      return salaryMonthApi.adjustPerformancePay(workspaceId, detail.workHourRecord.salaryMonth, {
        performancePayId: detail.performancePay.id,
        expectedSalaryMonthVersion: monthVersion,
        adjustedAmountFen: Math.round(yuan * 100),
        reason: reason.trim(),
      })
    },
    onSuccess: async (response) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.salaryMonth(workspaceId, response.summary.month) }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'dashboard'] }),
      ])
      onClose()
    },
    onError: (requestError) => setError(getRequestError(requestError).message),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    mutation.mutate()
  }

  return (
    <BottomSheet open={Boolean(detail)} title="调整本节绩效课酬" description="原始规则计算结果会保留，本次只追加一条带原因的调整记录。" onClose={() => { if (!mutation.isPending) onClose() }} footer={<button className="primary-button" type="submit" form="adjust-performance-pay-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '确认调整'}</button>}>
      <form id="adjust-performance-pay-form" className="form-grid" onSubmit={submit}>
        {detail && <div className="confirmation-facts"><span>当前课酬<b>{formatCurrencyFen(detail.performancePay.amountFen)}</b></span><span>绩效课时<b>{detail.workHourRecord.performanceMinutes} 分钟</b></span></div>}
        <Field label="调整后课酬（元）"><TextInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
        <Field label="调整原因" hint="原因会进入课酬审计记录。"><TextArea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="例如：机构确认本节课按特殊标准结算" /></Field>
        {error && <p className="form-submit-error" role="alert">{error}</p>}
      </form>
    </BottomSheet>
  )
}
