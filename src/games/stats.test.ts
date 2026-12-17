import { describe, expect, it } from 'vitest'
import { parseStats, PLAIN_VARIANT, recordGame } from './stats'

const casino = { kind: 'casino' as const }
const fewerDigs = { kind: 'earn' as const, better: 'less' as const }
const biggerBank = { kind: 'earn' as const, better: 'more' as const }

describe('статистика азартной игры', () => {
  it('первая партия — проигрыш: played 1, total минусом, bestWin нет', () => {
    const s = recordGame(parseStats(undefined), casino, 50, { walletDelta: 0 })
    expect(s).toEqual({ played: 1, total: -50 })
  })

  it('выигрыш: total — выплата минус ставка, bestWin — чистый выигрыш', () => {
    const s = recordGame({ played: 1, total: -50 }, casino, 100, { walletDelta: 200 })
    expect(s).toEqual({ played: 2, total: 50, bestWin: 100 })
  })

  it('меньший выигрыш bestWin не трогает; несколько ставок партии — сумма', () => {
    const s = recordGame({ played: 2, total: 50, bestWin: 100 }, casino, 20 + 20, { walletDelta: 80 })
    expect(s).toEqual({ played: 3, total: 90, bestWin: 100 })
  })

  it('возврат ставки (ничья) — не выигрыш', () => {
    expect(recordGame({ played: 0 }, casino, 50, { walletDelta: 50 })).toEqual({ played: 1, total: 0 })
  })
})

describe('рекорд серии (bestStreak)', () => {
  it('первая серия — рекорд; меньшая не трогает; большая — новый рекорд', () => {
    let s = recordGame({ played: 0 }, casino, 50, { walletDelta: 400, streak: 3 })
    expect(s).toEqual({ played: 1, total: 350, bestWin: 350, bestStreak: 3 })
    s = recordGame(s, casino, 50, { walletDelta: 0, streak: 1 })
    expect(s).toEqual({ played: 2, total: 300, bestWin: 350, bestStreak: 3 })
    s = recordGame(s, casino, 10, { walletDelta: 0, streak: 5 })
    expect(s).toEqual({ played: 3, total: 290, bestWin: 350, bestStreak: 5 })
  })

  it('серия 0 и игры без поля streak — записи без bestStreak', () => {
    expect(recordGame({ played: 0 }, casino, 50, { walletDelta: 0, streak: 0 })).toEqual({ played: 1, total: -50 })
    expect(recordGame({ played: 1, total: 10 }, casino, 50, { walletDelta: 100 })).toEqual({ played: 2, total: 60, bestWin: 50 })
  })

  it('из хранилища: годный — как есть, испорченный — отброшен (рекорда ещё нет)', () => {
    expect(parseStats({ played: 4, total: 10, bestStreak: 7 })).toEqual({ played: 4, total: 10, bestStreak: 7 })
    for (const bestStreak of [0, -2, 1.5, '7', null]) {
      expect(parseStats({ played: 4, total: 10, bestStreak })).toEqual({ played: 4, total: 10 })
    }
  })
})

describe('статистика приносящей игры', () => {
  it('первая партия — рекорд варианта; без варианта — общий', () => {
    expect(recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 30, score: 12, variant: 'ходы·малая·мало' })).toEqual({
      played: 1,
      best: { 'ходы·малая·мало': 12 },
    })
    expect(recordGame({ played: 0 }, biggerBank, 0, { walletDelta: 5, score: 340 })).toEqual({
      played: 1,
      best: { [PLAIN_VARIANT]: 340 },
    })
  })

  it('меньше лучше: новый рекорд — меньше; не новый — прежний', () => {
    const prev = { played: 1, best: { малая: 12 } }
    expect(recordGame(prev, fewerDigs, 0, { walletDelta: 0, score: 9, variant: 'малая' }).best).toEqual({ малая: 9 })
    expect(recordGame(prev, fewerDigs, 0, { walletDelta: 0, score: 15, variant: 'малая' })).toEqual({ played: 2, best: { малая: 12 } })
  })

  it('больше лучше: новый рекорд — больше', () => {
    const prev = { played: 4, best: { [PLAIN_VARIANT]: 340 } }
    expect(recordGame(prev, biggerBank, 0, { walletDelta: 0, score: 500 }).best).toEqual({ [PLAIN_VARIANT]: 500 })
    expect(recordGame(prev, biggerBank, 0, { walletDelta: 0, score: 100 }).best).toEqual({ [PLAIN_VARIANT]: 340 })
  })

  it('два варианта — рекорды раздельные', () => {
    let s = recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 0, score: 12, variant: 'малая' })
    s = recordGame(s, fewerDigs, 0, { walletDelta: 0, score: 30, variant: 'большая' })
    s = recordGame(s, fewerDigs, 0, { walletDelta: 0, score: 25, variant: 'большая' })
    expect(s).toEqual({ played: 3, best: { малая: 12, большая: 25 } })
  })
})

describe('запись статистики из хранилища', () => {
  it('нет или испорчена — пустая; годные поля — как есть', () => {
    expect(parseStats(null)).toEqual({ played: 0 })
    expect(parseStats({ played: 'x', total: 1.5, bestWin: -3 })).toEqual({ played: 0 })
    expect(parseStats({ played: 3, total: -40, bestWin: 90 })).toEqual({ played: 3, total: -40, bestWin: 90 })
  })
})
