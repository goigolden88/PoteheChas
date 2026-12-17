import { describe, expect, it } from 'vitest'
import { ROULETTE_BALL_HOPS, ROULETTE_SPIN_MS } from '../../config'
import { seeded } from '../../random'
import { spin, WHEEL } from './rules'
import { FRAME_MS, frameTimes, LONG_SPIN, NORMAL_SPIN, numberAt, numberUnder, pose, REST, SECTOR, spinPlan, type SpinPlan, type SpinSpeed } from './spinPlan'

const NUMBERS = Array.from({ length: 37 }, (_, n) => n)
const SPEEDS: [string, SpinSpeed][] = [
  ['обычное', NORMAL_SPIN],
  ['долгое', LONG_SPIN],
]
const mod360 = (a: number) => ((a % 360) + 360) % 360
// Разница углов по кругу: 359,99° и 0° — рядом
const gap = (a: number, b: number) => Math.min(mod360(a - b), 360 - mod360(a - b))

// Наибольший поворот колеса и шарика (на экране) между соседними кадрами 60 Гц за всё вращение
function steps(plan: SpinPlan): { wheel: number; ball: number } {
  let wheel = 0
  let ball = 0
  for (let t = 0; t < plan.ms; t += FRAME_MS) {
    const a = pose(plan, t)
    const b = pose(plan, t + FRAME_MS)
    wheel = Math.max(wheel, Math.abs(b.wheel - a.wheel))
    ball = Math.max(ball, Math.abs(b.ball - a.ball))
  }
  return { wheel, ball }
}

