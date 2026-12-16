// «Монетка» — проба договора игры (Р-14): ставка снята, игрок выбирает сторону, бросок; угадал — ставка вдвое.
// Незаконченная партия ('game:coin') — CoinState: ставка снята, сторона ещё не выбрана.
import { COIN_PAYOUT } from '../../config'
import { randomBelow, type RandomBytes } from '../../random'

export type Side = 'heads' | 'tails' // орёл, решка

export type CoinState = { bet: number }

export type Toss = { landed: Side; payout: number }

// Партия после ставки
export function startRound(bet: number): CoinState {
  return { bet }
}

// Сохранённая партия; испорчена — null
export function parseCoin(value: unknown): CoinState | null {
  if (typeof value !== 'object' || value === null) return null
  const { bet } = value as Partial<CoinState>
  return typeof bet === 'number' && Number.isInteger(bet) && bet >= 1 ? { bet } : null
}

// Бросок — от источника случайности (Р-03)
export function flip(random: RandomBytes): Side {
  return randomBelow(2, random) === 0 ? 'heads' : 'tails'
}

// Выплата в кошелёк: угадал — ставка вдвое (1:1), нет — 0
export function payout(bet: number, pick: Side, landed: Side): number {
  return pick === landed ? bet * COIN_PAYOUT : 0
}

// Ход: выбрать сторону — бросок и выплата
export function toss(state: CoinState, pick: Side, random: RandomBytes): Toss {
  const landed = flip(random)
  return { landed, payout: payout(state.bet, pick, landed) }
}
