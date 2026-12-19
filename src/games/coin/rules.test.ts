import { describe, expect, it } from 'vitest'
import { COIN_MAX_STREAK } from '../../config'
import { seeded, type RandomBytes } from '../../random'
import { recordGame } from '../stats'
import {
  canCashOut,
  canThrow,
  cashOut,
  flip,
  landToss,
  parseCoin,
  potFor,
  startSeries,
  throwCoin,
  type CoinEnd,
  type CoinState,
  type Side,
} from './rules'

// Источник, у которого всегда выпадает одна сторона: байты 0 — орёл, 0xff — решка (randomBelow(2))
const always =
  (side: Side): RandomBytes =>
  (b) =>
    b.fill(side === 'heads' ? 0 : 0xff)

const other = (s: Side): Side => (s === 'heads' ? 'tails' : 'heads')

// Бросок и показ: угадал — серия дальше, нет — итог серии
function play(state: CoinState, pick: Side, random: RandomBytes) {
  const thrown = throwCoin(state, pick, random)
  if (!thrown) throw new Error('бросить нельзя')
  const landing = landToss(thrown)
  if (!landing) throw new Error('нет показа')
  return landing
}

// k угаданных подряд от начала серии
function winStreak(bet: number, k: number): CoinState {
  let state = startSeries(bet)
  for (let i = 0; i < k; i++) {
    const landing = play(state, 'heads', always('heads'))
    if (!landing.won) throw new Error('промах')
    state = landing.state
  }
  return state
}

const casino = { kind: 'casino' as const }

describe('«Монетка»: лесенка', () => {
  it('серия из k угаданных и «Забрать» — выплата bet × 2^k, серия k', () => {
    for (let k = 1; k <= 5; k++) {
      const state = winStreak(50, k)
      expect(state).toEqual({ bet: 50, pot: 50 * 2 ** k, streak: k })
      expect(cashOut(state)).toEqual({ walletDelta: 50 * 2 ** k, streak: k })
    }
  })

  it('на пределе лесенки — «Забрать» весь кон, «Рискнуть» отказывает', () => {
    const top = winStreak(10, COIN_MAX_STREAK)
    expect(top.pot).toBe(10 * 2 ** COIN_MAX_STREAK)
    expect(canThrow(top)).toBe(false)
    expect(throwCoin(top, 'heads', always('heads'))).toBeNull()
    expect(cashOut(top)).toEqual({ walletDelta: 10 * 2 ** COIN_MAX_STREAK, streak: COIN_MAX_STREAK })
  })

  it('промах на любом шаге — выплата 0, серия — угаданных до промаха', () => {
    for (let k = 0; k <= 5; k++) {
      const landing = play(winStreak(100, k), 'tails', always('heads'))
      expect(landing).toEqual({ toss: { pick: 'tails', landed: 'heads' }, won: false, end: { walletDelta: 0, streak: k } })
    }
  })

  it('чистый итог статистики: «Забрать» — pot − bet, промах — −bet; рекорд серии — большее', () => {
    const won = cashOut(winStreak(50, 3)) as CoinEnd
    const first = recordGame({ played: 0 }, casino, 50, won, '20261218')
    expect(first).toEqual({ played: 1, total: 400 - 50, bestWin: 350, bestStreak: 3 })
    const lost = play(winStreak(50, 2), 'tails', always('heads'))
    if (lost.won) throw new Error('должен быть промах')
    expect(recordGame(first, casino, 50, lost.end, '20261218')).toEqual({ played: 2, total: 350 - 50, bestWin: 350, bestStreak: 3 })
  })

  it('«Забрать» при streak = 0 невозможно — это не возврат ставки', () => {
    const start = startSeries(50)
    expect(canCashOut(start)).toBe(false)
    expect(cashOut(start)).toBeNull()
  })

  it('во время броска (монета в воздухе) — ни второго броска, ни «Забрать»', () => {
    const thrown = throwCoin(winStreak(50, 2), 'heads', always('tails')) as CoinState
    expect(thrown.toss).toEqual({ pick: 'heads', landed: 'tails' })
    expect(throwCoin(thrown, 'heads', always('heads'))).toBeNull()
    expect(cashOut(thrown)).toBeNull()
    expect(landToss(startSeries(50))).toBeNull()
  })

  it('кон всегда целый и не больше Number.MAX_SAFE_INTEGER', () => {
    expect(potFor(2 ** 40, 12)).toBe(2 ** 52)
    expect(potFor(2 ** 40, 14)).toBeNull()
    // Кон, который при удвоении выйдет за предел, — бросать нельзя, только «Забрать»
    const big = { bet: 2 ** 40, pot: 2 ** 52, streak: 12 }
    expect(canThrow(big)).toBe(false)
    expect(cashOut(big)).toEqual({ walletDelta: 2 ** 52, streak: 12 })
  })
})

