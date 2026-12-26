import { describe, expect, it } from 'vitest'
import { localDay, msToMidnight, parseStats, PLAIN_VARIANT, recordGame } from './stats'

const casino = { kind: 'casino' as const }
const fewerDigs = { kind: 'earn' as const, better: 'less' as const }
const biggerBank = { kind: 'earn' as const, better: 'more' as const }
const DAY = '20261218'

describe('статистика азартной игры', () => {
  it('первая партия — проигрыш: played 1, total минусом, bestWin нет', () => {
    const s = recordGame(parseStats(undefined), casino, 50, { walletDelta: 0 }, DAY)
    expect(s).toEqual({ played: 1, total: -50 })
  })

  it('выигрыш: total — выплата минус ставка, bestWin — чистый выигрыш', () => {
    const s = recordGame({ played: 1, total: -50 }, casino, 100, { walletDelta: 200 }, DAY)
    expect(s).toEqual({ played: 2, total: 50, bestWin: 100 })
  })

  it('меньший выигрыш bestWin не трогает; несколько ставок партии — сумма', () => {
    const s = recordGame({ played: 2, total: 50, bestWin: 100 }, casino, 20 + 20, { walletDelta: 80 }, DAY)
    expect(s).toEqual({ played: 3, total: 90, bestWin: 100 })
  })

  it('возврат ставки (ничья) — не выигрыш', () => {
    expect(recordGame({ played: 0 }, casino, 50, { walletDelta: 50 }, DAY)).toEqual({ played: 1, total: 0 })
  })
})

describe('рекорд серии (bestStreak)', () => {
  it('первая серия — рекорд; меньшая не трогает; большая — новый рекорд', () => {
    let s = recordGame({ played: 0 }, casino, 50, { walletDelta: 400, streak: 3 }, DAY)
    expect(s).toEqual({ played: 1, total: 350, bestWin: 350, bestStreak: 3 })
    s = recordGame(s, casino, 50, { walletDelta: 0, streak: 1 }, DAY)
    expect(s).toEqual({ played: 2, total: 300, bestWin: 350, bestStreak: 3 })
    s = recordGame(s, casino, 10, { walletDelta: 0, streak: 5 }, DAY)
    expect(s).toEqual({ played: 3, total: 290, bestWin: 350, bestStreak: 5 })
  })

  it('серия 0 и игры без поля streak — записи без bestStreak', () => {
    expect(recordGame({ played: 0 }, casino, 50, { walletDelta: 0, streak: 0 }, DAY)).toEqual({ played: 1, total: -50 })
    expect(recordGame({ played: 1, total: 10 }, casino, 50, { walletDelta: 100 }, DAY)).toEqual({ played: 2, total: 60, bestWin: 50 })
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
    expect(recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 30, score: 12, variant: 'ходы·малая·мало' }, DAY)).toEqual({
      played: 1,
      best: { 'ходы·малая·мало': 12 },
    })
    expect(recordGame({ played: 0 }, biggerBank, 0, { walletDelta: 5, score: 340 }, DAY)).toEqual({
      played: 1,
      best: { [PLAIN_VARIANT]: 340 },
    })
  })

  it('меньше лучше: новый рекорд — меньше; не новый — прежний', () => {
    const prev = { played: 1, best: { малая: 12 } }
    expect(recordGame(prev, fewerDigs, 0, { walletDelta: 0, score: 9, variant: 'малая' }, DAY).best).toEqual({ малая: 9 })
    expect(recordGame(prev, fewerDigs, 0, { walletDelta: 0, score: 15, variant: 'малая' }, DAY)).toEqual({ played: 2, best: { малая: 12 } })
  })

  it('больше лучше: новый рекорд — больше', () => {
    const prev = { played: 4, best: { [PLAIN_VARIANT]: 340 } }
    expect(recordGame(prev, biggerBank, 0, { walletDelta: 0, score: 500 }, DAY).best).toEqual({ [PLAIN_VARIANT]: 500 })
    expect(recordGame(prev, biggerBank, 0, { walletDelta: 0, score: 100 }, DAY).best).toEqual({ [PLAIN_VARIANT]: 340 })
  })

  it('два варианта — рекорды раздельные', () => {
    let s = recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 0, score: 12, variant: 'малая' }, DAY)
    s = recordGame(s, fewerDigs, 0, { walletDelta: 0, score: 30, variant: 'большая' }, DAY)
    s = recordGame(s, fewerDigs, 0, { walletDelta: 0, score: 25, variant: 'большая' }, DAY)
    expect(s).toEqual({ played: 3, best: { малая: 12, большая: 25 } })
  })
})

