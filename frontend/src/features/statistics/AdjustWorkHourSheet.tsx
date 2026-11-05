import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { salaryMonthApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { SalaryMonthResponse } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { formatCompactMinutes } from '../../lib/format'

type Detail = SalaryMonthResponse['details'][number]

export function AdjustWorkHourSheet({ workspaceId, monthVersion, detail, onClose }: { workspaceId: string; monthVersion: number; detail?: Detail; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [minutes, setMinutes] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!detail) return
    setMinutes(String(detail.workHourRecord.countedMinutes))
    setReason('')
    setError('')
  }, [detail])
  const mutation = useMutation({
    mutationFn: () => {
      if (!detail) throw new Error('缺少可调整的课时记录。')
      const value = Number(minutes)
      if (!Number.isInteger(value) || value < 0) throw new Error('请输入不小于 0 的整数分钟。')
      if (!reason.trim()) throw new Error('请填写调整原因。')
      return salaryMonthApi.adjustWorkHour(workspaceId, detail.workHourRecord.salaryMonth, {
        workHourRecordId: detail.workHourRecord.id,
        expectedSalaryMonthVersion: monthVersion,
        adjustedCountedMinutes: value,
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
  function submit(event: FormEvent) { event.preventDefault(); setError(''); mutation.mutate() }
  return <BottomSheet open={Boolean(detail)} title="调整本节有效课时" description="系统会按本月课程顺序重新拆分义务、绩效课时与课酬；原始确认不会被覆盖。" onClose={() => { if (!mutation.isPending) onClose() }} footer={<button className="primary-button" type="submit" form="adjust-work-hour-form" disabled={mutation.isPending}>{mutation.isPending ? '正在重算…' : '确认调整'}</button>}>
    <form id="adjust-work-hour-form" className="form-grid" onSubmit={submit}>
      {detail && <div className="confirmation-facts"><span>当前有效课时<b>{formatCompactMinutes(detail.workHourRecord.countedMinutes)}</b></span><span>当前绩效课时<b>{formatCompactMinutes(detail.workHourRecord.performanceMinutes)}</b></span></div>}
      <Field label="调整后有效课时（分钟）" hint="只能填写分钟；义务与绩效的划分由薪资规则自动计算。"><TextInput inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></Field>
      <Field label="调整原因" hint="原因会进入课时审计记录。"><TextArea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="例如：实际授课延长 15 分钟" /></Field>
      {error && <p className="form-submit-error" role="alert">{error}</p>}
    </form>
  </BottomSheet>
}
