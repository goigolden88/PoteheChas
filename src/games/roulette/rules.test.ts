import { describe, expect, it } from 'vitest'
import { ROULETTE_BETS_MEDIUM, ROULETTE_BETS_SMALL } from '../../config'
import { seeded } from '../../random'
import {
  addChip,
  adjacent,
  betSize,
  betsTotal,
  colorOf,
  coversZero,
  spinCounts,
  zeroText,
  doubleBets,
  insideSpot,
  isSpot,
  OUTSIDE,
  parseSpin,
  partners,
  PAYOUTS,
  pickSpot,
  RED_NUMBERS,
  spin,
  spinPayout,
  spotKind,
  spotLabel,
  spotNumbers,
  spotPayout,
  WHEEL,
  wheelIndex,
  type Spot,
} from './rules'

// Каждая ставка таблицы: место, вид, выплата «к одному», число, которое выигрывает, и которое проигрывает
const TABLE: [Spot, string, number, number, number][] = [
  ['17', 'straight', 35, 17, 18],
  ['0', 'straight', 35, 0, 1],
  ['17-18', 'split', 17, 18, 19],
  ['14-17', 'split', 17, 14, 15],
  ['0-1', 'split', 17, 0, 2],
  ['0-2', 'split', 17, 2, 3],
  ['0-3', 'split', 17, 3, 1],
  ['1-2-3', 'street', 11, 2, 4],
  ['34-35-36', 'street', 11, 36, 33],
  ['0-1-2', 'street', 11, 1, 3],
  ['0-2-3', 'street', 11, 0, 1],
  ['1-2-4-5', 'corner', 8, 5, 3],
  ['32-33-35-36', 'corner', 8, 32, 34],
  ['0-1-2-3', 'corner', 8, 3, 4],
  ['1-2-3-4-5-6', 'line', 5, 6, 7],
  ['31-32-33-34-35-36', 'line', 5, 31, 30],
  ['dozen1', 'dozen', 2, 12, 13],
  ['dozen2', 'dozen', 2, 13, 25],
  ['dozen3', 'dozen', 2, 36, 24],
  ['column1', 'column', 2, 34, 35],
  ['column2', 'column', 2, 2, 3],
  ['column3', 'column', 2, 3, 1],
  ['red', 'red', 1, 1, 2],
  ['black', 'black', 1, 2, 1],
  ['even', 'even', 1, 36, 35],
  ['odd', 'odd', 1, 35, 36],
  ['low', 'low', 1, 18, 19],
  ['high', 'high', 1, 19, 18],
]

describe('рулетка: колесо', () => {
  it('37 разных чисел 0…36, красных 18', () => {
    expect(WHEEL).toHaveLength(37)
    expect(new Set(WHEEL).size).toBe(37)
    expect([...WHEEL].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i))
    expect(RED_NUMBERS).toHaveLength(18)
    expect(WHEEL.filter((n) => colorOf(n) === 'red')).toHaveLength(18)
    expect(WHEEL.filter((n) => colorOf(n) === 'black')).toHaveLength(18)
    expect(colorOf(0)).toBe('green')
  })

  it('порядок на колесе: зеро, 32, 15 … 26; место числа', () => {
    expect(WHEEL.slice(0, 3)).toEqual([0, 32, 15])
    expect(WHEEL[36]).toBe(26)
    expect(wheelIndex(0)).toBe(0)
    expect(wheelIndex(26)).toBe(36)
  })

  it('цвета соседей на колесе чередуются', () => {
    for (let i = 1; i < 36; i++) expect(colorOf(WHEEL[i])).not.toBe(colorOf(WHEEL[i + 1]))
  })
})

