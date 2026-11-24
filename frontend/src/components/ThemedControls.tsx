import { Children, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import * as Select from '@radix-ui/react-select'
import * as Popover from '@radix-ui/react-popover'
import { DayPicker } from 'react-day-picker'
import { zhCN } from 'react-day-picker/locale'
import { CalendarDays, Check, ChevronDown, Clock3, X } from 'lucide-react'
import 'react-day-picker/style.css'

interface ValueSelectProps {
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
  disabled?: boolean
  required?: boolean
  name?: string
  id?: string
  className?: string
  'aria-label'?: string
}

// An explicit value contract: no synthetic native ChangeEvent objects.
export function ValueSelect({ value, onValueChange, children, className, ...props }: ValueSelectProps) {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const token = useId()
  const options = Children.toArray(children).filter(isValidElement).map((child) => {
    const option = child.props as { value: string; children: ReactNode; disabled?: boolean }
    return option
  })
  // Radix reserves empty values for its placeholder. This is an internal UI token only.
  let emptyToken = token
  while (options.some((option) => option.value === emptyToken)) emptyToken += '_'
  const empty = options.find((option) => option.value === '')
  return <span className="themed-control" ref={(node) => { if (node) setContainer(node.closest<HTMLElement>('.app-shell')) }}>
    <Select.Root open={open} onOpenChange={setOpen} value={value} onValueChange={(next) => onValueChange(next === emptyToken ? '' : next)} disabled={props.disabled} required={props.required} name={props.name}>
      <Select.Trigger className={['select-input themed-select-trigger', className].filter(Boolean).join(' ')} id={props.id} aria-label={props['aria-label']}>
        <Select.Value placeholder={empty?.children ?? '请选择'} /><Select.Icon aria-hidden="true"><ChevronDown size={16} strokeWidth={2.2} /></Select.Icon>
      </Select.Trigger>
      <Select.Portal container={container}>
        <Select.Content className="themed-select-content" position="popper" sideOffset={6} collisionPadding={12} onEscapeKeyDown={(event) => { event.preventDefault(); setOpen(false) }}>
          <Select.ScrollUpButton className="themed-select-scroll"><ChevronDown size={15} className="is-up" aria-hidden="true" /></Select.ScrollUpButton>
          <Select.Viewport>
            {options.map((option) => <Select.Item className="themed-select-option" key={option.value} value={option.value === '' ? emptyToken : option.value} disabled={option.disabled}>
              <Select.ItemText>{option.children}</Select.ItemText><Select.ItemIndicator aria-hidden="true"><Check size={15} strokeWidth={2.4} /></Select.ItemIndicator>
            </Select.Item>)}
          </Select.Viewport>
          <Select.ScrollDownButton className="themed-select-scroll"><ChevronDown size={15} aria-hidden="true" /></Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  </span>
}

interface DateTimeControlProps {
  type: 'date' | 'time'
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  required?: boolean
  min?: string
  max?: string
  commitValidOnly?: boolean
  id?: string
  className?: string
  'aria-label'?: string
}

function readDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : undefined
}

function dateValue(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function DateTimeControl({ type, value, onValueChange, className, min, max, commitValidOnly = false, ...props }: DateTimeControlProps) {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const emittedValue = useRef(value)
  useEffect(() => {
    if (value !== emittedValue.current) setDraft(value)
    emittedValue.current = value
  }, [value])
  function update(next: string) {
    setDraft(next)
    const valid = type === 'date' ? !!readDate(next) : /^([01]\d|2[0-3]):[0-5]\d$/.test(next)
    if (commitValidOnly && !valid) return
    // Match native date/time semantics: incomplete input is not a business value.
    emittedValue.current = valid ? next : ''
    onValueChange(emittedValue.current)
  }
  const selected = type === 'date' ? readDate(value) : undefined
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  const [hour, minute] = validTime ? value.split(':') : ['', '']
  const [timeDraft, setTimeDraft] = useState({ hour, minute })
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const valid = !draft || (type === 'date' ? !!readDate(draft) : /^([01]\d|2[0-3]):[0-5]\d$/.test(draft))
    input.current?.setCustomValidity(!valid ? (type === 'date' ? '请输入有效日期，例如 2026-10-20。' : '请输入有效时间，例如 09:30。') : draft && ((min && draft < min) || (max && draft > max)) ? '请选择允许范围内的日期或时间。' : '')
  }, [draft, type, min, max])
  return <span className={['themed-control themed-datetime', className].filter(Boolean).join(' ')} ref={(node) => { if (node) setContainer(node.closest<HTMLElement>('.app-shell')) }}>
    <input ref={(node) => { input.current = node; if (node && !props['aria-label']) { const label = node.closest('.form-field')?.querySelector('.field-label')?.textContent; if (label) node.setAttribute('aria-label', label) } }} className="text-input" type="text" inputMode="text" value={draft} onChange={(event) => update(event.target.value)} onBlur={() => { if (commitValidOnly) setDraft(value) }} placeholder={type === 'date' ? '年-月-日' : '时:分'} pattern={type === 'date' ? '\d{4}-\d{2}-\d{2}' : '([01]\d|2[0-3]):[0-5]\d'} {...props} />
    <Popover.Root open={open} onOpenChange={(next) => { if (next) setTimeDraft({ hour, minute }); setOpen(next) }}>
      <Popover.Trigger className="themed-calendar-trigger" type="button" disabled={props.disabled} aria-label={type === 'date' ? '打开日期选择' : '打开时间选择'}>{type === 'date' ? <CalendarDays size={17} strokeWidth={2} aria-hidden="true" /> : <Clock3 size={17} strokeWidth={2} aria-hidden="true" />}</Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content className="themed-date-popover" sideOffset={8} collisionPadding={10} aria-label={type === 'date' ? '选择日期' : '选择时间'} onEscapeKeyDown={(event) => { event.preventDefault(); setOpen(false) }}>
          <header className="themed-popover-header">
            <div><span>{type === 'date' ? '日期' : '时间'}</span><b>{type === 'date' ? '选择上课日期' : '选择上课时间'}</b></div>
            <Popover.Close className="themed-popover-close" aria-label="关闭选择"><X size={16} strokeWidth={2.2} aria-hidden="true" /></Popover.Close>
          </header>
          {type === 'date' ? <DayPicker mode="single" locale={zhCN} autoFocus selected={selected} defaultMonth={selected} disabled={[...(min && readDate(min) ? [{ before: readDate(min)! }] : []), ...(max && readDate(max) ? [{ after: readDate(max)! }] : [])]} onSelect={(date) => { if (date) { update(dateValue(date)); setOpen(false) } }} />
            : <div className="themed-time-picker"><h3>上课时间</h3><div>
              <ValueSelect aria-label="小时" value={timeDraft.hour} onValueChange={(next) => setTimeDraft((current) => ({ ...current, hour: next }))}><option value="">时</option>{Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')).map((item) => <option key={item} value={item}>{item} 时</option>)}</ValueSelect>
              <ValueSelect aria-label="分钟" value={timeDraft.minute} onValueChange={(next) => setTimeDraft((current) => ({ ...current, minute: next }))}><option value="">分</option>{Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((item) => <option key={item} value={item}>{item} 分</option>)}</ValueSelect>
            </div><button type="button" className="primary-button" disabled={!timeDraft.hour || !timeDraft.minute} onClick={() => { update(timeDraft.hour + ':' + timeDraft.minute); setOpen(false) }}>完成</button></div>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </span>
}
