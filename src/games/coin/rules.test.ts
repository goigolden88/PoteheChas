import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { flip, parseCoin, payout, startRound, toss, type Side } from './rules'

const other = (s: Side): Side => (s === 'heads' ? 'tails' : 'heads')

describe('«Монетка»', () => {
  it('угадал — ставка вдвое (1:1)', () => {
    const landed = flip(seeded(42))
    expect(toss(startRound(50), landed, seeded(42))).toEqual({ landed, payout: 100 })
  })

  it('не угадал — выплаты нет', () => {
    const landed = flip(seeded(42))
    expect(toss(startRound(50), other(landed), seeded(42))).toEqual({ landed, payout: 0 })
  })

  it('выплата: 1:1 на любую ставку', () => {
    expect(payout(10, 'heads', 'heads')).toBe(20)
    expect(payout(1000, 'tails', 'tails')).toBe(2000)
    expect(payout(1000, 'tails', 'heads')).toBe(0)
  })

  it('одно зерно — одна последовательность; выпадают обе стороны', () => {
    const run = (seed: number) => {
      const random = seeded(seed)
      return Array.from({ length: 40 }, () => flip(random))
    }
    expect(run(20261216)).toEqual(run(20261216))
    expect(new Set(run(20261216))).toEqual(new Set(['heads', 'tails']))
  })

  it('сохранённая партия: годная ставка — как есть, испорченная — null', () => {
    expect(parseCoin({ bet: 50 })).toEqual({ bet: 50 })
    expect(parseCoin({ bet: 0 })).toBeNull()
    expect(parseCoin({ bet: 2.5 })).toBeNull()
    expect(parseCoin(null)).toBeNull()
  })
})
