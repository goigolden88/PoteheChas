import { describe, expect, it } from 'vitest'
import { RANKS, type Card } from '../../cards/cards'
import { seeded } from '../../random'
import { BLACKJACK_JOURNAL, SESSION_GAP_MS } from '../../config'
import {
  addRoundToSession,
  BLACKJACK_COUNT,
  blackjackPayout,
  EMPTY_BLACKJACK_SESSION,
  journalRound,
  parseBlackjackSession,
  parseJournal,
  roundCounts,
  roundSummary,
  sessionAfter,
  withJournalRound,
  type JournalRound,
  canDouble,
  canSplit,
  dealerPeeks,
  dealerStep,
  deal,
  double,
  fullShoe,
  handOutcome,
  handValue,
  hit,
  isBlackjack,
  newShoe,
  parseRound,
  playDealer,
  readyShoe,
  roundCards,
  roundPayout,
  shoeWithout,
  split,
  stand,
  valueLabel,
  type Hand,
  type Round,
  type Table,
} from './rules'

// Башмак с заданными картами сверху; ниже — запас, чтобы раздача не тасовала (52 и больше)
const stacked = (top: Card[]): Card[] => [...top, ...Array.from({ length: 60 }, () => '5c')]

// Раздача по порядку: игроку, дилеру (открытая), игроку, дилеру (рубашкой); дальше — добор
const dealt = (p1: Card, d1: Card, p2: Card, d2: Card, rest: Card[] = [], bet = 100): Table =>
  deal(stacked([p1, d1, p2, d2, ...rest]), bet, seeded(1))

const hand = (cards: Card[], bet = 100, extra: Partial<Hand> = {}): Hand => ({
  cards,
  bet,
  doubled: false,
  split: false,
  done: true,
  ...extra,
})

describe('Блэкджек: башмак', () => {
  it('4 колоды — 208 карт, по 16 каждого ранга', () => {
    const shoe = newShoe(seeded(7))
    expect(shoe).toHaveLength(208)
    for (const r of RANKS) expect(shoe.filter((c) => c[0] === r)).toHaveLength(16)
    expect([...shoe].sort()).toEqual([...fullShoe()].sort())
  })

  it('перетасовка — при остатке меньше 52, не раньше', () => {
    const shoe = newShoe(seeded(7))
    const at52 = shoe.slice(0, 52)
    expect(readyShoe(at52, seeded(8))).toBe(at52)
    const at51 = shoe.slice(0, 51)
    const fresh = readyShoe(at51, seeded(8))
    expect(fresh).toHaveLength(208)
    expect(deal(at51, 10, seeded(8)).shoe).toHaveLength(204)
    expect(deal(at52, 10, seeded(8)).shoe).toEqual(at52.slice(4))
  })

  it('посреди раздачи не тасуется: добор — со следующей карты башмака', () => {
    const t = dealt('5h', '9s', '6d', '7c', ['2s', '3s'])
    const left = t.shoe.length
    const after = hit(t)
    expect(after.round.hands[0].cards).toEqual(['5h', '6d', '2s'])
    expect(after.shoe).toHaveLength(left - 1)
  })

  it('восстановленная раздача — новый башмак без карт со стола', () => {
    const t = dealt('Ah', '9s', 'Ad', '7c')
    const cards = roundCards(t.round)
    const shoe = shoeWithout(cards, seeded(3))
    expect(shoe).toHaveLength(204)
    expect(shoe.filter((c) => c === 'Ah')).toHaveLength(3)
    expect(shoe.filter((c) => c === 'Ad')).toHaveLength(3)
    expect(shoe.filter((c) => c === '9s')).toHaveLength(3)
  })

  it('одно зерно — одна раздача', () => {
    const one = deal(newShoe(seeded(20261216)), 100, seeded(1))
    const two = deal(newShoe(seeded(20261216)), 100, seeded(1))
    expect(one).toEqual(two)
    expect(deal(newShoe(seeded(5)), 100, seeded(1))).not.toEqual(one)
  })
})

