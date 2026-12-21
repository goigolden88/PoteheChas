// «Кладоискатель» (Р-10, Р-21, Р-23): карта по зерну. Архипелаг, причалы и клады — от зерна карты (одно зерно —
// одна суша, те же причалы и клады на любом устройстве: seeded, Р-03); бонусы (Р-23 п. 3) — тоже от зерна, через
// mix, не трогая поток острова; мины в клетки бонусов не ложатся. После первой раскопки — узор подсказок
// (какая клетка без мин рядом золотая, какая у мины немая — от зерна, номера клетки и номера попытки узора) и мины
// (от зерна и её клетки: не в ней, не в восьми соседних, не в причалах и вокруг них, не в кладе). Узор проверяет решатель (solver.ts) без мин, не зная, что
// их нет: застрял — следующая попытка узора; TREASURE_HINT_TRIES попыток не хватило — запасной узор (немых нет,
// все золотые — проходится всегда). Затем мины: решатель не прошёл — мины заново со следующим зерном;
// TREASURE_MINE_TRIES попыток не хватило — одной миной меньше (без мин годный узор уже пройден — генерация
// конечна). «Норма» — ходы решателя от той же первой раскопки.
// Здесь же — запись незаконченной партии 'game:treasure' ({ seed, first, digs, lives } и выбор карты, пометки,
// подсказки, секундомер — Р-22; версия правил rules — Р-23; лопата shovel и миноискатель scans — Р-23 п. 3; партия
// «Уровня дня» daily — Р-30) и её проверка; карта дня DAILY_SETUP и её зерно dailySeed.
import { daySeed, randomBelow, shuffle, seeded, type RandomBytes } from '../../random'
import { isDay } from '../stats'
import {
  TREASURE_BONUS_PIER_UPTO,
  TREASURE_BONUSES_BY_AREA,
  TREASURE_COLS,
  TREASURE_COLS_MAX,
  TREASURE_COLS_MIN,
  TREASURE_EDGE_LAND,
  TREASURE_GOLD,
  TREASURE_HINT_TRIES,
  TREASURE_ISLAND_MIN,
  TREASURE_ISLAND_TRIES,
  TREASURE_ISLANDS_BY_AREA,
  TREASURE_LAND_MAX,
  TREASURE_LAND_MIN,
  TREASURE_LIVES,
  TREASURE_MINE_TRIES,
  TREASURE_ROWS,
  TREASURE_ROWS_MAX,
  TREASURE_ROWS_MIN,
  TREASURE_RULES,
  TREASURE_SILENT,
} from './config'
import {
  around,
  BONUS_KINDS,
  canDig,
  defaultTreasures,
  found,
  foundBonuses,
  lives,
  marksLeft,
  MARKS,
  maxTreasures,
  mineShareOf,
  movesTotal,
  plural,
  status,
  type Board,
  type Bonus,
  type Mark,
  type Marks,
  type Mines,
  type Mode,
  type Round,
  type Setup,
} from './rules'
import { safeZone, solve } from './solver'

// Что задаёт карту: размер, кладов, доля мин от суши, попыток разложить мины; узор подсказок — доля золотых
// среди клеток без мин рядом, доля немых среди клеток у мин, попыток узора
export type MapSpec = {
  cols: number
  rows: number
  treasures: number
  mineShare: number
  tries: number
  gold: number
  silent: number
  hintTries: number
}

// Выбор по умолчанию: «на ходы», «средняя» 9×9, 3 клада, мины «мало», без «Помощника»
export const DEFAULT_SETUP: Setup = {
  mode: 'moves',
  cols: TREASURE_COLS,
  rows: TREASURE_ROWS,
  treasures: defaultTreasures(TREASURE_COLS, TREASURE_ROWS),
  mines: 'few',
  helper: false,
}

// Карта по выбору; доля мин — по выбору мин и размеру (share — доля из записи партии, если она другая)
export function specOf(setup: Setup, share: number = mineShareOf(setup.mines, setup.cols, setup.rows)): MapSpec {
  return {
    cols: setup.cols,
    rows: setup.rows,
    treasures: setup.treasures,
    mineShare: share,
    tries: TREASURE_MINE_TRIES,
    gold: TREASURE_GOLD[setup.mines],
    silent: TREASURE_SILENT,
    hintTries: TREASURE_HINT_TRIES,
  }
}

