// «Кладоискатель» (Р-10, Р-21, Р-23) — правила чистыми функциями. Карта — клетки по строкам (номер = ряд × ширина + столбец).
// Ход один — «копнуть» клетку суши. Раскопка говорит одно (hintAt, Р-23): среди восьми соседей есть мина —
// красное «мин рядом: K» (кроме немых клеток — те пусты); мин рядом нет — золотое «до клада N» (расстояние
// |dx| + |dy| до ближайшего ненайденного клада, море не мешает) или пусто — по узору карты. Клад — сундук,
// с маленьким красным K, если рядом мины. Нашёлся клад — «до клада» прежних раскопок считаются по оставшимся.
// Подрыв — минус жизнь и штраф ходов; жизни кончились — партия проиграна. Все клады найдены — победа.
// Карту (архипелаг с причалами, клады, узор подсказок, мины) строит src/games/treasure/island.ts, здесь она дана.
// Р-22: выбор карты (режим, размер, клады, мины, «Помощник»), счёт «на время», цена подсказки, пометки.
import {
  TREASURE_BIG_CELLS,
  TREASURE_BLAST_PENALTY,
  TREASURE_BLAST_SECONDS,
  TREASURE_COUNT_BY_AREA,
  TREASURE_COUNT_MAX,
  TREASURE_COUNT_MIN,
  TREASURE_HINT_MOVES,
  TREASURE_HINT_SECONDS,
  TREASURE_LAND_MIN,
  TREASURE_LIVES,
  TREASURE_MINES,
  TREASURE_MINES_MANY_BIG,
  TREASURE_PER_LAND,
  TREASURE_RECORD_RULES,
} from './config'

export type Board = {
  cols: number
  rows: number
  land: boolean[] // суша — true, море — false; длина cols × rows
  treasures: number[] // клетки кладов
  piers: number[] // причалы — по одному на остров (Р-23 п. 2): видны до первой раскопки, вокруг мин нет; клада нет
  gold: boolean[] // узор подсказок: клетка без мин рядом — «до клада» (true) или пусто (false)
  silent: boolean[] // узор подсказок: клетка у мины — пусто (true, немая) или «мин рядом» (false)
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

// Расстояние раскопанной клетки до ближайшего ненайденного клада (0 — клад тут); мина или не раскопана — null.
// Игрок видит его только у золотой клетки (hintAt)
export function numberAt(round: Round, cell: number): number | null {
  if (!round.digs.includes(cell) || round.board.mines.includes(cell)) return null
  if (round.board.treasures.includes(cell)) return 0
  return nearest(cell, countedTreasures(round), round.board.cols)
}

// Восемь соседей клетки (по краю карты — меньше), без неё самой
export function around(cell: number, cols: number, rows: number): number[] {
  const x = cell % cols
  const y = Math.floor(cell / cols)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx
      const ny = y + dy
      if ((dx || dy) && nx >= 0 && nx < cols && ny >= 0 && ny < rows) out.push(ny * cols + nx)
    }
  }
  return out
}

// Сколько мин среди восьми соседей (подорванные тоже); от находок не меняется
export function minesNear(board: Board, cell: number, mines: ReadonlySet<number> = new Set(board.mines)): number {
  return around(cell, board.cols, board.rows).filter((c) => mines.has(c)).length
}

// Что показывает раскопанная клетка (Р-23) — одно:
// - mine — подрыв;
// - chest — клад; near — мин рядом (0 — числа нет: рядом мин нет; немым сундук не бывает);
// - near — «мин рядом: K», K ≥ 1;
// - gold — «до клада N» (мин рядом нет — у мины золота не бывает);
// - empty — пусто, подсказки нет: немая клетка у мины или клетка без мин рядом не из золотых
export type Hint =
  | { kind: 'mine' }
  | { kind: 'chest'; near: number }
  | { kind: 'near'; near: number }
  | { kind: 'gold'; n: number }
  | { kind: 'empty' }

// Подсказка раскопанной клетки; не раскопана — null
export function hintAt(round: Round, cell: number): Hint | null {
  return round.digs.includes(cell) ? hintsOf(round, [cell])[0].hint : null
}

// Подсказки раскопок партии (cells — каких; по умолчанию все, по порядку) — за один проход: клады, по
// которым считается «до клада», и мины считаются один раз
export function hintsOf(round: Round, cells: readonly number[] = round.digs): { cell: number; hint: Hint }[] {
  const { board } = round
  const mines = new Set(board.mines)
  const treasures = new Set(board.treasures)
  const counted = countedTreasures(round)
  return cells.map((cell): { cell: number; hint: Hint } => {
    if (mines.has(cell)) return { cell, hint: { kind: 'mine' } }
    const near = minesNear(board, cell, mines)
    if (treasures.has(cell)) return { cell, hint: { kind: 'chest', near } }
    if (near > 0) return { cell, hint: board.silent[cell] ? { kind: 'empty' } : { kind: 'near', near } }
    return { cell, hint: board.gold[cell] ? { kind: 'gold', n: nearest(cell, counted, board.cols)! } : { kind: 'empty' } }
  })
}

// «До клада» раскопанной клетки, если она золотая; иначе — null
export function goldAt(round: Round, cell: number): number | null {
  const hint = hintAt(round, cell)
  return hint?.kind === 'gold' ? hint.n : null
}

