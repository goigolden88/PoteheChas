// «Кладоискатель» (Р-10, Р-21): карта по зерну. Остров и клады — от зерна карты (одно зерно — одна суша
// и те же клады на любом устройстве: seeded, Р-03); мины — после первой раскопки, от зерна и её клетки:
// не в ней, не в восьми соседних, не в кладе. Карту проверяет решатель (solver.ts): не прошёл — мины заново
// со следующим зерном; TREASURE_MINE_TRIES попыток не хватило — одной миной меньше (без мин решатель
// проходит любую карту — генерация конечна). «Норма» — ходы решателя от той же первой раскопки.
// Здесь же — запись незаконченной партии 'game:treasure' ({ seed, first, digs, lives } и выбор карты, пометки,
// подсказки, секундомер — Р-22) и её проверка.
import { randomBelow, shuffle, seeded, type RandomBytes } from '../../random'
import {
  TREASURE_COLS,
  TREASURE_COLS_MAX,
  TREASURE_COLS_MIN,
  TREASURE_COUNT,
  TREASURE_EDGE_LAND,
  TREASURE_LAND_MAX,
  TREASURE_LAND_MIN,
  TREASURE_LIVES,
  TREASURE_MINE_TRIES,
  TREASURE_MINES,
  TREASURE_MINES_FEW_V1,
  TREASURE_ROWS,
  TREASURE_ROWS_MAX,
  TREASURE_ROWS_MIN,
} from './config'
import { canDig, lives, marksLeft, MARKS, maxTreasures, status, type Board, type Mark, type Marks, type Mines, type Mode, type Round, type Setup } from './rules'
import { firstZone, solve } from './solver'

// Что задаёт карту: размер, кладов, доля мин от суши, попыток разложить мины
export type MapSpec = { cols: number; rows: number; treasures: number; mineShare: number; tries: number }

// Выбор по умолчанию: «на ходы», «средняя» 9×9, 3 клада, мины «мало», без «Помощника»
export const DEFAULT_SETUP: Setup = { mode: 'moves', cols: TREASURE_COLS, rows: TREASURE_ROWS, treasures: TREASURE_COUNT, mines: 'few', helper: false }

// Карта по выбору; доля мин — по выбору мин (share — доля из записи партии, если она другая)
export function specOf(setup: Setup, share: number = TREASURE_MINES[setup.mines]): MapSpec {
  return { cols: setup.cols, rows: setup.rows, treasures: setup.treasures, mineShare: share, tries: TREASURE_MINE_TRIES }
}

export const DEFAULT_SPEC: MapSpec = specOf(DEFAULT_SETUP)

// Остров до первой раскопки: суша и клады, мин ещё нет
export type Island = Omit<Board, 'mines'>

// Зерно новой карты — 32 бита от источника случайности
export function newSeed(random: RandomBytes): number {
  return randomBelow(0x1_0000_0000, random)
}

// Смешать числа в одно 32-битное зерно (одинаково на любом устройстве: только целые операции)
export function mix(...parts: number[]): number {
  let h = 0x811c9dc5
  for (const p of parts) {
    h = Math.imul(h ^ (p >>> 0), 0x01000193) >>> 0
    h = (h ^ (h >>> 15)) >>> 0
  }
  return h
}