export const DEFAULT_SPEC: MapSpec = specOf(DEFAULT_SETUP)

// Карта «Уровня дня» (Р-11, Р-30) — постоянная, своими числами (не от DEFAULT_SETUP): «на ходы», 9×9, клады по
// умолчанию для 9×9 (3), мины «мало», без «Помощника». Зерно — daySeed(день, 'treasure'): у всех в этот день те же
// острова, причалы, клады и бонусы; мины — как всегда, от зерна и первой раскопки (Р-21), норма у каждого своя
export const DAILY_SETUP: Setup = {
  mode: 'moves',
  cols: 9,
  rows: 9,
  treasures: defaultTreasures(9, 9),
  mines: 'few',
  helper: false,
}

export const dailySeed = (day: string) => daySeed(day, 'treasure')

// Партия «Уровня дня»: день начала «ГГГГММДД» (местная дата) и в зачёт ли (первая партия дня) — или повтор
export type DailyPlay = { day: string; counted: boolean }

// Итог партии дня для строки «Поделиться»: победа — «9 ходов (норма 11)», проигрыш и брошенная — «клады 1 из 3»
export function dailyResult(round: Round, hints: number, par: number | null): string {
  if (status(round) === 'won') {
    const n = movesTotal(round, hints)
    return `${n} ${plural(n, 'ход', 'хода', 'ходов')} (норма ${par ?? '—'})`
  }
  return `клады ${found(round).length} из ${round.board.treasures.length}`
}

// Карта до первой раскопки: суша, клады и причалы; узора подсказок и мин ещё нет
export type Island = Omit<Board, 'mines' | 'gold' | 'silent'>

// Узор подсказок карты: золотые и немые клетки
export type Pattern = Pick<Board, 'gold' | 'silent'>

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

// Островов на карте cols × rows (Р-23 п. 2): диапазон по площади (TREASURE_ISLANDS_BY_AREA)
export function islandRange(cols: number, rows: number): { min: number; max: number } {
  const area = cols * rows
  const step = TREASURE_ISLANDS_BY_AREA.find((s) => area <= s.upTo) ?? TREASURE_ISLANDS_BY_AREA[TREASURE_ISLANDS_BY_AREA.length - 1]
  return { min: step.min, max: step.max }
}

// Острова — связные части суши по восьми соседям (клетки каждого — по порядку); по порядку первой клетки
export function islandsOf(land: readonly boolean[], cols: number, rows: number): number[][] {
  const seen = new Array<boolean>(land.length).fill(false)
  const out: number[][] = []
  for (let c = 0; c < land.length; c++) {
    if (!land[c] || seen[c]) continue
    const part: number[] = []
    const queue = [c]
    seen[c] = true
    while (queue.length) {
      const cell = queue.pop()!
      part.push(cell)
      for (const n of around(cell, cols, rows)) {
        if (land[n] && !seen[n]) {
          seen[n] = true
          queue.push(n)
        }
      }
    }
    out.push(part.sort((a, b) => a - b))
  }
  return out
}

const STEPS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
// Стартов острова: из стольких случайных клеток берётся самая дальняя от уже взятых
const START_SAMPLES = 8
// Отказов клетке у края подряд — после стольких клетка у края берётся (чтобы рост не стоял)
const EDGE_REFUSALS = 100

