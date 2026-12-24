import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { detectPayMode, payModeLabel } from './compensationMode.ts'

describe('compensationMode', () => {
  it('detects BASE_PLUS_OBLIGATION when obligation hours > 0', () => {
    assert.equal(detectPayMode({
      monthlyBaseSalaryFen: 400000,
      monthlyObligationMinutes: 2400,
      oneToOneHourlyRateFen: 18000,
      groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 24000 }],
    }), 'BASE_PLUS_OBLIGATION')
    assert.equal(payModeLabel('BASE_PLUS_OBLIGATION'), '底薪 + 义务课时')
  })

  it('detects BASE_PLUS_HOURLY when base > 0 and obligation is 0', () => {
    assert.equal(detectPayMode({
      monthlyBaseSalaryFen: 300000,
      monthlyObligationMinutes: 0,
      oneToOneHourlyRateFen: 15000,
      groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 20000 }],
    }), 'BASE_PLUS_HOURLY')
  })

  it('detects HOURLY_ONLY when base and obligation are 0 but rate > 0', () => {
    assert.equal(detectPayMode({
      monthlyBaseSalaryFen: 0,
      monthlyObligationMinutes: 0,
      oneToOneHourlyRateFen: 18000,
      groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 0 }],
    }), 'HOURLY_ONLY')
  })

  it('detects HOURS_ONLY when base, obligation and all rates are 0', () => {
    assert.equal(detectPayMode({
      monthlyBaseSalaryFen: 0,
      monthlyObligationMinutes: 0,
      oneToOneHourlyRateFen: 0,
      groupRateBands: [{ minHeadcount: 2, maxHeadcount: 6, hourlyRateFen: 0 }],
    }), 'HOURS_ONLY')
  })
})