// Остров: суша растёт от середины карты шагами в случайную сторону от случайной клетки суши (так она связная
// и неровная), пока не наберёт долю от TREASURE_LAND_MIN до TREASURE_LAND_MAX; клетка у края карты становится
// сушей реже (TREASURE_EDGE_LAND) — вокруг острова море. Клады — случайные клетки суши
export function makeIsland(seed: number, spec: MapSpec = DEFAULT_SPEC): Island {
  const { cols, rows } = spec
  const random = seeded(seed)
  const total = cols * rows
  const span = Math.round((TREASURE_LAND_MAX - TREASURE_LAND_MIN) * total)
  const target = Math.min(total, Math.ceil(TREASURE_LAND_MIN * total) + randomBelow(span + 1, random))
  const land: boolean[] = new Array<boolean>(total).fill(false)
  const cells: number[] = []
  const start = Math.floor(rows / 2) * cols + Math.floor(cols / 2)
  land[start] = true
  cells.push(start)
  const edgeChance = Math.round(TREASURE_EDGE_LAND * 1000)
  const steps: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  while (cells.length < target) {
    const from = cells[randomBelow(cells.length, random)]
    const [dx, dy] = steps[randomBelow(4, random)]
    const x = (from % cols) + dx
    const y = Math.floor(from / cols) + dy
    if (x < 0 || x >= cols || y < 0 || y >= rows) continue
    const c = y * cols + x
    if (land[c]) continue
    const edge = x === 0 || y === 0 || x === cols - 1 || y === rows - 1
    if (edge && randomBelow(1000, random) >= edgeChance) continue
    land[c] = true
    cells.push(c)
  }
  const treasures = shuffle(
    land.flatMap((ok, c) => (ok ? [c] : [])),
    random,
  )
    .slice(0, spec.treasures)
    .sort((a, b) => a - b)
  return { cols, rows, land, treasures }
}

// Сколько мин по доле суши: округление, не меньше одной
export function mineCount(island: Island, share: number): number {
  const landCells = island.land.filter(Boolean).length
  return share > 0 ? Math.max(1, Math.round(landCells * share)) : 0
}

// Карта после первой раскопки: мины и норма
export type Ready = { board: Board; par: number }

// Мины после первой раскопки: от зерна карты, клетки first, числа мин и номера попытки; карта проходит
// решателем — готово, иначе следующая попытка; попытки кончились — одной миной меньше
export function placeMines(island: Island, seed: number, first: number, spec: MapSpec = DEFAULT_SPEC): Ready {
  const zone = new Set(firstZone(first, island.cols, island.rows))
  const free = island.land.flatMap((ok, c) => (ok && !zone.has(c) && !island.treasures.includes(c) ? [c] : []))
  for (let count = Math.min(mineCount(island, spec.mineShare), free.length); count >= 0; count--) {
    for (let attempt = 0; attempt < Math.max(1, spec.tries); attempt++) {
      const mines = shuffle(free, seeded(mix(seed, first, count, attempt)))
        .slice(0, count)
        .sort((a, b) => a - b)
      const board: Board = { ...island, mines }
      const solution = solve(board, first)
      if (solution.ok) return { board, par: solution.digs.length }
      if (count === 0) break
    }
  }
  // Без мин решатель проходит любую карту с кладами на суше — сюда не дойти
  throw new Error('карта без решения')
}

// Карта целиком по зерну и первой раскопке
export function makeBoard(seed: number, first: number, spec: MapSpec = DEFAULT_SPEC): Ready {
  return placeMines(makeIsland(seed, spec), seed, first, spec)
}

// Партия сверх раскопок (Р-22): выбор карты, доля мин, пометки, подсказок взято, сколько шёл секундомер (мс)
export type Extra = { setup: Setup; share: number; marks: Marks; hints: number; ms: number }

// Запись незаконченной партии: зерно, первая раскопка, раскопки по порядку, жизни (Р-21); выбор карты —
// режим, размер, кладов, мины и их доля, «Помощник»; пометки { клетка: 'no' | 'maybe' | 'mine' }, подсказки,
// секундомер в мс (Р-22)
export type SavedTreasure = {
  seed: number
  first: number
  digs: number[]
  lives: number
  mode: Mode
  cols: number
  rows: number
  treasures: number
  mines: Mines
  share: number
  helper: boolean
  marks: Record<string, Mark>
  hints: number
  ms: number
}