// Скорость шарика на экране, градусы за кадр, в миг t
const ballStep = (plan: SpinPlan, t: number) => Math.abs(pose(plan, t + FRAME_MS / 2).ball - pose(plan, t - FRAME_MS / 2).ball)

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
  for (const [name, speed] of SPEEDS) {
    it(`${name}: для каждого из 37 чисел шарик в конце — над лункой этого числа, внизу колеса`, () => {
      for (const n of NUMBERS) {
        const p = spinPlan(n, speed)
        const end = pose(p, p.ms)
        expect(numberAt(p.ball)).toBe(n)
        expect(numberUnder(end.wheel, end.ball)).toBe(n)
        expect(gap(end.ball, REST)).toBeCloseTo(0, 6)
        expect(gap(p.rest, p.ball)).toBeCloseTo(0, 6)
        expect(end.lift).toBe(0)
      }
    })
  }

  it('одно число — один план; разные числа — разные углы колеса', () => {
    for (const n of NUMBERS) expect(spinPlan(n)).toEqual(spinPlan(n))
    const wheels = new Set(NUMBERS.map((n) => mod360(spinPlan(n).wheel).toFixed(6)))
    expect(wheels.size).toBe(37)
  })

  it('одно зерно — одно число и при обычном, и при долгом вращении', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { number } = spin({ red: 10 }, seeded(seed))
      expect(spin({ red: 10 }, seeded(seed)).number).toBe(number)
      for (const [, speed] of SPEEDS) {
        const p = spinPlan(number, speed)
        const end = pose(p, p.ms)
        expect(numberUnder(end.wheel, end.ball)).toBe(number)
      }
    }
  })

  it('обычное: колесо 1,5–2 оборота, шарик по ободу 4–5 навстречу', () => {
    for (const n of NUMBERS) {
      const p = spinPlan(n)
      const turns = (p.wheel - p.wheelFrom) / 360
      expect(turns).toBeGreaterThanOrEqual(1.5)
      expect(turns).toBeLessThanOrEqual(2)
      const ballTurns = (pose(p, 0).ball - pose(p, p.dropAt).ball) / 360
      expect(ballTurns).toBeGreaterThanOrEqual(4)
      expect(ballTurns).toBeLessThanOrEqual(5)
    }
  })

  it('долгое: ≈ 30 с, шарик много оборотов по ободу, падает и отскакивает так же, как в обычном', () => {
    const long = spinPlan(17, LONG_SPIN)
    const normal = spinPlan(17)
    expect(long.ms).toBeGreaterThanOrEqual(25000)
    expect(long.ms).toBeLessThanOrEqual(35000)
    expect(long.travel / 360).toBeGreaterThanOrEqual(20)
    expect(long.ms - long.dropAt).toBe(normal.ms - normal.dropAt)
    expect(long.hops.map((h) => [h.span, h.ms, h.lift])).toEqual(normal.hops.map((h) => [h.span, h.ms, h.lift]))
  })

  for (const [name, speed] of SPEEDS) {
    it(`${name}: колесо в любой миг — не больше сектора за кадр, шарик — не больше двух (виден, не мелькает)`, () => {
      for (const n of [0, 17, 26, 32]) {
        const s = steps(spinPlan(n, speed))
        expect(s.wheel).toBeLessThanOrEqual(SECTOR)
        expect(s.ball).toBeLessThanOrEqual(2 * SECTOR)
      }
    })

    it(`${name}: шарик падает, пока ещё заметно бежит по ободу; колесо в это время крутится`, () => {
      const p = spinPlan(17, speed)
      expect(ballStep(p, p.dropAt - 1)).toBeGreaterThanOrEqual(3)
      expect(pose(p, p.dropAt).lift).toBe(1)
      expect(pose(p, p.dropAt + 1).lift).toBeLessThan(1)
      expect(pose(p, p.dropAt + 1).wheel).toBeLessThan(p.wheel)
    })

    it(`${name}: шарик без скачков — между кадрами сдвиг плавный, у падения и касаний тоже`, () => {
      const p = spinPlan(5, speed)
      for (const t of [p.dropAt, p.landAt, ...p.hops.map((h) => h.at), p.settleAt]) {
        const a = pose(p, t - 0.01)
        const b = pose(p, t + 0.01)
        expect(Math.abs(b.ball - a.ball)).toBeLessThan(0.05)
        expect(Math.abs(b.lift - a.lift)).toBeLessThan(0.01)
      }
    })

    it(`${name}: у лунок ${ROULETTE_BALL_HOPS.length} отскока вдоль обода; в лунке шарик перегородок не пересекает — только в отскоке, с подъёмом`, () => {
      for (const n of NUMBERS) {
        const p = spinPlan(n, speed)
        expect(p.hops.length).toBeGreaterThanOrEqual(2)
        expect(p.hops.length).toBeLessThanOrEqual(3)
        // касания — посередине лунки
        for (const h of p.hops) expect(mod360(h.from + SECTOR / 2) % SECTOR).toBeCloseTo(SECTOR / 2, 6)
        let prev = pose(p, p.landAt)
        for (let t = p.landAt; t <= p.ms; t += 0.5) {
          const now = pose(p, t)
          if (numberUnder(now.wheel, now.ball) !== numberUnder(prev.wheel, prev.ball)) {
            expect(Math.min(now.lift, prev.lift)).toBeGreaterThan(0.12)
          }
          prev = now
        }
        // лёг в лунку — дальше едет с колесом
        const settled = pose(p, p.settleAt)
        expect(numberUnder(settled.wheel, settled.ball)).toBe(n)
      }
    })
  }

  it('длительность — подбором из 3, 4, 5 с: при 3 с шарик мелькает, выбрано 4 с', () => {
    const at = (ms: number) => steps(spinPlan(17, { ...NORMAL_SPIN, ms }))
    expect(at(3000).ball).toBeGreaterThan(2 * SECTOR)
    for (const ms of [3000, 4000, 5000]) expect(at(ms).wheel).toBeLessThanOrEqual(SECTOR)
    for (const ms of [4000, 5000]) expect(at(ms).ball).toBeLessThanOrEqual(2 * SECTOR)
    expect(ROULETTE_SPIN_MS).toBe(4000)
  })

  it('кадры анимации: от начала до конца, не реже кадра экрана, с точными мигами падения и касаний', () => {
    const p = spinPlan(17)
    const times = frameTimes(p)
    expect(times[0]).toBe(0)
    expect(times[times.length - 1]).toBe(p.ms)
    for (let k = 1; k < times.length; k++) {
      expect(times[k]).toBeGreaterThan(times[k - 1])
      expect(times[k] - times[k - 1]).toBeLessThanOrEqual(FRAME_MS + 1e-9)
    }
    for (const t of [p.dropAt, p.landAt, p.settleAt]) expect(times).toContain(t)
  })

  it('числа нет на колесе — ошибка', () => {
    expect(() => spinPlan(37)).toThrow(RangeError)
    expect(() => spinPlan(-1)).toThrow(RangeError)
  })
})
