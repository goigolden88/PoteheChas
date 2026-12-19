import { describe, expect, it } from 'vitest'
import { COIN_EDGE_ONE_IN, COIN_MAX_STREAK, SESSION_GAP_MS } from '../../config'
import { seeded, type RandomBytes } from '../../random'
import { parseSession } from '../session'
import { recordGame } from '../stats'
import {
  addLogToSession,
  canCashOut,
  canThrow,
  cashOut,
  coinCounts,
  coinSessionAfter,
  EMPTY_COIN_SESSION,
  flip,
  landToss,
  parseCoin,
  parseCoinSession,
  percentOf,
  potFor,
  sideCount,
  startSeries,
  throwCoin,
  type CoinEnd,
  type CoinState,
  type Landed,
  type Side,
} from './rules'

// Заглушка источника: каждый вызов (4 байта — одна выборка randomBelow) отдаёт следующее 32-битное число по кругу
function sequence(...xs: number[]): RandomBytes {
  let i = 0
  return (b) => {
    const x = xs[i++ % xs.length]
    for (let k = 0; k < b.length; k++) b[k] = (x >>> (24 - 8 * (k % 4))) & 0xff
    return b
  }
}

// Всегда одна сторона: первая выборка (ребро) — 1, не ребро; вторая — 0 орёл, 1 решка (randomBelow(2))
const always = (side: Side): RandomBytes => sequence(1, side === 'heads' ? 0 : 1)

// Всегда ребро: первая выборка — 0 (нули — как подмена crypto.getRandomValues в снимках)
const EDGE: RandomBytes = (b) => b.fill(0)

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
    if (landing.result !== 'win') throw new Error('промах')
    state = landing.state
  }
  return state
}

const heads = (k: number): Landed[] => Array.from({ length: k }, () => 'heads')

const casino = { kind: 'casino' as const }

describe('«Монетка»: лесенка', () => {
  it('серия из k угаданных и «Забрать» — выплата bet × 2^k, серия k', () => {
    for (let k = 1; k <= 5; k++) {
      const state = winStreak(50, k)
      expect(state).toEqual({ bet: 50, pot: 50 * 2 ** k, streak: k, log: heads(k) })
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
      expect(landing).toEqual({
        toss: { pick: 'tails', landed: 'heads' },
        result: 'loss',
        end: { walletDelta: 0, streak: k },
        log: heads(k + 1), // журнал серии — с последним броском
      })
    }
  })

  it('чистый итог статистики: «Забрать» — pot − bet, промах — −bet; рекорд серии — большее', () => {
    const won = cashOut(winStreak(50, 3)) as CoinEnd
    const first = recordGame({ played: 0 }, casino, 50, won, '20261218')
    expect(first).toEqual({ played: 1, total: 400 - 50, bestWin: 350, bestStreak: 3 })
    const lost = play(winStreak(50, 2), 'tails', always('heads'))
    if (lost.result !== 'loss') throw new Error('должен быть промах')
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
    const big = { bet: 2 ** 40, pot: 2 ** 52, streak: 12, log: [] }
    expect(canThrow(big)).toBe(false)
    expect(cashOut(big)).toEqual({ walletDelta: 2 ** 52, streak: 12 })
  })
})