describe('рулетка: ставки и выплаты', () => {
  it.each(TABLE)('%s (%s, %i:1): выигрыш — ставка + выплата, проигрыш — 0', (spot, kind, pays, win, lose) => {
    expect(spotKind(spot)).toBe(kind)
    expect(PAYOUTS[spotKind(spot)!]).toBe(pays)
    expect(spotPayout(spot, 10, win)).toBe(10 * (pays + 1))
    expect(spotPayout(spot, 10, lose)).toBe(0)
  })

  it('число — ставка × 36', () => {
    expect(spotPayout('17', 50, 17)).toBe(1800)
  })

  it('выплаты таблицы — по Р-07', () => {
    expect(PAYOUTS).toEqual({
      straight: 35,
      split: 17,
      street: 11,
      corner: 8,
      line: 5,
      dozen: 2,
      column: 2,
      red: 1,
      black: 1,
      even: 1,
      odd: 1,
      low: 1,
      high: 1,
    })
  })

  it('внешние ставки: дюжины и колонки по 12 чисел, прочие по 18', () => {
    for (const spot of OUTSIDE) expect(spotNumbers(spot)).toHaveLength(spotKind(spot) === 'dozen' || spotKind(spot) === 'column' ? 12 : 18)
    expect(spotNumbers('column1')?.slice(0, 3)).toEqual([1, 4, 7])
    expect(spotNumbers('column3')?.at(-1)).toBe(36)
  })

  it('зеро проигрывает все внешние ставки', () => {
    for (const spot of OUTSIDE) expect(spotPayout(spot, 100, 0)).toBe(0)
  })

  it('зеро выигрывает ставки, где есть 0', () => {
    for (const spot of ['0', '0-1', '0-2', '0-3', '0-1-2', '0-2-3', '0-1-2-3']) expect(spotPayout(spot, 10, 0)).toBeGreaterThan(0)
    expect(spotPayout('1-2-3', 10, 0)).toBe(0)
  })

  it('несколько ставок разом — сумма выплат', () => {
    const bets = { '17': 50, '17-18': 50, red: 100, black: 100, dozen3: 10 }
    // 17 — красное: число 1 800, пара 900, красное 200, чёрное 0, дюжина 25–36 — 0
    expect(spinPayout(bets, 17)).toBe(1800 + 900 + 200)
    expect(spinPayout(bets, 18)).toBe(900 + 200)
    expect(spinPayout(bets, 0)).toBe(0)
    expect(betsTotal(bets)).toBe(310)
  })
})

describe('рулетка: соседство и годность ставки', () => {
  it('соседи: 1–2 — да, 3–4 — нет, 1–5 — нет', () => {
    expect(adjacent(1, 2)).toBe(true)
    expect(adjacent(3, 4)).toBe(false)
    expect(adjacent(1, 5)).toBe(false)
    expect(adjacent(1, 4)).toBe(true)
    expect(adjacent(0, 3)).toBe(true)
    expect(adjacent(0, 4)).toBe(false)
    expect(adjacent(36, 37)).toBe(false)
  })

  it('несоседние числа — не ставка', () => {
    expect(insideSpot([3, 4])).toBeNull()
    expect(insideSpot([1, 5])).toBeNull()
    expect(insideSpot([2, 3, 4])).toBeNull()
    expect(insideSpot([3, 4, 6, 7])).toBeNull()
    expect(insideSpot([2, 3, 4, 5, 6, 7])).toBeNull()
    expect(insideSpot([1, 2, 3, 4, 5])).toBeNull()
    expect(insideSpot([0, 1, 3])).toBeNull()
    expect(insideSpot([37])).toBeNull()
    expect(insideSpot([18, 17])).toBe('17-18')
    for (const bad of ['3-4', '18-17', '017', '1-2-3-4', 'green', '', '37']) expect(isSpot(bad)).toBe(false)
  })

  it('подписи', () => {
    expect(spotLabel('17')).toBe('17')
    expect(spotLabel('0')).toBe('Зеро')
    expect(spotLabel('17-18')).toBe('17 и 18')
    expect(spotLabel('1-2-4-5')).toBe('1, 2, 4, 5')
    expect(spotLabel('1-2-3-4-5-6')).toBe('1–6')
    expect(spotLabel('red')).toBe('Красное')
  })
})

