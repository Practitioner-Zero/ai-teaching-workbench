import { ValueSelect } from "./ThemedControls"
import { useRef, useState, type FormEvent } from 'react'
import { Plus, Sparkles, X } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { workspaceApi } from '../api/client'
import { getRequestError } from '../api/errors'
import type {
  BootstrapRequest,
  BottomSalaryStrategy,
  DurationBasis,
  HeadcountBasis,
  LessonOutcome,
  ThresholdStrategy,
} from '../api/types'
import { Field, TextArea, TextInput } from './FormControls'
import { newIdempotencyKey } from '../lib/format'
import { PAY_MODE_OPTIONS, type PayMode } from '../lib/compensationMode'
import { useWorkspace } from '../workspace/WorkspaceContext'
import { useAuth } from '../auth/AuthContext'

type ExceptionalOutcome = Exclude<LessonOutcome, 'COMPLETED'>

interface RateBandForm {
  id: string
  minHeadcount: string
  maxHeadcount: string
  hourlyRateYuan: string
}

interface OutcomePolicyForm {
  outcomeCode: ExceptionalOutcome
  countsTowardObligation: boolean
  eligibleForPerformance: boolean
}

interface BootstrapForm {
  timezone: string
  weekStartsOn: string
  students: string
  subjects: string
  monthlyBaseSalaryYuan: string
  monthlyObligationHours: string
  bottomSalaryStrategy: BottomSalaryStrategy
  shortfallDeductionPerHourYuan: string
  durationBasis: DurationBasis
  thresholdStrategy: ThresholdStrategy
  headcountBasis: HeadcountBasis
  oneToOneHourlyRateYuan: string
  rateBands: RateBandForm[]
  outcomePolicies: OutcomePolicyForm[]
}

const outcomeLabels: Record<ExceptionalOutcome, string> = {
  CANCELLED: '取消',
  LEAVE: '学生请假',
  ABSENT: '学生缺席',
  TRIAL: '试听',
  MAKEUP: '补课',
}

function firstDayOfCurrentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function newRateBand(minHeadcount = '', maxHeadcount = '', hourlyRateYuan = ''): RateBandForm {
  return { id: newIdempotencyKey(), minHeadcount, maxHeadcount, hourlyRateYuan }
}

function defaultForm(): BootstrapForm {
  return {
    timezone: 'Asia/Shanghai',
    weekStartsOn: '1',
    students: '',
    subjects: '',
    monthlyBaseSalaryYuan: '',
    monthlyObligationHours: '',
    bottomSalaryStrategy: 'FULL',
    shortfallDeductionPerHourYuan: '',
    durationBasis: 'ACTUAL',
    thresholdStrategy: 'SPLIT_BY_MINUTE',
    headcountBasis: 'ACTUAL_ATTENDANCE',
    oneToOneHourlyRateYuan: '',
    rateBands: [newRateBand('2', '3', '0'), newRateBand('4', '6', '0')],
    outcomePolicies: (['CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP'] as ExceptionalOutcome[])
      .map((outcomeCode) => ({ outcomeCode, countsTowardObligation: false, eligibleForPerformance: false })),
  }
}

