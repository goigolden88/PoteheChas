import { describe, expect, it } from 'vitest'
import { TREASURE_LOSS, TREASURE_PAR_BONUS, TREASURE_WIN, treasureReward } from './rewards'

describe('награда «Кладоискателя»', () => {
  it('по умолчанию: победа 50, не хуже нормы — ещё 50, проигрыш 0', () => {
    expect([TREASURE_WIN, TREASURE_PAR_BONUS, TREASURE_LOSS]).toEqual([50, 50, 0])
    expect(treasureReward(true, 9, 11)).toBe(100)
    expect(treasureReward(true, 11, 11)).toBe(100)
    expect(treasureReward(true, 12, 11)).toBe(50)
    expect(treasureReward(false, 5, 11)).toBe(0)
  })

  it('целые фишки', () => {
    for (const won of [true, false]) for (const moves of [1, 10, 40]) expect(Number.isInteger(treasureReward(won, moves, 10))).toBe(true)
  })
})
