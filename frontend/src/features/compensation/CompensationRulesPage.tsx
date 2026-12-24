import { ValueSelect, DateTimeControl } from "../../components/ThemedControls"
import { useMemo, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compensationRuleApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { BottomSalaryStrategy, CompensationRuleRequest, CompensationRuleView, DurationBasis, HeadcountBasis, LessonOutcome, ThresholdStrategy } from '../../api/types'
import { ErrorState, LoadingState } from '../../components/AsyncStates'
import { Field, TextInput } from '../../components/FormControls'
import { Header } from '../../components/Shell'
import { formatCurrencyFen, formatMinutes, newIdempotencyKey } from '../../lib/format'
import { detectPayMode, PAY_MODE_OPTIONS, payModeLabel, type PayMode } from '../../lib/compensationMode'
import { useWorkspace } from '../../workspace/WorkspaceContext'

type ExceptionalOutcome = Exclude<LessonOutcome, 'COMPLETED'>
interface RateBandForm { id: string; minHeadcount: string; maxHeadcount: string; hourlyRateYuan: string }
interface RuleForm {
  effectiveFrom: string
  monthlyBaseSalaryYuan: string
  monthlyObligationHours: string
  bottomSalaryStrategy: BottomSalaryStrategy
  shortfallDeductionPerHourYuan: string
  durationBasis: DurationBasis
  thresholdStrategy: ThresholdStrategy
  headcountBasis: HeadcountBasis
  oneToOneHourlyRateYuan: string
  rateBands: RateBandForm[]
  outcomePolicies: Array<{ outcomeCode: ExceptionalOutcome; countsTowardObligation: boolean; eligibleForPerformance: boolean }>
}

const outcomes: ExceptionalOutcome[] = ['CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP']
const outcomeLabels: Record<ExceptionalOutcome, string> = { CANCELLED: '取消', LEAVE: '学生请假', ABSENT: '学生缺席', TRIAL: '试听', MAKEUP: '补课' }

export function CompensationRulesPage() {
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string>()
  const rulesQuery = useQuery({ queryKey: workspaceId ? queryKeys.compensationRules(workspaceId) : ['rules', 'empty'], queryFn: () => compensationRuleApi.list(workspaceId!), enabled: Boolean(workspaceId) })
  const versions = rulesQuery.data?.versions ?? []
  const latest = versions[0]
  const current = useMemo(() => versions.find((rule) => rule.effectiveFrom <= today() && (!rule.effectiveUntil || rule.effectiveUntil >= today())) ?? latest, [latest, versions])
  const [form, setForm] = useState<RuleForm>(() => emptyForm())
  const [payMode, setPayMode] = useState<PayMode>('BASE_PLUS_OBLIGATION')

  const mutation = useMutation({
    mutationFn: (request: CompensationRuleRequest) => compensationRuleApi.create(workspaceId!, request),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.compensationRules(workspaceId!) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap(workspaceId!) }),
      ])
      setEditing(false); setErrors({}); setSubmitError(undefined)
    },
    onError: (error) => setSubmitError(getRequestError(error).message),
  })

  if (!workspaceId) return <ErrorState message="请先创建或连接教师工作区。" />
  if (rulesQuery.isPending) return <LoadingState label="正在读取薪资规则版本…" />
  if (rulesQuery.isError) { const error = getRequestError(rulesQuery.error); return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => rulesQuery.refetch()} /> }
  if (!current || !latest) return <ErrorState message="当前工作区没有薪资规则。" />

  const currentMode = detectPayMode(current)

  function applyPayMode(nextMode: PayMode) {
    setPayMode(nextMode)
    setErrors({})
    setForm((prev) => {
      if (nextMode === 'BASE_PLUS_OBLIGATION') {
        return {
          ...prev,
          monthlyBaseSalaryYuan: prev.monthlyBaseSalaryYuan === '0' ? '4000' : prev.monthlyBaseSalaryYuan,
          monthlyObligationHours: prev.monthlyObligationHours === '0' ? '40' : prev.monthlyObligationHours,
          oneToOneHourlyRateYuan: prev.oneToOneHourlyRateYuan === '0' ? '180' : prev.oneToOneHourlyRateYuan,
          rateBands: prev.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '240' : b.hourlyRateYuan })),
        }
      }
      if (nextMode === 'BASE_PLUS_HOURLY') {
        return {
          ...prev,
          monthlyBaseSalaryYuan: prev.monthlyBaseSalaryYuan === '0' ? '3000' : prev.monthlyBaseSalaryYuan,
          monthlyObligationHours: '0',
          bottomSalaryStrategy: 'FULL',
          oneToOneHourlyRateYuan: prev.oneToOneHourlyRateYuan === '0' ? '150' : prev.oneToOneHourlyRateYuan,
          rateBands: prev.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '200' : b.hourlyRateYuan })),
        }
      }
      if (nextMode === 'HOURLY_ONLY') {
        return {
          ...prev,
          monthlyBaseSalaryYuan: '0',
          monthlyObligationHours: '0',
          bottomSalaryStrategy: 'FULL',
          oneToOneHourlyRateYuan: prev.oneToOneHourlyRateYuan === '0' ? '180' : prev.oneToOneHourlyRateYuan,
          rateBands: prev.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '240' : b.hourlyRateYuan })),
        }
      }
      return {
        ...prev,
        monthlyBaseSalaryYuan: '0',
        monthlyObligationHours: '0',
        bottomSalaryStrategy: 'FULL',
        oneToOneHourlyRateYuan: '0',
        rateBands: prev.rateBands.map((b) => ({ ...b, hourlyRateYuan: '0' })),
      }
    })
  }

  function startCreate() { setForm(formFromRule(latest)); setPayMode(detectPayMode(latest)); setErrors({}); setSubmitError(undefined); setEditing(true) }
  function submit(event: FormEvent) { event.preventDefault(); const result = validate(form); setErrors(result.errors); setSubmitError(undefined); if (result.request) mutation.mutate(result.request) }
  function updateBand(id: string, field: keyof Omit<RateBandForm, 'id'>, value: string) { setForm((valueNow) => ({ ...valueNow, rateBands: valueNow.rateBands.map((band) => band.id === id ? { ...band, [field]: value } : band) })); setErrors((valueNow) => ({ ...valueNow, rateBands: '' })) }
  function updatePolicy(code: ExceptionalOutcome, field: 'countsTowardObligation' | 'eligibleForPerformance', checked: boolean) { setForm((valueNow) => ({ ...valueNow, outcomePolicies: valueNow.outcomePolicies.map((policy) => policy.outcomeCode === code ? { ...policy, [field]: checked } : policy) })) }

  return <>
    <Header title="薪资规则" subtitle="每次调整生成新版本，历史课时不会被重算" backTo="/settings" />
    {!editing ? <>
      <section className="rule-current-card">
        <div className="rule-current-top">
          <div>
            <span>EFFECTIVE · V{current.versionNumber} · {payModeLabel(currentMode)}</span>
            <b>{currentMode === 'HOURS_ONLY' ? '仅记课时' : current.monthlyBaseSalaryFen > 0 ? formatCurrencyFen(current.monthlyBaseSalaryFen) : '纯按课时计费'}</b>
            <small>{formatDateRange(current)}</small>
          </div>
          <i className="glass-version-pill">当前生效</i>
        </div>
        <dl>
          {current.monthlyObligationMinutes > 0 ? (
            <div><dt>义务课时</dt><dd>{formatMinutes(current.monthlyObligationMinutes)}</dd></div>
          ) : (
            <div><dt>计薪方式</dt><dd>{payModeLabel(currentMode)}</dd></div>
          )}
          <div><dt>一对一</dt><dd>{currentMode === 'HOURS_ONLY' ? '不计金额' : `${formatCurrencyFen(current.oneToOneHourlyRateFen)} / 小时`}</dd></div>
          <div><dt>班课档位</dt><dd>{currentMode === 'HOURS_ONLY' ? '按课时统计' : `${current.groupRateBands.length} 档`}</dd></div>
        </dl>
        <div className="rule-card-footer">
          <small>调整后从新月份生效，不影响历史课时</small>
          <button className="primary-button rule-create-button" type="button" onClick={startCreate}><Plus size={16} strokeWidth={2.2} aria-hidden="true" />配置下期规则</button>
        </div>
      </section>
      {latest.id !== current.id && <section className="rule-next-strip"><span>下期规则 V{latest.versionNumber}</span><b>{latest.effectiveFrom} 生效</b></section>}
      <section className="rule-history">
        <div className="catalog-group-heading"><div><span>HISTORY</span><h2>版本记录</h2></div><b>{versions.length}</b></div>
        <div className="rule-history-list">
          {versions.map((rule) => {
            const ruleMode = detectPayMode(rule)
            return (
              <article key={rule.id}>
                <div><b>V{rule.versionNumber}</b><span>{formatDateRange(rule)}</span></div>
                <strong>{ruleMode === 'HOURS_ONLY' ? '仅记课时' : rule.monthlyBaseSalaryFen > 0 ? formatCurrencyFen(rule.monthlyBaseSalaryFen) : '纯课时费'}</strong>
                <small>{rule.monthlyObligationMinutes > 0 ? `义务 ${formatMinutes(rule.monthlyObligationMinutes)} · ` : `${payModeLabel(ruleMode)} · `}一对一 {formatCurrencyFen(rule.oneToOneHourlyRateFen)}/小时</small>
              </article>
            )
          })}
        </div>
      </section>
    </> : <form className="rule-editor" onSubmit={submit} noValidate>
      <section className="setup-section">
        <div className="entry-section-heading"><span>01 / 03 · 生效月份与计薪方式</span><b>选择你的计薪模式</b><small>不同机构与兼职老师可按需切换，原有义务课时逻辑保持不变。</small></div>
        <div className="pay-mode-grid" role="radiogroup" aria-label="选择计薪模式">
          {PAY_MODE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={payMode === option.id}
              className={`pay-mode-card${payMode === option.id ? ' is-active' : ''}`}
              onClick={() => applyPayMode(option.id)}
            >
              <div className="pay-mode-card-head">
                <b>{option.title}</b>
                <span>{option.badge}</span>
              </div>
              <small>{option.subtitle}</small>
            </button>
          ))}
        </div>
        <Field label="生效日期（自然月 1 日）" error={errors.effectiveFrom}><DateTimeControl type="date" value={form.effectiveFrom} onValueChange={(next) => setForm({ ...form, effectiveFrom: next })} /></Field>
      </section>
      {(payMode === 'BASE_PLUS_OBLIGATION' || payMode === 'BASE_PLUS_HOURLY') && (
        <section className="setup-section">
          <div className="entry-section-heading"><span>02 / 03 · 固定薪资</span><b>{payMode === 'BASE_PLUS_OBLIGATION' ? '底薪与义务课时' : '月度底薪（无义务课时门槛）'}</b></div>
          <div className="form-row">
            <Field label="月度底薪（元）" error={errors.monthlyBaseSalaryYuan}><TextInput type="number" min="0" step="0.01" value={form.monthlyBaseSalaryYuan} onChange={(event) => setForm({ ...form, monthlyBaseSalaryYuan: event.target.value })} /></Field>
            {payMode === 'BASE_PLUS_OBLIGATION' && (
              <Field label="义务课时（小时）" error={errors.monthlyObligationHours}><TextInput type="number" min="0" step="0.5" value={form.monthlyObligationHours} onChange={(event) => setForm({ ...form, monthlyObligationHours: event.target.value })} /></Field>
            )}
          </div>
          {payMode === 'BASE_PLUS_OBLIGATION' && (
            <>
              <Field label="义务课时未满时的底薪处理"><ValueSelect value={form.bottomSalaryStrategy} onValueChange={(next) => setForm({ ...form, bottomSalaryStrategy: next as BottomSalaryStrategy })}><option value="FULL">保留全额底薪，月底人工确认</option><option value="PROPORTIONAL">按已完成比例计算</option><option value="DEDUCT_BY_SHORTFALL_HOUR">按缺口小时扣减</option><option value="MANUAL">完全人工确认</option></ValueSelect></Field>
              {form.bottomSalaryStrategy === 'DEDUCT_BY_SHORTFALL_HOUR' && <Field label="每缺口小时扣减（元）" error={errors.shortfallDeductionPerHourYuan}><TextInput type="number" min="0.01" step="0.01" value={form.shortfallDeductionPerHourYuan} onChange={(event) => setForm({ ...form, shortfallDeductionPerHourYuan: event.target.value })} /></Field>}
            </>
          )}
        </section>
      )}
      {payMode !== 'HOURS_ONLY' && (
        <section className="setup-section"><div className="entry-section-heading"><span>{payMode === 'HOURLY_ONLY' ? '02 / 02' : '03 / 03'} · 课时费标准</span><b>一对一与班课费率</b></div><Field label="一对一课酬（元 / 小时）" error={errors.oneToOneHourlyRateYuan}><TextInput type="number" min="0" step="0.01" value={form.oneToOneHourlyRateYuan} onChange={(event) => setForm({ ...form, oneToOneHourlyRateYuan: event.target.value })} /></Field><fieldset className="rate-band-field"><legend>班课人数费率</legend><div className="rate-band-header"><span>人数从</span><span>人数到</span><span>元 / 小时</span><span /></div><div className="rate-band-list">{form.rateBands.map((band) => <div className="rate-band-row" key={band.id}><TextInput aria-label="最少人数" type="number" min="1" value={band.minHeadcount} onChange={(event) => updateBand(band.id, 'minHeadcount', event.target.value)} /><TextInput aria-label="最多人数" type="number" min="1" value={band.maxHeadcount} onChange={(event) => updateBand(band.id, 'maxHeadcount', event.target.value)} /><TextInput aria-label="班课小时费率" type="number" min="0" step="0.01" value={band.hourlyRateYuan} onChange={(event) => updateBand(band.id, 'hourlyRateYuan', event.target.value)} /><button className="remove-row-button" type="button" aria-label="删除该费率档位" disabled={form.rateBands.length === 1} onClick={() => setForm({ ...form, rateBands: form.rateBands.filter((item) => item.id !== band.id) })}><X size={15} aria-hidden="true" /></button></div>)}</div>{errors.rateBands && <span className="field-error">{errors.rateBands}</span>}<button className="add-row-button" type="button" onClick={() => setForm({ ...form, rateBands: [...form.rateBands, newBand()] })}><Plus size={15} aria-hidden="true" />添加人数档位</button></fieldset></section>
      )}
      <details className="advanced-rules"><summary><span><b>高级计课规则</b><small>时长、临界值、人数及异常课程口径</small></span><i>展开</i></summary><div className="advanced-rules-body"><Field label="计课时长口径"><ValueSelect value={form.durationBasis} onValueChange={(next) => setForm({ ...form, durationBasis: next as DurationBasis })}><option value="ACTUAL">按实际授课时长</option><option value="PLANNED">按计划排课时长</option></ValueSelect></Field><Field label="跨过义务课时临界值时"><ValueSelect value={form.thresholdStrategy} onValueChange={(next) => setForm({ ...form, thresholdStrategy: next as ThresholdStrategy })}><option value="SPLIT_BY_MINUTE">按分钟拆分义务与绩效</option><option value="WHOLE_LESSON_OBLIGATION">整节计入义务课时</option><option value="WHOLE_LESSON_PERFORMANCE">整节计入绩效课时</option><option value="MANUAL">进入人工确认</option></ValueSelect></Field><Field label="班课计费人数口径"><ValueSelect value={form.headcountBasis} onValueChange={(next) => setForm({ ...form, headcountBasis: next as HeadcountBasis })}><option value="ACTUAL_ATTENDANCE">按实际到课人数</option><option value="PLANNED">按计划排课人数</option><option value="TEACHER_CONFIRMED">按教师确认人数</option></ValueSelect></Field><div className="outcome-policy-field"><div><b>异常课程怎么计</b><small>均不勾选表示不计课时、不产生绩效。</small></div><div className="policy-table"><div className="policy-header"><span>结果</span><span>计入义务</span><span>可算绩效</span></div>{form.outcomePolicies.map((policy) => <div className="policy-row" key={policy.outcomeCode}><b>{outcomeLabels[policy.outcomeCode]}</b><label><input type="checkbox" checked={policy.countsTowardObligation} onChange={(event) => updatePolicy(policy.outcomeCode, 'countsTowardObligation', event.target.checked)} /><span>计入</span></label><label><input type="checkbox" checked={policy.eligibleForPerformance} onChange={(event) => updatePolicy(policy.outcomeCode, 'eligibleForPerformance', event.target.checked)} /><span>计入</span></label></div>)}</div></div></div></details>
      {submitError && <p className="form-submit-error" role="alert">{submitError}</p>}<div className="rule-editor-actions"><button className="secondary-button" type="button" disabled={mutation.isPending} onClick={() => setEditing(false)}>取消</button><button className="primary-button" type="submit" disabled={mutation.isPending}>{mutation.isPending ? '正在保存…' : '保存新版本'}</button></div>
    </form>}
  </>
}

