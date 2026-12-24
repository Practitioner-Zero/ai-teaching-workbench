import { Fragment, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowUpRight, BookMarked, Check, Repeat, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { AgentCandidate, AgentCatalogMutationCandidate, AgentChatResponse, AgentConfirmationCandidate, AgentKnowledgeRuleCandidate, AgentLessonMutationCandidate, AgentRecurringScheduleCandidate } from '../../api/types'
import { formatCompactMinutes, formatTimeRange } from '../../lib/format'
import { currentDateTimeInTimeZone, isPastIso } from '../../lib/pastDate'

type KnowledgeSourceRef = NonNullable<AgentChatResponse['knowledgeSources']>[number]

function matchKnowledgeSource(rawTitle: string, sources?: KnowledgeSourceRef[]): KnowledgeSourceRef | undefined {
  if (!sources?.length) return undefined
  const normalized = rawTitle.trim()
  if (!normalized) return undefined
  const exact = sources.find((s) => s.title.trim() === normalized)
  if (exact) return exact
  return sources.find((s) => s.title.includes(normalized) || normalized.includes(s.title.trim()))
}

function renderWithCitations(text: string, sources: KnowledgeSourceRef[] | undefined, keyPrefix: string): ReactNode {
  if (!sources?.length || !text.includes('《')) return text
  const parts = text.split(/((?:规则)?《[^》\n]{1,120}》)/g)
  if (parts.length === 1) return text
  return parts.map((segment, idx) => {
    const match = /^(?:规则)?《([^》\n]{1,120})》$/.exec(segment)
    if (!match) return <Fragment key={`${keyPrefix}-${idx}`}>{segment}</Fragment>
    const matched = matchKnowledgeSource(match[1], sources)
    if (!matched) return <Fragment key={`${keyPrefix}-${idx}`}>{segment}</Fragment>
    return (
      <Link
        key={`${keyPrefix}-${idx}`}
        className="agent-rule-citation-link"
        to={`/settings/knowledge-rules?ruleId=${encodeURIComponent(matched.ruleId)}`}
        title={`点击跳转到教学知识库查看：${matched.title}`}
        onClick={(event) => event.stopPropagation()}
      >
        <BookMarked size={11.5} aria-hidden="true" />
        <span>{segment}</span>
        <ArrowUpRight size={11} aria-hidden="true" />
      </Link>
    )
  })
}

export function formatAgentAnswer(answer: string, knowledgeSources?: KnowledgeSourceRef[]) {
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, partIndex) =>
      part.startsWith('**') && part.endsWith('**')
        ? <strong key={partIndex}>{renderWithCitations(part.slice(2, -2), knowledgeSources, `b${partIndex}`)}</strong>
        : <Fragment key={partIndex}>{renderWithCitations(part, knowledgeSources, `t${partIndex}`)}</Fragment>,
    )
  const lines = answer.split('\n')
  const blocks = []
  const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
  for (let index = 0; index < lines.length;) {
    const line = lines[index]
    if (!line.trim()) { index++; continue }
    if (line.includes('|') && lines[index + 1] && cells(lines[index + 1]).every((cell) => /^:?-{3,}:?$/.test(cell))) {
      const start = index
      const headings = cells(line)
      const rows = []
      index += 2
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) rows.push(cells(lines[index++]))
      blocks.push(<div className="agent-table-scroll" key={start} role="region" aria-label="回复表格，可左右滚动" tabIndex={0}><table><thead><tr>{headings.map((cell, col) => <th key={col}>{inline(cell)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{headings.map((_, col) => <td key={col}>{inline(row[col] ?? '')}</td>)}</tr>)}</tbody></table></div>)
    } else if (/^\s*(?:[-*+] |\d+\. )/.test(line)) {
      const start = index
      const ordered = /^\s*\d+\. /.test(line)
      const items = []
      const pattern = ordered ? /^\s*\d+\. / : /^\s*[-*+] /
      while (index < lines.length && pattern.test(lines[index])) items.push(<li key={index}>{inline(lines[index++].replace(pattern, ''))}</li>)
      blocks.push(ordered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>)
    } else {
      blocks.push(<p key={index}>{inline(line.replace(/^#{1,6}\s+/, ''))}</p>)
      index++
    }
  }
  return blocks
}

function CandidateBadge({ executed, kind = 'default' }: { executed: boolean; kind?: 'default' | 'warning' | 'recurring' }) {
  if (executed) return <i className="candidate-icon-badge is-done" aria-hidden="true"><Check size={15} strokeWidth={2.4} /></i>
  if (kind === 'warning') return <i className="candidate-icon-badge is-warn" aria-hidden="true"><AlertCircle size={15} strokeWidth={2.1} /></i>
  if (kind === 'recurring') return <i className="candidate-icon-badge" aria-hidden="true"><Repeat size={15} strokeWidth={2.1} /></i>
  return <i className="candidate-icon-badge" aria-hidden="true"><Sparkles size={15} strokeWidth={2.1} /></i>
}

export function CandidateCard({ candidate, isPending, onExecute }: { candidate: AgentCandidate; isPending: boolean; onExecute: () => void }) {
  if (candidate.kind === 'LESSON_MUTATION') return <LessonMutationCandidateCard candidate={candidate} isPending={isPending} onExecute={onExecute} />
  if (candidate.kind === 'KNOWLEDGE_RULE') return <KnowledgeRuleCandidateCard candidate={candidate} isPending={isPending} onExecute={onExecute} />
  if (candidate.kind === 'CATALOG') return <CatalogCandidateCard candidate={candidate} isPending={isPending} onExecute={onExecute} />
  if (candidate.kind === 'RECURRING') return <RecurringCandidateCard candidate={candidate} isPending={isPending} onExecute={onExecute} />
  if (candidate.kind === 'CONFIRMATION') return <ConfirmationCandidateCard candidate={candidate} isPending={isPending} onExecute={onExecute} />
  const { preview } = candidate
  const [confirmingPast, setConfirmingPast] = useState(false)
  if (!preview) return null
  const students = preview.participants.map((student) => student.displayName).join('、')
  const isExecuted = candidate.status === 'EXECUTED'
  const isPast = !isExecuted && isPastIso(preview.plannedStartAt)
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>排课建议</small><h2>{isExecuted ? '排课已创建' : isPast ? '待二次确认（过往日期）' : '待你确认的排课'}</h2></span><CandidateBadge executed={isExecuted} kind={isPast ? 'warning' : 'default'} /></div>
    <dl>
      <div><dt>课程</dt><dd>{preview.subject.name} · {preview.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</dd></div>
      <div><dt>学生</dt><dd>{students}</dd></div>
      <div><dt>时间</dt><dd>{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(preview.plannedStartAt))} {formatTimeRange(preview.plannedStartAt, preview.plannedDurationMinutes, 'Asia/Shanghai')}</dd></div>
      <div><dt>时长</dt><dd>{formatCompactMinutes(preview.plannedDurationMinutes)}</dd></div>
    </dl>
    {!isExecuted && (isPast ? (() => {
      const now = currentDateTimeInTimeZone()
      return (
        <div className="glass-confirm-inline is-warning" role="region" aria-label="补录过往排课二次确认">
          <b>{confirmingPast ? '请二次确认：补录过往课程' : `提醒：时间早于当前（今天 ${now.date} ${now.time}）`}</b>
          <p>请核对是否填错日期或时间；如果是补录已上完但忘记登记的课程，请点击二次确认创建。</p>
          <div>
            {confirmingPast ? <>
              <button className="secondary-button compact" type="button" disabled={isPending} onClick={() => setConfirmingPast(false)}>暂不创建</button>
              <button className="primary-button compact" type="button" disabled={isPending} onClick={onExecute}>{isPending ? '正在创建…' : '确认补录排课'}</button>
            </> : <button className="primary-button compact" type="button" disabled={isPending} onClick={() => setConfirmingPast(true)}>确认是补录课程</button>}
          </div>
        </div>
      )
    })() : <><p>已通过当前学生、科目和时间冲突校验；确认时会再次校验。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending}>{isPending ? '正在创建…' : '确认创建排课'}</button></>)}
  </section>
}

function LessonMutationCandidateCard({ candidate, isPending, onExecute }: { candidate: AgentLessonMutationCandidate; isPending: boolean; onExecute: () => void }) {
  const preview = candidate.preview
  const [confirmingPast, setConfirmingPast] = useState(false)
  if (!preview) return null
  const isCancel = preview.type === 'CANCEL'
  const isExecuted = candidate.status === 'EXECUTED'
  const isPastUpdate = !isExecuted && !isCancel && isPastIso(preview.after?.plannedStartAt)
  const beforeStudents = preview.before.participants.map((student) => student.displayName).join('、')
  const afterStudents = preview.after?.participants.map((student) => student.displayName).join('、')
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>课程调整</small><h2>{isExecuted ? (isCancel ? '课程已取消' : '课程已更新') : (isCancel ? '待你确认取消课程' : isPastUpdate ? '待二次确认（过往时间）' : '待你确认更新课程')}</h2></span><CandidateBadge executed={isExecuted} kind={isCancel || isPastUpdate ? 'warning' : 'default'} /></div>
    <dl>
      <div><dt>原课程</dt><dd>{preview.before.subject.name} · {beforeStudents}</dd></div>
      <div><dt>原时间</dt><dd>{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(preview.before.plannedStartAt))} {formatTimeRange(preview.before.plannedStartAt, preview.before.plannedDurationMinutes, 'Asia/Shanghai')} · {formatCompactMinutes(preview.before.plannedDurationMinutes)}</dd></div>
      {isCancel
        ? <div><dt>取消原因</dt><dd>{preview.reason}</dd></div>
        : <><div><dt>新课程</dt><dd>{preview.after?.subject.name} · {afterStudents}</dd></div><div><dt>新时间</dt><dd>{preview.after ? <>{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(preview.after.plannedStartAt))} {formatTimeRange(preview.after.plannedStartAt, preview.after.plannedDurationMinutes, 'Asia/Shanghai')} · {formatCompactMinutes(preview.after.plannedDurationMinutes)}</> : '课程信息未完整返回，请重新准备'}</dd></div></>}
    </dl>
    {!isExecuted && (isPastUpdate ? (() => {
      const now = currentDateTimeInTimeZone()
      return (
        <div className="glass-confirm-inline is-warning" role="region" aria-label="调整为过往时间二次确认">
          <b>{confirmingPast ? '请二次确认：将课程调整至过往时间' : `提醒：新时间早于当前（今天 ${now.date} ${now.time}）`}</b>
          <p>请确认不是说错日期或时间；如需调整为过往时间，请二次确认后提交。</p>
          <div>
            {confirmingPast ? <>
              <button className="secondary-button compact" type="button" disabled={isPending} onClick={() => setConfirmingPast(false)}>暂不提交</button>
              <button className="primary-button compact" type="button" disabled={isPending} onClick={onExecute}>{isPending ? '正在提交…' : '确认更新为过往时间'}</button>
            </> : <button className="primary-button compact" type="button" disabled={isPending} onClick={() => setConfirmingPast(true)}>确认调整至过往时间</button>}
          </div>
        </div>
      )
    })() : <><p>确认时会再次检查课程是否有变化及时间是否冲突；已记录的课程不能在这里修改。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending || (!isCancel && !preview.after)}>{isPending ? '正在提交…' : isCancel ? '确认取消课程' : '确认更新课程'}</button></>)}
  </section>
}