describe('рулетка: вид ставки на поле', () => {
  it('«1» и «3» — одним тапом', () => {
    expect(pickSpot(1, 17)).toBe('17')
    expect(pickSpot(1, 0)).toBe('0')
    expect(pickSpot(3, 17)).toBe('16-17-18')
    expect(partners(3, 17)).toEqual([])
  })

  it('«2» — соседи числа, второй тап — пара', () => {
    expect(partners(2, 17)).toEqual([14, 16, 18, 20])
    expect(partners(2, 1)).toEqual([0, 2, 4])
    expect(partners(2, 0)).toEqual([1, 2, 3])
    expect(pickSpot(2, 17)).toBeNull()
    expect(pickSpot(2, 17, 18)).toBe('17-18')
    expect(pickSpot(2, 3, 4)).toBeNull()
  })

  it('«4» — второй тап наискосок — квадрат; с зеро — «0, 1, 2, 3»', () => {
    expect(partners(4, 5)).toEqual([1, 3, 7, 9])
    expect(pickSpot(4, 5, 1)).toBe('1-2-4-5')
    expect(pickSpot(4, 5, 9)).toBe('5-6-8-9')
    expect(pickSpot(4, 1, 5)).toBe('1-2-4-5')
    expect(pickSpot(4, 2, 4)).toBe('1-2-4-5')
    expect(partners(4, 0)).toEqual([1, 2, 3])
    expect(pickSpot(4, 2, 0)).toBe('0-1-2-3')
    expect(pickSpot(4, 3, 4)).toBeNull()
  })

  it('«3» с зеро — «0, 1, 2» или «0, 2, 3»', () => {
    expect(partners(3, 0)).toEqual([1, 3])
    expect(pickSpot(3, 0, 1)).toBe('0-1-2')
    expect(pickSpot(3, 0, 3)).toBe('0-2-3')
  })

  it('«6» — ряд и соседний ряд', () => {
    expect(partners(6, 5)).toEqual([1, 2, 3, 7, 8, 9])
    expect(pickSpot(6, 5, 9)).toBe('4-5-6-7-8-9')
    expect(pickSpot(6, 5, 2)).toBe('1-2-3-4-5-6')
    expect(partners(6, 36)).toEqual([31, 32, 33])
    expect(partners(6, 0)).toEqual([])
  })
})

describe('рулетка: фишки на поле', () => {
  it('ещё фишка на ту же ставку прибавляется; больше баланса — не ставится', () => {
    const one = addChip({}, '17', 50, 120)
    expect(one).toEqual({ '17': 50 })
    expect(addChip(one!, '17', 50, 120)).toEqual({ '17': 100 })
    expect(addChip({ '17': 100 }, 'red', 50, 120)).toBeNull()
    expect(addChip({}, '3-4', 10, 1000)).toBeNull()
  })

  it('«Удвоить» — каждая ставка вдвое', () => {
    expect(doubleBets({ '17': 50, red: 100 })).toEqual({ '17': 100, red: 200 })
  })
})

describe('рулетка: вращение', () => {
  it('одно зерно — одно число; ставки — в партии', () => {
    const bets = { red: 10 }
    expect(spin(bets, seeded(7))).toEqual(spin(bets, seeded(7)))
    const s = spin(bets, seeded(7))
    expect(s.bets).toEqual(bets)
    expect(Number.isInteger(s.number) && s.number >= 0 && s.number <= 36).toBe(true)
  })

  it('выпадают все 37 чисел', () => {
    const random = seeded(20261216)
    const seen = new Set(Array.from({ length: 2000 }, () => spin({}, random).number))
    expect(seen.size).toBe(37)
  })

  it('сохранённая партия: годная — как есть, испорченная — null', () => {
    expect(parseSpin({ bets: { '17': 50, red: 100 }, number: 17 })).toEqual({ bets: { '17': 50, red: 100 }, number: 17 })
    expect(parseSpin({ bets: { '17': 50 }, number: 37 })).toBeNull()
    expect(parseSpin({ bets: {}, number: 3 })).toBeNull()
    expect(parseSpin({ bets: { '3-4': 50 }, number: 3 })).toBeNull()
    expect(parseSpin({ bets: { red: 2.5 }, number: 3 })).toBeNull()
    expect(parseSpin({ bets: [10], number: 3 })).toBeNull()
    expect(parseSpin(null)).toBeNull()
    expect(parseSpin('17')).toBeNull()
  })
})

