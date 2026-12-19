// Правила рулетки (Р-07, Р-16): европейская, одно зеро. Чистые функции; случайность — параметром (Р-03).
// Ставка — «место» (Spot): строкой, чтобы повторный тап на ту же ставку прибавлял фишку и запись партии
// оставалась JSON. Внутренние ставки — числа по возрастанию через «-» ('17', '17-18', '0-1-2', '1-2-4-5',
// '1-2-3-4-5-6'), внешние — именем ('dozen1', 'column3', 'red', 'even', 'low').
import { ROULETTE_BETS_MEDIUM, ROULETTE_BETS_SMALL } from '../../config'
import { randomBelow, type RandomBytes } from '../../random'

// Колесо по часовой стрелке, с зеро
export const WHEEL: readonly number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28,
  12, 35, 3, 26,
]

export const RED_NUMBERS: readonly number[] = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]

export type Color = 'red' | 'black' | 'green'

export function colorOf(n: number): Color {
  if (n === 0) return 'green'
  return RED_NUMBERS.includes(n) ? 'red' : 'black'
}

// Место на колесе (0…36) — для поворота колеса к выпавшему числу
export const wheelIndex = (n: number): number => WHEEL.indexOf(n)

export type SpotKind =
  | 'straight' // одно число
  | 'split' // два соседних
  | 'street' // ряд из трёх; с зеро — «0–1–2», «0–2–3»
  | 'corner' // квадрат из четырёх; с зеро — «0–1–2–3»
  | 'line' // шесть: два соседних ряда
  | 'dozen'
  | 'column'
  | 'red'
  | 'black'
  | 'even'
  | 'odd'
  | 'low'
  | 'high'

// Выплата «к одному»: выигрыш ставки — она сама плюс ставка × выплата (число: ставка × 36)
export const PAYOUTS: Record<SpotKind, number> = {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  line: 5,
  dozen: 2,
  column: 2,
  red: 1,
  black: 1,
  even: 1,
  odd: 1,
  low: 1,
  high: 1,
}

export type Spot = string
// Ставки на поле: место → фишек на нём (целое > 0)
export type Bets = Record<Spot, number>

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const NUMBERS = range(1, 36)

// Внешние ставки: имя → вид и числа; зеро нет ни в одной
const OUTSIDE_SPOTS: Record<string, { kind: SpotKind; numbers: number[] }> = {
  dozen1: { kind: 'dozen', numbers: range(1, 12) },
  dozen2: { kind: 'dozen', numbers: range(13, 24) },
  dozen3: { kind: 'dozen', numbers: range(25, 36) },
  column1: { kind: 'column', numbers: NUMBERS.filter((n) => n % 3 === 1) },
  column2: { kind: 'column', numbers: NUMBERS.filter((n) => n % 3 === 2) },
  column3: { kind: 'column', numbers: NUMBERS.filter((n) => n % 3 === 0) },
  red: { kind: 'red', numbers: NUMBERS.filter((n) => colorOf(n) === 'red') },
  black: { kind: 'black', numbers: NUMBERS.filter((n) => colorOf(n) === 'black') },
  even: { kind: 'even', numbers: NUMBERS.filter((n) => n % 2 === 0) },
  odd: { kind: 'odd', numbers: NUMBERS.filter((n) => n % 2 === 1) },
  low: { kind: 'low', numbers: range(1, 18) },
  high: { kind: 'high', numbers: range(19, 36) },
}

export const OUTSIDE: Spot[] = Object.keys(OUTSIDE_SPOTS)

// Ряд поля (1…12; у зеро — 0) и колонка (0…2)
export const rowOf = (n: number): number => Math.ceil(n / 3)
export const colOf = (n: number): number => (n - 1) % 3

// Соседи на поле: по ряду (1–2, но не 3–4), по колонке (1–4) и зеро с 1, 2, 3
export function adjacent(a: number, b: number): boolean {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  if (lo < 0 || hi > 36 || lo === hi) return false
  if (lo === 0) return hi <= 3
  return hi - lo === 3 || (hi - lo === 1 && lo % 3 !== 0)
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])

// Внутренняя ставка годна: числа по возрастанию, без повторов, и стоят так, как велит вид ставки
function validInside(ns: number[]): boolean {
  if (!ns.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 36 && (i === 0 || n > ns[i - 1]))) return false
  const [a] = ns
  switch (ns.length) {
    case 1:
      return true
    case 2:
      return adjacent(ns[0], ns[1])
    case 3:
      return same(ns, [0, 1, 2]) || same(ns, [0, 2, 3]) || (a % 3 === 1 && same(ns, [a, a + 1, a + 2]))
    case 4:
      return same(ns, [0, 1, 2, 3]) || (a >= 1 && a % 3 !== 0 && same(ns, [a, a + 1, a + 3, a + 4]))
    case 6:
      return a % 3 === 1 && same(ns, range(a, a + 5))
    default:
      return false
  }
}

