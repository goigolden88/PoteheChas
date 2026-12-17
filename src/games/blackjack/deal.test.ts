import { describe, expect, it } from 'vitest'
import { type Card } from '../../cards/cards'
import { BLACKJACK_DEALER_PAUSE } from '../../config'
import { flightsEnd, planFlights } from '../../anim/flights'
import { seeded } from '../../random'
import { flyingCards, holeCardTurns } from './deal'
import { deal, dealerStep, double, fullShoe, hit, parseRound, split, stand, type Table } from './rules'

const random = seeded(17)

// Башмак, сверху — эти карты (дальше — полный, чтобы раздача не тасовала его заново)
const stack = (...cards: Card[]): Card[] => [...cards, ...fullShoe()]

// Раздача с картами по кругу: игроку, дилеру, игроку, дилеру, затем добор
const dealt = (...cards: Card[]): Table => deal(stack(...cards), 10, random)

describe('блэкджек: какие карты летят', () => {
  it('«Сдать» — игрок, дилер, игрок, дилер рубашкой', () => {
    const t = dealt('9h', '7c', '5d', 'Ts')
    expect(t.round.phase).toBe('player')
    expect(flyingCards(null, t.round)).toEqual(['h0-0', 'd-0', 'h0-1', 'd-1'])
  })

  it('«Сдать» с блэкджеком (раздача кончена сразу) — те же четыре', () => {
    const t = dealt('Ah', '7c', 'Kd', '9s')
    expect(t.round.phase).toBe('done')
    expect(flyingCards(null, t.round)).toEqual(['h0-0', 'd-0', 'h0-1', 'd-1'])
  })

  it('«Ещё» — одна карта в руку', () => {
    const t = dealt('2h', '7c', '3d', 'Ts', '4c')
    const next = hit(t)
    expect(flyingCards(t.round, next.round)).toEqual(['h0-2'])
  })

  it('«Удвоить» — одна карта в руку', () => {
    const t = dealt('5h', '7c', '6d', 'Ts', '9c')
    const next = double(t)
    expect(next.round.hands[0].doubled).toBe(true)
    expect(flyingCards(t.round, next.round)).toEqual(['h0-2'])
  })

  it('«Разделить» — вторая карта первой руки, потом второй', () => {
    const t = dealt('8h', '7c', '8d', 'Ts', '2c', '3s')
    const next = split(t)
    expect(next.round.hands).toHaveLength(2)
    expect(flyingCards(t.round, next.round)).toEqual(['h0-1', 'h1-1'])
  })

  it('после разделения «Ещё» во вторую руку — её третья карта', () => {
    const t = split(dealt('8h', '7c', '8d', 'Ts', '2c', '3s', '4h'))
    const second = stand(t)
    const next = hit(second)
    expect(flyingCards(second.round, next.round)).toEqual(['h1-2'])
  })

  it('карта дилера — одна за шаг, и садится в паузу между его картами', () => {
    const t = stand(dealt('Th', '5c', '9d', '6s', '3c', 'Kd'))
    expect(t.round.phase).toBe('dealer')
    const next = dealerStep(t)
    const keys = flyingCards(t.round, next.round)
    expect(keys).toEqual(['d-2'])
    expect(flightsEnd(planFlights(keys))).toBeLessThan(BLACKJACK_DEALER_PAUSE)
  })

  it('«Хватит» — ничего не летит', () => {
    const t = dealt('Th', '5c', '9d', '6s')
    expect(flyingCards(t.round, stand(t).round)).toEqual([])
  })

  it('восстановленная раздача (закрыли и открыли) — пусто', () => {
    const t = hit(dealt('2h', '7c', '3d', 'Ts', '4c'))
    const restored = parseRound(JSON.parse(JSON.stringify(t.round)))
    expect(restored).not.toBeNull()
    expect(flyingCards(restored, restored!)).toEqual([])
    expect(holeCardTurns(restored, restored!)).toBe(false)
  })

  it('порядок карт из башмака анимация не меняет: карты на столе — те же, что сверху башмака', () => {
    const t = dealt('9h', '7c', '5d', 'Ts')
    expect(t.round.hands[0].cards).toEqual(['9h', '5d'])
    expect(t.round.dealer).toEqual(['7c', 'Ts'])
  })
})

describe('блэкджек: переворот закрытой карты дилера', () => {
  it('«Хватит» — ход к дилеру, карта переворачивается', () => {
    const t = dealt('Th', '5c', '9d', '6s')
    expect(holeCardTurns(t.round, stand(t).round)).toBe(true)
  })

  it('перебор — раздача кончена, карта тоже открывается', () => {
    const t = dealt('Th', '5c', '9d', '6s', 'Kc')
    const next = hit(t)
    expect(next.round.phase).toBe('done')
    expect(holeCardTurns(t.round, next.round)).toBe(true)
  })

  it('новая раздача, «Ещё» без перебора и ход дилера — не переворачивается', () => {
    const t = dealt('2h', '7c', '3d', 'Ts', '4c')
    expect(holeCardTurns(null, t.round)).toBe(false)
    expect(holeCardTurns(t.round, hit(t).round)).toBe(false)
    const d = stand(dealt('Th', '5c', '9d', '6s', '3c'))
    expect(holeCardTurns(d.round, dealerStep(d).round)).toBe(false)
  })
})
