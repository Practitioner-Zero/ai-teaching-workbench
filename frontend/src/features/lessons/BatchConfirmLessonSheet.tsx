import { ValueSelect } from "../../components/ThemedControls"
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { BatchConfirmLessonsRequest, BatchConfirmationPreviewResponse, LessonOutcome, LessonView } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { TextArea, TextInput, Field } from '../../components/FormControls'
import { formatCurrencyFen, formatDateTimeInput, newIdempotencyKey } from '../../lib/format'

const outcomes: Array<{ value: LessonOutcome; label: string }> = [
  { value: 'COMPLETED', label: '正常完成' },
  { value: 'MAKEUP', label: '补课' },
  { value: 'TRIAL', label: '试听' },
  { value: 'LEAVE', label: '请假' },
  { value: 'ABSENT', label: '缺席' },
  { value: 'CANCELLED', label: '取消' },
]

export function BatchConfirmLessonSheet({ lessons, workspaceId, timeZone, onClose }: { lessons: LessonView[]; workspaceId: string; timeZone: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [outcomeCode, setOutcomeCode] = useState<LessonOutcome>('COMPLETED')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<BatchConfirmationPreviewResponse>()
  const [error, setError] = useState<string>()
  const [durationOverrides, setDurationOverrides] = useState<Record<string, string>>({})
  const keyRef = useRef(newIdempotencyKey())

  useEffect(() => {
    if (lessons.length) {
      setOutcomeCode('COMPLETED'); setNote(''); setPreview(undefined); setError(undefined); setDurationOverrides(Object.fromEntries(lessons.map((lesson) => [lesson.id, String(lesson.plannedDurationMinutes)]))); keyRef.current = newIdempotencyKey()
    }
  }, [lessons])

  const request = (): BatchConfirmLessonsRequest => ({ items: lessons.map((lesson) => ({ lessonId: lesson.id, command: {
    expectedVersion: lesson.version,
    outcomeCode,
    actualDurationMinutes: ['LEAVE', 'ABSENT', 'CANCELLED'].includes(outcomeCode) ? 0 : Number(durationOverrides[lesson.id] ?? lesson.plannedDurationMinutes),
    actualAttendeeStudentIds: ['LEAVE', 'ABSENT', 'CANCELLED'].includes(outcomeCode) ? [] : lesson.participants.map((student) => student.id),
    teacherConfirmedHeadcount: ['LEAVE', 'ABSENT', 'CANCELLED'].includes(outcomeCode) ? 0 : lesson.participants.length,
    note: note.trim() || undefined,
  } })) })

  const previewMutation = useMutation({ mutationFn: () => lessonApi.previewBatchConfirmation(workspaceId, request()), onSuccess: (data) => { setPreview(data); setError(undefined) }, onError: (e) => setError(getRequestError(e).message) })
  const confirmMutation = useMutation({ mutationFn: () => lessonApi.confirmBatch(workspaceId, request(), keyRef.current), onSuccess: async (data) => {
    const dates = new Set(data.confirmations.map((item) => formatDateTimeInput(item.workHourRecord.accountingOccurredAt, timeZone).date))
    await Promise.all([
      ...[...dates].map((date) => queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId, date) })),
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'lessons-range'] }),
      ...data.confirmations.map((item) => queryClient.invalidateQueries({ queryKey: queryKeys.salaryMonth(workspaceId, item.monthSummary.month) })),
    ])
    onClose()
  }, onError: (e) => setError(getRequestError(e).message) })

  if (!lessons.length) return null
  const totalPay = preview?.items.reduce((sum, item) => sum + (item.preview.performancePay.amountFen ?? 0), 0) ?? 0
  return <BottomSheet open title="批量确认授课" description={`已选择 ${lessons.length} 节待确认课程`} onClose={() => { if (!previewMutation.isPending && !confirmMutation.isPending) onClose() }} footer={
    preview ? <><button className="secondary-button" type="button" onClick={() => setPreview(undefined)} disabled={confirmMutation.isPending}>返回修改</button><button className="primary-button" type="button" onClick={() => confirmMutation.mutate()} disabled={confirmMutation.isPending}>确认 {lessons.length} 节并入账</button></> : <button className="primary-button" type="button" onClick={() => previewMutation.mutate()} disabled={previewMutation.isPending}>查看逐节预览</button>
  }>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!preview ? <div className="form-grid"><Field label="统一授课结果"><ValueSelect value={outcomeCode} onValueChange={(next) => { setOutcomeCode(next as LessonOutcome); setPreview(undefined); keyRef.current = newIdempotencyKey() }}>{outcomes.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</ValueSelect></Field><Field label="统一备注（可选）"><TextArea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="例如：本批课程均按计划完成" /></Field><div className="batch-lesson-summary">{lessons.map((lesson) => <div key={lesson.id}><b>{lesson.subject.name}</b><span>{formatDateTimeInput(lesson.plannedStartAt, timeZone).date} · {lesson.participants.map((s) => s.displayName).join('、')}</span>{!['LEAVE', 'ABSENT', 'CANCELLED'].includes(outcomeCode) && <label className="batch-duration-field">实际分钟<TextInput type="number" min="1" max="720" value={durationOverrides[lesson.id] ?? lesson.plannedDurationMinutes} onChange={(event) => { setDurationOverrides((current) => ({ ...current, [lesson.id]: event.target.value })); setPreview(undefined); keyRef.current = newIdempotencyKey() }} /></label>}</div>)}</div></div> : <div className="batch-preview-list"><div className="batch-preview-total"><span>预计绩效课酬</span><b>{formatCurrencyFen(totalPay)}</b></div>{preview.items.map((item) => <article className="batch-preview-card" key={item.lessonId}><header><b>{item.preview.lesson.subject.name}</b><span>{formatDateTimeInput(item.preview.lesson.plannedStartAt, timeZone).date}</span></header><p>{item.preview.lesson.participants.map((s) => s.displayName).join('、')} · {item.preview.actualDurationMinutes} 分钟</p><div><span>义务 {item.preview.obligationMinutes} 分钟</span><span>绩效 {item.preview.performanceMinutes} 分钟</span><strong>{item.preview.performancePay.amountFen == null ? (item.preview.performancePay.blockReason ?? '无绩效') : formatCurrencyFen(item.preview.performancePay.amountFen)}</strong></div></article>)}</div>}
  </BottomSheet>
}
