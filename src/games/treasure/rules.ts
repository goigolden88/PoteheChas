// «Кладоискатель» (Р-10, Р-21) — правила чистыми функциями. Карта — клетки по строкам (номер = ряд × ширина + столбец).
// Ход один — «копнуть» клетку суши: она показывает расстояние до ближайшего ненайденного клада (|dx| + |dy|,
// море не мешает); 0 — клад найден. Нашёлся клад — числа прежних раскопок считаются по оставшимся кладам.
// Рядом с миной (1…TREASURE_MINE_NEAR) — второе, красное число «до мины»; дальше — молчит.
// Подрыв — минус жизнь и штраф ходов; жизни кончились — партия проиграна. Все клады найдены — победа.
// Карту (сушу, клады, мины) строит src/games/treasure/island.ts, здесь она дана.
// Р-22: выбор карты (режим, размер, клады, мины, «Помощник»), счёт «на время», цена подсказки, пометки.
import {
  TREASURE_BLAST_PENALTY,
  TREASURE_BLAST_SECONDS,
  TREASURE_COUNT_MAX,
  TREASURE_COUNT_MIN,
  TREASURE_HINT_MOVES,
  TREASURE_HINT_SECONDS,
  TREASURE_LAND_MIN,
  TREASURE_LIVES,
  TREASURE_MINE_NEAR,
  TREASURE_MINES,
  TREASURE_PER_LAND,
} from './config'

export type Board = {
  cols: number
  rows: number
  land: boolean[] // суша — true, море — false; длина cols × rows
  treasures: number[] // клетки кладов
  mines: number[] // клетки мин (раскладываются после первой раскопки)
}

// Партия: карта и раскопки по порядку (первая — первая раскопка)
export type Round = { board: Board; digs: number[] }

export type Status = 'play' | 'won' | 'lost'

// Шаги по горизонтали и вертикали между клетками
export function distance(a: number, b: number, cols: number): number {
  return Math.abs((a % cols) - (b % cols)) + Math.abs(Math.floor(a / cols) - Math.floor(b / cols))
}

// Расстояние до ближайшей из клеток; клеток нет — null
export function nearest(cell: number, targets: readonly number[], cols: number): number | null {
  let best: number | null = null
  for (const t of targets) {
    const d = distance(cell, t, cols)
    if (best === null || d < best) best = d
  }
  return best
}

// Найденные клады — раскопанные клетки кладов, по порядку раскопок
export function found(round: Round): number[] {
  return round.digs.filter((c) => round.board.treasures.includes(c))
}

// Подорванные мины — раскопанные клетки мин
export function blasts(round: Round): number[] {
  return round.digs.filter((c) => round.board.mines.includes(c))
}

export function lives(round: Round): number {
  return Math.max(0, TREASURE_LIVES - blasts(round).length)
}

// Ходов = раскопки + штрафы за подрывы
export function moves(round: Round): number {
  return round.digs.length + TREASURE_BLAST_PENALTY * blasts(round).length
}

export function status(round: Round): Status {
  if (blasts(round).length >= TREASURE_LIVES) return 'lost'
  if (found(round).length === round.board.treasures.length) return 'won'
  return 'play'
}

// Можно ли копнуть: партия идёт, клетка на карте, суша, ещё не раскопана
export function canDig(round: Round, cell: number): boolean {
  const { board } = round
  return (
    status(round) === 'play' && Number.isInteger(cell) && cell >= 0 && cell < board.land.length && board.land[cell] && !round.digs.includes(cell)
  )
}

// Копнуть; море, раскопанная клетка, конец партии — null (ход не тратится)
export function dig(round: Round, cell: number): Round | null {
  return canDig(round, cell) ? { board: round.board, digs: [...round.digs, cell] } : null
}

// Клады, по которым считаются числа: ненайденные. Все найдены — числа остаются как до последней находки
function countedTreasures(round: Round): number[] {
  const { treasures } = round.board
  const got = found(round)
  const left = treasures.filter((t) => !got.includes(t))
  return left.length ? left : got.slice(-1)
}

// Число раскопанной клетки — до ближайшего ненайденного клада (0 — клад тут); мина или не раскопана — null
export function numberAt(round: Round, cell: number): number | null {
  if (!round.digs.includes(cell) || round.board.mines.includes(cell)) return null
  if (round.board.treasures.includes(cell)) return 0
  return nearest(cell, countedTreasures(round), round.board.cols)
}

