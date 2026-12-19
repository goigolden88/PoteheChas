import { describe, expect, it } from 'vitest'
import { ANIM_ZERO_BURSTS, ANIM_ZERO_FADE, ANIM_ZERO_MS, ANIM_ZERO_SPARKS } from '../config'
import { BURST_AT, fireworksEnd, planFireworks, ZERO_TIMING } from './fireworks'

describe('план фейерверка зеро', () => {
  it('≈ 2,5 с; частиц — залпов × частиц в залпе из config.ts', () => {
    expect(ANIM_ZERO_MS).toBeGreaterThanOrEqual(2000)
    expect(ANIM_ZERO_MS).toBeLessThanOrEqual(3000)
    const plan = planFireworks()
    expect(plan).toHaveLength(ANIM_ZERO_BURSTS * ANIM_ZERO_SPARKS)
    expect(new Set(plan.map((s) => s.key)).size).toBe(plan.length)
  })

  it('без случайности: два плана одинаковы', () => {
    expect(planFireworks()).toEqual(planFireworks())
  })

  it('все частицы гаснут до ухода слоя', () => {
    expect(fireworksEnd(planFireworks())).toBeLessThanOrEqual(ANIM_ZERO_MS - ANIM_ZERO_FADE)
    const crowded = planFireworks({ ...ZERO_TIMING, bursts: 20 })
    expect(fireworksEnd(crowded)).toBeLessThanOrEqual(ZERO_TIMING.total - ZERO_TIMING.fade)
  })

  it('залпы по очереди: первый сразу, задержка растёт с номером залпа, внутри залпа одна', () => {
    const plan = planFireworks()
    const delays = Array.from({ length: ANIM_ZERO_BURSTS }, (_, b) => plan.filter((s) => s.burst === b).map((s) => s.delay))
    expect(delays[0][0]).toBe(0)
    for (const d of delays) expect(new Set(d).size).toBe(1)
    for (let b = 1; b < delays.length; b++) expect(delays[b][0]).toBeGreaterThan(delays[b - 1][0])
    expect(plan.every((s) => Number.isInteger(s.delay) && Number.isInteger(s.duration) && s.duration > 0)).toBe(true)
  })

  it('углы залпа — равномерно по кругу, у соседнего залпа сдвинуты на полшага', () => {
    const plan = planFireworks({ ...ZERO_TIMING, bursts: 2, sparks: 4 })
    expect(plan.filter((s) => s.burst === 0).map((s) => s.angle)).toEqual([0, 90, 180, 270])
    expect(plan.filter((s) => s.burst === 1).map((s) => s.angle)).toEqual([45, 135, 225, 315])
    expect(plan.map((s) => s.reach)).toEqual([1, 0.7, 1, 0.7, 1, 0.7, 1, 0.7])
  })

  it('залпы — на своих местах внутри слоя, частицы залпа — из одной точки', () => {
    const plan = planFireworks({ ...ZERO_TIMING, bursts: BURST_AT.length + 1 })
    for (const s of plan) {
      // не ближе 24 % от края: радиус залпа — до 18 % меньшей стороны окна, с искрой — в окне
      expect(s.x).toBeGreaterThanOrEqual(24)
      expect(s.x).toBeLessThanOrEqual(76)
      expect(s.y).toBeGreaterThanOrEqual(24)
      expect(s.y).toBeLessThanOrEqual(76)
      expect([s.x, s.y]).toEqual([...BURST_AT[s.burst % BURST_AT.length]])
    }
  })

  it('один залп — сразу; пустой план — конец 0; полёт длиннее всего — укорочен, не с минусом', () => {
    expect(planFireworks({ ...ZERO_TIMING, bursts: 1 }).every((s) => s.delay === 0)).toBe(true)
    expect(planFireworks({ ...ZERO_TIMING, bursts: 0 })).toEqual([])
    expect(fireworksEnd([])).toBe(0)
    const long = planFireworks({ ...ZERO_TIMING, duration: 10_000 })
    expect(long.every((s) => s.delay === 0 && s.duration === ZERO_TIMING.total - ZERO_TIMING.fade)).toBe(true)
  })
})