describe('Блэкджек: очки', () => {
  it('2–10 по номиналу, картинки — 10, туз — 11 или 1', () => {
    expect(handValue(['2s', '9h']).total).toBe(11)
    expect(handValue(['Ts', 'Jh']).total).toBe(20)
    expect(handValue(['Qs', 'Kh']).total).toBe(20)
    expect(handValue(['As', 'Kh']).total).toBe(21)
  })

  it('A+A+9 = 21; A+6 — «мягкие 17»; A+6+10 = 17', () => {
    expect(handValue(['As', 'Ah', '9d'])).toEqual({ total: 21, soft: true })
    expect(handValue(['As', '6h'])).toEqual({ total: 17, soft: true })
    expect(valueLabel(['As', '6h'])).toBe('7 / 17')
    expect(handValue(['As', '6h', 'Td'])).toEqual({ total: 17, soft: false })
    expect(valueLabel(['As', '6h', 'Td'])).toBe('17')
  })

  it('перебор — больше 21', () => {
    expect(handValue(['Ts', '9h', '5d']).total).toBe(24)
    expect(handValue(['As', 'Ah', 'Ad', 'Ac', 'Ts', 'Kd']).total).toBe(24)
  })

  it('блэкджек — туз и десятка первыми двумя картами, не после разделения', () => {
    expect(isBlackjack(['As', 'Kh'])).toBe(true)
    expect(isBlackjack(['Th', 'Ad'])).toBe(true)
    expect(isBlackjack(['As', '5h', '5d'])).toBe(false)
    expect(isBlackjack(['As', 'Kh'], true)).toBe(false)
  })
})

describe('Блэкджек: раздача и подсмотр', () => {
  it('две карты игроку, дилеру — открытая и закрытая; ход игрока', () => {
    const t = dealt('5h', '9s', '6d', '7c')
    expect(t.round.hands[0].cards).toEqual(['5h', '6d'])
    expect(t.round.dealer).toEqual(['9s', '7c'])
    expect(t.round.phase).toBe('player')
  })

  it('дилер смотрит закрытую только при тузе и десятке', () => {
    expect(dealerPeeks('As')).toBe(true)
    expect(dealerPeeks('Ts')).toBe(true)
    expect(dealerPeeks('Kd')).toBe(true)
    expect(dealerPeeks('9s')).toBe(false)
    expect(dealerPeeks('2c')).toBe(false)
  })

  it('открытая туз, закрытая десятка — блэкджек дилера: раздача кончена, ставка проиграна', () => {
    const t = dealt('9h', 'As', '9d', 'Kc')
    expect(t.round.phase).toBe('done')
    expect(roundPayout(t.round)).toBe(0)
    expect(canDouble(t.round, 1000)).toBe(false)
    expect(canSplit(t.round, 1000)).toBe(false)
  })

  it('открытая десятка, закрытая туз — блэкджек дилера', () => {
    const t = dealt('9h', 'Qs', '7d', 'Ac')
    expect(t.round.phase).toBe('done')
    expect(roundPayout(t.round)).toBe(0)
  })

  it('открытая туз, блэкджека нет — ход игрока, «Удвоить» и «Разделить» доступны', () => {
    const t = dealt('8h', 'As', '8d', '7c')
    expect(t.round.phase).toBe('player')
    expect(canDouble(t.round, 1000)).toBe(true)
    expect(canSplit(t.round, 1000)).toBe(true)
  })

  it('блэкджек игрока против блэкджека дилера — ничья, ставка вернулась', () => {
    const t = dealt('Ah', 'Ks', 'Td', 'Ac')
    expect(t.round.phase).toBe('done')
    expect(roundPayout(t.round)).toBe(100)
  })

  it('блэкджек игрока — выплата сразу 3:2', () => {
    const t = dealt('Ah', '9s', 'Kd', '7c')
    expect(t.round.phase).toBe('done')
    expect(roundPayout(t.round)).toBe(250)
  })
})

