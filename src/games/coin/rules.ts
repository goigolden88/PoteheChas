// «Монетка» (Р-18): серия бросков — одна партия. Ставка снимается один раз в начале серии; угадал — кон вдвое
// (pot = bet × 2^streak, выплата 1:1 на каждом шаге), серия + 1; не угадал — партия окончена, выплата 0;
// «Забрать» — после хотя бы одного угаданного, выплата — весь кон. Предел лесенки — COIN_MAX_STREAK.
// Бросок выпадает в момент касания и пишется в партию до показа (toss) — закрытием приложения не переиграть.
// Незаконченная партия ('game:coin') — CoinState; старая запись { bet } (до Р-18) читается как начало серии.
import { COIN_MAX_STREAK, COIN_PAYOUT } from '../../config'
import { randomBelow, type RandomBytes } from '../../random'

export type Side = 'heads' | 'tails' // орёл, решка

// Брошенная, ещё не показанная монета: что выбрал игрок и что выпало
export type Toss = { pick: Side; landed: Side }

export type CoinState = {
  bet: number // ставка серии, снята с кошелька в начале
  pot: number // на кону: bet × 2^streak
  streak: number // угаданных подряд в серии
  toss?: Toss
}

// Итог серии для finish (GameResult): выплата в кошелёк и угаданных подряд — для рекорда серии
export type CoinEnd = { walletDelta: number; streak: number }

// Показ брошенной монеты: угадал — серия идёт дальше (state); нет — серия окончена (end)
export type Landing = { toss: Toss; won: true; state: CoinState } | { toss: Toss; won: false; end: CoinEnd }

const isSide = (x: unknown): x is Side => x === 'heads' || x === 'tails'

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0

// Кон после streak угаданных; не целое в пределах Number.MAX_SAFE_INTEGER — null
export function potFor(bet: number, streak: number): number | null {
  const pot = bet * COIN_PAYOUT ** streak
  return Number.isSafeInteger(pot) ? pot : null
}

// Начало серии: ставка снята, бросков ещё нет
export function startSeries(bet: number): CoinState {
  return { bet, pot: bet, streak: 0 }
}

// Можно ли бросить: монета не в воздухе, лесенка не на пределе, удвоенный кон — целое в пределах
export function canThrow(state: CoinState): boolean {
  return !state.toss && state.streak < COIN_MAX_STREAK && potFor(state.bet, state.streak + 1) !== null
}

// Бросок от источника случайности (Р-03): каждая сторона — ровно половина
export function flip(random: RandomBytes): Side {
  return randomBelow(2, random) === 0 ? 'heads' : 'tails'
}

// Касание стороны: бросок выпадает сразу и пишется в партию (toss); бросить нельзя — null
export function throwCoin(state: CoinState, pick: Side, random: RandomBytes): CoinState | null {
  if (!canThrow(state)) return null
  return { ...state, toss: { pick, landed: flip(random) } }
}

// Показ брошенной монеты: угадал — кон вдвое, серия + 1; нет — выплата 0. Монеты нет — null
export function landToss(state: CoinState): Landing | null {
  const { toss } = state
  if (!toss) return null
  if (toss.pick !== toss.landed) return { toss, won: false, end: { walletDelta: 0, streak: state.streak } }
  const streak = state.streak + 1
  const pot = potFor(state.bet, streak)
  if (pot === null) return null
  return { toss, won: true, state: { bet: state.bet, pot, streak } }
}

// «Забрать» — только после хотя бы одного угаданного броска (не возврат ставки) и не во время броска
export function canCashOut(state: CoinState): boolean {
  return !state.toss && state.streak >= 1
}

// «Забрать»: выплата — весь кон; нельзя — null
export function cashOut(state: CoinState): CoinEnd | null {
  return canCashOut(state) ? { walletDelta: state.pot, streak: state.streak } : null
}

// Сохранённая партия. Старая запись { bet } — начало серии; кон не bet × 2^streak, серия за пределом,
// брошенная монета на пределе и прочий мусор — null
export function parseCoin(value: unknown): CoinState | null {
  if (typeof value !== 'object' || value === null) return null
  const { bet, pot, streak, toss } = value as Partial<Record<keyof CoinState, unknown>>
  if (!isCount(bet) || bet < 1) return null
  if (pot === undefined && streak === undefined && toss === undefined) return startSeries(bet)
  if (!isCount(streak) || streak > COIN_MAX_STREAK) return null
  const expected = potFor(bet, streak)
  if (expected === null || pot !== expected) return null
  const state: CoinState = { bet, pot: expected, streak }
  if (toss === undefined) return state
  if (typeof toss !== 'object' || toss === null) return null
  const { pick, landed } = toss as Partial<Record<keyof Toss, unknown>>
  if (!isSide(pick) || !isSide(landed) || !canThrow(state)) return null
  return { ...state, toss: { pick, landed } }
}