describe('«Монетка»: бросок', () => {
  it('бросок выпадает при касании и пишется в партию; угадал — кон вдвое (1:1)', () => {
    const landed = flip(seeded(42))
    if (landed === 'edge') throw new Error('у зерна 42 первым выпало ребро')
    const thrown = throwCoin(startSeries(50), landed, seeded(42))
    expect(thrown).toEqual({ bet: 50, pot: 50, streak: 0, log: [], toss: { pick: landed, landed } })
    expect(landToss(thrown as CoinState)).toEqual({
      toss: { pick: landed, landed },
      result: 'win',
      state: { bet: 50, pot: 100, streak: 1, log: [landed] },
    })
    const miss = throwCoin(startSeries(50), other(landed), seeded(42)) as CoinState
    expect(landToss(miss)).toMatchObject({ result: 'loss', end: { walletDelta: 0, streak: 0 }, log: [landed] })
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

  it(`ребро — отдельной выборкой: 0 из ${COIN_EDGE_ONE_IN} — ребро, иначе сторона`, () => {
    expect(flip(EDGE)).toBe('edge')
    expect(flip(sequence(1, 0))).toBe('heads')
    expect(flip(sequence(COIN_EDGE_ONE_IN - 1, 1))).toBe('tails')
    expect(flip(sequence(COIN_EDGE_ONE_IN, 0))).toBe('edge') // COIN_EDGE_ONE_IN по модулю — тоже 0
  })

  it('на 120 000 бросках по зерну рёбер — около 1 к 6000', () => {
    const random = seeded(20261218)
    let edges = 0
    for (let i = 0; i < 120_000; i++) if (flip(random) === 'edge') edges++
    // ожидаемо 20; разброс — с запасом
    expect(edges).toBeGreaterThanOrEqual(8)
    expect(edges).toBeLessThanOrEqual(35)
  })
})

describe('«Монетка»: ребро — бросок не в счёт', () => {
  it('на серии 0 — ставка на месте: кон и серия прежние, выбор прежний, «Забрать» нельзя', () => {
    const thrown = throwCoin(startSeries(50), 'heads', EDGE) as CoinState
    expect(thrown.toss).toEqual({ pick: 'heads', landed: 'edge' })
    const landing = play(startSeries(50), 'heads', EDGE)
    expect(landing).toEqual({
      toss: { pick: 'heads', landed: 'edge' },
      result: 'edge',
      state: { bet: 50, pot: 50, streak: 0, log: ['edge'] },
    })
    if (landing.result !== 'edge') throw new Error('должно быть ребро')
    expect(canThrow(landing.state)).toBe(true)
    expect(canCashOut(landing.state)).toBe(false)
  })

  it('на серии 3 — кон и серия прежние; дальше можно бросить или «Забрать»', () => {
    const landing = play(winStreak(50, 3), 'tails', EDGE)
    if (landing.result !== 'edge') throw new Error('должно быть ребро')
    expect(landing.state).toEqual({ bet: 50, pot: 400, streak: 3, log: [...heads(3), 'edge'] })
    expect(cashOut(landing.state)).toEqual({ walletDelta: 400, streak: 3 })
    const next = play(landing.state, 'heads', always('heads'))
    expect(next).toMatchObject({ result: 'win', state: { pot: 800, streak: 4, log: [...heads(3), 'edge', 'heads'] } })
  })

  it('на пределе лесенки бросить нельзя — и ребра нет', () => {
    const top = winStreak(10, COIN_MAX_STREAK)
    expect(throwCoin(top, 'heads', EDGE)).toBeNull()
  })

  it('закрыли во время броска с ребром — при открытии тот же итог', () => {
    const saved = JSON.parse(JSON.stringify(throwCoin(winStreak(50, 2), 'heads', EDGE)))
    expect(saved.toss).toEqual({ pick: 'heads', landed: 'edge' })
    const restored = parseCoin(saved) as CoinState
    expect(landToss(restored)).toMatchObject({ result: 'edge', state: { bet: 50, pot: 200, streak: 2, log: [...heads(2), 'edge'] } })
    // Запись без журнала (как до Р-24) — журнал пустой, итог тот же
    const old = parseCoin({ bet: 50, pot: 200, streak: 2, toss: { pick: 'heads', landed: 'edge' } }) as CoinState
    expect(landToss(old)).toEqual({
      toss: { pick: 'heads', landed: 'edge' },
      result: 'edge',
      state: { bet: 50, pot: 200, streak: 2, log: ['edge'] },
    })
  })
})

describe('«Монетка»: сохранённая партия', () => {
  it('старая запись { bet } — начало серии: ставка снята, сторона не выбрана', () => {
    expect(parseCoin({ bet: 50 })).toEqual({ bet: 50, pot: 50, streak: 0, log: [] })
  })

  it('новая запись — как есть; с брошенной монетой — тот же бросок', () => {
    expect(parseCoin({ bet: 50, pot: 200, streak: 2 })).toEqual({ bet: 50, pot: 200, streak: 2, log: [] })
    const withToss = { bet: 50, pot: 200, streak: 2, log: ['tails', 'edge', 'heads'], toss: { pick: 'tails', landed: 'heads' } }
    expect(parseCoin(withToss)).toEqual(withToss)
    expect(parseCoin({ bet: 10, pot: 10, streak: 0, toss: { pick: 'heads', landed: 'heads' } })).toEqual({
      bet: 10,
      pot: 10,
      streak: 0,
      log: [],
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
      { bet: 50, pot: 100, streak: 1, toss: { pick: 'heads', landed: 'side' } },
      { bet: 10, pot: top, streak: COIN_MAX_STREAK, toss: { pick: 'heads', landed: 'edge' } }, // ребро на пределе
      { bet: 50, log: [] }, // журнал без кона и серии
      { bet: 50, pot: 100, streak: 1, log: 'heads' }, // журнал испорчен
      { bet: 50, pot: 100, streak: 1, log: ['heads', 'side'] },
      { bet: 50, pot: 100, streak: 1, log: [null] },
    ]) {
      expect(parseCoin(bad)).toBeNull()
    }
    // Предел лесенки без броска — годная партия: только «Забрать»
    expect(parseCoin({ bet: 10, pot: top, streak: COIN_MAX_STREAK })).toEqual({ bet: 10, pot: top, streak: COIN_MAX_STREAK, log: [] })
  })
})

describe('«Монетка»: итоги сессии', () => {
  const H: Landed = 'heads'
  const T: Landed = 'tails'
  const E: Landed = 'edge'

  it('броски, орлы, решки, рёбра; серия одной стороны — по выпавшему, ребро её не обрывает и в неё не входит', () => {
    const data = addLogToSession(EMPTY_COIN_SESSION, [H, H, T, E, T, T, H])
    expect(data).toEqual({ throws: 7, heads: 3, tails: 3, edges: 1, run: 1, side: 'heads', bestRun: 3 })
    expect(addLogToSession(EMPTY_COIN_SESSION, [E, E])).toEqual({ ...EMPTY_COIN_SESSION, throws: 2, edges: 2 })
    expect(addLogToSession(EMPTY_COIN_SESSION, [T, E, T])).toMatchObject({ run: 2, side: 'tails', bestRun: 2 })
  })

  it('доли — проценты целыми', () => {
    expect(percentOf(22, 40)).toBe(55)
    expect(percentOf(18, 40)).toBe(45)
    expect(percentOf(1, 3)).toBe(33)
    expect(percentOf(2, 3)).toBe(67)
    expect(percentOf(0, 0)).toBe(0)
  })

  it('серия сторон идёт через границу двух партий; перерыв больше 2 ч — новая сессия', () => {
    const t = Date.UTC(2026, 11, 19, 20)
    const first = coinSessionAfter(null, [T, H, H], t)
    expect(first).toEqual({ start: t, last: t, data: { throws: 3, heads: 2, tails: 1, edges: 0, run: 2, side: 'heads', bestRun: 2 } })
    const second = coinSessionAfter(first, [H, E, H, T], t + SESSION_GAP_MS)
    expect(second).toEqual({
      start: t,
      last: t + SESSION_GAP_MS,
      data: { throws: 7, heads: 4, tails: 2, edges: 1, run: 1, side: 'tails', bestRun: 4 },
    })
    const later = t + 2 * SESSION_GAP_MS + 1
    expect(coinSessionAfter(second, [H], later)).toEqual({
      start: later,
      last: later,
      data: { throws: 1, heads: 1, tails: 0, edges: 0, run: 1, side: 'heads', bestRun: 1 },
    })
  })

  it('запись сессии читается обратно; испорченная — null', () => {
    const session = coinSessionAfter(null, [H, T, T, E], 1000)
    expect(parseSession(JSON.parse(JSON.stringify(session)), parseCoinSession)).toEqual(session)
    const data = session.data
    expect(parseCoinSession(EMPTY_COIN_SESSION)).toEqual(EMPTY_COIN_SESSION)
    expect(parseCoinSession({ ...data, extra: 1 })).toEqual(data)
    for (const bad of [
      null,
      42,
      { ...data, throws: -1 },
      { ...data, heads: 1.5 },
      { ...data, edges: undefined },
      { ...data, side: 'edge' },
      { ...data, throws: data.throws + 1 }, // части не сходятся
      { ...data, run: data.bestRun + 1 },
      { ...data, side: null }, // серия без стороны
    ]) {
      expect(parseCoinSession(bad)).toBeNull()
    }
  })

  it('счёт «Статистики» из журнала серии: heads, tails, edges, throws — копятся в stats:coin', () => {
    expect(coinCounts([])).toEqual({ heads: 0, tails: 0, edges: 0, throws: 0 })
    const first = { walletDelta: 200, streak: 2, counts: coinCounts([H, E, T]) }
    const stats = recordGame({ played: 0 }, casino, 50, first, '20261219')
    const lost = { walletDelta: 0, streak: 0, counts: coinCounts([H]) }
    expect(recordGame(stats, casino, 50, lost, '20261219')).toMatchObject({
      played: 2,
      bestStreak: 2,
      counts: { heads: 2, tails: 1, edges: 1, throws: 4 },
      counted: 2,
      since: '20261219',
    })
  })

  it('серия одной стороны словами', () => {
    expect(sideCount(1, 'heads')).toBe('1 орёл')
    expect(sideCount(3, 'tails')).toBe('3 решки')
    expect(sideCount(5, 'heads')).toBe('5 орлов')
    expect(sideCount(12, 'tails')).toBe('12 решек')
    expect(sideCount(21, 'tails')).toBe('21 решка')
    expect(sideCount(22, 'heads')).toBe('22 орла')
  })
})