describe('Блэкджек: ходы игрока', () => {
  it('«Ещё»: перебор — рука проиграна сразу, дилер не добирает', () => {
    const t = hit(dealt('Th', '9s', '6d', '7c', ['Kh', '2s']))
    expect(t.round.hands[0].cards).toEqual(['Th', '6d', 'Kh'])
    expect(t.round.phase).toBe('done')
    expect(t.round.dealer).toEqual(['9s', '7c'])
    expect(roundPayout(t.round)).toBe(0)
  })

  it('«Ещё»: 21 — рука закрывается сама, ход дилера', () => {
    const t = hit(dealt('Th', '9s', '6d', '7c', ['5h']))
    expect(handValue(t.round.hands[0].cards).total).toBe(21)
    expect(t.round.phase).toBe('dealer')
  })

  it('«Хватит» — ход дилера', () => {
    const t = stand(dealt('Th', '9s', '7d', '7c'))
    expect(t.round.phase).toBe('dealer')
  })

  it('«Удвоить» и «Разделить» — только если в кошельке хватает', () => {
    const t = dealt('8h', '9s', '8d', '7c')
    expect(canDouble(t.round, 100)).toBe(true)
    expect(canDouble(t.round, 99)).toBe(false)
    expect(canSplit(t.round, 100)).toBe(true)
    expect(canSplit(t.round, 99)).toBe(false)
  })

  it('«Удвоить» — только на двух картах', () => {
    const t = hit(dealt('2h', '9s', '3d', '7c', ['4h']))
    expect(t.round.hands[0].cards).toHaveLength(3)
    expect(canDouble(t.round, 1000)).toBe(false)
  })

  it('«Удвоить» — выигрыш: ставка вдвое, одна карта, рука закрыта', () => {
    // 6+5 = 11, удвоение — десятка: 21; дилер 9+7 = 16, берёт десятку — 26, перебор
    let t = double(dealt('6h', '9s', '5d', '7c', ['Th', 'Kd']))
    expect(t.round.hands[0]).toEqual({ cards: ['6h', '5d', 'Th'], bet: 200, doubled: true, split: false, done: true })
    expect(t.round.phase).toBe('dealer')
    t = playDealer(t)
    expect(t.round.dealer).toEqual(['9s', '7c', 'Kd'])
    expect(roundPayout(t.round)).toBe(400)
  })

  it('«Удвоить» — проигрыш: обе ставки', () => {
    // 6+5 = 11, удвоение — двойка: 13; дилер 10+8 = 18
    const t = playDealer(double(dealt('6h', 'Ts', '5d', '8c', ['2h'])))
    expect(t.round.hands[0].bet).toBe(200)
    expect(roundPayout(t.round)).toBe(0)
  })

  it('пара — один ранг: две дамы — да, дама и король — нет', () => {
    expect(canSplit(dealt('Qh', '9s', 'Qd', '7c').round, 1000)).toBe(true)
    expect(canSplit(dealt('Qh', '9s', 'Kd', '7c').round, 1000)).toBe(false)
  })
})