function KnowledgeRuleCandidateCard({ candidate, isPending, onExecute }: { candidate: AgentKnowledgeRuleCandidate; isPending: boolean; onExecute: () => void }) {
  const preview = candidate.preview
  if (!preview) return null
  const isExecuted = candidate.status === 'EXECUTED'
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>规则建议</small><h2>{isExecuted ? '规则已保存' : '待你确认的规则'}</h2></span><CandidateBadge executed={isExecuted} /></div>
    <dl>
      <div><dt>标题</dt><dd>{preview.title}</dd></div>
      <div><dt>规则</dt><dd>{preview.content}</dd></div>
    </dl>
    {!isExecuted && <><p>确认后助手会参考这条规则回答问题，不会改变已生效的薪资计算方式。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending}>{isPending ? '正在保存…' : '确认保存规则'}</button></>}
  </section>
}

function CatalogCandidateCard({ candidate, isPending, onExecute }: { candidate: AgentCatalogMutationCandidate; isPending: boolean; onExecute: () => void }) {
  const { preview } = candidate
  if (!preview) return null
  const isExecuted = candidate.status === 'EXECUTED'
  const action = preview.type.startsWith('CREATE') ? '新增' : preview.afterStatus === 'INACTIVE' ? '归档/停用' : '更新'
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>教学资料</small><h2>{isExecuted ? '教学资料已更新' : `待你确认的${preview.entityLabel}变更`}</h2></span><CandidateBadge executed={isExecuted} /></div>
    <dl>
      <div><dt>操作</dt><dd>{action}{preview.entityLabel}</dd></div>
      {preview.beforeDisplay && <div><dt>变更前</dt><dd>{preview.beforeDisplay}</dd></div>}
      <div><dt>变更后</dt><dd>{preview.afterDisplay}</dd></div>
      <div><dt>状态</dt><dd>{preview.beforeStatus ? `${statusLabel(preview.beforeStatus)} → ${statusLabel(preview.afterStatus)}` : statusLabel(preview.afterStatus)}</dd></div>
    </dl>
    {!isExecuted && <><p>确认后才会更新教学资料；排课、已确认课时和薪资记录不会被修改。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending}>{isPending ? '正在更新…' : `确认${action}`}</button></>}
  </section>
}