describe('«Монетка»: бросок', () => {
  it('бросок выпадает при касании и пишется в партию; угадал — кон вдвое (1:1)', () => {
    const landed = flip(seeded(42))
    const thrown = throwCoin(startSeries(50), landed, seeded(42))
    expect(thrown).toEqual({ bet: 50, pot: 50, streak: 0, toss: { pick: landed, landed } })
    expect(landToss(thrown as CoinState)).toEqual({ toss: { pick: landed, landed }, won: true, state: { bet: 50, pot: 100, streak: 1 } })
    const miss = throwCoin(startSeries(50), other(landed), seeded(42)) as CoinState
    expect(landToss(miss)).toMatchObject({ won: false, end: { walletDelta: 0, streak: 0 } })
  })

  it('одно зерно — одна последовательность бросков; выпадают обе стороны', () => {
    const run = (seed: number) => {
      const random = seeded(seed)
      return Array.from({ length: 40 }, () => flip(random))
    }
    expect(run(20261216)).toEqual(run(20261216))
    expect(new Set(run(20261216))).toEqual(new Set(['heads', 'tails']))
  })

  it('на 10 000 бросках по зерну доля орлов — 50 % ± 2 %', () => {
    const random = seeded(20261217)
    let heads = 0
    for (let i = 0; i < 10_000; i++) if (flip(random) === 'heads') heads++
    expect(heads / 10_000).toBeGreaterThanOrEqual(0.48)
    expect(heads / 10_000).toBeLessThanOrEqual(0.52)
  })
})

describe('«Монетка»: сохранённая партия', () => {
  it('старая запись { bet } — начало серии: ставка снята, сторона не выбрана', () => {
    expect(parseCoin({ bet: 50 })).toEqual({ bet: 50, pot: 50, streak: 0 })
  })

  it('новая запись — как есть; с брошенной монетой — тот же бросок', () => {
    expect(parseCoin({ bet: 50, pot: 200, streak: 2 })).toEqual({ bet: 50, pot: 200, streak: 2 })
    const withToss = { bet: 50, pot: 200, streak: 2, toss: { pick: 'tails', landed: 'heads' } }
    expect(parseCoin(withToss)).toEqual(withToss)
    expect(parseCoin({ bet: 10, pot: 10, streak: 0, toss: { pick: 'heads', landed: 'heads' } })).toEqual({
      bet: 10,
      pot: 10,
      streak: 0,
      toss: { pick: 'heads', landed: 'heads' },
    })
  })

  it('испорченные — null', () => {
    const top = 10 * 2 ** COIN_MAX_STREAK
    for (const bad of [
      null,
      'мусор',
      42,
      {},
      { bet: 0 },
      { bet: 2.5 },
      { bet: -10 },
      { bet: '50' },
      { bet: 50, pot: 150, streak: 1 }, // кон не bet × 2^streak
      { bet: 50, pot: 100 }, // нет серии
      { bet: 50, streak: 1 }, // нет кона
      { bet: 50, toss: { pick: 'heads', landed: 'heads' } }, // монета без кона и серии
      { bet: 50, pot: 50, streak: -1 },
      { bet: 50, pot: 100, streak: 1.5 },
      { bet: 10, pot: top * 2, streak: COIN_MAX_STREAK + 1 }, // за пределом лесенки
      { bet: 10, pot: top, streak: COIN_MAX_STREAK, toss: { pick: 'heads', landed: 'tails' } }, // бросок на пределе
      { bet: 50, pot: 100, streak: 1, toss: { pick: 'edge', landed: 'heads' } },
      { bet: 50, pot: 100, streak: 1, toss: { pick: 'heads' } },
      { bet: 50, pot: 100, streak: 1, toss: 'heads' },
      { bet: 50, pot: 100, streak: 1, toss: null },
    ]) {
      expect(parseCoin(bad)).toBeNull()
    }
    // Предел лесенки без броска — годная партия: только «Забрать»
    expect(parseCoin({ bet: 10, pot: top, streak: COIN_MAX_STREAK })).toEqual({ bet: 10, pot: top, streak: COIN_MAX_STREAK })
  })
})
