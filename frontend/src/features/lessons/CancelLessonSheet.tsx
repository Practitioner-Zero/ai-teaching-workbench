import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import type { LessonView } from '../../api/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea } from '../../components/FormControls'

export function CancelLessonSheet({ lesson, workspaceId, onClose, onSaved }: { lesson?: LessonView; workspaceId: string; onClose: () => void; onSaved: (lesson: LessonView) => void }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  useEffect(() => { if (lesson) { setReason(''); setError(''); setSubmitError(undefined) } }, [lesson])
  const mutation = useMutation({
    mutationFn: () => lessonApi.cancel(workspaceId, lesson!.id, { expectedVersion: lesson!.version, reason: reason.trim() }),
    onSuccess: async (saved) => { await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }); onSaved(saved); onClose() },
    onError: (requestError) => setSubmitError(getRequestError(requestError)),
  })
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!reason.trim()) { setError('请填写取消原因，方便后续核对。'); return }
    mutation.mutate()
  }
  return <BottomSheet open={Boolean(lesson)} title="取消这节课" description="课程会保留在日历中并标记为已取消，不会删除历史" onClose={mutation.isPending ? () => undefined : onClose} footer={<button className="danger-button" type="submit" form="cancel-lesson-form" disabled={mutation.isPending}>{mutation.isPending ? '正在取消…' : '确认取消课程'}</button>}>
    <form className="form-grid" id="cancel-lesson-form" onSubmit={submit} noValidate>
      {lesson && <div className="cancel-summary"><b>{lesson.subject.name}</b><span>{lesson.participants.map((student) => student.displayName).join('、')}</span></div>}
      <Field label="取消原因" hint="该原因不会参与计酬，只用于教师自己追溯。" error={error}><TextArea value={reason} maxLength={500} placeholder="例如：学生临时请假，后续另行补课" onChange={(event) => { setReason(event.target.value); setError('') }} /></Field>
      {submitError && <div className="inline-error"><b>{submitError.message}</b></div>}
    </form>
  </BottomSheet>
}