function emptyForm(): RuleForm { return { effectiveFrom: nextMonth(), monthlyBaseSalaryYuan: '', monthlyObligationHours: '', bottomSalaryStrategy: 'FULL', shortfallDeductionPerHourYuan: '', durationBasis: 'ACTUAL', thresholdStrategy: 'SPLIT_BY_MINUTE', headcountBasis: 'ACTUAL_ATTENDANCE', oneToOneHourlyRateYuan: '', rateBands: [newBand('2', '3', '')], outcomePolicies: outcomes.map((outcomeCode) => ({ outcomeCode, countsTowardObligation: false, eligibleForPerformance: false })) } }
function formFromRule(rule: CompensationRuleView): RuleForm { return { effectiveFrom: nextRuleMonth(rule.effectiveFrom), monthlyBaseSalaryYuan: fenToYuan(rule.monthlyBaseSalaryFen), monthlyObligationHours: String(rule.monthlyObligationMinutes / 60), bottomSalaryStrategy: rule.bottomSalaryStrategy, shortfallDeductionPerHourYuan: fenToYuan(rule.shortfallDeductionPerHourFen), durationBasis: rule.durationBasis, thresholdStrategy: rule.thresholdStrategy, headcountBasis: rule.headcountBasis, oneToOneHourlyRateYuan: fenToYuan(rule.oneToOneHourlyRateFen), rateBands: rule.groupRateBands.map((band) => newBand(String(band.minHeadcount), String(band.maxHeadcount), fenToYuan(band.hourlyRateFen))), outcomePolicies: outcomes.map((code) => rule.outcomePolicies.find((item) => item.outcomeCode === code) ?? { outcomeCode: code, countsTowardObligation: false, eligibleForPerformance: false }) } }
function validate(form: RuleForm): { errors: Record<string, string>; request?: CompensationRuleRequest } { const errors: Record<string, string> = {}; if (!/^\d{4}-\d{2}-01$/.test(form.effectiveFrom)) errors.effectiveFrom = '生效日期必须是自然月 1 日。'; const base = yuanToFen(form.monthlyBaseSalaryYuan); const obligation = Number(form.monthlyObligationHours) * 60; const one = yuanToFen(form.oneToOneHourlyRateYuan); if (base === undefined) errors.monthlyBaseSalaryYuan = '请输入不小于 0 的底薪。'; if (!Number.isInteger(obligation) || obligation < 0) errors.monthlyObligationHours = '请输入有效的义务课时。'; if (one === undefined) errors.oneToOneHourlyRateYuan = '请输入不小于 0 的费率。'; let deduction = 0; if (form.bottomSalaryStrategy === 'DEDUCT_BY_SHORTFALL_HOUR') { deduction = yuanToFen(form.shortfallDeductionPerHourYuan) ?? 0; if (deduction <= 0) errors.shortfallDeductionPerHourYuan = '请输入大于 0 的扣减金额。' } const bands = form.rateBands.map((band) => ({ minHeadcount: Number(band.minHeadcount), maxHeadcount: Number(band.maxHeadcount), hourlyRateFen: yuanToFen(band.hourlyRateYuan) })); const invalid = bands.some((band) => !Number.isInteger(band.minHeadcount) || band.minHeadcount <= 0 || !Number.isInteger(band.maxHeadcount) || band.maxHeadcount < band.minHeadcount || band.hourlyRateFen === undefined); const sorted = [...bands].sort((a, b) => a.minHeadcount - b.minHeadcount); if (invalid) errors.rateBands = '请填写有效的人数范围和费率。'; else if (sorted.some((band, index) => index > 0 && sorted[index - 1].maxHeadcount >= band.minHeadcount)) errors.rateBands = '人数档位不能重叠。'; if (Object.keys(errors).length || base === undefined || one === undefined) return { errors }; return { errors, request: { effectiveFrom: form.effectiveFrom, monthlyBaseSalaryFen: base, monthlyObligationMinutes: obligation, bottomSalaryStrategy: form.bottomSalaryStrategy, shortfallDeductionPerHourFen: deduction, durationBasis: form.durationBasis, thresholdStrategy: form.thresholdStrategy, headcountBasis: form.headcountBasis, oneToOneHourlyRateFen: one, groupRateBands: bands.map((band) => ({ ...band, hourlyRateFen: band.hourlyRateFen! })), outcomePolicies: form.outcomePolicies } } }
function newBand(minHeadcount = '', maxHeadcount = '', hourlyRateYuan = ''): RateBandForm { return { id: newIdempotencyKey(), minHeadcount, maxHeadcount, hourlyRateYuan } }
function yuanToFen(value: string) { if (!value.trim()) return undefined; const amount = Number(value); return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : undefined }
function fenToYuan(value: number) { return (value / 100).toFixed(2).replace(/\.00$/, '') }
function today() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) }
function nextMonth() { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 2).padStart(2, '0')}-01` }
function nextRuleMonth(date: string) { const [year, month] = date.split('-').map(Number); const next = new Date(year, month, 1); return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01` }
function formatDateRange(rule: CompensationRuleView) { return rule.effectiveUntil ? `${rule.effectiveFrom} 至 ${rule.effectiveUntil}` : `${rule.effectiveFrom} 起` }
