// Колода и карты. Карта — строка «ранг + масть»: 'Ah', 'Td', '7c'; ранги 2–9, T, J, Q, K, A;
// масти s h d c (пики, черви, бубны, трефы). Оценки покерных рук здесь нет — блэкджеку она не нужна.
//
// Источник: Magic_Fishki, main b54cce7 — запись карты, SUITS и порядок колоды из src/poker/cards.ts:1–43
// (buildDeck — только колода 52), cardFace из src/calc/pokerView.ts:577–581 (копия, Ш-219 Штаба).

export type Card = string

export const SUITS = ['s', 'h', 'd', 'c'] as const
export const RANKS = '23456789TJQKA'

// Полная колода по порядку: от двойки к тузу, внутри ранга — s h d c. Перемешивает shuffle (src/random.ts)
export function buildDeck(): Card[] {
  return [...RANKS].flatMap((r) => SUITS.map((s) => r + s))
}

export function isCard(value: unknown): value is Card {
  return typeof value === 'string' && value.length === 2 && RANKS.includes(value[0]) && (SUITS as readonly string[]).includes(value[1])
}

// Карта на экране: ранг и масть значком; черви и бубны — красные
export function cardFace(card: Card): { rank: string; suit: string; red: boolean } {
  const suits: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' }
  return { rank: card[0] === 'T' ? '10' : card[0], suit: suits[card[1]] ?? '?', red: card[1] === 'h' || card[1] === 'd' }
}