describe('Блэкджек: разделение', () => {
  it('две руки считаются отдельно: каждая — своя ставка и свой итог', () => {
    // 8 и 8: первая добирает 3 (11), вторая — K (18). Первая: «Ещё» — 9 = 20, «Хватит»; вторая: «Хватит».
    // Дилер 10+9 = 19: первая выиграла (20), вторая проиграла (18)
    let t = split(dealt('8h', 'Ts', '8d', '9c', ['3h', 'Kd', '9h']))
    expect(t.round.hands.map((h) => h.cards)).toEqual([
      ['8h', '3h'],
      ['8d', 'Kd'],
    ])
    expect(t.round.hands.map((h) => h.bet)).toEqual([100, 100])
    expect(t.round.active).toBe(0)
    expect(canSplit(t.round, 1000)).toBe(false) // один раз
    t = hit(t)
    t = stand(t)
    expect(t.round.active).toBe(1)
    expect(t.round.phase).toBe('player')
    t = playDealer(stand(t))
    expect(t.round.dealer).toEqual(['Ts', '9c'])
    expect(handOutcome(t.round.hands[0], t.round.dealer)).toEqual({ outcome: 'win', payout: 200 })
    expect(handOutcome(t.round.hands[1], t.round.dealer)).toEqual({ outcome: 'lose', payout: 0 })
    expect(roundPayout(t.round)).toBe(200)
  })

  it('удвоение после разделения — можно', () => {
    const t = split(dealt('8h', 'Ts', '8d', '9c', ['3h', 'Kd', '9h']))
    expect(canDouble(t.round, 100)).toBe(true)
    const d = double(t)
    expect(d.round.hands[0]).toMatchObject({ cards: ['8h', '3h', '9h'], bet: 200, doubled: true, done: true })
    expect(d.round.active).toBe(1)
  })

  it('тузы — по одной карте и закрыты; туз и десятка — 21, не блэкджек (1:1)', () => {
    // A и A: первая добирает K (21), вторая — 7 (18). Дилер 9+8 = 17
    let t = split(dealt('Ah', '9s', 'Ad', '8c', ['Kh', '7d']))
    expect(t.round.hands.map((h) => h.cards)).toEqual([
      ['Ah', 'Kh'],
      ['Ad', '7d'],
    ])
    expect(t.round.hands.every((h) => h.done)).toBe(true)
    expect(t.round.phase).toBe('dealer')
    expect(canDouble(t.round, 1000)).toBe(false)
    t = playDealer(t)
    expect(handOutcome(t.round.hands[0], t.round.dealer)).toEqual({ outcome: 'win', payout: 200 })
    expect(handOutcome(t.round.hands[1], t.round.dealer)).toEqual({ outcome: 'win', payout: 200 })
  })

  it('разделённые тузы не удваиваются', () => {
    const round: Round = {
      hands: [hand(['Ah', '2h'], 100, { split: true, done: false }), hand(['Ad', '7d'], 100, { split: true })],
      active: 0,
      dealer: ['9s', '8c'],
      phase: 'player',
    }
    expect(canDouble(round, 1000)).toBe(false)
  })

  it('21 после разделения на двух картах — рука закрыта сама, 1:1', () => {
    // T и T: первая добирает A (21 — закрыта), вторая — 9
    const t = split(dealt('Th', '9s', 'Td', '8c', ['Ah', '9d']))
    expect(t.round.hands[0].done).toBe(true)
    expect(t.round.active).toBe(1)
    expect(handOutcome(t.round.hands[0], ['9s', '8c']).payout).toBe(200)
  })
})

describe('Блэкджек: дилер', () => {
  const table = (dealer: Card[], shoe: Card[]): Table => ({
    shoe,
    round: { hands: [hand(['Th', '8d'])], active: 0, dealer, phase: 'dealer' },
  })

  it('на 16 берёт', () => {
    const t = dealerStep(table(['Ts', '6c'], ['2h', '3h']))
    expect(t.round.dealer).toEqual(['Ts', '6c', '2h'])
    expect(t.round.phase).toBe('done') // 18 — стоит
  })

  it('на «мягких» 17 стоит', () => {
    const t = dealerStep(table(['As', '6c'], ['2h']))
    expect(t.round.dealer).toEqual(['As', '6c'])
    expect(t.round.phase).toBe('done')
  })

  it('берёт по одной, пока меньше 17', () => {
    const t = playDealer(table(['2s', '3c'], ['4h', '2d', '6c', 'Kh']))
    expect(t.round.dealer).toEqual(['2s', '3c', '4h', '2d', '6c'])
    expect(handValue(t.round.dealer).total).toBe(17)
    expect(t.shoe).toEqual(['Kh'])
  })
})

describe('Блэкджек: выплаты', () => {
  it('проигрыш — 0, ничья — ставка, выигрыш — две ставки', () => {
    expect(handOutcome(hand(['Th', '7d']), ['Ts', '8c'])).toEqual({ outcome: 'lose', payout: 0 })
    expect(handOutcome(hand(['Th', '8d']), ['Ts', '8c'])).toEqual({ outcome: 'push', payout: 100 })
    expect(handOutcome(hand(['Th', '9d']), ['Ts', '8c'])).toEqual({ outcome: 'win', payout: 200 })
    expect(handOutcome(hand(['Th', '5d']), ['Ts', '6c', 'Kd'])).toEqual({ outcome: 'win', payout: 200 })
    expect(handOutcome(hand(['Th', '5d', 'Kc']), ['Ts', '6c', 'Kd'])).toEqual({ outcome: 'bust', payout: 0 })
  })

  it('блэкджек 3:2; против блэкджека — ничья', () => {
    expect(handOutcome(hand(['Ah', 'Kd']), ['Ts', '8c'])).toEqual({ outcome: 'blackjack', payout: 250 })
    expect(handOutcome(hand(['Ah', 'Kd']), ['Ts', 'Ac'])).toEqual({ outcome: 'push', payout: 100 })
    expect(handOutcome(hand(['Ah', '5d', '5c']), ['Ts', 'Ac'])).toEqual({ outcome: 'lose', payout: 0 })
  })

  it('нечётная ставка — 3:2 целым вниз', () => {
    expect(blackjackPayout(10)).toBe(25)
    expect(blackjackPayout(15)).toBe(37)
    expect(blackjackPayout(1)).toBe(2)
  })
})

