import { describe, expect, it } from 'vitest'
import { RANKS, type Card } from '../../cards/cards'
import { seeded } from '../../random'
import {
  blackjackPayout,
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
