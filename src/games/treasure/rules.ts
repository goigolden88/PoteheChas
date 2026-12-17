// «Кладоискатель» (Р-10, Р-21) — правила чистыми функциями. Карта — клетки по строкам (номер = ряд × ширина + столбец).
// Ход один — «копнуть» клетку суши: она показывает расстояние до ближайшего ненайденного клада (|dx| + |dy|,
// море не мешает); 0 — клад найден. Нашёлся клад — числа прежних раскопок считаются по оставшимся кладам.
// Рядом с миной (1…TREASURE_MINE_NEAR) — второе, красное число «до мины»; дальше — молчит.
// Подрыв — минус жизнь и штраф ходов; жизни кончились — партия проиграна. Все клады найдены — победа.
// Карту (сушу, клады, мины) строит src/games/treasure/island.ts, здесь она дана.
import { TREASURE_BLAST_PENALTY, TREASURE_LIVES, TREASURE_MINE_NEAR } from './config'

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

// Вариант рекорда (Р-10): режим, размер, клады, мины — «на ходы · 9×9 · 3 клада · мины мало».
// Пока один режим и одни мины; выбор — следующей задачей
export function variant(cols: number, rows: number, treasures: number): string {
  return `на ходы · ${cols}×${rows} · ${treasures} ${plural(treasures, 'клад', 'клада', 'кладов')} · мины мало`
}