// K островов по зерну: старты — подальше друг от друга (лучшая из START_SAMPLES случайных клеток не у края);
// затем каждый остров растёт до TREASURE_ISLAND_MIN клеток, потом — случайный остров на шаг, пока суши не
// станет target. Шаг: случайная клетка острова и сторона (так остров связный и неровный); клетка годится, если
// море и среди восьми её соседей нет чужого острова (острова не касаются даже углом); у края карты — реже
// (TREASURE_EDGE_LAND). Остров, которому расти некуда, стоит. Не сложилось (старт не нашёлся, остров не дорос до
// наименьшего, суши не набралось) — null
function growArchipelago(random: RandomBytes, cols: number, rows: number, k: number, target: number): number[][] | null {
  const total = cols * rows
  const owner = new Array<number>(total).fill(-1)
  const islands: number[][] = []
  const edge = (c: number) => {
    const x = c % cols
    const y = Math.floor(c / cols)
    return x === 0 || y === 0 || x === cols - 1 || y === rows - 1
  }
  const foreign = (c: number, i: number) => around(c, cols, rows).some((n) => owner[n] !== -1 && owner[n] !== i)
  const far = (a: number, b: number) => Math.max(Math.abs((a % cols) - (b % cols)), Math.abs(Math.floor(a / cols) - Math.floor(b / cols)))

  const inner = Array.from({ length: total }, (_, c) => c).filter((c) => !edge(c))
  const pool = inner.length ? inner : Array.from({ length: total }, (_, c) => c)
  for (let i = 0; i < k; i++) {
    let best = -1
    let bestFar = -1
    for (let s = 0; s < START_SAMPLES; s++) {
      const c = pool[randomBelow(pool.length, random)]
      if (owner[c] !== -1 || foreign(c, i)) continue
      const d = islands.length ? Math.min(...islands.map((isl) => far(c, isl[0]))) : total
      if (d > bestFar) {
        best = c
        bestFar = d
      }
    }
    if (best < 0) return null
    owner[best] = i
    islands.push([best])
  }

  let land = k
  const grow = (i: number): boolean => {
    const options: number[] = []
    for (const from of islands[i]) {
      for (const [dx, dy] of STEPS) {
        const x = (from % cols) + dx
        const y = Math.floor(from / cols) + dy
        if (x < 0 || x >= cols || y < 0 || y >= rows) continue
        const c = y * cols + x
        if (owner[c] === -1 && !foreign(c, i)) options.push(c)
      }
    }
    if (!options.length) return false
    const edgeChance = Math.round(TREASURE_EDGE_LAND * 1000)
    for (let refused = 0; ; refused++) {
      const c = options[randomBelow(options.length, random)]
      if (edge(c) && refused < EDGE_REFUSALS && randomBelow(1000, random) >= edgeChance) continue
      owner[c] = i
      islands[i].push(c)
      land++
      return true
    }
  }

  for (let size = 1; size < TREASURE_ISLAND_MIN; size++) {
    for (let i = 0; i < k; i++) if (!grow(i)) return null
  }
  const live = islands.map((_, i) => i)
  while (land < target) {
    if (!live.length) return null
    const at = randomBelow(live.length, random)
    if (!grow(live[at])) live.splice(at, 1)
  }
  return islands
}

// Сколько кладов на каждом острове (Р-23 п. 2): кладов не больше островов — по одному на случайных островах;
// больше — каждому поровну, лишние — островам покрупнее (при равных — по порядку)
export function treasureShares(sizes: readonly number[], treasures: number, random: RandomBytes): number[] {
  const k = sizes.length
  const shares = new Array<number>(k).fill(0)
  if (treasures <= k) {
    for (const i of shuffle(sizes.map((_, i) => i), random).slice(0, treasures)) shares[i] = 1
    return shares
  }
  const base = Math.floor(treasures / k)
  const bigger = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a] || a - b)
  bigger.forEach((i, rank) => (shares[i] = base + (rank < treasures % k ? 1 : 0)))
  return shares
}

// Архипелаг (Р-23 п. 2): доля суши — от TREASURE_LAND_MIN до TREASURE_LAND_MAX, как у прежнего острова;
// островов K — по площади (islandRange, K внутри диапазона — от зерна); не сложились за TREASURE_ISLAND_TRIES
// попыток — на один меньше, до одного. На каждом острове — причал: случайная клетка берега (рядом море или край
// карты); клады — по островам (treasureShares), на острове — случайные клетки мимо причала
export function makeIsland(seed: number, spec: MapSpec = DEFAULT_SPEC): Island {
  const { cols, rows } = spec
  const random = seeded(seed)
  const total = cols * rows
  const span = Math.round((TREASURE_LAND_MAX - TREASURE_LAND_MIN) * total)
  const target = Math.min(total, Math.ceil(TREASURE_LAND_MIN * total) + randomBelow(span + 1, random))
  const range = islandRange(cols, rows)
  const wanted = range.min + randomBelow(range.max - range.min + 1, random)
  for (let k = wanted; k >= 1; k--) {
    for (let attempt = 0; attempt < TREASURE_ISLAND_TRIES; attempt++) {
      const islands = growArchipelago(random, cols, rows, k, target)
      if (!islands) continue
      const shares = treasureShares(
        islands.map((isl) => isl.length),
        spec.treasures,
        random,
      )
      if (islands.some((isl, i) => isl.length - 1 < shares[i])) continue
      const land = new Array<boolean>(total).fill(false)
      for (const isl of islands) for (const c of isl) land[c] = true
      const coast = (c: number) => STEPS.some(([dx, dy]) => {
        const x = (c % cols) + dx
        const y = Math.floor(c / cols) + dy
        return x < 0 || x >= cols || y < 0 || y >= rows || !land[y * cols + x]
      })
      const piers: number[] = []
      const treasures: number[] = []
      islands.forEach((isl, i) => {
        const shore = isl.filter(coast)
        const pier = shore[randomBelow(shore.length, random)]
        piers.push(pier)
        treasures.push(...shuffle(isl.filter((c) => c !== pier), random).slice(0, shares[i]))
      })
      treasures.sort((a, b) => a - b)
      piers.sort((a, b) => a - b)
      return { cols, rows, land, treasures, piers, bonuses: placeBonuses(seed, { cols, rows, land, treasures, piers }, spec.mineShare === 0) }
    }
  }
  // Один остров растёт всегда (соседей у него нет, до target суши хватает места) — сюда не дойти
  throw new Error('суша не сложилась')
}