// Раскопки, чьё «до клада» изменила последняя раскопка (нашёлся клад) — подсвечены до следующего хода;
// «мин рядом» от находок не меняется
export function changed(round: Round): number[] {
  if (round.digs.length < 2) return []
  const before: Round = { board: round.board, digs: round.digs.slice(0, -1) }
  const gold = (r: Round) => hintsOf(r, before.digs).map(({ hint }) => (hint.kind === 'gold' ? hint.n : null))
  const was = gold(before)
  const now = gold(round)
  return before.digs.filter((_, i) => was[i] !== now[i])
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

// Метка версии правил в конце варианта рекорда (Р-23): « #2». В конце, а не в начале — вариант «на время»
// узнаётся по началу (TIME_VARIANT)
const rulesTag = (rules: number) => ` #${rules}`
const RULES_TAG = /\s#(\d+)$/

// Вариант рекорда (Р-10, Р-22, Р-23): «режим · размер · кладов · мины · помощник» и метка правил —
// «на ходы · 9×9 · 3 клада · мины мало #2»; с «Помощником» — ещё « · с помощником» перед меткой.
// Рекорды прежних правил остались под ключами без метки (или с меткой прежней версии)
export function variant(setup: Setup): string {
  const { mode, cols, rows, treasures, mines, helper } = setup
  const parts = [mode === 'time' ? TIME_VARIANT : 'на ходы', `${cols}×${rows}`, `${treasures} ${plural(treasures, 'клад', 'клада', 'кладов')}`, MINES_WORD[mines]]
  if (helper) parts.push('с помощником')
  return parts.join(' · ') + rulesTag(TREASURE_RECORD_RULES)
}

// Ключи общего счёта «Кладоискателя» в counts итога (Р-25; запись 'stats:treasure', суммы за партии):
// won — победа 1, иначе 0; wonMoves — побед «на ходы»; atPar — из них не хуже нормы; blasts — подрывов;
// hints — подсказок; по варианту рекорда (variant, с меткой правил) — побед и сумма их счёта (ходы или секунды)
export const TREASURE_COUNT = {
  won: 'won',
  wonMoves: 'wonMoves',
  atPar: 'atPar',
  blasts: 'blasts',
  hints: 'hints',
  wins: (v: string) => `wins:${v}`,
  score: (v: string) => `score:${v}`,
} as const

// Общий счёт партии для итога (GameResult.counts): победа — по раскопкам; партия брошена посреди — проигрыш.
// par — норма (null — ещё нет), ms — сколько шёл секундомер
export function treasureCounts(setup: Setup, round: Round, hints: number, par: number | null, ms: number): Record<string, number> {
  const won = status(round) === 'won'
  const wonMoves = won && setup.mode === 'moves'
  const atPar = wonMoves && par !== null && movesTotal(round, hints) <= par
  const K = TREASURE_COUNT
  const counts: Record<string, number> = {
    [K.won]: won ? 1 : 0,
    [K.wonMoves]: wonMoves ? 1 : 0,
    [K.atPar]: atPar ? 1 : 0,
    [K.blasts]: blasts(round).length,
    [K.hints]: hints,
  }
  if (won) {
    const v = variant(setup)
    counts[K.wins(v)] = 1
    counts[K.score(v)] = score(setup.mode, round, hints, ms)
  }
  return counts
}

// Вариант рекорда для «Статистики»: нынешние правила — без метки; прежние — с пометкой «(прежние правила)».
// Метка — версия рекордов TREASURE_RECORD_RULES (архипелаг рекорды ещё раз не делит)
export function variantLabel(key: string): string {
  const tag = RULES_TAG.exec(key)
  const bare = tag ? key.slice(0, tag.index) : key
  return tag && Number(tag[1]) === TREASURE_RECORD_RULES ? bare : `${bare} (прежние правила)`
}

// Наибольшее число кладов на карте cols × rows: суша — не меньше TREASURE_LAND_MIN клеток, кладов —
// не больше её доли TREASURE_PER_LAND, от TREASURE_COUNT_MIN до TREASURE_COUNT_MAX
export function maxTreasures(cols: number, rows: number): number {
  const land = Math.ceil(TREASURE_LAND_MIN * cols * rows)
  return Math.min(TREASURE_COUNT_MAX, Math.max(TREASURE_COUNT_MIN, Math.floor(land * TREASURE_PER_LAND)))
}

// Кладов по умолчанию на карте cols × rows — по площади (TREASURE_COUNT_BY_AREA: малая 2, средняя 3,
// большая 6), не больше предела карты
export function defaultTreasures(cols: number, rows: number): number {
  const area = cols * rows
  const step = TREASURE_COUNT_BY_AREA.find((s) => area <= s.upTo) ?? TREASURE_COUNT_BY_AREA[TREASURE_COUNT_BY_AREA.length - 1]
  return Math.min(step.count, maxTreasures(cols, rows))
}

// Доля мин от суши по выбору мин и размеру карты: «много» на картах больше TREASURE_BIG_CELLS клеток — меньше
export function mineShareOf(mines: Mines, cols: number, rows: number): number {
  return mines === 'many' && cols * rows > TREASURE_BIG_CELLS ? TREASURE_MINES_MANY_BIG : TREASURE_MINES[mines]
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