describe('общий счёт (counts, Р-25)', () => {
  it('первая партия с counts: суммы, counted 1, since — дата партии', () => {
    const s = recordGame({ played: 5, total: 20 }, casino, 10, { walletDelta: 0, counts: { red: 1, net: -10 } }, DAY)
    expect(s).toEqual({ played: 6, total: 10, counts: { red: 1, net: -10 }, counted: 1, since: DAY })
  })

  it('суммы по ключам, минус в сумме; новые ключи добавляются; since не перезаписывается', () => {
    let s = recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 0, counts: { won: 0, blasts: 2, net: 5 } }, '20261218')
    s = recordGame(s, fewerDigs, 0, { walletDelta: 0, counts: { won: 1, blasts: 1, net: -12, hints: 3 } }, '20261220')
    expect(s.counts).toEqual({ won: 1, blasts: 3, net: -7, hints: 3 })
    expect(s.counted).toBe(2)
    expect(s.since).toBe('20261218')
  })

  it('итог без counts не трогает счёт, counted и since', () => {
    const prev = { played: 3, counts: { won: 2 }, counted: 2, since: '20261218' }
    expect(recordGame(prev, fewerDigs, 0, { walletDelta: 10, score: 7 }, '20261225')).toEqual({ ...prev, played: 4, best: { [PLAIN_VARIANT]: 7 } })
  })

  it('не целые значения итога в сумму не идут', () => {
    const s = recordGame({ played: 0 }, fewerDigs, 0, { walletDelta: 0, counts: { a: 1.5, b: NaN, c: 2 } }, DAY)
    expect(s.counts).toEqual({ c: 2 })
    expect(s.counted).toBe(1)
  })

  it('из хранилища: годные поля — как есть', () => {
    const v = { played: 4, counts: { won: 3, net: -40 }, counted: 2, since: '20240229' }
    expect(parseStats(v)).toEqual(v)
    expect(parseStats({ played: 4, counted: 0 })).toEqual({ played: 4, counted: 0 })
  })

  it('из хранилища: испорченные поля отброшены, прочее на месте', () => {
    expect(parseStats({ played: 4, counts: { won: 3, a: 1.5, b: '2', c: null }, counted: 2 })).toEqual({ played: 4, counts: { won: 3 }, counted: 2 })
    for (const counts of [null, 'x', 5, { a: 0.5 }]) expect(parseStats({ played: 1, counts })).toEqual({ played: 1 })
    for (const counted of [-1, 1.5, '2', null]) expect(parseStats({ played: 1, counted })).toEqual({ played: 1 })
    for (const since of ['2026121', '2026-12-18', '20261318', '20260230', '20230229', 20261218, null]) {
      expect(parseStats({ played: 1, since })).toEqual({ played: 1 })
    }
  })

  it('старая запись без полей читается как раньше', () => {
    expect(parseStats({ played: 3, best: { малая: 9 } })).toEqual({ played: 3, best: { малая: 9 } })
  })
})

describe('местная дата (localDay)', () => {
  it('«ГГГГММДД» по местному времени, с нулями', () => {
    expect(localDay(new Date(2026, 11, 18, 23, 59))).toBe('20261218')
    expect(localDay(new Date(2027, 0, 5, 0, 1))).toBe('20270105')
  })

  it('до полуночи: через msToMidnight — следующий день, за миг до неё — ещё прежний', () => {
    expect(msToMidnight(new Date(2026, 11, 31, 23, 59, 30))).toBe(30_000)
    for (const now of [new Date(2026, 11, 31, 15, 7), new Date(2026, 1, 28, 0, 0), new Date(2026, 2, 29, 1, 0)]) {
      const at = now.getTime() + msToMidnight(now)
      expect(localDay(new Date(at))).not.toBe(localDay(now))
      expect(localDay(new Date(at - 1))).toBe(localDay(now))
    }
  })
})

describe('запись статистики из хранилища', () => {
  it('нет или испорчена — пустая; годные поля — как есть', () => {
    expect(parseStats(null)).toEqual({ played: 0 })
    expect(parseStats({ played: 'x', total: 1.5, bestWin: -3 })).toEqual({ played: 0 })
    expect(parseStats({ played: 3, total: -40, bestWin: 90 })).toEqual({ played: 3, total: -40, bestWin: 90 })
  })
})