describe('Блэкджек: сохранённая раздача', () => {
  it('годная — как есть, испорченная — null', () => {
    const t = dealt('8h', '9s', '8d', '7c')
    expect(parseRound(JSON.parse(JSON.stringify(t.round)))).toEqual(t.round)
    expect(parseRound(null)).toBeNull()
    expect(parseRound({ ...t.round, phase: 'bet' })).toBeNull()
    expect(parseRound({ ...t.round, active: 2 })).toBeNull()
    expect(parseRound({ ...t.round, dealer: ['9s'] })).toBeNull()
    expect(parseRound({ ...t.round, hands: [{ ...t.round.hands[0], bet: 0 }] })).toBeNull()
    expect(parseRound({ ...t.round, hands: [{ ...t.round.hands[0], cards: ['1x'] }] })).toBeNull()
  })
})

// Окончённая раздача: руки и карты дилера
const over = (hands: Hand[], dealer: Card[]): Round => ({ hands, active: 0, dealer, phase: 'done' })
const splitHand = (cards: Card[], bet = 100, extra: Partial<Hand> = {}) => hand(cards, bet, { split: true, ...extra })

describe('Блэкджек: сводка раунда', () => {
  it('одна рука: победа, поражение, ничья, перебор — по выплате против ставки', () => {
    const win = roundSummary(over([hand(['Ts', '9h'])], ['Th', '8d']))
    expect(win).toMatchObject({ result: 'win', stake: 100, payout: 200, net: 100, split: false, busts: 0 })
    expect(win.hands).toEqual([{ cards: ['Ts', '9h'], bet: 100, doubled: false, outcome: 'win', payout: 200 }])
    expect(roundSummary(over([hand(['Ts', '7h'])], ['Th', '8d']))).toMatchObject({ result: 'loss', net: -100 })
    expect(roundSummary(over([hand(['Ts', '8h'])], ['Th', '8d']))).toMatchObject({ result: 'push', net: 0 })
    const bust = roundSummary(over([hand(['Ts', '8h', '5c'])], ['Th', '6d']))
    expect(bust).toMatchObject({ result: 'loss', net: -100, busts: 1 })
    expect(roundCounts(bust)).toMatchObject({ loss: 1, win: 0, push: 0, hands: 1, bust: 1 })
  })

  it('разделение: одна рука выиграла, другая проиграла — итог по сумме рук', () => {
    // 19 против 18 — +200, перебор — 0: выплата 200 при ставках 200 — ничья
    const push = roundSummary(over([splitHand(['Ts', '9h']), splitHand(['Td', '5c', 'Kh'])], ['Th', '8d']))
    expect(push).toMatchObject({ result: 'push', stake: 200, payout: 200, net: 0, split: true, busts: 1 })
    expect(push.hands.map((h) => h.outcome)).toEqual(['win', 'bust'])
    expect(roundCounts(push)).toMatchObject({ push: 1, hands: 2, bust: 1, splits: 1, splitsNet: 0 })

    // Первая удвоена и выиграла (+400 при 200), вторая — перебор: 400 при ставках 300 — победа
    const win = roundSummary(
      over([splitHand(['5s', '6h', 'Td'], 200, { doubled: true }), splitHand(['Td', '5c', 'Kh'])], ['Th', '8d']),
    )
    expect(win).toMatchObject({ result: 'win', stake: 300, payout: 400, net: 100, doubles: 1, doublesNet: 200 })
    expect(roundCounts(win)).toMatchObject({ win: 1, doubles: 1, doublesNet: 200, splits: 1, splitsNet: 100 })

    // Ничья руки (18 на 18) и перебор: 100 при ставках 200 — поражение, итог разделения минусом
    const loss = roundSummary(over([splitHand(['Ts', '8h']), splitHand(['Td', '5c', 'Kh'])], ['Th', '8d']))
    expect(loss).toMatchObject({ result: 'loss', net: -100 })
    expect(roundCounts(loss)).toMatchObject({ loss: 1, splits: 1, splitsNet: -100 })
  })

  it('удвоение: проигранная удвоенная рука — итог удвоений минусом', () => {
    const s = roundSummary(over([hand(['5s', '6h', '2d'], 200, { doubled: true })], ['Th', '8d']))
    expect(roundCounts(s)).toMatchObject({ loss: 1, doubles: 1, doublesNet: -200, splits: 0, splitsNet: 0 })
  })

  it('блэкджек сразу: у вас, у дилера, у обоих (блэкджек против блэкджека — ничья)', () => {
    const mine = roundSummary(over([hand(['As', 'Kd'])], ['9h', '7c']))
    expect(mine).toMatchObject({ result: 'win', payout: 250, playerBlackjack: true, dealerBlackjack: false })
    expect(roundCounts(mine)).toMatchObject({ bjPlayer: 1, bjDealer: 0, bjBoth: 0 })

    const dealers = roundSummary(over([hand(['9s', '9d'], 100, { done: false })], ['Ah', 'Kc']))
    expect(dealers).toMatchObject({ result: 'loss', playerBlackjack: false, dealerBlackjack: true })
    expect(roundCounts(dealers)).toMatchObject({ bjPlayer: 0, bjDealer: 1, bjBoth: 0 })

    const both = roundSummary(over([hand(['As', 'Kd'])], ['Ah', 'Qc']))
    expect(both).toMatchObject({ result: 'push', net: 0, playerBlackjack: true, dealerBlackjack: true })
    expect(roundCounts(both)).toMatchObject({ push: 1, bjPlayer: 0, bjDealer: 0, bjBoth: 1 })
    // В сессии блэкджек игрока считается и против блэкджека дилера
    expect(addRoundToSession(EMPTY_BLACKJACK_SESSION, both)).toMatchObject({ rounds: 1, pushes: 1, blackjacks: 1, net: 0 })
  })

  it('после разделения туз и десятка — не блэкджек', () => {
    const s = roundSummary(over([splitHand(['As', 'Kd']), splitHand(['Ah', '9c'])], ['Th', '7d']))
    expect(s.playerBlackjack).toBe(false)
    expect(roundCounts(s)).toMatchObject({ bjPlayer: 0, bjBoth: 0, win: 1 })
  })

  it('счёт для «Статистики» — все ключи, и при нуле', () => {
    const counts = roundCounts(roundSummary(over([hand(['Ts', '9h'])], ['Th', '8d'])))
    expect(Object.keys(counts).sort()).toEqual([...BLACKJACK_COUNT].sort())
    expect(counts).toEqual({
      win: 1,
      loss: 0,
      push: 0,
      hands: 1,
      bust: 0,
      bjPlayer: 0,
      bjDealer: 0,
      bjBoth: 0,
      doubles: 0,
      doublesNet: 0,
      splits: 0,
      splitsNet: 0,
    })
  })
})

