import { describe, expect, it } from 'vitest'
import { ROLL_BANK_RATE, TREASURE_LOSS, TREASURE_WIN, TREASURE_WIN_LARGE, TREASURE_WIN_SMALL, rollReward, treasureReward, treasureWin } from './rewards'

describe('награда «Катись, фишка» (Р-28)', () => {
  it('банк забега — в кошелёк 1:1', () => {
    expect(ROLL_BANK_RATE).toBe(1)
    expect(rollReward(0)).toBe(0)
    expect(rollReward(55)).toBe(55)
    expect(rollReward(453)).toBe(453)
  })

  it('целое ≥ 0: минус, дробь и не число — без ошибок', () => {
    expect(rollReward(-10)).toBe(0)
    expect(rollReward(12.7)).toBe(12)
    expect(rollReward(Number.NaN)).toBe(0)
    expect(rollReward(Infinity)).toBe(0)
    for (const bank of [0, 1, 37, 150, 9999]) expect(Number.isInteger(rollReward(bank))).toBe(true)
  })
})

describe('награда «Кладоискателя» (Р-22)', () => {
  it('по размеру карты: малая 30, средняя 50, большая 100; проигрыш 0', () => {
    expect([TREASURE_WIN_SMALL, TREASURE_WIN, TREASURE_WIN_LARGE, TREASURE_LOSS]).toEqual([30, 50, 100, 0])
    expect(treasureWin(6, 6)).toBe(30)
    expect(treasureWin(9, 9)).toBe(50)
    expect(treasureWin(12, 16)).toBe(100)
  })

  it('своя — по площади к средней, кратно 10', () => {
    expect(treasureWin(4, 4)).toBe(10) // 16 клеток — 9,9
    expect(treasureWin(12, 20)).toBe(150) // 240 — 148
    expect(treasureWin(10, 10)).toBe(60) // 100 — 61,7
    expect(treasureWin(8, 8)).toBe(40) // 64 — 39,5
    for (let c = 4; c <= 12; c++) for (let r = 4; r <= 20; r++) expect(treasureWin(c, r) % 10).toBe(0)
  })

  it('«не хуже нормы» — ещё столько же; проигрыш — 0', () => {
    expect(treasureReward(true, 50, true)).toBe(100)
    expect(treasureReward(true, 50, false)).toBe(50)
    expect(treasureReward(true, 100, true)).toBe(200)
    expect(treasureReward(false, 100, true)).toBe(0)
  })

  it('целые фишки', () => {
    for (const won of [true, false]) for (const win of [10, 30, 150]) expect(Number.isInteger(treasureReward(won, win, true))).toBe(true)
  })
})