// Бонусов на карте cols × rows (Р-23 п. 3): по площади (TREASURE_BONUSES_BY_AREA) — 1 / 2 / 3
export function bonusCount(cols: number, rows: number): number {
  const area = cols * rows
  const step = TREASURE_BONUSES_BY_AREA.find((s) => area <= s.upTo) ?? TREASURE_BONUSES_BY_AREA[TREASURE_BONUSES_BY_AREA.length - 1]
  return step.count
}

// Соль бонусов: от зерна карты через mix — поток острова не трогается (суша, причалы и клады те же)
const BONUS_SALT = 0xb0e5

// Бонусы карты (Р-23 п. 3) — от зерна, до первой раскопки: bonusCount клеток суши мимо кладов (причал и рядом —
// можно), виды — разные, каждый равновероятно из четырёх; без мин — только «Компас» (лопата, миноискатель и
// сердце там бесполезны), число то же. На картах до pierUpTo клеток (TREASURE_BONUS_PIER_UPTO, решение владельца
// 19.12 в #29) — только в причале или в восьми клетках вокруг: там мин не бывает, бонус не отнимает место у мины.
// По порядку клеток
export function placeBonuses(
  seed: number,
  island: Pick<Island, 'land' | 'treasures' | 'piers' | 'cols' | 'rows'>,
  noMines: boolean,
  pierUpTo: number = TREASURE_BONUS_PIER_UPTO,
): Bonus[] {
  const { land, treasures, piers, cols, rows } = island
  const random = seeded(mix(seed, BONUS_SALT))
  const kinds = shuffle([...BONUS_KINDS], random)
  const nearPier = cols * rows <= pierUpTo ? new Set(piers.flatMap((p) => [p, ...around(p, cols, rows)])) : null
  const cells = shuffle(
    land.flatMap((ok, c) => (ok && !treasures.includes(c) && (!nearPier || nearPier.has(c)) ? [c] : [])),
    random,
  ).slice(0, bonusCount(cols, rows))
  return cells
    .map((cell, i): Bonus => ({ cell, kind: noMines ? 'compass' : kinds[i] }))
    .sort((a, b) => a.cell - b.cell)
}

// Сколько мин по доле суши: округление, не меньше одной
export function mineCount(island: Island, share: number): number {
  const landCells = island.land.filter(Boolean).length
  return share > 0 ? Math.max(1, Math.round(landCells * share)) : 0
}

// Соли узора: золото и немые — от разных чисел, чтобы не совпадали
const GOLD_SALT = 0x601d
const SILENT_SALT = 0x5113

// Число 0…1 по зерну, клетке, попытке и соли
const unit = (...parts: number[]) => mix(...parts) / 0x1_0000_0000

// Узор подсказок попытки attempt: от зерна, номера клетки и номера попытки (не от потока острова — суша и клады
// при том же зерне не меняются). Попытка 0 известна до первой раскопки
export function hintPattern(seed: number, cells: number, attempt: number, spec: Pick<MapSpec, 'gold' | 'silent'> = DEFAULT_SPEC): Pattern {
  const gold: boolean[] = []
  const silent: boolean[] = []
  for (let c = 0; c < cells; c++) {
    gold.push(unit(seed, c, attempt, GOLD_SALT) < spec.gold)
    silent.push(unit(seed, c, attempt, SILENT_SALT) < spec.silent)
  }
  return { gold, silent }
}