describe('Блэкджек: итоги сессии', () => {
  const WIN = roundSummary(over([hand(['Ts', '9h'])], ['Th', '8d']))
  const LOSS = roundSummary(over([hand(['Ts', '7h'])], ['Th', '8d']))
  const PUSH = roundSummary(over([hand(['Ts', '8h'])], ['Th', '8d']))

  it('раунды, победы / поражения / ничьи, итог в фишках', () => {
    const data = [WIN, LOSS, LOSS, PUSH].reduce(addRoundToSession, EMPTY_BLACKJACK_SESSION)
    expect(data).toEqual({ rounds: 4, wins: 1, losses: 2, pushes: 1, blackjacks: 0, net: -100, streak: 0, bestStreak: 1 })
  })

  it('серия — побед подряд; поражение и ничья обрывают; лучшая — наибольшая', () => {
    const data = [WIN, WIN, LOSS, WIN, WIN, WIN, PUSH, WIN].reduce(addRoundToSession, EMPTY_BLACKJACK_SESSION)
    expect(data.streak).toBe(1)
    expect(data.bestStreak).toBe(3)
    expect(data.wins).toBe(6)
  })

  it('(прежняя сессия, сводка, now) → новая; перерыв дольше 2 ч — новая сессия с этого раунда', () => {
    const t = 1_766_000_000_000
    const first = sessionAfter(null, WIN, t)
    expect(first).toEqual({ start: t, last: t, data: { ...EMPTY_BLACKJACK_SESSION, rounds: 1, wins: 1, net: 100, streak: 1, bestStreak: 1 } })
    const second = sessionAfter(first, LOSS, t + SESSION_GAP_MS)
    expect(second).toMatchObject({ start: t, last: t + SESSION_GAP_MS, data: { rounds: 2, net: 0 } })
    const later = t + 2 * SESSION_GAP_MS + 1
    expect(sessionAfter(second, LOSS, later)).toEqual({
      start: later,
      last: later,
      data: { ...EMPTY_BLACKJACK_SESSION, rounds: 1, losses: 1, net: -100 },
    })
  })

  it('числа сессии: годные — как есть, испорченные — null', () => {
    const data = [WIN, LOSS].reduce(addRoundToSession, EMPTY_BLACKJACK_SESSION)
    expect(parseBlackjackSession(JSON.parse(JSON.stringify(data)))).toEqual(data)
    expect(parseBlackjackSession({ ...data, extra: 1 })).toEqual(data)
    expect(parseBlackjackSession(null)).toBeNull()
    expect(parseBlackjackSession({ ...data, rounds: -1 })).toBeNull()
    expect(parseBlackjackSession({ ...data, net: 1.5 })).toBeNull()
    expect(parseBlackjackSession({ ...data, wins: undefined })).toBeNull()
  })
})