// Красное число — до ближайшей мины, если она на 1…TREASURE_MINE_NEAR; дальше или мин нет — null
export function redAt(board: Board, cell: number): number | null {
  const d = nearest(cell, board.mines, board.cols)
  return d !== null && d >= 1 && d <= TREASURE_MINE_NEAR ? d : null
}

// Раскопки, чьё число изменила последняя раскопка (нашёлся клад) — подсвечены до следующего хода
export function changed(round: Round): number[] {
  if (round.digs.length < 2) return []
  const before: Round = { board: round.board, digs: round.digs.slice(0, -1) }
  return before.digs.filter((c) => numberAt(before, c) !== numberAt(round, c))
}

// Слово после числа: 1 ход, 2 хода, 5 ходов, 21 ход
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10
  const dd = n % 100
  if (d === 1 && dd !== 11) return one
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few
  return many
}

// ─── Выбор карты, режим «на время», пометки (Р-22) ───────────────────────────────────────────────

export type Mode = 'moves' | 'time' // «На ходы» / «На время»
export type Mines = keyof typeof TREASURE_MINES // «Нет» / «Мало» / «Много»

// Что выбрано перед картой: режим, размер, кладов, мины, «Помощник»
export type Setup = { mode: Mode; cols: number; rows: number; treasures: number; mines: Mines; helper: boolean }

const MINES_WORD: Record<Mines, string> = { none: 'без мин', few: 'мины мало', many: 'мины много' }

// Начало варианта «на время»: рекорд в нём — секунды («Статистика» показывает часами)
export const TIME_VARIANT = 'на время'

// Вариант рекорда (Р-10, Р-22): «режим · размер · кладов · мины · помощник» — «на ходы · 9×9 · 3 клада · мины мало»;
// с «Помощником» — ещё « · с помощником» (без него хвоста нет — вариант тот же, что до выбора, Р-21)
export function variant(setup: Setup): string {
  const { mode, cols, rows, treasures, mines, helper } = setup
  const parts = [mode === 'time' ? TIME_VARIANT : 'на ходы', `${cols}×${rows}`, `${treasures} ${plural(treasures, 'клад', 'клада', 'кладов')}`, MINES_WORD[mines]]
  if (helper) parts.push('с помощником')
  return parts.join(' · ')
}

// Наибольшее число кладов на карте cols × rows: суша — не меньше TREASURE_LAND_MIN клеток, кладов —
// не больше её доли TREASURE_PER_LAND, от TREASURE_COUNT_MIN до TREASURE_COUNT_MAX
export function maxTreasures(cols: number, rows: number): number {
  const land = Math.ceil(TREASURE_LAND_MIN * cols * rows)
  return Math.min(TREASURE_COUNT_MAX, Math.max(TREASURE_COUNT_MIN, Math.floor(land * TREASURE_PER_LAND)))
}

// Счёт «на ходы»: ходы (раскопки и подрывы) и цена подсказок
export function movesTotal(round: Round, hints: number): number {
  return moves(round) + TREASURE_HINT_MOVES * hints
}

// Счёт «на время», секунд: секундомер (ms — сколько он шёл) и штрафы за подрывы и подсказки
export function secondsTotal(round: Round, hints: number, ms: number): number {
  return Math.floor(ms / 1000) + TREASURE_BLAST_SECONDS * blasts(round).length + TREASURE_HINT_SECONDS * hints
}

// Счёт партии в её режиме — для рекорда (меньше лучше)
export function score(mode: Mode, round: Round, hints: number, ms: number): number {
  return mode === 'time' ? secondsTotal(round, hints, ms) : movesTotal(round, hints)
}

// Секунды часами: 135 — «2:15», 4000 — «66:40»
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Пометки долгим тапом: «Тут нет», «Возможно тут», «Мина» — по номеру клетки; бесплатны
export type Mark = 'no' | 'maybe' | 'mine'
export type Marks = Record<number, Mark>

export const MARKS: readonly Mark[] = ['no', 'maybe', 'mine']

// Поставить пометку (null — «Снять»)
export function setMark(marks: Marks, cell: number, mark: Mark | null): Marks {
  const next = { ...marks }
  if (mark) next[cell] = mark
  else delete next[cell]
  return next
}

// Касание клетки: под пометкой «Мина» не копается (сначала «Снять»); иначе — как dig
export function tapDig(round: Round, marks: Marks, cell: number): Round | null {
  return marks[cell] === 'mine' ? null : dig(round, cell)
}

// Пометки после раскопки: у раскопанных клеток их нет
export function marksLeft(marks: Marks, round: Round): Marks {
  const next = { ...marks }
  for (const c of round.digs) delete next[c]
  return next
}
