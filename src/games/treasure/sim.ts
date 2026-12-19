// «Кладоискатель» (Р-23): пробник правил — симуляция на настоящем коде (makeIsland, placeMines, solve, hintsOf —
// импортом, своих копий правил нет: острова, бонусы и прочее следующих задач попадают в пробу сами). Чистая
// функция: карты-варианты × зёрна → строка на вариант (острова и причалы, тупики, перестройки узора, мины — с бонусами и на
// той же карте без них, норма, время, доли
// подсказок, бонусы на карте и раскопанные решателем). Печатает таблицу тест src/games/treasure/sim.test.ts: npm test -- sim.
import { seeded } from '../../random'
import { TREASURE_SILENT, TREASURE_SIZES } from './config'
import { islandsOf, makeIsland, mineCount, newSeed, placeBonuses, placeMines, specOf, type MapSpec, type Ready } from './island'
import { defaultTreasures, hintsOf, maxTreasures, minesNear, type Mines, type Setup } from './rules'
import { solve } from './solver'

// Карта-вариант: размер, мины, кладов
export type SimCase = { cols: number; rows: number; mines: Mines; treasures: number }

// Итог по карте-варианту; доли — в процентах (по раскопкам решателя)
export type SimRow = {
  карта: string // «9×9 мало 3»
  зёрен: number
  островов: number // связных частей суши (по восьми соседям), в среднем
  причалов: number // в среднем — столько же, сколько островов
  тупиков: number // makeBoard бросил или решатель не прошёл готовую карту
  перестроек: number // попыток узора сверх первой, в среднем
  запасной: number // % карт с запасным узором
  минЛегло: number // % мин против числа по доле (суммой по зёрнам)
  минБезБонусов: number // то же на той же карте, где бонусы убраны
  норма: number // в среднем
  мсСред: number // время построения карты, мс
  мсХудш: number
  золотые: number // % среди раскопанных решателем клеток без клада
  пустые: number
  красные: number
  немые: number // % немых среди раскопанных решателем клеток у мин (без кладов)
  золотоДоски: number // % золотых среди всех клеток суши без мин рядом (без кладов) на готовых картах
  золотоУМин: number // золотых клеток у мины — должно быть 0
  бонусов: number // бонусов на карте (Р-23 п. 3), в среднем
  бонусыРешатель: number // из них решатель по пути раскопал, в среднем за партию
}

export type SimOptions = {
  cases?: SimCase[] // по умолчанию — DEFAULT_CASES
  seeds?: number // зёрен на вариант
  spec?: Partial<Omit<MapSpec, 'cols' | 'rows'>> // перекрыть поля спецификации карты (доли, попытки, кладов)
  pierUpTo?: number // перекрыть границу «бонус у причала» (TREASURE_BONUS_PIER_UPTO); 0 — правила нет
}

const SIZES = [TREASURE_SIZES.small, TREASURE_SIZES.medium, TREASURE_SIZES.large]
const MINES: Mines[] = ['none', 'few', 'many']

// Набор по умолчанию: готовые размеры × мины «Нет», «Мало», «Много» × клады по умолчанию и наибольшие;
// свои 4×4, 4×20, 12×20 с наибольшим числом кладов и минами «Нет» и «Много»; свои малые — от 4×4 до 6×6 (без
// готовой 6×6) с наибольшим числом кладов и минами «Много» (граница «бонус у причала», #29)
export const SMALL_CASES: SimCase[] = [4, 5, 6].flatMap((cols) =>
  [4, 5, 6]
    .filter((rows) => !(cols === 4 && rows === 4) && !(cols === 6 && rows === 6))
    .map((rows) => ({ cols, rows, mines: 'many' as Mines, treasures: maxTreasures(cols, rows) })),
)

export const DEFAULT_CASES: SimCase[] = [
  ...SIZES.flatMap(({ cols, rows }) =>
    MINES.flatMap((mines) => [...new Set([defaultTreasures(cols, rows), maxTreasures(cols, rows)])].map((treasures) => ({ cols, rows, mines, treasures }))),
  ),
  ...[
    [4, 4],
    [4, 20],
    [12, 20],
  ].flatMap(([cols, rows]) => (['none', 'many'] as Mines[]).map((mines) => ({ cols, rows, mines, treasures: maxTreasures(cols, rows) }))),
  ...SMALL_CASES,
]

const MINES_WORD: Record<Mines, string> = { none: 'нет', few: 'мало', many: 'много' }

// Пороги пробника (владелец 19.12, #29): запасной узор — не больше 5 %; с минами — «мин легло» не ниже 80 %,
// бонусы отнимают у мин не больше 1 п. п. (против той же карты без бонусов), немых — не больше TREASURE_SILENT + 10 п. п.
// На своих малых картах этой задачи (SMALL_CASES) — только «бонусы отнимают не больше 1 п. п.». Отступ от порога до
// SIM_SLACK п. п. на своей карте — предупреждение, больше или на готовой карте (малая, средняя, большая) — провал
export const SIM_LIMITS = { fallbackMax: 5, minesMin: 80, bonusLossMax: 1, silentOverMax: 10 } as const
export const SIM_SLACK = 2

export type SimVerdict = { fails: string[]; warns: string[] }

const sameMap = (a: SimCase, b: { cols: number; rows: number }) => a.cols === b.cols && a.rows === b.rows