describe('Блэкджек: «Журнал»', () => {
  const split = roundSummary(
    over([splitHand(['5s', '6h', 'Td'], 200, { doubled: true }), splitHand(['Td', '5c', 'Kh'])], ['Th', '8d']),
  )
  const entry = (at: number): JournalRound => journalRound(split, at)

  it('раунд — { at, dealer, hands: [{ cards, bet, doubled, outcome, payout }], net }', () => {
    expect(entry(5)).toEqual({
      at: 5,
      dealer: ['Th', '8d'],
      hands: [
        { cards: ['5s', '6h', 'Td'], bet: 200, doubled: true, outcome: 'win', payout: 400 },
        { cards: ['Td', '5c', 'Kh'], bet: 100, doubled: false, outcome: 'bust', payout: 0 },
      ],
      net: 100,
    })
  })

  it('новый первым; 51-й раунд вытесняет самый старый', () => {
    let journal: JournalRound[] = []
    for (let at = 1; at <= BLACKJACK_JOURNAL; at++) journal = withJournalRound(journal, entry(at))
    expect(journal).toHaveLength(50)
    expect(journal[0].at).toBe(50)
    expect(journal[49].at).toBe(1)
    journal = withJournalRound(journal, entry(51))
    expect(journal).toHaveLength(50)
    expect(journal[0].at).toBe(51)
    expect(journal[49].at).toBe(2)
  })

  it('разбор записи: годные — как есть, испорченные раунды отбрасываются, больше 50 — обрезается', () => {
    const good = [entry(3), entry(2), entry(1)]
    expect(parseJournal(JSON.parse(JSON.stringify(good)))).toEqual(good)
    expect(parseJournal(null)).toEqual([])
    expect(parseJournal({ 0: entry(1) })).toEqual([])
    const bad = [
      null,
      { ...entry(9), at: -1 },
      { ...entry(9), dealer: ['Th'] },
      { ...entry(9), net: 999 }, // итог не сходится с руками
      { ...entry(9), hands: [] },
      { ...entry(9), hands: [{ ...split.hands[0], outcome: 'jackpot' }] },
      { ...entry(9), hands: [{ ...split.hands[0], cards: ['1x', '2y'] }, split.hands[1]] },
    ]
    expect(parseJournal([entry(3), ...bad, entry(1)])).toEqual([entry(3), entry(1)])
    const long = Array.from({ length: 60 }, (_, i) => entry(60 - i))
    const parsed = parseJournal(long)
    expect(parsed).toHaveLength(50)
    expect(parsed[0].at).toBe(60)
  })
})