// Запасной узор: немых нет, все клетки без мин рядом золотые — каждая раскопка без мины рядом чистит восемь соседей
export function fallbackPattern(cells: number): Pattern {
  return { gold: new Array<boolean>(cells).fill(true), silent: new Array<boolean>(cells).fill(false) }
}

// Узор, на котором решатель проходит карту без мин (не зная, что их нет): попытки 0…hintTries−1, потом запасной.
// attempt — номер годной попытки, null — запасной
export function choosePattern(island: Island, seed: number, first: number, spec: MapSpec = DEFAULT_SPEC): { pattern: Pattern; attempt: number | null } {
  const cells = island.land.length
  for (let attempt = 0; attempt < spec.hintTries; attempt++) {
    const pattern = hintPattern(seed, cells, attempt, spec)
    if (solve({ ...island, ...pattern, mines: [] }, first).ok) return { pattern, attempt }
  }
  return { pattern: fallbackPattern(cells), attempt: null }
}

// Карта после первой раскопки: мины и норма; pattern — номер попытки узора (null — запасной; для пробника)
export type Ready = { board: Board; par: number; pattern: number | null }

// После первой раскопки: узор подсказок (choosePattern), затем мины — от зерна карты, клетки first, числа мин
// и номера попытки; не в safeZone (первая раскопка и причалы с соседями) и не в кладах; карта проходит решателем — готово, иначе следующая попытка; попытки кончились — одной миной
// меньше. Номер попытки узора выводится заново из зерна и первой раскопки — в запись партии не пишется
export function placeMines(island: Island, seed: number, first: number, spec: MapSpec = DEFAULT_SPEC): Ready {
  const { pattern, attempt: patternAttempt } = choosePattern(island, seed, first, spec)
  const zone = new Set(safeZone(island, first))
  for (const b of island.bonuses) zone.add(b.cell) // в клетки бонусов мины не ложатся (Р-23 п. 3)
  const free = island.land.flatMap((ok, c) => (ok && !zone.has(c) && !island.treasures.includes(c) ? [c] : []))
  for (let count = Math.min(mineCount(island, spec.mineShare), free.length); count >= 0; count--) {
    for (let attempt = 0; attempt < Math.max(1, spec.tries); attempt++) {
      const mines = shuffle(free, seeded(mix(seed, first, count, attempt)))
        .slice(0, count)
        .sort((a, b) => a - b)
      const board: Board = { ...island, ...pattern, mines }
      const solution = solve(board, first)
      if (solution.ok) return { board, par: solution.digs.length, pattern: patternAttempt }
      if (count === 0) break
    }
  }
  // Без мин годный узор решатель уже прошёл (запасной проходится всегда) — сюда не дойти
  throw new Error('карта без решения')
}

// Карта целиком по зерну и первой раскопке
export function makeBoard(seed: number, first: number, spec: MapSpec = DEFAULT_SPEC): Ready {
  return placeMines(makeIsland(seed, spec), seed, first, spec)
}

// Партия сверх раскопок (Р-22): выбор карты, доля мин, пометки, подсказок взято, сколько шёл секундомер (мс)
// daily — партия «Уровня дня» (Р-30); нет — обычная
export type Extra = { setup: Setup; share: number; marks: Marks; hints: number; ms: number; daily?: DailyPlay }

// Запись незаконченной партии: версия правил (Р-23); зерно, первая раскопка, раскопки по порядку, жизни (Р-21);
// бонусы (Р-23 п. 3) — shovel: после какой по счёту раскопки включена «Лопата» (null — не включена), scans — клетки
// «Миноискателя»; выбор карты — режим, размер, кладов, мины и их доля, «Помощник»; пометки
// { клетка: 'no' | 'maybe' | 'mine' }, подсказки, секундомер в мс (Р-22); daily — партия «Уровня дня»: день начала и
// в зачёт ли (Р-30; нет поля — обычная партия)
export type SavedTreasure = {
  rules: number
  seed: number
  first: number
  digs: number[]
  lives: number
  shovel: number | null
  scans: number[]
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
  daily?: DailyPlay
}