describe('рулетка: зеро (Р-24 п. 1)', () => {
  const ZERO_SPOTS = ['0', '0-1', '0-2', '0-3', '0-1-2', '0-2-3', '0-1-2-3']

  it('каждое место с зеро накрывает 0, и надпись — «Невероятное чутьё!»', () => {
    for (const spot of ZERO_SPOTS) {
      expect(isSpot(spot)).toBe(true)
      expect(coversZero({ [spot]: 10 })).toBe(true)
      expect(coversZero({ red: 50, [spot]: 10, '17': 10 })).toBe(true)
      expect(zeroText({ [spot]: 10 })).toBe('Невероятное чутьё! Поздравляем!')
    }
  })

  it('внешние ставки и внутренние без зеро 0 не накрывают — «Зеро! Ты упустил свой шанс»', () => {
    for (const spot of OUTSIDE) expect(coversZero({ [spot]: 10 })).toBe(false)
    expect(coversZero(Object.fromEntries(OUTSIDE.map((s) => [s, 10])))).toBe(false)
    for (const spot of ['1', '1-2', '1-2-3', '1-2-4-5', '1-2-3-4-5-6', '36']) expect(coversZero({ [spot]: 10 })).toBe(false)
    expect(coversZero({})).toBe(false)
    expect(zeroText({ red: 100 })).toBe('Зеро! Ты упустил свой шанс')
  })
})

describe('рулетка: счёт для «Статистики» (Р-25 п. 2)', () => {
  it('зеро со ставкой на него: n0, малые, чистый итог плюсом', () => {
    const s = { bets: { '0': 10 }, number: 0 }
    expect(spinCounts(s, spinPayout(s.bets, s.number))).toEqual({ n0: 1, small: 1, smallNet: 350 })
  })

  it('зеро и ставка на красное: итог минусом', () => {
    const s = { bets: { red: 100 }, number: 0 }
    expect(spinCounts(s, spinPayout(s.bets, s.number))).toEqual({ n0: 1, medium: 1, mediumNet: -100 })
  })

  it('красное выиграло: число, размер и выигрыш', () => {
    const s = { bets: { red: 300, black: 100 }, number: 32 }
    expect(spinCounts(s, spinPayout(s.bets, s.number))).toEqual({ n32: 1, large: 1, largeNet: 200 })
  })

  it('границы размеров — из config.ts, включительно', () => {
    expect(ROULETTE_BETS_SMALL).toBe(50)
    expect(ROULETTE_BETS_MEDIUM).toBe(250)
    expect(betSize(1)).toBe('small')
    expect(betSize(ROULETTE_BETS_SMALL)).toBe('small')
    expect(betSize(ROULETTE_BETS_SMALL + 1)).toBe('medium')
    expect(betSize(ROULETTE_BETS_MEDIUM)).toBe('medium')
    expect(betSize(ROULETTE_BETS_MEDIUM + 1)).toBe('large')
    expect(spinCounts({ bets: { '17': 50 }, number: 5 }, 0)).toEqual({ n5: 1, small: 1, smallNet: -50 })
    expect(spinCounts({ bets: { '17': 50, red: 10 }, number: 5 }, 20)).toEqual({ n5: 1, medium: 1, mediumNet: -40 })
    expect(spinCounts({ bets: { '17': 250 }, number: 36 }, 0)).toEqual({ n36: 1, medium: 1, mediumNet: -250 })
    expect(spinCounts({ bets: { '17': 251 }, number: 17 }, 251 * 36)).toEqual({ n17: 1, large: 1, largeNet: 251 * 35 })
  })

  it('все значения — целые', () => {
    const counts = spinCounts({ bets: { '0-1-2-3': 30, odd: 70 }, number: 3 }, spinPayout({ '0-1-2-3': 30, odd: 70 }, 3))
    expect(Object.values(counts).every(Number.isInteger)).toBe(true)
    expect(counts).toEqual({ n3: 1, medium: 1, mediumNet: 270 + 140 - 100 })
  })
})