function statusLabel(status: string) {
  return status === 'ACTIVE' ? '启用' : '归档/停用'
}

function RecurringCandidateCard({ candidate, isPending, onExecute }: { candidate: AgentRecurringScheduleCandidate; isPending: boolean; onExecute: () => void }) {
  const { preview } = candidate
  const [confirmingPast, setConfirmingPast] = useState(false)
  if (!preview) return null
  const { schedule } = preview
  const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']
  const students = preview.participants.map((student) => student.displayName).join('、')
  const isExecuted = candidate.status === 'EXECUTED'
  const hasConflicts = schedule.conflicts.length > 0
  const pastCount = !isExecuted ? schedule.occurrences.filter((item) => isPastIso(item.plannedStartAt)).length : 0
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>周期排课</small><h2>{isExecuted ? '周期排课已创建' : hasConflicts ? '周期排课存在冲突' : pastCount > 0 ? '待二次确认（含过往日期）' : '待你确认的周期排课'}</h2></span><CandidateBadge executed={isExecuted} kind={hasConflicts || pastCount > 0 ? 'warning' : 'recurring'} /></div>
    <dl>
      <div><dt>课程</dt><dd>{preview.subject.name} · {preview.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</dd></div>
      <div><dt>学生</dt><dd>{students}</dd></div>
      <div><dt>周期</dt><dd>{schedule.effectiveFrom} 至 {schedule.effectiveUntil} · 每周{schedule.weekdays.map((day) => weekdayLabels[day - 1]).join('、')}</dd></div>
      <div><dt>生成课程</dt><dd>{schedule.occurrenceCount} 节 · {schedule.occurrences[0] ? `${formatTimeRange(schedule.occurrences[0].plannedStartAt, schedule.occurrences[0].plannedDurationMinutes, 'Asia/Shanghai')}（${formatCompactMinutes(schedule.occurrences[0].plannedDurationMinutes)} / 节）` : '暂无可创建的课程'}</dd></div>
    </dl>
    {hasConflicts
      ? <p>发现 {schedule.conflicts.length} 处时间冲突，请调整后重新生成候选。</p>
      : !isExecuted && (pastCount > 0 ? (() => {
        const now = currentDateTimeInTimeZone()
        return (
          <div className="glass-confirm-inline is-warning" role="region" aria-label="周期排课过往时间二次确认">
            <b>{confirmingPast ? '请二次确认：补录包含过往时间的周期课' : `提醒：含 ${pastCount} 节早于当前（今天 ${now.date} ${now.time}）`}</b>
            <p>请确认不是起止日期或时间填错；如果是补录往期课程，请二次确认后一次性创建 {schedule.occurrenceCount} 节课。</p>
            <div>
              {confirmingPast ? <>
                <button className="secondary-button compact" type="button" disabled={isPending} onClick={() => setConfirmingPast(false)}>暂不创建</button>
                <button className="primary-button compact" type="button" disabled={isPending || !schedule.occurrences.length} onClick={onExecute}>{isPending ? '正在创建…' : `确认补录 ${schedule.occurrenceCount} 节课`}</button>
              </> : <button className="primary-button compact" type="button" disabled={isPending || !schedule.occurrences.length} onClick={() => setConfirmingPast(true)}>确认是补录往期课程</button>}
            </div>
          </div>
        )
      })() : <><p>确认后会再次检查时间冲突，并一次性创建 {schedule.occurrenceCount} 节独立课程。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending || !schedule.occurrences.length}>{isPending ? '正在创建…' : `确认创建 ${schedule.occurrenceCount} 节课程`}</button></>)}
  </section>
}