export function simVerdict(row: SimRow, c: SimCase): SimVerdict {
  const ready = SIZES.some((size) => sameMap(c, size))
  const small = SMALL_CASES.some((s) => sameMap(c, s) && s.mines === c.mines)
  // [что, значение, порог, «не ниже» или «не выше»]
  const limits: [string, number, number, 'min' | 'max'][] = []
  if (!small) limits.push(['запасной', row.запасной, SIM_LIMITS.fallbackMax, 'max'])
  if (c.mines !== 'none') {
    if (!small) {
      limits.push(['минЛегло', row.минЛегло, SIM_LIMITS.minesMin, 'min'])
      limits.push(['немые', row.немые, TREASURE_SILENT * 100 + SIM_LIMITS.silentOverMax, 'max'])
    }
    limits.push(['минЛегло против без бонусов', row.минЛегло, row.минБезБонусов - SIM_LIMITS.bonusLossMax, 'min'])
  }
  const verdict: SimVerdict = { fails: [], warns: [] }
  for (const [what, value, limit, side] of limits) {
    const gap = round1(side === 'min' ? limit - value : value - limit)
    if (gap <= 0) continue
    const line = `${row.карта}: ${what} ${value} — ${side === 'min' ? 'ниже' : 'выше'} порога ${round1(limit)} на ${gap} п. п.`
    if (!ready && gap <= SIM_SLACK) verdict.warns.push(line)
    else verdict.fails.push(line)
  }
  return verdict
}

// Зёрна пробника: одни и те же при каждом прогоне
export const simSeeds = (n: number) => Array.from({ length: n }, (_, i) => newSeed(seeded(7000 + i)))

const percent = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : 0)
const round1 = (n: number) => Math.round(n * 10) / 10

export function simulate(options: SimOptions = {}): SimRow[] {
  const cases = options.cases ?? DEFAULT_CASES
  const seeds = simSeeds(options.seeds ?? 50)
  return cases.map((c) => {
    const setup: Setup = { mode: 'moves', cols: c.cols, rows: c.rows, treasures: c.treasures, mines: c.mines, helper: false }
    const spec: MapSpec = { ...specOf(setup), ...options.spec }
    let dead = 0
    let rebuilds = 0
    let fallback = 0
    let placed = 0
    let wanted = 0
    let par = 0
    let built = 0
    let timed = 0
    let msSum = 0
    let msMax = 0
    const kinds = { gold: 0, empty: 0, near: 0 }
    let byMine = 0
    let silent = 0
    let goldByMine = 0
    let calm = 0
    let calmGold = 0
    let parts = 0
    let piers = 0
    let bonuses = 0
    let bonusesDug = 0
    let placedBare = 0
    for (const seed of seeds) {
      const made = makeIsland(seed, spec)
      const island = options.pierUpTo === undefined ? made : { ...made, bonuses: placeBonuses(seed, made, spec.mineShare === 0, options.pierUpTo) }
      parts += islandsOf(island.land, island.cols, island.rows).length
      piers += island.piers.length
      const land = island.land.flatMap((ok, cell) => (ok ? [cell] : []))
      const first = land[seed % land.length]
      const started = performance.now()
      let ready: Ready
      try {
        ready = placeMines(island, seed, first, spec)
      } catch {
        dead++
        continue
      }
      const ms = performance.now() - started
      timed++
      msSum += ms
      msMax = Math.max(msMax, ms)
      const { board } = ready
      const solution = solve(board, first)
      if (!solution.ok) {
        dead++
        continue
      }
      built++
      bonuses += board.bonuses.length
      bonusesDug += board.bonuses.filter((b) => solution.digs.includes(b.cell)).length
      rebuilds += ready.pattern ?? spec.hintTries
      if (ready.pattern === null) fallback++
      placed += board.mines.length
      placedBare += island.bonuses.length ? placeMines({ ...island, bonuses: [] }, seed, first, spec).board.mines.length : board.mines.length
      wanted += mineCount(island, spec.mineShare)
      par += ready.par
      const mines = new Set(board.mines)
      board.land.forEach((ok, cell) => {
        if (!ok || mines.has(cell) || board.treasures.includes(cell) || minesNear(board, cell, mines) > 0) return
        calm++
        if (board.gold[cell]) calmGold++
      })
      for (const { cell, hint } of hintsOf({ board, digs: solution.digs })) {
        if (hint.kind === 'mine' || hint.kind === 'defused' || hint.kind === 'chest') continue
        kinds[hint.kind]++
        if (minesNear(board, cell, mines) > 0) {
          byMine++
          if (hint.kind === 'empty') silent++
          if (hint.kind === 'gold') goldByMine++
        }
      }
    }
    const dug = kinds.gold + kinds.empty + kinds.near
    const ran = built
    return {
      карта: `${c.cols}×${c.rows} ${MINES_WORD[c.mines]} ${c.treasures}`,
      зёрен: seeds.length,
      островов: round1(parts / seeds.length),
      причалов: round1(piers / seeds.length),
      тупиков: dead,
      перестроек: ran ? round1(rebuilds / ran) : 0,
      запасной: percent(fallback, ran),
      минЛегло: wanted ? percent(placed, wanted) : 100,
      минБезБонусов: wanted ? percent(placedBare, wanted) : 100,
      норма: ran ? round1(par / ran) : 0,
      мсСред: round1(msSum / Math.max(1, timed)),
      мсХудш: round1(msMax),
      золотые: percent(kinds.gold, dug),
      пустые: percent(kinds.empty, dug),
      красные: percent(kinds.near, dug),
      немые: percent(silent, byMine),
      золотоДоски: percent(calmGold, calm),
      золотоУМин: goldByMine,
      бонусов: ran ? round1(bonuses / ran) : 0,
      бонусыРешатель: ran ? round1(bonusesDug / ran) : 0,
    }
  })
}
