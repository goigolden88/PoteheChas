// «Монетка» (Р-18): серия бросков — одна партия. Ставка снимается один раз в начале серии; угадал — кон вдвое
// (pot = bet × 2^streak, выплата 1:1 на каждом шаге), серия + 1; не угадал — партия окончена, выплата 0;
// «Забрать» — после хотя бы одного угаданного, выплата — весь кон. Предел лесенки — COIN_MAX_STREAK.
// Ребро (Р-24 п. 2) — раз на COIN_EDGE_ONE_IN бросков: никто не угадал, бросок не в счёт — кон и серия прежние.
// Бросок выпадает в момент касания и пишется в партию до показа (toss) — закрытием приложения не переиграть.
// Незаконченная партия ('game:coin') — CoinState; старая запись { bet } (до Р-18) читается как начало серии.
// Итоги сессии (Р-24 п. 5, 'session:coin') и счёт «Статистики» (Р-25 п. 5) считаются из журнала серии (log)
import { COIN_EDGE_ONE_IN, COIN_MAX_STREAK, COIN_PAYOUT } from '../../config'
import { randomBelow, type RandomBytes } from '../../random'
import { afterRound, type Session } from '../session'

export type Side = 'heads' | 'tails' // орёл, решка — выбрать можно только их

// Что выпало: сторона или ребро
export type Landed = Side | 'edge'

// Брошенная, ещё не показанная монета: что выбрал игрок и что выпало
export type Toss = { pick: Side; landed: Landed }

export type CoinState = {
  bet: number // ставка серии, снята с кошелька в начале
  pot: number // на кону: bet × 2^streak
  streak: number // угаданных подряд в серии
  log: Landed[] // что выпадало в серии по порядку, с рёбрами; дописывается при показе броска
  toss?: Toss
}

// Итог серии для finish (GameResult): выплата в кошелёк и угаданных подряд — для рекорда серии
export type CoinEnd = { walletDelta: number; streak: number }

// Показ брошенной монеты: угадал — серия идёт дальше (state); ребро — бросок не в счёт, серия та же (state);
// не угадал — серия окончена (end) с её журналом (log)
export type Landing =
  | { toss: Toss; result: 'win'; state: CoinState }
  | { toss: Toss; result: 'edge'; state: CoinState }
  | { toss: Toss; result: 'loss'; end: CoinEnd; log: Landed[] }

const isSide = (x: unknown): x is Side => x === 'heads' || x === 'tails'

const isLanded = (x: unknown): x is Landed => isSide(x) || x === 'edge'

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0

// Кон после streak угаданных; не целое в пределах Number.MAX_SAFE_INTEGER — null
export function potFor(bet: number, streak: number): number | null {
  const pot = bet * COIN_PAYOUT ** streak
  return Number.isSafeInteger(pot) ? pot : null
}

// Начало серии: ставка снята, бросков ещё нет
export function startSeries(bet: number): CoinState {
  return { bet, pot: bet, streak: 0, log: [] }
}

// Можно ли бросить: монета не в воздухе, лесенка не на пределе, удвоенный кон — целое в пределах
export function canThrow(state: CoinState): boolean {
  return !state.toss && state.streak < COIN_MAX_STREAK && potFor(state.bet, state.streak + 1) !== null
}

// Бросок от источника случайности (Р-03): сначала ребро — отдельной выборкой, 1 из COIN_EDGE_ONE_IN (выпало 0);
// иначе орёл или решка — ровно пополам
export function flip(random: RandomBytes): Landed {
  if (randomBelow(COIN_EDGE_ONE_IN, random) === 0) return 'edge'
  return randomBelow(2, random) === 0 ? 'heads' : 'tails'
}

// Касание стороны: бросок выпадает сразу и пишется в партию (toss); бросить нельзя — null
export function throwCoin(state: CoinState, pick: Side, random: RandomBytes): CoinState | null {
  if (!canThrow(state)) return null
  return { ...state, toss: { pick, landed: flip(random) } }
}

// Показ брошенной монеты: выпавшее — в журнал серии, монеты в воздухе больше нет. Ребро — кон и серия прежние;
// угадал — кон вдвое, серия + 1; нет — выплата 0. Монеты нет — null
export function landToss(state: CoinState): Landing | null {
  const { toss } = state
  if (!toss) return null
  const log = [...state.log, toss.landed]
  if (toss.landed === 'edge') return { toss, result: 'edge', state: { bet: state.bet, pot: state.pot, streak: state.streak, log } }
  if (toss.pick !== toss.landed) return { toss, result: 'loss', end: { walletDelta: 0, streak: state.streak }, log }
  const streak = state.streak + 1
  const pot = potFor(state.bet, streak)
  if (pot === null) return null
  return { toss, result: 'win', state: { bet: state.bet, pot, streak, log } }
}

// «Забрать» — только после хотя бы одного угаданного броска (не возврат ставки) и не во время броска
export function canCashOut(state: CoinState): boolean {
  return !state.toss && state.streak >= 1
}

// «Забрать»: выплата — весь кон; нельзя — null
export function cashOut(state: CoinState): CoinEnd | null {
  return canCashOut(state) ? { walletDelta: state.pot, streak: state.streak } : null
}