export function toSaved(seed: number, round: Round, extra: Extra): SavedTreasure {
  const { setup, share, marks, hints, ms } = extra
  return {
    seed,
    first: round.digs[0],
    digs: [...round.digs],
    lives: lives(round),
    ...setup,
    share,
    marks: { ...marksLeft(marks, round) },
    hints,
    ms: Math.max(0, Math.round(ms)),
  }
}

// Восстановленная партия: та же карта, те же раскопки и норма; выбор, пометки, подсказки и секундомер
export type Restored = { seed: number; round: Round; par: number } & Extra

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const within = (x: unknown, min: number, max: number): x is number => isInt(x) && x >= min && x <= max

// Выбор карты из записи. Запись до Р-22 (нет размера) — «на ходы», 9×9, 3 клада, мины «мало» прежней доли
// TREASURE_MINES_FEW_V1, без «Помощника». Размер, клады или доля испорчены — карты не построить (null);
// режим, мины словом и «Помощник» испорчены — по умолчанию
function parseSetup(v: Partial<Record<keyof SavedTreasure, unknown>>): { setup: Setup; share: number } | null {
  const mode: Mode = v.mode === 'time' ? 'time' : 'moves'
  const mines: Mines = v.mines === 'none' || v.mines === 'many' ? v.mines : 'few'
  const helper = v.helper === true
  if (v.cols === undefined) return { setup: { ...DEFAULT_SETUP, mode, mines, helper }, share: TREASURE_MINES_FEW_V1 }
  const { cols, rows, treasures, share } = v
  if (!within(cols, TREASURE_COLS_MIN, TREASURE_COLS_MAX) || !within(rows, TREASURE_ROWS_MIN, TREASURE_ROWS_MAX)) return null
  if (!within(treasures, 1, maxTreasures(cols, rows))) return null
  if (typeof share !== 'number' || !(share >= 0 && share < 1)) return null
  return { setup: { mode, cols, rows, treasures, mines, helper }, share }
}

// Пометки из записи: только на нераскопанной суше и знакомые; прочие отбрасываются
function parseMarks(value: unknown, round: Round): Marks {
  const marks: Marks = {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return marks
  for (const [key, mark] of Object.entries(value)) {
    const cell = Number(key)
    if (isInt(cell) && canDig(round, cell) && MARKS.includes(mark as Mark)) marks[cell] = mark as Mark
  }
  return marks
}

// Проверка записи: зерно — 32 бита, раскопки — по порядку копаемые клетки этой карты, первая — first,
// жизни сходятся с подрывами, партия не окончена, размер и клады — в пределах выбора. Иное — партии нет (null).
// Подсказки и секундомер испорчены — 0; пометки — только годные
export function parseTreasure(value: unknown): Restored | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Partial<Record<keyof SavedTreasure, unknown>>
  const { seed, first, digs, lives: saved } = v
  if (!isInt(seed) || seed < 0 || seed > 0xffff_ffff) return null
  if (!Array.isArray(digs) || !digs.length || !digs.every(isInt) || digs[0] !== first) return null
  if (!isInt(saved) || saved < 1 || saved > TREASURE_LIVES) return null
  const chosen = parseSetup(v)
  if (!chosen) return null
  const spec = specOf(chosen.setup, chosen.share)
  const island = makeIsland(seed, spec)
  if (!isInt(first) || first < 0 || first >= island.land.length || !island.land[first]) return null
  const { board, par } = placeMines(island, seed, first, spec)
  let round: Round = { board, digs: [] }
  for (const cell of digs) {
    if (!canDig(round, cell)) return null
    round = { board, digs: [...round.digs, cell] }
  }
  if (status(round) !== 'play' || lives(round) !== saved) return null
  return {
    seed,
    round,
    par,
    ...chosen,
    marks: parseMarks(v.marks, round),
    hints: isInt(v.hints) && v.hints >= 0 ? v.hints : 0,
    ms: isInt(v.ms) && v.ms >= 0 ? v.ms : 0,
  }
}