export function toSaved(seed: number, round: Round, extra: Extra): SavedTreasure {
  const { setup, share, marks, hints, ms, daily } = extra
  return {
    rules: TREASURE_RULES,
    seed,
    first: round.digs[0],
    digs: [...round.digs],
    lives: lives(round),
    shovel: round.shovel ?? null,
    scans: [...(round.scans ?? [])],
    ...setup,
    share,
    marks: { ...marksLeft(marks, round) },
    hints,
    ms: Math.max(0, Math.round(ms)),
    ...(daily ? { daily: { day: daily.day, counted: daily.counted } } : {}),
  }
}

// Партия дня из записи: день — настоящая дата, в зачёт — да / нет, зерно — зерно этого дня, выбор — карта дня.
// Иное (испорчено) — null: партия обычная
function parseDailyPlay(value: unknown, seed: number, setup: Setup): DailyPlay | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { day, counted } = value as Partial<Record<keyof DailyPlay, unknown>>
  if (!isDay(day) || typeof counted !== 'boolean' || seed !== dailySeed(day)) return null
  const same = (Object.keys(DAILY_SETUP) as (keyof Setup)[]).every((k) => setup[k] === DAILY_SETUP[k])
  return same ? { day, counted } : null
}

// Восстановленная партия: та же карта, те же раскопки и норма; выбор, пометки, подсказки и секундомер
export type Restored = { seed: number; round: Round; par: number } & Extra

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const within = (x: unknown, min: number, max: number): x is number => isInt(x) && x >= min && x <= max

// Выбор карты из записи. Размер, клады или доля испорчены — карты не построить (null);
// режим, мины словом и «Помощник» испорчены — по умолчанию
function parseSetup(v: Partial<Record<keyof SavedTreasure, unknown>>): { setup: Setup; share: number } | null {
  const mode: Mode = v.mode === 'time' ? 'time' : 'moves'
  const mines: Mines = v.mines === 'none' || v.mines === 'many' ? v.mines : 'few'
  const helper = v.helper === true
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

// Запись партии прежних правил (Р-23): объект без версии правил или с версией меньше нынешней TREASURE_RULES —
// по прежним правилам не доигрывается, экран пишет, что партия сброшена. Версия больше нынешней или испорчена —
// просто партии нет
export function staleTreasure(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { rules } = value as { rules?: unknown }
  return rules === undefined || (isInt(rules) && rules < TREASURE_RULES)
}

// Проверка записи: версия правил — нынешняя, зерно — 32 бита, раскопки — по порядку копаемые клетки этой карты,
// первая — first, «Лопата» — после найденной лопаты, «Миноискатель» — только найденный и по клетке на бонус, жизни
// сходятся с подрывами и сердцами, партия не окончена, размер и клады — в пределах выбора. Иное — партии нет (null).
// Подсказки и секундомер испорчены — 0; пометки — только годные
export function parseTreasure(value: unknown): Restored | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Partial<Record<keyof SavedTreasure, unknown>>
  if (v.rules !== TREASURE_RULES) return null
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
  // «Лопата» — после найденной лопаты, не дальше последней раскопки
  const savedShovel = v.shovel ?? null
  if (savedShovel !== null && !within(savedShovel, 1, digs.length)) return null
  const shovel = savedShovel as number | null
  let round: Round = { board, digs: [], shovel, scans: [] }
  for (const cell of digs) {
    if (!canDig(round, cell)) return null
    round = { ...round, digs: [...round.digs, cell] }
  }
  if (shovel !== null) {
    const at = round.digs.findIndex((c) => board.bonuses.some((b) => b.cell === c && b.kind === 'shovel'))
    if (at < 0 || shovel <= at) return null
  }
  // «Миноискатель» — только найденный, по клетке на бонус
  const scans = v.scans ?? []
  if (!Array.isArray(scans) || !scans.every((c) => within(c, 0, board.land.length - 1))) return null
  if (scans.length > foundBonuses(round).filter((b) => b.kind === 'detector').length) return null
  round = { ...round, scans: [...scans] }
  if (status(round) !== 'play' || lives(round) !== saved) return null
  const daily = parseDailyPlay(v.daily, seed, chosen.setup)
  return {
    seed,
    round,
    par,
    ...chosen,
    marks: parseMarks(v.marks, round),
    hints: isInt(v.hints) && v.hints >= 0 ? v.hints : 0,
    ms: isInt(v.ms) && v.ms >= 0 ? v.ms : 0,
    ...(daily ? { daily } : {}),
  }
}
