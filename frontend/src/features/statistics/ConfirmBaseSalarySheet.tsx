import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { salaryMonthApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { SalaryMonthResponse } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { formatCurrencyFen } from '../../lib/format'

export function ConfirmBaseSalarySheet({ workspaceId, data, onClose }: {
  workspaceId: string
  data?: SalaryMonthResponse
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!data) return
    setAmount(String(data.summary.baseSalaryCandidateFen / 100))
    setNote('')
    setError('')
  }, [data])

  const mutation = useMutation({
    mutationFn: () => {
      if (!data) throw new Error('缺少待确认月份。')
      const yuan = Number(amount)
      if (!Number.isFinite(yuan) || yuan < 0) throw new Error('请输入有效的底薪金额。')
      const confirmedBaseSalaryFen = Math.round(yuan * 100)
      if (confirmedBaseSalaryFen !== data.summary.baseSalaryCandidateFen && !note.trim()) {
        throw new Error('调整金额时请填写原因，便于之后核对。')
      }
      return salaryMonthApi.confirmBaseSalary(workspaceId, data.summary.month, {
        confirmedBaseSalaryFen,
        expectedVersion: data.summary.version,
        note: note.trim() || undefined,
      })
    },
    onSuccess: async () => {
      if (!data) return
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.salaryMonth(workspaceId, data.summary.month) }),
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
    <BottomSheet
      open={Boolean(data)}
      title="确认本月底薪"
      description="确认后如果本月课时发生变化，系统会重新计算并要求再次确认。"
      onClose={() => { if (!mutation.isPending) onClose() }}
      footer={<button className="primary-button" type="submit" form="confirm-base-salary-form" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '确认底薪'}</button>}
    >
      <form id="confirm-base-salary-form" className="form-grid" onSubmit={submit}>
        {data && (
          <div className="confirmation-facts">
            <span>系统候选<b>{formatCurrencyFen(data.summary.baseSalaryCandidateFen)}</b></span>
            <span>义务课时<b>{data.summary.obligationMinutes} / {data.summary.obligationTargetMinutes} 分钟</b></span>
          </div>
        )}
        <Field label="确认底薪（元）" hint="默认填入系统候选金额，可按机构实际结算结果调整。">
          <TextInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        <Field label="调整原因" hint="金额与候选不同必须填写；按候选确认时可留空。">
          <TextArea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="例如：机构按当月实际出勤补发底薪差额" />
        </Field>
        {error && <p className="form-submit-error" role="alert">{error}</p>}
      </form>
    </BottomSheet>
  )
}
