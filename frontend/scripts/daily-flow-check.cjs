const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, filename) => {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    })
    module._compile(outputText, filename)
  }
}

const { LessonCard } = require(path.join(__dirname, '../src/components/LessonCard.tsx'))
const { confirmationResultTitle, describeCompensationBlock } = require(path.join(__dirname, '../src/lib/confirmationPresentation.ts'))
const { isCalendarDate, isCalendarMonth } = require(path.join(__dirname, '../src/lib/navigationDate.ts'))
const now = Date.parse('2026-10-13T04:00:00Z')
const scheduled = {
  id: 'lesson-test', subject: { id: 'subject-test', name: '数学' },
  lessonType: 'ONE_TO_ONE', participants: [{ id: 'student-test', displayName: '测试学生' }],
  plannedStartAt: '2026-10-13T05:00:00Z', plannedDurationMinutes: 60,
  status: 'SCHEDULED', source: 'MANUAL', version: 0,
}

function renderLesson(overrides = {}) {
  const originalNow = Date.now
  Date.now = () => now
  try {
    return renderToStaticMarkup(React.createElement(LessonCard, {
      lesson: { ...scheduled, ...overrides }, timeZone: 'Asia/Shanghai',
      onConfirm: () => {}, onOpenDetails: () => {},
    }))
  } finally {
    Date.now = originalNow
  }
}

test('future lessons are not offered as completed attendance', () => {
  const html = renderLesson()
  assert.match(html, /未开始/)
  assert.doesNotMatch(html, />确认授课<|>记录上课结果</)
})

test('ongoing lessons are distinct from ended lessons', () => {
  const html = renderLesson({ plannedStartAt: '2026-10-13T03:30:00Z' })
  assert.match(html, /进行中/)
  assert.doesNotMatch(html, />记录上课结果</)
})

test('ended lessons offer attendance recording at the end boundary', () => {
  const html = renderLesson({ plannedStartAt: '2026-10-13T03:00:00Z' })
  assert.match(html, /待记录/)
  assert.match(html, />记录上课结果</)
})

test('exception records remain visible without offering duplicate confirmation', () => {
  const html = renderLesson({ status: 'EXCEPTION_PENDING' })
  assert.match(html, /待处理/)
  assert.doesNotMatch(html, />记录上课结果</)
})

test('confirmed and cancelled lessons cannot be confirmed again', () => {
  for (const status of ['CONFIRMED', 'CANCELLED']) {
    assert.doesNotMatch(renderLesson({ status }), />确认授课<|>记录上课结果</)
  }
})

test('blocked calculations are never presented as settled income', () => {
  assert.equal(confirmationResultTitle({ workHourRecord: { status: 'PENDING' }, performancePay: { calculationStatus: 'BLOCKED' } }), '记录已保存，课时待核对')
  assert.equal(confirmationResultTitle({ workHourRecord: { status: 'ACTIVE' }, performancePay: { calculationStatus: 'BLOCKED' } }), '课时已记录，课酬待处理')
  assert.match(describeCompensationBlock('MANUAL_THRESHOLD_CONFIRMATION_REQUIRED'), /人工核对/)
  assert.match(describeCompensationBlock('FUTURE_REASON'), /FUTURE_REASON/)
  assert.equal(describeCompensationBlock('NONE'), undefined)
})

test('navigation dates reject invalid months and nonexistent days without crashing', () => {
  for (const value of ['2026-99-01', '2026-02-30', '2026-13-10', 'invalid', '0000-01-01']) assert.equal(isCalendarDate(value), false)
  assert.equal(isCalendarDate('2028-02-29'), true)
  assert.equal(isCalendarMonth('2026-12'), true)
  assert.equal(isCalendarMonth('2026-13'), false)
})