// Сохранённая партия. Старая запись { bet } — начало серии; нет журнала (до Р-24) — пустой; кон не
// bet × 2^streak, серия за пределом, брошенная монета на пределе, испорченный журнал и прочий мусор — null
export function parseCoin(value: unknown): CoinState | null {
  if (typeof value !== 'object' || value === null) return null
  const { bet, pot, streak, log, toss } = value as Partial<Record<keyof CoinState, unknown>>
  if (!isCount(bet) || bet < 1) return null
  if (pot === undefined && streak === undefined && toss === undefined && log === undefined) return startSeries(bet)
  if (!isCount(streak) || streak > COIN_MAX_STREAK) return null
  const expected = potFor(bet, streak)
  if (expected === null || pot !== expected) return null
  if (log !== undefined && !(Array.isArray(log) && log.every(isLanded))) return null
  const state: CoinState = { bet, pot: expected, streak, log: log === undefined ? [] : [...(log as Landed[])] }
  if (toss === undefined) return state
  if (typeof toss !== 'object' || toss === null) return null
  const { pick, landed } = toss as Partial<Record<keyof Toss, unknown>>
  if (!isSide(pick) || !isLanded(landed) || !canThrow(state)) return null
  return { ...state, toss: { pick, landed } }
}

// ─── Итоги сессии (Р-24 п. 5) и счёт «Статистики» (Р-25 п. 5) ───────────────────────────────────────────

// Числа сессии «Монетки» (data записи 'session:coin'): бросков (с рёбрами), орлов, решек, рёбер; сколько раз
// подряд выпадает одна сторона сейчас (run, какая — side) и рекорд такой серии за сессию. Серия сторон — не
// угадывание: считается по выпавшему; ребро её не обрывает и в неё не входит
export type CoinSession = {
  throws: number
  heads: number
  tails: number
  edges: number
  run: number
  side: Side | null // сторона текущей серии; бросков ещё не было (или только рёбра) — null
  bestRun: number
}

export const EMPTY_COIN_SESSION: CoinSession = { throws: 0, heads: 0, tails: 0, edges: 0, run: 0, side: null, bestRun: 0 }

// Числа сессии после одного броска
export function addTossToSession(data: CoinSession, landed: Landed): CoinSession {
  const throws = data.throws + 1
  if (landed === 'edge') return { ...data, throws, edges: data.edges + 1 }
  const run = landed === data.side ? data.run + 1 : 1
  return {
    throws,
    heads: data.heads + (landed === 'heads' ? 1 : 0),
    tails: data.tails + (landed === 'tails' ? 1 : 0),
    edges: data.edges,
    run,
    side: landed,
    bestRun: Math.max(data.bestRun, run),
  }
}

// Числа сессии после журнала серии (и для показа: записанная сессия плюс броски идущей серии)
export function addLogToSession(data: CoinSession, log: readonly Landed[]): CoinSession {
  return log.reduce(addTossToSession, data)
}

// (прежняя сессия, журнал серии, now) → новая: перерыв дольше 2 ч — серия начинает новую (session.ts)
export function coinSessionAfter(prev: Session<CoinSession> | null, log: readonly Landed[], now: number): Session<CoinSession> {
  return afterRound(prev, now, EMPTY_COIN_SESSION, (data) => addLogToSession(data, log))
}

// Числа сессии из записи; счёт не целый ≥ 0, сторона не орёл / решка / null, части не сходятся — null
export function parseCoinSession(data: unknown): CoinSession | null {
  if (typeof data !== 'object' || data === null) return null
  const { throws, heads, tails, edges, run, side, bestRun } = data as Partial<Record<keyof CoinSession, unknown>>
  if (!isCount(throws) || !isCount(heads) || !isCount(tails) || !isCount(edges) || !isCount(run) || !isCount(bestRun)) return null
  if (side !== null && !isSide(side)) return null
  if (heads + tails + edges !== throws || run > bestRun || (side === null) !== (run === 0)) return null
  return { throws, heads, tails, edges, run, side, bestRun }
}

// Доля в процентах, целым; из нуля — 0
export function percentOf(n: number, total: number): number {
  return total > 0 ? Math.round((n * 100) / total) : 0
}

// Ключи счёта «Монетки» в counts записи 'stats:coin' (Р-25 п. 5): орлов, решек, рёбер, бросков (с рёбрами)
export const COIN_COUNT = ['heads', 'tails', 'edges', 'throws'] as const

// Счёт серии для «Статистики» — из её журнала; ключи есть и при нуле
export function coinCounts(log: readonly Landed[]): Record<(typeof COIN_COUNT)[number], number> {
  const count = (x: Landed) => log.filter((l) => l === x).length
  return { heads: count('heads'), tails: count('tails'), edges: count('edge'), throws: log.length }
}

// «1 орёл», «3 решки», «5 орлов»
export function sideCount(n: number, side: Side): string {
  const d = n % 10
  const dd = n % 100
  const form = d === 1 && dd !== 11 ? 0 : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? 1 : 2
  const words = side === 'heads' ? ['орёл', 'орла', 'орлов'] : ['решка', 'решки', 'решек']
  return `${n} ${words[form]}`
}