function ConfirmationCandidateCard({ candidate, isPending, onExecute }: { candidate: AgentConfirmationCandidate; isPending: boolean; onExecute: () => void }) {
  const { preview } = candidate
  if (!preview) return null
  const attendees = preview.lesson.participants.filter((student) => preview.actualAttendeeStudentIds.includes(student.id)).map((student) => student.displayName).join('、') || '无到课学生'
  const isExecuted = candidate.status === 'EXECUTED'
  const amount = preview.performancePay.amountFen == null ? '待规则处理' : `¥${(preview.performancePay.amountFen / 100).toFixed(2)}`
  return <section className="agent-candidate-card">
    <div className="agent-candidate-heading"><span><small>课后记录</small><h2>{isExecuted ? '课后事实已提交' : '待你确认的课后事实'}</h2></span><CandidateBadge executed={isExecuted} /></div>
    <dl>
      <div><dt>课程</dt><dd>{preview.lesson.subject.name} · {preview.lesson.lessonType === 'ONE_TO_ONE' ? '一对一' : '班课'}</dd></div>
      <div><dt>到课</dt><dd>{attendees}</dd></div>
      <div><dt>实际时长</dt><dd>{formatCompactMinutes(preview.actualDurationMinutes)}</dd></div>
      <div><dt>计入课时</dt><dd>义务 {formatCompactMinutes(preview.obligationMinutes)} · 绩效 {formatCompactMinutes(preview.performanceMinutes)}</dd></div>
      <div><dt>绩效课酬预览</dt><dd>{amount}</dd></div>
    </dl>
    {!isExecuted && <><p>确认后会检查课程是否有变化，再按你的薪资规则计算课时与课酬。</p><button className="primary-button" type="button" onClick={onExecute} disabled={isPending}>{isPending ? '正在提交…' : '确认提交课后事实'}</button></>}
  </section>
}