const INSIDE_KIND: Record<number, SpotKind> = { 1: 'straight', 2: 'split', 3: 'street', 4: 'corner', 6: 'line' }

// Внутренняя ставка из чисел (в любом порядке); несоседние — null
export function insideSpot(numbers: number[]): Spot | null {
  const ns = [...numbers].sort((x, y) => x - y)
  return validInside(ns) ? ns.join('-') : null
}

function parseInside(spot: string): number[] | null {
  if (!/^\d{1,2}(-\d{1,2})*$/.test(spot)) return null
  const ns = spot.split('-').map(Number)
  return validInside(ns) && ns.join('-') === spot ? ns : null
}

// Числа ставки; не ставка — null
export function spotNumbers(spot: Spot): number[] | null {
  if (Object.hasOwn(OUTSIDE_SPOTS, spot)) return OUTSIDE_SPOTS[spot].numbers
  return parseInside(spot)
}

export function spotKind(spot: Spot): SpotKind | null {
  if (Object.hasOwn(OUTSIDE_SPOTS, spot)) return OUTSIDE_SPOTS[spot].kind
  const ns = parseInside(spot)
  return ns ? INSIDE_KIND[ns.length] : null
}

export const isSpot = (spot: unknown): spot is Spot => typeof spot === 'string' && spotKind(spot) !== null

// Что вернётся с одной ставки при выпавшем числе: проигрыш — 0, выигрыш — ставка + ставка × выплата
export function spotPayout(spot: Spot, amount: number, number: number): number {
  const kind = spotKind(spot)
  if (!kind || !spotNumbers(spot)?.includes(number)) return 0
  return amount * (PAYOUTS[kind] + 1)
}

export const betsTotal = (bets: Bets): number => Object.values(bets).reduce((sum, n) => sum + n, 0)

// Итог вращения — сумма по всем ставкам (finish договора)
export const spinPayout = (bets: Bets, number: number): number =>
  Object.entries(bets).reduce((sum, [spot, amount]) => sum + spotPayout(spot, amount, number), 0)

// Ещё фишка на место; с ней на поле больше max (баланса) или место не ставка — null
export function addChip(bets: Bets, spot: Spot, chip: number, max: number): Bets | null {
  if (!isSpot(spot) || !Number.isInteger(chip) || chip <= 0 || betsTotal(bets) + chip > max) return null
  return { ...bets, [spot]: (bets[spot] ?? 0) + chip }
}

export function doubleBets(bets: Bets): Bets {
  return Object.fromEntries(Object.entries(bets).map(([spot, n]) => [spot, n * 2]))
}

// ─── Вид ставки: тап по числу, для 2, 4, 6 (и «3» с зеро) — второй тап по подсвеченному соседу ──────
export type Mode = 1 | 2 | 3 | 4 | 6
export const MODES: Mode[] = [1, 2, 3, 4, 6]

// Ставка по одному тапу или null, если нужен второй (или с этим числом такой ставки нет)
function singleTap(mode: Mode, first: number): Spot | null {
  if (mode === 1) return insideSpot([first])
  if (mode === 3 && first !== 0) return insideSpot(range(rowOf(first) * 3 - 2, rowOf(first) * 3))
  return null
}

// Ставка по двум тапам: первое и второе число
function doubleTap(mode: Mode, first: number, second: number): Spot | null {
  if (first === second) return null
  if (mode === 2) return insideSpot([first, second])
  if (mode === 3) {
    // Зеро и 1 — «0–1–2», зеро и 3 — «0–2–3»
    const other = first === 0 ? second : second === 0 ? first : -1
    return other === 1 ? '0-1-2' : other === 3 ? '0-2-3' : null
  }
  if (mode === 4) {
    if (Math.min(first, second) === 0) return Math.max(first, second) <= 3 ? '0-1-2-3' : null
    // Квадрат — по двум числам наискосок: 1 и 5 или 2 и 4 — «1, 2, 4, 5»
    const lo = Math.min(first, second)
    const hi = Math.max(first, second)
    if (hi - lo === 4 && colOf(lo) < 2) return insideSpot([lo, lo + 1, lo + 3, lo + 4])
    if (hi - lo === 2 && colOf(lo) > 0) return insideSpot([lo - 1, lo, lo + 2, lo + 3])
    return null
  }
  if (mode === 6) {
    if (first === 0 || second === 0 || Math.abs(rowOf(first) - rowOf(second)) !== 1) return null
    const top = Math.min(rowOf(first), rowOf(second))
    return insideSpot(range(top * 3 - 2, top * 3 + 3))
  }
  return null
}

// Нужен ли второй тап после этого числа
export const needsSecond = (mode: Mode, first: number): boolean => singleTap(mode, first) === null

