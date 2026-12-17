import { describe, expect, it } from 'vitest'
import { ROULETTE_BALL_TURNS, ROULETTE_TURNS } from '../../config'
import { WHEEL } from './rules'
import { numberAt, numberUnder, REST, SECTOR, spinPlan, THROW } from './spinPlan'

const NUMBERS = Array.from({ length: 37 }, (_, n) => n)
const mod360 = (a: number) => ((a % 360) + 360) % 360

describe('numberAt — лунка под углом колеса', () => {
  it('по порядку колеса: зеро наверху, 32 справа от него, 26 слева', () => {
    expect(numberAt(0)).toBe(0)
    expect(numberAt(SECTOR)).toBe(32)
    expect(numberAt(-SECTOR)).toBe(26)
    expect(numberAt(360 + 2 * SECTOR)).toBe(15)
  })

  it('в пределах своей лунки — то же число', () => {
    expect(numberAt(SECTOR * 0.4)).toBe(0)
    expect(numberAt(SECTOR * 0.6)).toBe(32)
  })

  it('каждое число колеса — в своей лунке', () => {
    WHEEL.forEach((n, i) => expect(numberAt(i * SECTOR)).toBe(n))
  })
})

describe('spinPlan — где встанут колесо и шарик', () => {
  it('для каждого из 37 чисел под конечным углом шарика — это число', () => {
    for (const n of NUMBERS) {
      const p = spinPlan(n)
      expect(numberAt(p.ball)).toBe(n)
      expect(numberUnder(p.wheel, p.wheel + p.ball)).toBe(n)
      expect(numberUnder(p.wheel, REST)).toBe(n)
    }
  })

  it('шарик ложится внизу колеса, пущен оттуда же', () => {
    for (const n of NUMBERS) {
      const p = spinPlan(n)
      expect(mod360(p.wheel + p.ball)).toBeCloseTo(REST, 6)
      expect(mod360(p.ballFrom)).toBeCloseTo(THROW, 6)
    }
  })

  it('колесо — по часовой не меньше полных оборотов; шарик — навстречу, не меньше своих оборотов', () => {
    for (const n of NUMBERS) {
      const p = spinPlan(n)
      expect(p.wheel).toBeGreaterThanOrEqual(ROULETTE_TURNS * 360)
      expect(p.wheel).toBeLessThan((ROULETTE_TURNS + 1) * 360)
      expect(p.ballTurns).toBe(ROULETTE_BALL_TURNS)
      expect(p.ballFrom - p.ball).toBeGreaterThanOrEqual(ROULETTE_BALL_TURNS * 360)
      expect(p.ballFrom - p.ball).toBeLessThan((ROULETTE_BALL_TURNS + 1) * 360)
    }
  })

  it('шарик падает с обода, потом ложится — до конца вращения', () => {
    const p = spinPlan(17)
    expect(p.drop).toBeGreaterThan(0)
    expect(p.settle).toBeGreaterThan(p.drop)
    expect(p.settle).toBeLessThanOrEqual(1)
  })

  it('одно число — один план; разные числа — разные углы колеса', () => {
    for (const n of NUMBERS) expect(spinPlan(n)).toEqual(spinPlan(n))
    const wheels = new Set(NUMBERS.map((n) => spinPlan(n).wheel.toFixed(6)))
    expect(wheels.size).toBe(37)
  })

  it('числа нет на колесе — ошибка', () => {
    expect(() => spinPlan(37)).toThrow(RangeError)
    expect(() => spinPlan(-1)).toThrow(RangeError)
  })
})
