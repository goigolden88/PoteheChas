import { describe, expect, it } from 'vitest'
import { ANIM_CARD_FLY, ANIM_CARD_STEP, ANIM_DEAL_MAX, BLACKJACK_DEALER_PAUSE } from '../config'
import { CARD_TIMING, flightsEnd, planFlights } from './flights'

describe('план полёта', () => {
  it('порядок — как ключи; первый сразу, дальше через шаг', () => {
    const plan = planFlights(['a', 'b', 'c', 'd'])
    expect(plan.map((f) => f.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(plan.map((f) => f.delay)).toEqual([0, ANIM_CARD_STEP, 2 * ANIM_CARD_STEP, 3 * ANIM_CARD_STEP])
    expect(plan.every((f) => f.duration === ANIM_CARD_FLY)).toBe(true)
  })

  it('раздача из четырёх карт — не дольше предела', () => {
    const plan = planFlights(['h0-0', 'd-0', 'h0-1', 'd-1'])
    expect(flightsEnd(plan)).toBeLessThanOrEqual(ANIM_DEAL_MAX)
    expect(ANIM_DEAL_MAX).toBeLessThanOrEqual(1200)
  })

  it('много карт — шаг короче, конец последнего не позже предела, задержки растут', () => {
    const keys = Array.from({ length: 12 }, (_, i) => `k${i}`)
    const plan = planFlights(keys, { duration: 400, step: 200, max: 1200 })
    expect(flightsEnd(plan)).toBeLessThanOrEqual(1200)
    for (let i = 1; i < plan.length; i++) expect(plan[i].delay).toBeGreaterThan(plan[i - 1].delay)
    expect(plan.every((f) => Number.isInteger(f.delay))).toBe(true)
  })

  it('одна карта — сразу; карта дилера садится до его следующей карты', () => {
    const [one] = planFlights(['d-2'])
    expect(one.delay).toBe(0)
    expect(flightsEnd([one])).toBeLessThan(BLACKJACK_DEALER_PAUSE)
  })

  it('пустой план — конец 0', () => {
    expect(planFlights([])).toEqual([])
    expect(flightsEnd([])).toBe(0)
  })

  it('конец — по самому позднему полёту, не по последнему в списке', () => {
    expect(flightsEnd([{ key: 'a', delay: 500, duration: 300 }, { key: 'b', delay: 0, duration: 100 }])).toBe(800)
  })

  it('полёт длиннее предела — все сразу, не с минусом', () => {
    const plan = planFlights(['a', 'b'], { ...CARD_TIMING, duration: 2000, max: 1000 })
    expect(plan.map((f) => f.delay)).toEqual([0, 0])
  })
})