// Числа, которые вторым тапом дают ставку (их подсвечивает поле)
export function partners(mode: Mode, first: number): number[] {
  if (!needsSecond(mode, first)) return []
  return range(0, 36).filter((n) => doubleTap(mode, first, n) !== null)
}

// Ставка по тапам: second — второе число (для 2, 4, 6 и «3» с зеро); не ставка — null
export function pickSpot(mode: Mode, first: number, second?: number): Spot | null {
  if (!needsSecond(mode, first)) return singleTap(mode, first)
  return second === undefined ? null : doubleTap(mode, first, second)
}

// ─── Вращение ───────────────────────────────────────────────────────────────────────────────
// Партия ('game:roulette', state): ставки и выпавшее число — пишутся до вращения (Р-16)
export type Spin = { bets: Bets; number: number }

// «Крутить»: число выпадает сейчас, равномерно из 37
export function spin(bets: Bets, random: RandomBytes): Spin {
  return { bets: { ...bets }, number: randomBelow(WHEEL.length, random) }
}

// Сохранённая партия: число 0…36 и хотя бы одна годная ставка целым > 0; иначе null
export function parseSpin(raw: unknown): Spin | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { bets, number } = raw as Partial<Spin>
  if (!Number.isInteger(number) || (number as number) < 0 || (number as number) > 36) return null
  if (typeof bets !== 'object' || bets === null || Array.isArray(bets)) return null
  const entries = Object.entries(bets)
  if (!entries.length || !entries.every(([spot, n]) => isSpot(spot) && Number.isInteger(n) && n > 0)) return null
  return { bets: { ...bets }, number: number as number }
}

// ─── Зеро и счёт для «Статистики» (Р-24 п. 1, Р-25 п. 2) ─────────────────────────────────────────
// Ставка накрывала 0: хотя бы одно место, чьи числа включают зеро («0», «0–1», «0–2», «0–3», «0–1–2»,
// «0–2–3», «0–1–2–3»); внешние ставки зеро не накрывают
export const coversZero = (bets: Bets): boolean => Object.keys(bets).some((spot) => spotNumbers(spot)?.includes(0) ?? false)

// Надпись, когда выпало зеро
export const zeroText = (bets: Bets): string => (coversZero(bets) ? 'Невероятное чутьё! Поздравляем!' : 'Зеро! Ты упустил свой шанс')

export type BetSize = 'small' | 'medium' | 'large'

// Размер ставок вращения по их сумме: до ROULETTE_BETS_SMALL включительно — малые, до ROULETTE_BETS_MEDIUM — средние
export function betSize(total: number): BetSize {
  if (total <= ROULETTE_BETS_SMALL) return 'small'
  return total <= ROULETTE_BETS_MEDIUM ? 'medium' : 'large'
}

// Ключи общего счёта рулетки в counts итога (запись 'stats:roulette', суммы за вращения): n0…n36 — сколько раз
// выпало число; small / medium / large — вращений с таким размером ставок; smallNet / mediumNet / largeNet —
// их чистый итог (выплата минус ставки, бывает минусом)
export const ROULETTE_COUNT = {
  number: (n: number) => `n${n}`,
  size: (size: BetSize) => size,
  net: (size: BetSize) => `${size}Net`,
}

// Общий счёт вращения для итога (GameResult.counts): payout — выплата вращения (spinPayout)
export function spinCounts(s: Spin, payout: number): Record<string, number> {
  const total = betsTotal(s.bets)
  const size = betSize(total)
  const K = ROULETTE_COUNT
  return { [K.number(s.number)]: 1, [K.size(size)]: 1, [K.net(size)]: payout - total }
}

// ─── Подписи ────────────────────────────────────────────────────────────────────────────────
const OUTSIDE_LABELS: Record<string, string> = {
  dozen1: 'Дюжина 1–12',
  dozen2: 'Дюжина 13–24',
  dozen3: 'Дюжина 25–36',
  column1: 'Колонка 1',
  column2: 'Колонка 2',
  column3: 'Колонка 3',
  red: 'Красное',
  black: 'Чёрное',
  even: 'Чёт',
  odd: 'Нечет',
  low: 'Малые 1–18',
  high: 'Большие 19–36',
}

// «17», «Зеро», «17 и 18», «1, 2, 3», «1, 2, 4, 5», «1–6», «Красное»
export function spotLabel(spot: Spot): string {
  if (Object.hasOwn(OUTSIDE_LABELS, spot)) return OUTSIDE_LABELS[spot]
  const ns = parseInside(spot)
  if (!ns) return spot
  if (ns.length === 1) return ns[0] === 0 ? 'Зеро' : String(ns[0])
  if (ns.length === 2) return `${ns[0]} и ${ns[1]}`
  if (ns.length === 6) return `${ns[0]}–${ns[5]}`
  return ns.join(', ')
}

export const COLOR_LABELS: Record<Color, string> = { red: 'красное', black: 'чёрное', green: 'зеро' }
