import { DateTimeControl } from "../../components/ThemedControls"
import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { recurringScheduleApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { LessonView } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field } from '../../components/FormControls'

export function EndRecurringScheduleSheet({ lesson, workspaceId, defaultUntil, onClose }: { lesson?: LessonView; workspaceId: string; defaultUntil: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [effectiveUntil, setEffectiveUntil] = useState(defaultUntil)
  const [error, setError] = useState('')
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  useEffect(() => { if (lesson) { setEffectiveUntil(defaultUntil); setError(''); setSubmitError(undefined) } }, [defaultUntil, lesson])
  const mutation = useMutation({
    mutationFn: () => recurringScheduleApi.end(workspaceId, lesson!.recurringScheduleId!, effectiveUntil),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }); onClose() },
    onError: (requestError) => setSubmitError(getRequestError(requestError)),
  })
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!effectiveUntil) { setError('请选择结束日期。'); return }
    mutation.mutate()
  }
  return <BottomSheet open={Boolean(lesson)} title="结束后续周期课" description="保留结束日期当天及之前的课程，之后尚未确认的场次会标记为已取消。" onClose={mutation.isPending ? () => undefined : onClose} footer={<button className="primary-button" type="submit" form="end-recurring-form" disabled={mutation.isPending}>{mutation.isPending ? '正在结束…' : '确认结束周期'}</button>}>
    <form className="form-grid" id="end-recurring-form" onSubmit={submit} noValidate>
      {lesson && <div className="cancel-summary"><b>{lesson.subject.name}</b><span>{lesson.participants.map((student) => student.displayName).join('、')}</span></div>}
      <Field label="最后保留日期" hint="该日期当天的课程仍保留；从下一天起取消尚未确认的周期课程。" error={error}><DateTimeControl type="date" value={effectiveUntil} onValueChange={(next) => { setEffectiveUntil(next); setError('') }} /></Field>
      {submitError && <div className="inline-error"><b>{submitError.message}</b></div>}
    </form>
  </BottomSheet>
}
