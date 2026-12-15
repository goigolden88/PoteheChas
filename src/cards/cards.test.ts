import { describe, expect, it } from 'vitest'
import { seeded, shuffle } from '../random'
import { buildDeck, cardFace, isCard } from './cards'

describe('колода', () => {
  it('52 разные карты: 13 рангов × 4 масти', () => {
    const deck = buildDeck()
    expect(deck).toHaveLength(52)
    expect(new Set(deck).size).toBe(52)
    expect(deck.every(isCard)).toBe(true)
    expect(deck.slice(0, 4)).toEqual(['2s', '2h', '2d', '2c'])
    expect(deck[51]).toBe('Ac')
  })

  it('перетасованная колода — те же 52 карты', () => {
    const deck = shuffle(buildDeck(), seeded(1))
    expect(deck).not.toEqual(buildDeck())
    expect([...deck].sort()).toEqual([...buildDeck()].sort())
  })

  it('не карта — не карта', () => {
    for (const raw of ['', 'A', '1s', 'Ax', 'AsK', 10, null]) expect(isCard(raw)).toBe(false)
  })
})

describe('карта на экране', () => {
  it('десятка — «10», масть значком, черви и бубны красные', () => {
    expect(cardFace('Th')).toEqual({ rank: '10', suit: '♥', red: true })
    expect(cardFace('Ad')).toEqual({ rank: 'A', suit: '♦', red: true })
    expect(cardFace('7s')).toEqual({ rank: '7', suit: '♠', red: false })
    expect(cardFace('Qc')).toEqual({ rank: 'Q', suit: '♣', red: false })
  })
})