export function WorkspaceRequired() {
  const { setWorkspaceId } = useWorkspace()
  const { refreshMe } = useAuth()
  const [form, setForm] = useState<BootstrapForm>(defaultForm)
  const [payMode, setPayMode] = useState<PayMode>('BASE_PLUS_OBLIGATION')
  const [errors, setErrors] = useState<Record<string, string>>({})

  function applyPayMode(nextMode: PayMode) {
    setPayMode(nextMode)
    setErrors({})
    setForm((current) => {
      if (nextMode === 'BASE_PLUS_OBLIGATION') {
        return {
          ...current,
          monthlyBaseSalaryYuan: current.monthlyBaseSalaryYuan === '0' ? '' : current.monthlyBaseSalaryYuan,
          monthlyObligationHours: current.monthlyObligationHours === '0' ? '' : current.monthlyObligationHours,
          oneToOneHourlyRateYuan: current.oneToOneHourlyRateYuan === '0' ? '' : current.oneToOneHourlyRateYuan,
          rateBands: current.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '' : b.hourlyRateYuan })),
        }
      }
      if (nextMode === 'BASE_PLUS_HOURLY') {
        return {
          ...current,
          monthlyBaseSalaryYuan: current.monthlyBaseSalaryYuan === '0' ? '' : current.monthlyBaseSalaryYuan,
          monthlyObligationHours: '0',
          bottomSalaryStrategy: 'FULL',
          oneToOneHourlyRateYuan: current.oneToOneHourlyRateYuan === '0' ? '' : current.oneToOneHourlyRateYuan,
          rateBands: current.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '' : b.hourlyRateYuan })),
        }
      }
      if (nextMode === 'HOURLY_ONLY') {
        return {
          ...current,
          monthlyBaseSalaryYuan: '0',
          monthlyObligationHours: '0',
          bottomSalaryStrategy: 'FULL',
          oneToOneHourlyRateYuan: current.oneToOneHourlyRateYuan === '0' ? '' : current.oneToOneHourlyRateYuan,
          rateBands: current.rateBands.map((b) => ({ ...b, hourlyRateYuan: b.hourlyRateYuan === '0' ? '' : b.hourlyRateYuan })),
        }
      }
      return {
        ...current,
        monthlyBaseSalaryYuan: '0',
        monthlyObligationHours: '0',
        bottomSalaryStrategy: 'FULL',
        oneToOneHourlyRateYuan: '0',
        rateBands: current.rateBands.map((b) => ({ ...b, hourlyRateYuan: '0' })),
      }
    })
  }
  const [submitError, setSubmitError] = useState<ReturnType<typeof getRequestError>>()
  const bootstrapKeyRef = useRef(newIdempotencyKey())
  const teacherExternalIdRef = useRef(newIdempotencyKey())

  const createMutation = useMutation({
    mutationFn: (request: BootstrapRequest) => workspaceApi.bootstrap(request, bootstrapKeyRef.current),
    onSuccess: async (bootstrap) => {
      await refreshMe()
      setWorkspaceId(bootstrap.workspace.id)
    },
    onError: (error) => setSubmitError(getRequestError(error)),
  })

  const busy = createMutation.isPending

  function handleSkipAndEnter() {
    if (busy) return
    setSubmitError(undefined)
    setErrors({})
    const starterRequest: BootstrapRequest = {
      teacherExternalId: teacherExternalIdRef.current,
      timezone: 'Asia/Shanghai',
      weekStartsOn: 1,
      students: [{ displayName: '示例学生', disambiguationNote: '可在「我的」里随时修改或归档' }],
      subjects: [{ name: '数学' }],
      compensationRule: {
        effectiveFrom: firstDayOfCurrentMonth(),
        monthlyBaseSalaryFen: 0,
        monthlyObligationMinutes: 0,
        bottomSalaryStrategy: 'FULL',
        shortfallDeductionPerHourFen: 0,
        durationBasis: 'ACTUAL',
        thresholdStrategy: 'SPLIT_BY_MINUTE',
        headcountBasis: 'ACTUAL_ATTENDANCE',
        oneToOneHourlyRateFen: 0,
        groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 0 }],
        outcomePolicies: (['CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP'] as ExceptionalOutcome[])
          .map((outcomeCode) => ({ outcomeCode, countsTowardObligation: false, eligibleForPerformance: false })),
      },
    }
    createMutation.mutate(starterRequest, {
      onSuccess: (bootstrap) => {
        try { localStorage.setItem('kejian.onboardingGuide:' + bootstrap.workspace.id, 'active') } catch { /* ignore */ }
      },
    })
  }

  function handleCreate(event: FormEvent) {
    event.preventDefault()
    setSubmitError(undefined)
    const validation = validateBootstrapForm(form, teacherExternalIdRef.current)
    setErrors(validation.errors)
    if (!validation.request) return
    createMutation.mutate(validation.request)
  }

  function updateRateBand(id: string, field: keyof Omit<RateBandForm, 'id'>, value: string) {
    setForm((current) => ({
      ...current,
      rateBands: current.rateBands.map((band) => band.id === id ? { ...band, [field]: value } : band),
    }))
    setErrors((current) => ({ ...current, rateBands: '' }))
  }

  function updateOutcomePolicy(outcomeCode: ExceptionalOutcome, field: 'countsTowardObligation' | 'eligibleForPerformance', value: boolean) {
    setForm((current) => ({
      ...current,
      outcomePolicies: current.outcomePolicies.map((policy) => policy.outcomeCode === outcomeCode
        ? { ...policy, [field]: value }
        : policy),
    }))
  }

  return (
    <section className="workspace-entry">
      <div className="entry-intro">
        <div className="entry-intro-kicker"><span>SETUP / KEXU</span><i>01 — 03</i></div>
        <h1>欢迎来到课序</h1>
        <p>可以先填好学生、科目与课酬规则；也可以先跳过直接逛逛，进去后再按引导一步步配齐。</p>
        <div className="entry-skip-banner">
          <div>
            <b>不想现在填表单？</b>
            <small>先用默认空配置进入工作台，首页会为你保留三步新手引导。</small>
          </div>
          <button className="secondary-button" type="button" disabled={busy} onClick={handleSkipAndEnter}>
            <Sparkles size={15} aria-hidden="true" />
            {busy ? '正在进入…' : '先跳过，直接体验'}
          </button>
        </div>
      </div>

      <form className="entry-panel setup-form" onSubmit={handleCreate} noValidate>
          <div className="setup-section">
            <div className="entry-section-heading"><span>01 / 03 · 教学对象</span><b>学生与科目</b><small>每行填写一项，后续排课直接选择。</small></div>
            <Field label="学生" error={errors.students} hint="支持多名学生，每行一名；可写成“姓名｜备注”。">
              <TextArea value={form.students} placeholder={'林同学｜钢琴基础\n周同学｜口语进阶'} onChange={(event) => { setForm((current) => ({ ...current, students: event.target.value })); setErrors((current) => ({ ...current, students: '' })) }} />
            </Field>
            <Field label="科目" error={errors.subjects} hint="每行一个科目，名称不能重复。">
              <TextArea value={form.subjects} placeholder={'钢琴指导\n口语训练'} onChange={(event) => { setForm((current) => ({ ...current, subjects: event.target.value })); setErrors((current) => ({ ...current, subjects: '' })) }} />
            </Field>
          </div>

          <div className="setup-section">
            <div className="entry-section-heading"><span>02 / 03 · 计薪方式</span><b>选择适合你的计薪模式</b><small>支持学校/单位底薪+基础课时、底薪+按节提成、私教纯课时费或仅记课时，后续可随时切换。</small></div>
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
            {(payMode === 'BASE_PLUS_OBLIGATION' || payMode === 'BASE_PLUS_HOURLY') && (
              <>
                <div className="form-row">
                  <Field label="月度底薪（元）" error={errors.monthlyBaseSalaryYuan}>
                    <TextInput type="number" min="0" step="0.01" inputMode="decimal" value={form.monthlyBaseSalaryYuan} onChange={(event) => setForm((current) => ({ ...current, monthlyBaseSalaryYuan: event.target.value }))} />
                  </Field>
                  {payMode === 'BASE_PLUS_OBLIGATION' && (
                    <Field label="义务课时（小时）" error={errors.monthlyObligationHours}>
                      <TextInput type="number" min="0" step="0.5" inputMode="decimal" value={form.monthlyObligationHours} onChange={(event) => setForm((current) => ({ ...current, monthlyObligationHours: event.target.value }))} />
                    </Field>
                  )}
                </div>
                {payMode === 'BASE_PLUS_OBLIGATION' && (
                  <>
                    <Field label="义务课时未满时的底薪处理">
                      <ValueSelect value={form.bottomSalaryStrategy} onValueChange={(next) => setForm((current) => ({ ...current, bottomSalaryStrategy: next as BottomSalaryStrategy }))}>
                        <option value="FULL">保留全额底薪，月底人工确认</option>
                        <option value="PROPORTIONAL">按已完成比例计算</option>
                        <option value="DEDUCT_BY_SHORTFALL_HOUR">按缺口小时扣减</option>
                        <option value="MANUAL">完全人工确认</option>
                      </ValueSelect>
                    </Field>
                    {form.bottomSalaryStrategy === 'DEDUCT_BY_SHORTFALL_HOUR' && (
                      <Field label="每缺口小时扣减（元）" error={errors.shortfallDeductionPerHourYuan}>
                        <TextInput type="number" min="0.01" step="0.01" inputMode="decimal" value={form.shortfallDeductionPerHourYuan} onChange={(event) => setForm((current) => ({ ...current, shortfallDeductionPerHourYuan: event.target.value }))} />
                      </Field>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          {payMode !== 'HOURS_ONLY' && (
          <div className="setup-section">
            <div className="entry-section-heading"><span>03 / 03 · 课时费标准</span><b>一对一与班课费率</b><small>{payMode === 'BASE_PLUS_OBLIGATION' ? '超出义务课时的部分按小时费率计算。' : '每节已确认课程均按对应小时费率直接计算课时费。'}</small></div>
            <Field label="一对一课酬（元 / 小时）" error={errors.oneToOneHourlyRateYuan}>
              <TextInput type="number" min="0" step="0.01" inputMode="decimal" value={form.oneToOneHourlyRateYuan} onChange={(event) => setForm((current) => ({ ...current, oneToOneHourlyRateYuan: event.target.value }))} />
            </Field>
            <fieldset className="rate-band-field">
              <legend>班课人数费率</legend>
              <div className="rate-band-header" aria-hidden="true"><span>人数从</span><span>人数到</span><span>元 / 小时</span><span /></div>
              <div className="rate-band-list">
                {form.rateBands.map((band) => (
                  <div className="rate-band-row" key={band.id}>
                    <TextInput aria-label="最少人数" type="number" min="1" inputMode="numeric" value={band.minHeadcount} onChange={(event) => updateRateBand(band.id, 'minHeadcount', event.target.value)} />
                    <TextInput aria-label="最多人数" type="number" min="1" inputMode="numeric" value={band.maxHeadcount} onChange={(event) => updateRateBand(band.id, 'maxHeadcount', event.target.value)} />
                    <TextInput aria-label="班课小时费率" type="number" min="0" step="0.01" inputMode="decimal" value={band.hourlyRateYuan} onChange={(event) => updateRateBand(band.id, 'hourlyRateYuan', event.target.value)} />
                    <button className="remove-row-button" type="button" aria-label="删除该费率档位" disabled={form.rateBands.length === 1} onClick={() => setForm((current) => ({ ...current, rateBands: current.rateBands.filter((item) => item.id !== band.id) }))}><X size={15} aria-hidden="true" /></button>
                  </div>
                ))}
              </div>
              {errors.rateBands && <span className="field-error" role="alert">{errors.rateBands}</span>}
              <button className="add-row-button" type="button" onClick={() => setForm((current) => ({ ...current, rateBands: [...current.rateBands, newRateBand()] }))}><Plus size={15} aria-hidden="true" />添加人数档位</button>
            </fieldset>
          </div>
          )}

          <details className="advanced-rules">
            <summary><span><b>高级计课规则</b><small>已按首版建议预选，可随时调整</small></span><i>展开</i></summary>
            <div className="advanced-rules-body">
              <Field label="计课时长口径">
                <ValueSelect value={form.durationBasis} onValueChange={(next) => setForm((current) => ({ ...current, durationBasis: next as DurationBasis }))}>
                  <option value="ACTUAL">按实际授课时长</option>
                  <option value="PLANNED">按计划排课时长</option>
                </ValueSelect>
              </Field>
              <Field label="跨过义务课时临界值时">
                <ValueSelect value={form.thresholdStrategy} onValueChange={(next) => setForm((current) => ({ ...current, thresholdStrategy: next as ThresholdStrategy }))}>
                  <option value="SPLIT_BY_MINUTE">按分钟拆分义务与绩效</option>
                  <option value="WHOLE_LESSON_OBLIGATION">整节计入义务课时</option>
                  <option value="WHOLE_LESSON_PERFORMANCE">整节计入绩效课时</option>
                  <option value="MANUAL">进入人工确认</option>
                </ValueSelect>
              </Field>
              <Field label="班课计费人数口径">
                <ValueSelect value={form.headcountBasis} onValueChange={(next) => setForm((current) => ({ ...current, headcountBasis: next as HeadcountBasis }))}>
                  <option value="ACTUAL_ATTENDANCE">按实际到课人数</option>
                  <option value="PLANNED">按计划排课人数</option>
                  <option value="TEACHER_CONFIRMED">按教师确认人数</option>
                </ValueSelect>
              </Field>
              <div className="outcome-policy-field">
                <div><b>异常课程怎么计</b><small>两项独立；均不勾选表示不计课时、不产生绩效。</small></div>
                <div className="policy-table">
                  <div className="policy-header"><span>结果</span><span>计入义务</span><span>可算绩效</span></div>
                  {form.outcomePolicies.map((policy) => (
                    <div className="policy-row" key={policy.outcomeCode}>
                      <b>{outcomeLabels[policy.outcomeCode]}</b>
                      <label><input type="checkbox" checked={policy.countsTowardObligation} onChange={(event) => updateOutcomePolicy(policy.outcomeCode, 'countsTowardObligation', event.target.checked)} /><span>计入</span></label>
                      <label><input type="checkbox" checked={policy.eligibleForPerformance} onChange={(event) => updateOutcomePolicy(policy.outcomeCode, 'eligibleForPerformance', event.target.checked)} /><span>计入</span></label>
                    </div>
                  ))}
                </div>
              </div>
              <div className="form-row">
                <Field label="时区">
                  <ValueSelect value={form.timezone} onValueChange={(next) => setForm((current) => ({ ...current, timezone: next }))}>
                    <option value="Asia/Shanghai">中国标准时间 (UTC+8)</option>
                    <option value="Asia/Hong_Kong">中国香港 (UTC+8)</option>
                    <option value="Asia/Taipei">中国台北 (UTC+8)</option>
                    <option value="Asia/Singapore">新加坡 (UTC+8)</option>
                    <option value="Asia/Tokyo">东京 (UTC+9)</option>
                    <option value="Europe/London">伦敦 (UTC+0)</option>
                    <option value="America/New_York">纽约 (UTC-5)</option>
                    <option value="America/Los_Angeles">洛杉矶 (UTC-8)</option>
                  </ValueSelect>
                </Field>
                <Field label="每周起始日">
                  <ValueSelect value={form.weekStartsOn} onValueChange={(next) => setForm((current) => ({ ...current, weekStartsOn: next }))}>
                    <option value="1">周一</option><option value="7">周日</option>
                  </ValueSelect>
                </Field>
              </div>
            </div>
          </details>

          {submitError && <SubmitError error={submitError} />}
          <div className="setup-submit">
            <span>初始规则自 {firstDayOfCurrentMonth()} 起生效</span>
            <button className="primary-button" type="submit" disabled={busy}>{createMutation.isPending ? '正在创建…' : '创建并进入工作台'}</button>
          </div>
      </form>
    </section>
  )
}

function SubmitError({ error }: { error: ReturnType<typeof getRequestError> }) {
  return <div className="inline-error" role="alert"><b>{error.message}</b>{error.traceId && <span>追踪编号：{error.traceId}</span>}</div>
}

function validateBootstrapForm(form: BootstrapForm, teacherExternalId: string): { errors: Record<string, string>; request?: BootstrapRequest } {
  const errors: Record<string, string> = {}
  const students = parseLines(form.students).map((line) => {
    const [displayName, ...noteParts] = line.split(/[|｜]/)
    const disambiguationNote = noteParts.join('｜').trim()
    return { displayName: displayName.trim(), ...(disambiguationNote ? { disambiguationNote } : {}) }
  }).filter((student) => student.displayName)
  const subjectNames = parseLines(form.subjects)
  const normalizedSubjects = new Set(subjectNames.map((name) => name.toLocaleLowerCase('zh-CN')))
  if (students.length === 0) errors.students = '至少填写 1 名学生。'
  if (subjectNames.length === 0) errors.subjects = '至少填写 1 个科目。'
  else if (normalizedSubjects.size !== subjectNames.length) errors.subjects = '科目名称不能重复。'

  const baseSalaryFen = yuanToFen(form.monthlyBaseSalaryYuan)
  const obligationHours = Number(form.monthlyObligationHours)
  const obligationMinutes = Number.isFinite(obligationHours) ? Math.round(obligationHours * 60) : NaN
  const oneToOneRateFen = yuanToFen(form.oneToOneHourlyRateYuan)
  if (baseSalaryFen === undefined) errors.monthlyBaseSalaryYuan = '请输入不小于 0 的底薪金额。'
  if (!Number.isFinite(obligationMinutes) || obligationMinutes < 0 || obligationMinutes % 1 !== 0) errors.monthlyObligationHours = '请输入有效的义务课时。'
  if (oneToOneRateFen === undefined) errors.oneToOneHourlyRateYuan = '请输入不小于 0 的一对一费率。'

  let shortfallDeductionFen = 0
  if (form.bottomSalaryStrategy === 'DEDUCT_BY_SHORTFALL_HOUR') {
    shortfallDeductionFen = yuanToFen(form.shortfallDeductionPerHourYuan) ?? 0
    if (shortfallDeductionFen <= 0) errors.shortfallDeductionPerHourYuan = '按缺口扣减时必须填写大于 0 的金额。'
  }

  const rateBands = form.rateBands.map((band) => ({
    minHeadcount: Number(band.minHeadcount),
    maxHeadcount: Number(band.maxHeadcount),
    hourlyRateFen: yuanToFen(band.hourlyRateYuan),
  }))
  const invalidBand = rateBands.some((band) => !Number.isInteger(band.minHeadcount) || band.minHeadcount <= 0
    || !Number.isInteger(band.maxHeadcount) || band.maxHeadcount < band.minHeadcount || band.hourlyRateFen === undefined)
  const sortedBands = [...rateBands].sort((left, right) => left.minHeadcount - right.minHeadcount)
  const overlaps = sortedBands.some((band, index) => index > 0 && sortedBands[index - 1].maxHeadcount >= band.minHeadcount)
  if (invalidBand) errors.rateBands = '每个档位都要填写有效人数范围和不小于 0 的费率。'
  else if (overlaps) errors.rateBands = '班课人数档位不能重叠。'

  if (Object.keys(errors).length > 0 || baseSalaryFen === undefined || oneToOneRateFen === undefined) return { errors }
  return {
    errors,
    request: {
      teacherExternalId,
      timezone: form.timezone.trim(),
      weekStartsOn: Number(form.weekStartsOn),
      students,
      subjects: subjectNames.map((name) => ({ name })),
      compensationRule: {
        effectiveFrom: firstDayOfCurrentMonth(),
        monthlyBaseSalaryFen: baseSalaryFen,
        monthlyObligationMinutes: obligationMinutes,
        bottomSalaryStrategy: form.bottomSalaryStrategy,
        shortfallDeductionPerHourFen: shortfallDeductionFen,
        durationBasis: form.durationBasis,
        thresholdStrategy: form.thresholdStrategy,
        headcountBasis: form.headcountBasis,
        oneToOneHourlyRateFen: oneToOneRateFen,
        groupRateBands: rateBands.map((band) => ({ ...band, hourlyRateFen: band.hourlyRateFen! })),
        outcomePolicies: form.outcomePolicies,
      },
    },
  }
}

function parseLines(value: string) {
  return value.split(/\r?\n|,/).map((line) => line.trim()).filter(Boolean)
}

function yuanToFen(value: string) {
  if (value.trim() === '') return undefined
  const yuan = Number(value)
  if (!Number.isFinite(yuan) || yuan < 0) return undefined
  return Math.round(yuan * 100)
}
