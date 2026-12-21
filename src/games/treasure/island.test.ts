import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import {
  TREASURE_BONUS_PIER_UPTO,
  TREASURE_COLS_MAX,
  TREASURE_COLS_MIN,
  TREASURE_GOLD,
  TREASURE_HINT_MOVES,
  TREASURE_ISLAND_MIN,
  TREASURE_LAND_MAX,
  TREASURE_LAND_MIN,
  TREASURE_LIVES,
  TREASURE_ROWS_MAX,
  TREASURE_ROWS_MIN,
  TREASURE_RULES,
  TREASURE_SILENT,
  TREASURE_SIZES,
} from './config'
import {
  bonusCount,
  choosePattern,
  DAILY_SETUP,
  dailyResult,
  dailySeed,
  DEFAULT_SETUP,
  DEFAULT_SPEC,
  hintPattern,
  islandRange,
  islandsOf,
  makeBoard,
  makeIsland,
  mineCount,
  newSeed,
  parseTreasure,
  placeBonuses,
  placeMines,
  specOf,
  staleTreasure,
  toSaved,
  treasureShares,
  type Extra,
} from './island'
import {
  around,
  BONUS_KINDS,
  compassAt,
  defaultTreasures,
  defused,
  detectedMines,
  detectorsLeft,
  dig,
  distance,
  foundBonuses,
  hintsOf,
  lives,
  maxTreasures,
  mineShareOf,
  minesNear,
  scan,
  shovelLeft,
  useShovel,
  type BonusKind,
  type Marks,
  type Mines,
  type Round,
  type Setup,
} from './rules'
import { firstZone, knowledge, safeZone, solve } from './solver'

const SEEDS = Array.from({ length: 50 }, (_, i) => newSeed(seeded(1000 + i)))

// Первая раскопка — клетка суши по зерну (как палец игрока)
const firstOf = (seed: number) => {
  const land = makeIsland(seed).land.flatMap((ok, c) => (ok ? [c] : []))
  return land[seed % land.length]
}

describe('остров по зерну', () => {
  it('одно зерно — одна и та же суша и клады', () => {
    for (const seed of SEEDS.slice(0, 10)) expect(makeIsland(seed)).toEqual(makeIsland(seed))
    expect(makeIsland(SEEDS[0]).land).not.toEqual(makeIsland(SEEDS[1]).land)
  })

  it('суши не меньше половины, есть море; клады — на суше, разные, сколько задано', () => {
    for (const seed of SEEDS) {
      const island = makeIsland(seed)
      const land = island.land.filter(Boolean).length
      expect(island.land).toHaveLength(DEFAULT_SPEC.cols * DEFAULT_SPEC.rows)
      expect(land * 2).toBeGreaterThanOrEqual(island.land.length)
      expect(land).toBeLessThan(island.land.length)
      expect(new Set(island.treasures).size).toBe(DEFAULT_SPEC.treasures)
      for (const t of island.treasures) expect(island.land[t]).toBe(true)
    }
  })
})

describe('архипелаг (Р-23 п. 2)', () => {
  const PRESETS = [TREASURE_SIZES.small, TREASURE_SIZES.medium, TREASURE_SIZES.large]
  // Берег — у клетки есть соседняя (по стороне) клетка моря или край карты
  const coast = (land: boolean[], cols: number, rows: number, c: number) => {
    const x = c % cols
    const y = Math.floor(c / cols)
    return x === 0 || y === 0 || x === cols - 1 || y === rows - 1 || !land[c - 1] || !land[c + 1] || !land[c - cols] || !land[c + cols]
  }

  it('число островов по площади — из config.ts: до 36 клеток 2, до 100 — 2–3, больше — 3–4', () => {
    expect(islandRange(6, 6)).toEqual({ min: 2, max: 2 })
    expect(islandRange(4, 9)).toEqual({ min: 2, max: 2 })
    expect(islandRange(9, 9)).toEqual({ min: 2, max: 3 })
    expect(islandRange(10, 10)).toEqual({ min: 2, max: 3 })
    expect(islandRange(12, 16)).toEqual({ min: 3, max: 4 })
    expect(TREASURE_ISLAND_MIN).toBe(4)
  })

  for (const { cols, rows } of PRESETS) {
    it(`${cols}×${rows}, 50 зёрен: островов в диапазоне, не касаются, не меньше ${TREASURE_ISLAND_MIN} клеток, доля суши прежняя, клады по островам, причал на каждом`, () => {
      const range = islandRange(cols, rows)
      const total = cols * rows
      const seen = new Set<number>()
      for (const treasures of [defaultTreasures(cols, rows), maxTreasures(cols, rows)]) {
        const spec = specOf({ ...DEFAULT_SETUP, cols, rows, treasures })
        for (const seed of SEEDS) {
          const island = makeIsland(seed, spec)
          const parts = islandsOf(island.land, cols, rows)
          const k = parts.length
          seen.add(k)
          expect(k).toBeGreaterThanOrEqual(range.min)
          expect(k).toBeLessThanOrEqual(range.max)
          const land = island.land.filter(Boolean).length
          expect(land).toBeGreaterThanOrEqual(Math.ceil(TREASURE_LAND_MIN * total))
          expect(land).toBeLessThanOrEqual(Math.ceil(TREASURE_LAND_MIN * total) + Math.round((TREASURE_LAND_MAX - TREASURE_LAND_MIN) * total))
          // Части суши по восьми соседям: острова, которые коснулись бы хоть углом, слились бы в одну часть —
          // и на ней было бы два причала
          for (const part of parts) {
            expect(part.length).toBeGreaterThanOrEqual(TREASURE_ISLAND_MIN)
            const piers = island.piers.filter((p) => part.includes(p))
            expect(piers).toHaveLength(1)
            expect(coast(island.land, cols, rows, piers[0])).toBe(true)
          }
          expect(island.piers).toHaveLength(k)
          // Клады: на разных островах; больше островов — поровну, лишние — крупным
          expect(new Set(island.treasures).size).toBe(treasures)
          for (const p of island.piers) expect(island.treasures).not.toContain(p)
          const count = parts.map((part) => island.treasures.filter((t) => part.includes(t)).length)
          if (treasures <= k) expect(Math.max(...count)).toBe(1)
          else {
            expect(Math.min(...count)).toBe(Math.floor(treasures / k))
            expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1)
            parts.forEach((a, i) => parts.forEach((b, j) => count[i] > count[j] && expect(a.length).toBeGreaterThanOrEqual(b.length)))
          }
          expect(count.reduce((a, b) => a + b, 0)).toBe(treasures)
        }
      }
      expect([...seen].sort()).toEqual(range.min === range.max ? [range.min] : [range.min, range.max]) // весь диапазон встречается
    })
  }

  it('какой K выходит на каждом размере от 4×4 до 12×20 (20 зёрен, наибольшее число кладов): в диапазоне; не влезло — меньше, только 4×4 — один остров', () => {
    const fewer: string[] = []
    for (let cols = TREASURE_COLS_MIN; cols <= TREASURE_COLS_MAX; cols++) {
      for (let rows = TREASURE_ROWS_MIN; rows <= TREASURE_ROWS_MAX; rows++) {
        const range = islandRange(cols, rows)
        const spec = specOf({ ...DEFAULT_SETUP, cols, rows, treasures: maxTreasures(cols, rows) })
        for (const seed of SEEDS.slice(0, 20)) {
          const island = makeIsland(seed, spec)
          const k = islandsOf(island.land, cols, rows).length
          expect(k).toBeGreaterThanOrEqual(1)
          expect(k).toBeLessThanOrEqual(range.max)
          expect(island.piers).toHaveLength(k)
          if (k < range.min) fewer.push(`${cols}×${rows}: ${k}`)
        }
      }
    }
    expect([...new Set(fewer)]).toEqual(['4×4: 1'])
  })

  it('клады по островам: 10 на 4 — 3, 3, 2, 2 (лишние — крупным); кладов не больше островов — по одному на разных', () => {
    expect(treasureShares([12, 30, 20, 25], 10, seeded(1))).toEqual([2, 3, 2, 3])
    expect(treasureShares([20, 20, 20, 20], 10, seeded(1))).toEqual([3, 3, 2, 2])
    expect(treasureShares([40, 10], 7, seeded(1))).toEqual([4, 3])
    for (let s = 0; s < 20; s++) {
      const shares = treasureShares([30, 10, 20], 2, seeded(s))
      expect(shares.filter((n) => n === 1)).toHaveLength(2)
      expect(shares.filter((n) => n === 0)).toHaveLength(1)
    }
    // Какие острова без клада — от зерна, а не всегда мелкие
    const empty = new Set(Array.from({ length: 20 }, (_, s) => treasureShares([30, 10, 20], 2, seeded(s)).indexOf(0)))
    expect(empty.size).toBeGreaterThan(1)
  })

  it('одно зерно — одна суша и те же причалы; другое зерно — другие', () => {
    for (const { cols, rows } of PRESETS) {
      const spec = specOf({ ...DEFAULT_SETUP, cols, rows, treasures: defaultTreasures(cols, rows) })
      for (const seed of SEEDS.slice(0, 10)) {
        const a = makeIsland(seed, spec)
        const b = makeIsland(seed, spec)
        expect(b.land).toEqual(a.land)
        expect(b.piers).toEqual(a.piers)
      }
      expect(makeIsland(SEEDS[0], spec).piers).not.toEqual(makeIsland(SEEDS[1], spec).piers)
    }
  })

  it('причал и восемь клеток вокруг — без мин; клад — мимо причала', () => {
    for (const setup of [DEFAULT_SETUP, { ...DEFAULT_SETUP, cols: 12, rows: 16, treasures: 10, mines: 'many' as const }]) {
      for (const b of boards(setup, SEEDS)) {
        const zone = new Set(safeZone(b.board, null))
        for (const p of b.board.piers) {
          for (const c of [p, ...around(p, b.board.cols, b.board.rows)]) expect(zone.has(c)).toBe(true)
          expect(b.board.treasures).not.toContain(p)
        }
        for (const m of b.board.mines) expect(zone.has(m)).toBe(false)
      }
    }
  })
})

describe('мины после первой раскопки', () => {
  it('не в первой клетке и не в восьми соседних, не в кладах, на суше', () => {
    for (const seed of SEEDS) {
      const first = firstOf(seed)
      const { board } = makeBoard(seed, first)
      const zone = firstZone(first, board.cols, board.rows)
      expect(zone).toContain(first)
      for (const m of board.mines) {
        expect(zone).not.toContain(m)
        expect(board.treasures).not.toContain(m)
        expect(board.land[m]).toBe(true)
      }
    }
  })

  it('на 50 зёрнах карта проходит решателем, генерация кончается; мины есть', () => {
    let withMines = 0
    for (const seed of SEEDS) {
      const first = firstOf(seed)
      const { board, par } = makeBoard(seed, first)
      const solution = solve(board, first)
      expect(solution.ok).toBe(true)
      expect(par).toBe(solution.digs.length)
      expect(board.mines.length).toBeLessThanOrEqual(mineCount(board, DEFAULT_SPEC.mineShare))
      if (board.mines.length) withMines++
    }
    expect(withMines).toBeGreaterThan(40) // мины «мало» обычно все на месте
  })

  it('узор подсказок — не из потока острова: суша и клады при том же зерне те же, что до узора', () => {
    const seed = SEEDS[2]
    const first = firstOf(seed)
    const { board } = makeBoard(seed, first)
    const island = makeIsland(seed)
    expect({ cols: board.cols, rows: board.rows, land: board.land, treasures: board.treasures, piers: board.piers, bonuses: board.bonuses }).toEqual(island)
  })

  it('одна попытка на число мин и мин почти вся суша — генерация всё равно кончается (мин меньше)', () => {
    const spec = { ...DEFAULT_SPEC, mineShare: 0.9, tries: 1 }
    for (const seed of SEEDS.slice(0, 10)) {
      const first = firstOf(seed)
      const island = makeIsland(seed, spec)
      const { board } = placeMines(island, seed, first, spec)
      expect(board.mines.length).toBeLessThan(mineCount(island, spec.mineShare))
      expect(solve(board, first).ok).toBe(true)
    }
  })

  it('мины зависят от зерна и первой клетки; то же зерно и клетка — те же мины и норма', () => {
    const seed = SEEDS[3]
    const first = firstOf(seed)
    expect(makeBoard(seed, first)).toEqual(makeBoard(seed, first))
    const other = makeIsland(seed).land.findIndex((ok, c) => ok && distance(c, first, 9) > 4)
    expect(makeBoard(seed, other).board.treasures).toEqual(makeBoard(seed, first).board.treasures)
  })
})

describe('решатель', () => {
  it('ни разу не копает клетку, где мина возможна (по тому, что видно до хода)', () => {
    for (const seed of SEEDS) {
      const first = firstOf(seed)
      const { board } = makeBoard(seed, first)
      const { digs } = solve(board, first)
      let round: Round = { board, digs: [first] }
      for (const cell of digs.slice(1)) {
        const known = knowledge(round)
        expect(known.mine[cell]).toBe(false)
        expect(board.mines).not.toContain(cell)
        round = dig(round, cell)!
      }
    }
  })

  it('знание честное: клад и мина — там, где они возможны', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const first = firstOf(seed)
      const { board } = makeBoard(seed, first)
      const { digs } = solve(board, first)
      for (let k = 1; k <= digs.length; k++) {
        const round: Round = { board, digs: digs.slice(0, k) }
        const known = knowledge(round)
        for (const t of board.treasures) if (!round.digs.includes(t)) expect(known.treasure[t]).toBe(true)
        for (const m of board.mines) expect(known.mine[m]).toBe(true)
        for (const s of known.sure) expect(board.treasures).toContain(s)
      }
    }
  })
})

describe('карты на выбор (Р-22)', () => {
  const LARGE: Setup = { mode: 'moves', cols: 12, rows: 16, treasures: 10, mines: 'many', helper: false }

  it('большая 12×16, 10 кладов, мины «много»: на 20 зёрнах проходит решателем, быстро', () => {
    const spec = specOf(LARGE)
    let withMines = 0
    const started = performance.now()
    for (const seed of SEEDS.slice(0, 20)) {
      const island = makeIsland(seed, spec)
      const land = island.land.flatMap((ok, c) => (ok ? [c] : []))
      expect(island.land).toHaveLength(12 * 16)
      expect(island.treasures).toHaveLength(10)
      const first = land[seed % land.length]
      const { board, par } = placeMines(island, seed, first, spec)
      const solution = solve(board, first)
      expect(solution.ok).toBe(true)
      expect(par).toBe(solution.digs.length)
      expect(board.mines.length).toBeLessThanOrEqual(mineCount(island, mineShareOf('many', 12, 16)))
      if (board.mines.length) withMines++
    }
    const each = (performance.now() - started) / 20
    expect(withMines).toBe(20)
    expect(each).toBeLessThan(500) // в среднем на карту; на телефоне — без заметной паузы
  })

  it('малая, своя и «без мин»: размер, клады, мин нет', () => {
    for (const setup of [
      { ...DEFAULT_SETUP, cols: 6, rows: 6, treasures: 3 },
      { ...DEFAULT_SETUP, cols: 4, rows: 20, treasures: 1, mines: 'none' as const },
      { ...DEFAULT_SETUP, cols: 12, rows: 4, treasures: 4 },
    ]) {
      for (const seed of SEEDS.slice(0, 5)) {
        const spec = specOf(setup)
        const island = makeIsland(seed, spec)
        expect(island.land).toHaveLength(setup.cols * setup.rows)
        expect(island.treasures).toHaveLength(setup.treasures)
        const first = island.land.indexOf(true)
        const { board } = placeMines(island, seed, first, spec)
        if (setup.mines === 'none') expect(board.mines).toEqual([])
        expect(solve(board, first).ok).toBe(true)
      }
    }
  })

  it('доля мин по режиму и размеру (Р-23): малая, средняя, большая, своя 12×20 — «много» 0,12', () => {
    const shareOf = (cols: number, rows: number, mines: Mines) => specOf({ ...DEFAULT_SETUP, cols, rows, treasures: 1, mines }).mineShare
    expect([shareOf(6, 6, 'few'), shareOf(9, 9, 'few'), shareOf(12, 16, 'few'), shareOf(12, 20, 'few')]).toEqual([0.08, 0.08, 0.08, 0.08])
    expect([shareOf(6, 6, 'many'), shareOf(9, 9, 'many'), shareOf(12, 16, 'many'), shareOf(12, 20, 'many')]).toEqual([0.15, 0.15, 0.12, 0.12])
    expect(shareOf(12, 20, 'none')).toBe(0)
    const island = makeIsland(SEEDS[0], specOf(LARGE))
    const land = island.land.filter(Boolean).length
    expect(mineCount(island, specOf(LARGE).mineShare)).toBe(Math.round(land * 0.12))
    expect(mineCount(island, 0)).toBe(0)
  })

  it('по умолчанию — средняя, 3 клада; узор — доли из config.ts', () => {
    expect(DEFAULT_SETUP).toMatchObject({ cols: 9, rows: 9, treasures: 3, mines: 'few' })
    expect(DEFAULT_SPEC).toMatchObject({ gold: TREASURE_GOLD.few, silent: TREASURE_SILENT })
    expect(TREASURE_GOLD).toEqual({ none: 0.55, few: 0.4, many: 0.35 })
    expect(TREASURE_SILENT).toBe(0.25)
  })
})

// Карты подряд: зёрна × первая раскопка от зерна
function boards(setup: Setup, seeds: readonly number[]) {
  const spec = specOf(setup)
  return seeds.map((seed) => {
    const island = makeIsland(seed, spec)
    const land = island.land.flatMap((ok, c) => (ok ? [c] : []))
    const first = land[seed % land.length]
    return { seed, first, island, spec, ...placeMines(island, seed, first, spec) }
  })
}

describe('узор подсказок (Р-23)', () => {
  const MANY: Setup = { ...DEFAULT_SETUP, mines: 'many' }
  const FEW = boards(DEFAULT_SETUP, SEEDS.slice(0, 20))

  // Доля — в узоре по зерну (попытка 0), до отбора: генератор оставляет узоры и раскладки мин, которые решатель
  // проходит, — у готовой доски золотых больше доли («много» по 100 зёрнам ≈ 0,42–0,45 при 0,35; пробник
  // показывает её столбцом «золотоДоски»)
  it('доля золотых среди клеток без мин рядом по 20 зёрнам — доля из спецификации ± 0,1', () => {
    for (const setup of [DEFAULT_SETUP, MANY, { ...DEFAULT_SETUP, mines: 'none' as const }]) {
      let gold = 0
      let all = 0
      for (const { board, seed, spec } of boards(setup, SEEDS.slice(0, 20))) {
        const pattern = hintPattern(seed, board.land.length, 0, spec)
        const mines = new Set(board.mines)
        board.land.forEach((ok, c) => {
          if (!ok || mines.has(c) || board.treasures.includes(c) || minesNear(board, c, mines) > 0) return
          all++
          if (pattern.gold[c]) gold++
        })
      }
      expect(Math.abs(gold / all - TREASURE_GOLD[setup.mines]), `мины ${setup.mines}: ${gold} из ${all}`).toBeLessThanOrEqual(0.1)
    }
  })

  it('клетка у мины — «мин рядом» с верным K или пусто (немая); золотой у мины нет; доля немых — больше нуля и не выше доли + 0,1', () => {
    for (const setup of [DEFAULT_SETUP, MANY]) {
      let silent = 0
      let all = 0
      for (const { board } of boards(setup, SEEDS.slice(0, 20))) {
        const mines = new Set(board.mines)
        const cells = board.land.flatMap((ok, c) => (ok && !mines.has(c) ? [c] : []))
        for (const { cell, hint } of hintsOf({ board, digs: cells })) {
          const near = minesNear(board, cell, mines)
          if (near === 0) {
            expect(['gold', 'empty', 'chest']).toContain(hint.kind)
            continue
          }
          expect(hint.kind).not.toBe('gold')
          if (hint.kind === 'chest') {
            expect(hint.near).toBe(near) // сундук у мины — всегда с числом
            continue
          }
          all++
          if (hint.kind === 'empty') silent++
          else expect(hint).toEqual({ kind: 'near', near })
        }
      }
      expect(silent).toBeGreaterThan(0)
      expect(silent / all).toBeLessThanOrEqual(TREASURE_SILENT + 0.1)
    }
  })

  it('мины «Нет» — клетки золотые и пустые, красных и немых нет', () => {
    const kinds = new Set<string>()
    for (const { board } of boards({ ...DEFAULT_SETUP, mines: 'none' }, SEEDS.slice(0, 20))) {
      const cells = board.land.flatMap((ok, c) => (ok ? [c] : []))
      for (const { hint } of hintsOf({ board, digs: cells })) kinds.add(hint.kind)
    }
    expect([...kinds].sort()).toEqual(['chest', 'empty', 'gold'])
  })

  it('одно зерно и одна первая раскопка — одни и те же подсказки; узор попытки 0 — от одного зерна', () => {
    for (const { seed, first, board } of FEW.slice(0, 5)) {
      const again = makeBoard(seed, first).board
      const all = board.land.flatMap((ok, c) => (ok ? [c] : []))
      expect(hintsOf({ board: again, digs: all })).toEqual(hintsOf({ board, digs: all }))
      expect(hintPattern(seed, 81, 0)).toEqual(hintPattern(seed, 81, 0))
    }
    expect(hintPattern(SEEDS[0], 81, 0)).not.toEqual(hintPattern(SEEDS[0], 81, 1))
    expect(hintPattern(SEEDS[0], 81, 0).gold).not.toEqual(hintPattern(SEEDS[0], 81, 0).silent)
  })

  it('узор, где решатель застрял без мин, перестраивается: следующая попытка, пройденная', () => {
    // Зерно с застреванием на попытке 0 — подбирается здесь
    const stuck = boards({ ...DEFAULT_SETUP, cols: 12, rows: 16, treasures: 6, mines: 'many' }, Array.from({ length: 200 }, (_, i) => newSeed(seeded(5000 + i)))).find(
      (b) => b.pattern !== 0,
    )
    expect(stuck).toBeDefined()
    const { seed, first, island, spec, board, pattern } = stuck!
    const zero = hintPattern(seed, island.land.length, 0, spec)
    expect(solve({ ...island, ...zero, mines: [] }, first).ok).toBe(false)
    const chosen = choosePattern(island, seed, first, spec)
    expect(chosen.attempt).toBe(pattern)
    expect(solve({ ...island, ...chosen.pattern, mines: [] }, first).ok).toBe(true)
    expect({ gold: board.gold, silent: board.silent }).toEqual(chosen.pattern)
  }, 120_000)

  it('попыток узора нет — запасной: немых нет, все золотые; карта проходится', () => {
    const spec = { ...specOf({ ...DEFAULT_SETUP, mines: 'many' }), hintTries: 0 }
    for (const seed of SEEDS.slice(0, 10)) {
      const island = makeIsland(seed, spec)
      const first = firstOf(seed)
      const ready = placeMines(island, seed, first, spec)
      expect(ready.pattern).toBeNull()
      expect(ready.board.silent.every((s) => !s)).toBe(true)
      expect(ready.board.gold.every(Boolean)).toBe(true)
      expect(solve(ready.board, first).ok).toBe(true)
    }
  })
})

// Готовые размеры и свои 4×4, 4×20, 12×20 с наибольшим числом кладов × мины «Нет», «Мало», «Много», по 200 зёрен
describe('генератор строит любую карту (Р-23)', () => {
  const SEEDS_200 = Array.from({ length: 200 }, (_, i) => newSeed(seeded(9000 + i)))
  const SIZES = [TREASURE_SIZES.small, TREASURE_SIZES.medium, TREASURE_SIZES.large, { cols: 4, rows: 4 }, { cols: 4, rows: 20 }, { cols: 12, rows: 20 }]
  for (const { cols, rows } of SIZES) {
    it(
      `${cols}×${rows}, ${maxTreasures(cols, rows)} кладов: makeBoard не бросает, решатель проходит, запасной узор — не больше 5 %; у причалов мин нет, причал — не клад`,
      () => {
        for (const mines of ['none', 'few', 'many'] as Mines[]) {
          let fallback = 0
          for (const b of boards({ ...DEFAULT_SETUP, cols, rows, treasures: maxTreasures(cols, rows), mines }, SEEDS_200)) {
            const solution = solve(b.board, b.first)
            expect(solution.ok).toBe(true)
            expect(b.par).toBe(solution.digs.length)
            const piers = new Set(safeZone(b.board, null))
            for (const m of b.board.mines) expect(piers.has(m)).toBe(false)
            for (const p of b.board.piers) expect(b.board.treasures).not.toContain(p)
            if (b.pattern === null) fallback++
          }
          expect(fallback / SEEDS_200.length, `${cols}×${rows}, мины ${mines}`).toBeLessThanOrEqual(0.05)
        }
      },
      120_000,
    )
  }
})

describe('бонусы в клетках (Р-23 п. 3)', () => {
  const PRESETS = [TREASURE_SIZES.small, TREASURE_SIZES.medium, TREASURE_SIZES.large]

  it('сколько — по площади из config.ts: малая 1, средняя 2, большая 3; своя — до 36 клеток 1, до 100 — 2, больше — 3', () => {
    expect(PRESETS.map(({ cols, rows }) => bonusCount(cols, rows))).toEqual([1, 2, 3])
    expect([bonusCount(4, 4), bonusCount(4, 9), bonusCount(4, 10), bonusCount(10, 10), bonusCount(10, 11), bonusCount(12, 20)]).toEqual([1, 1, 2, 2, 3, 3])
  })

  for (const mines of ['none', 'few', 'many'] as Mines[]) {
    it(`мины «${mines}», 50 зёрен на размер: число по площади, клетки — суша не клад, разные; виды разные, без мин — только «Компас»`, () => {
      for (const { cols, rows } of PRESETS) {
        const spec = specOf({ ...DEFAULT_SETUP, cols, rows, treasures: defaultTreasures(cols, rows), mines })
        for (const seed of SEEDS) {
          const island = makeIsland(seed, spec)
          const cells = island.bonuses.map((b) => b.cell)
          expect(cells).toHaveLength(bonusCount(cols, rows))
          expect(new Set(cells).size).toBe(cells.length)
          expect(cells).toEqual([...cells].sort((a, b) => a - b))
          for (const c of cells) {
            expect(island.land[c]).toBe(true)
            expect(island.treasures).not.toContain(c)
          }
          const kinds = island.bonuses.map((b) => b.kind)
          if (mines === 'none') expect(kinds.every((k) => k === 'compass')).toBe(true)
          else expect(new Set(kinds).size).toBe(kinds.length)
        }
      }
    })
  }

  it('виды — равновероятно из четырёх (200 зёрен, средняя: по 100 ± 30 каждого)', () => {
    const spec = specOf(DEFAULT_SETUP)
    const seen: Record<string, number> = {}
    for (let i = 0; i < 200; i++) for (const b of makeIsland(newSeed(seeded(4000 + i)), spec).bonuses) seen[b.kind] = (seen[b.kind] ?? 0) + 1
    expect(Object.keys(seen).sort()).toEqual([...BONUS_KINDS].sort())
    for (const k of BONUS_KINDS) expect(Math.abs(seen[k] - 100), `${k}: ${seen[k]}`).toBeLessThanOrEqual(30)
  })

  it('от зерна, до первой раскопки, не трогая поток острова: суша, клады, причалы и клетки бонусов те же при любых минах', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const few = makeIsland(seed, specOf(DEFAULT_SETUP))
      expect(makeIsland(seed, specOf(DEFAULT_SETUP))).toEqual(few)
      const none = makeIsland(seed, specOf({ ...DEFAULT_SETUP, mines: 'none' }))
      expect({ ...none, bonuses: [] }).toEqual({ ...few, bonuses: [] })
      expect(none.bonuses.map((b) => b.cell)).toEqual(few.bonuses.map((b) => b.cell))
    }
    expect(makeIsland(SEEDS[0]).bonuses).not.toEqual(makeIsland(SEEDS[1]).bonuses)
  })

  it(`бонус у причала (#29): на своей карте до ${TREASURE_BONUS_PIER_UPTO} клеток — только в причале или в восьми клетках вокруг, мин столько же, сколько без бонусов; больше — где угодно на суше`, () => {
    const nearPier = (island: ReturnType<typeof makeIsland>, c: number) => island.piers.some((p) => p === c || around(p, island.cols, island.rows).includes(c))
    let farOnBigger = 0
    for (const [cols, rows] of [[4, 4], [4, 5], [5, 4], [6, 4], [5, 5], [5, 6], [6, 5], [6, 6], [4, 8]]) {
      const setup: Setup = { ...DEFAULT_SETUP, cols, rows, treasures: maxTreasures(cols, rows), mines: 'many' }
      const spec = specOf(setup)
      const small = cols * rows <= TREASURE_BONUS_PIER_UPTO
      for (const seed of SEEDS) {
        const island = makeIsland(seed, spec)
        expect(island.bonuses).toHaveLength(bonusCount(cols, rows))
        for (const { cell } of island.bonuses) {
          if (small) expect(nearPier(island, cell), `${cols}×${rows}, зерно ${seed}, клетка ${cell}`).toBe(true)
          else if (!nearPier(island, cell)) farOnBigger++
        }
        if (small) {
          const land = island.land.flatMap((ok, c) => (ok ? [c] : []))
          const first = land[seed % land.length]
          expect(placeMines(island, seed, first, spec).board.mines).toEqual(placeMines({ ...island, bonuses: [] }, seed, first, spec).board.mines)
        }
      }
    }
    expect(farOnBigger).toBeGreaterThan(0)
    // Без правила (граница 0) бонусы маленькой карты бывают и вдали от причала; суша, клады и причалы — те же
    const spec = specOf({ ...DEFAULT_SETUP, cols: 5, rows: 5, treasures: maxTreasures(5, 5), mines: 'many' })
    const far = SEEDS.filter((seed) => {
      const island = makeIsland(seed, spec)
      return placeBonuses(seed, island, false, 0).some((b) => !nearPier(island, b.cell))
    })
    expect(far.length).toBeGreaterThan(0)
  })

  it('мины в клетки бонусов не ложатся; карта с бонусами — та же, что у makeBoard по зерну', () => {
    for (const setup of [DEFAULT_SETUP, { ...DEFAULT_SETUP, cols: 12, rows: 16, treasures: 10, mines: 'many' as const }]) {
      for (const b of boards(setup, SEEDS)) {
        for (const { cell } of b.board.bonuses) expect(b.board.mines).not.toContain(cell)
        expect(b.board.bonuses).toEqual(b.island.bonuses)
      }
    }
  })

  it('норма — как без бонусов: решатель на той же карте с убранными бонусами даёт ту же норму', () => {
    for (const setup of [DEFAULT_SETUP, { ...DEFAULT_SETUP, cols: 12, rows: 16, treasures: 6, mines: 'many' as const }, { ...DEFAULT_SETUP, mines: 'none' as const }]) {
      for (const b of boards(setup, SEEDS.slice(0, 20))) {
        const bare = solve({ ...b.board, bonuses: [] }, b.first)
        expect(bare.ok).toBe(true)
        expect(bare.digs.length).toBe(b.par)
        expect(bare.digs).toEqual(solve(b.board, b.first).digs)
      }
    }
  })
})

describe('запись партии', () => {
  const extra = (setup: Setup = DEFAULT_SETUP): Extra => ({ setup, share: mineShareOf(setup.mines, setup.cols, setup.rows), marks: {}, hints: 0, ms: 0 })

  it('закрыли — открыли: та же карта, раскопки и норма; в записи — версия правил', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const { board, par } = makeBoard(seed, first)
    const { digs } = solve(board, first)
    const round: Round = { board, digs: digs.slice(0, 3) }
    const saved = toSaved(seed, round, extra())
    expect(saved).toEqual({
      rules: TREASURE_RULES,
      seed,
      first,
      digs: digs.slice(0, 3),
      lives: TREASURE_LIVES,
      shovel: null,
      scans: [],
      ...DEFAULT_SETUP,
      share: 0.08,
      marks: {},
      hints: 0,
      ms: 0,
    })
    expect(parseTreasure(JSON.parse(JSON.stringify(saved)))).toEqual({ seed, round: { ...round, shovel: null, scans: [] }, par, ...extra() })
    expect(staleTreasure(saved)).toBe(false)
  })

  it('прежние правила (Р-23): запись без версии и запись до Р-22 — партии нет, признак сброса есть', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    // Как писал toSaved до обновления: всё то же, без поля версии
    const before: Record<string, unknown> = { ...toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra()) }
    delete before.rules
    expect(parseTreasure(before)).toBeNull()
    expect(staleTreasure(before)).toBe(true)
    const v1 = { seed, first, digs: [first], lives: TREASURE_LIVES }
    expect(parseTreasure(v1)).toBeNull()
    expect(staleTreasure(v1)).toBe(true)
    expect(staleTreasure({ ...before, rules: TREASURE_RULES - 1 })).toBe(true)
  })

  it('версия правил 4 (бонусы); записи версий 2 и 3 (без бонусов) — партии нет, признак сброса есть', () => {
    expect(TREASURE_RULES).toBe(4)
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const good = toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra())
    for (const rules of [2, 3]) {
      // Как писал toSaved версии 3: без полей лопаты и миноискателя
      const { shovel: _shovel, scans: _scans, ...old } = { ...good, rules }
      expect(parseTreasure(old)).toBeNull()
      expect(staleTreasure(old)).toBe(true)
    }
  })

  it('версия правил больше нынешней или испорчена — партии нет, признака сброса нет', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const good = toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra())
    for (const bad of [{ ...good, rules: TREASURE_RULES + 1 }, { ...good, rules: 'два' }, { ...good, rules: 1.5 }, null, 'мусор', []]) {
      expect(parseTreasure(bad)).toBeNull()
      expect(staleTreasure(bad)).toBe(false)
    }
  })

  it('«на время» на большой карте: выбор, пометки, подсказки и секундомер — те же', () => {
    const setup: Setup = { mode: 'time', cols: 12, rows: 16, treasures: 5, mines: 'many', helper: true }
    const seed = SEEDS[7]
    const spec = specOf(setup)
    const island = makeIsland(seed, spec)
    const first = island.land.flatMap((ok, c) => (ok ? [c] : []))[seed % 50]
    const { board, par } = placeMines(island, seed, first, spec)
    const { digs } = solve(board, first)
    const round: Round = { board, digs: digs.slice(0, 2) }
    const open = board.land.flatMap((ok, c) => (ok && !round.digs.includes(c) ? [c] : []))
    const marks: Marks = { [open[0]]: 'mine', [open[1]]: 'maybe', [open[2]]: 'no' }
    const state = { setup, share: spec.mineShare, marks, hints: 2, ms: 83_456.7 }
    const saved = JSON.parse(JSON.stringify(toSaved(seed, round, state)))
    expect(saved.ms).toBe(83_457)
    expect(parseTreasure(saved)).toEqual({ seed, round: { ...round, shovel: null, scans: [] }, par, ...state, ms: 83_457 })
  })

  it('пометка на раскопанной клетке, море или незнакомая — отбрасывается, партия цела', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const sea = makeIsland(seed).land.indexOf(false)
    const land = makeIsland(seed).land.findIndex((ok, c) => ok && c !== first)
    const round: Round = { board: makeBoard(seed, first).board, digs: [first] }
    const saved = { ...toSaved(seed, round, extra()), marks: { [first]: 'mine', [sea]: 'no', [land]: 'флаг', x: 'mine' } }
    expect(parseTreasure(saved)?.marks).toEqual({})
    expect(parseTreasure({ ...saved, marks: { [land]: 'maybe' } })?.marks).toEqual({ [land]: 'maybe' })
    expect(parseTreasure({ ...saved, marks: 'мусор', hints: -1, ms: 'долго' })).toMatchObject({ marks: {}, hints: 0, ms: 0 })
  })

  it('испорченный выбор карты — партии нет', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const good = toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra())
    expect(parseTreasure(good)).not.toBeNull()
    expect(parseTreasure({ ...good, cols: 13 })).toBeNull()
    expect(parseTreasure({ ...good, rows: 3 })).toBeNull()
    expect(parseTreasure({ ...good, rows: undefined })).toBeNull()
    expect(parseTreasure({ ...good, treasures: 8 })).toBeNull() // на 9×9 — не больше 7
    expect(parseTreasure({ ...good, share: 1 })).toBeNull()
    expect(parseTreasure({ ...good, share: 'мало' })).toBeNull()
    expect(parseTreasure({ ...good, mode: 'бегом', helper: 'да' })).toMatchObject({ setup: DEFAULT_SETUP })
  })

  it('испорченная запись — партии нет', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const sea = makeIsland(seed).land.indexOf(false)
    const good = toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra())
    expect(parseTreasure(good)).not.toBeNull()
    expect(parseTreasure(null)).toBeNull()
    expect(parseTreasure({ ...good, seed: -1 })).toBeNull()
    expect(parseTreasure({ ...good, digs: [] })).toBeNull()
    expect(parseTreasure({ ...good, first: sea, digs: [sea] })).toBeNull()
    expect(parseTreasure({ ...good, digs: [first, first] })).toBeNull()
    expect(parseTreasure({ ...good, lives: 2 })).toBeNull()
    expect(parseTreasure({ ...good, first: first + 1 })).toBeNull()
  })

  // Партия решателя, где бонус вида kind найден раскопкой номер at (не первой), а после неё ещё не меньше трёх ходов
  const withBonus = (kind: BonusKind) => {
    for (const b of boards(DEFAULT_SETUP, SEEDS)) {
      const { digs } = solve(b.board, b.first)
      const bonus = b.board.bonuses.find((x) => x.kind === kind)
      const at = bonus ? digs.indexOf(bonus.cell) : -1
      if (at >= 1 && at < digs.length - 4) return { ...b, digs, at }
    }
    throw new Error(`нет партии с бонусом ${kind}`)
  }
  const reopen = (seed: number, round: Round) => parseTreasure(JSON.parse(JSON.stringify(toSaved(seed, round, extra()))))

  it('закрыли — открыли посреди действия «Лопаты»: та же партия, защиты осталось столько же; включённая, не начатая — тоже', () => {
    const { seed, board, par, digs, at } = withBonus('shovel')
    const found: Round = { board, digs: digs.slice(0, at + 1) }
    const on = useShovel(found)!
    expect(reopen(seed, on)).toEqual({ seed, round: { ...on, scans: [] }, par, ...extra() })
    const mid = dig(on, digs[at + 1])!
    expect(shovelLeft(mid)).toBe(2)
    const back = reopen(seed, mid)!
    expect(back.round).toEqual({ ...mid, scans: [] })
    expect(shovelLeft(back.round)).toBe(2)
    expect(toSaved(seed, mid, extra())).toMatchObject({ shovel: at + 1, scans: [] })
  })

  it('закрыли — открыли после «Миноискателя»: те же обведённые мины', () => {
    const { seed, board, par, digs, at } = withBonus('detector')
    const r = scan({ board, digs: digs.slice(0, at + 1) }, board.mines[0] ?? digs[0])!
    const back = reopen(seed, r)!
    expect(back).toEqual({ seed, round: { ...r, shovel: null }, par, ...extra() })
    expect(detectedMines(back.round)).toEqual(detectedMines(r))
    expect(detectorsLeft(back.round)).toBe(0)
  })

  it('«Лопата» — только после найденной лопаты, не дальше раскопок; иначе партии нет', () => {
    const { seed, board, digs, at } = withBonus('shovel')
    const good = toSaved(seed, useShovel({ board, digs: digs.slice(0, at + 1) })!, extra())
    expect(parseTreasure(good)).not.toBeNull()
    expect(parseTreasure({ ...good, shovel: at })).toBeNull() // включена до находки
    expect(parseTreasure({ ...good, shovel: at + 2 })).toBeNull() // дальше раскопок
    expect(parseTreasure({ ...good, shovel: 0 })).toBeNull()
    expect(parseTreasure({ ...good, shovel: 'да' })).toBeNull()
    const before = toSaved(seed, { board, digs: digs.slice(0, at) }, extra())
    expect(parseTreasure({ ...before, shovel: at })).toBeNull() // лопата не найдена
  })

  it('«Миноискатель» — только найденный и по клетке на бонус; клетка — на карте; иначе партии нет', () => {
    const { seed, board, digs, at } = withBonus('detector')
    const round: Round = { board, digs: digs.slice(0, at + 1) }
    const good = toSaved(seed, scan(round, 0)!, extra())
    expect(parseTreasure(good)).not.toBeNull()
    expect(parseTreasure({ ...good, scans: [0, 1] })).toBeNull() // два раза на один бонус
    expect(parseTreasure({ ...good, scans: [board.land.length] })).toBeNull()
    expect(parseTreasure({ ...good, scans: 'везде' })).toBeNull()
    const before = toSaved(seed, { board, digs: digs.slice(0, at) }, extra())
    expect(parseTreasure({ ...before, scans: [0] })).toBeNull() // миноискатель не найден
  })

  it('жизни сходятся с подрывами и сердцами по порядку: подрыв → сердце — жизни полные', () => {
    const { seed, board, digs, at } = withBonus('heart')
    const mine = board.mines.find((m) => !digs.includes(m))!
    const round: Round = { board, digs: [digs[0], mine, ...digs.slice(1, at + 1)] }
    expect(lives(round)).toBe(TREASURE_LIVES)
    const saved = toSaved(seed, round, extra())
    expect(saved.lives).toBe(TREASURE_LIVES)
    expect(parseTreasure(saved)?.round.digs).toEqual(round.digs)
    expect(parseTreasure({ ...saved, lives: TREASURE_LIVES - 1 })).toBeNull()
    // Без сердца (до него) — жизнь ушла
    const cut: Round = { board, digs: round.digs.slice(0, -1) }
    expect(toSaved(seed, cut, extra()).lives).toBe(TREASURE_LIVES - 1)
  })
})

// Партии для снимков (scripts/shots.ts) — зёрна подобраны здесь; правила поменялись — подобрать заново
describe('партии сценария снимков', () => {
  it('подсказки (TR_HINTS_STATE): средняя, мины «мало» — золотое «до клада 4», «мин рядом: 1», пустые (одна у мины), сундук', () => {
    const seed = 2480398522
    // Раскопки решателя, сундук — не последним: под картой подпись о числах, а не «Клад найден!»
    const digs = [40, 24, 33, 36, 45, 46, 54]
    const { board } = makeBoard(seed, 40)
    expect([...solve(board, 40).digs.slice(0, 7)].sort()).toEqual([...digs].sort())
    const hints = hintsOf({ board, digs })
    const last = hints[hints.length - 1]
    expect(['gold', 'near', 'empty']).toContain(last.hint.kind)
    expect(board.bonuses.map((b) => b.cell)).not.toContain(last.cell)
    expect(board.mines).not.toContain(last.cell)
    const mines = new Set(board.mines)
    expect(hints.some((h) => h.hint.kind === 'gold' && h.hint.n === 4)).toBe(true)
    expect(hints.some((h) => h.hint.kind === 'near' && h.hint.near === 1)).toBe(true)
    expect(hints.some((h) => h.hint.kind === 'chest')).toBe(true)
    const empty = hints.filter((h) => h.hint.kind === 'empty')
    expect(empty.length).toBeGreaterThanOrEqual(3)
    expect(empty.some((h) => minesNear(board, h.cell, mines) > 0)).toBe(true)
  })

  it('бонусы (TR_BONUS_STATE): большая, мины «мало» — «Компас», «Лопата», «Миноискатель» найдены; мина 15 обезвреживается, миноискатель на 27 обводит 14 и 28', () => {
    const setup: Setup = { ...DEFAULT_SETUP, cols: 12, rows: 16, treasures: 6, mines: 'few' }
    const seed = 3327283414
    const extra: Extra = { setup, share: mineShareOf('few', 12, 16), marks: {}, hints: 0, ms: 0 }
    const saved = toSaved(seed, { board: makeBoard(seed, 81, specOf(setup)).board, digs: [81, 151, 19, 16] }, extra)
    expect(saved).toMatchObject({ rules: 4, seed, first: 81, digs: [81, 151, 19, 16], lives: 3, shovel: null, scans: [], share: 0.08 })
    const r = parseTreasure(saved)!
    expect(r).not.toBeNull()
    expect(foundBonuses(r.round).map((b) => b.kind)).toEqual(['compass', 'detector', 'shovel'])
    expect(r.round.board.mines).toEqual(expect.arrayContaining([14, 15, 28]))
    expect(compassAt(r.round, 151)).not.toBeNull()
    const defusedRound = dig(useShovel(r.round)!, 15)!
    expect(defused(defusedRound)).toEqual([15])
    expect(lives(defusedRound)).toBe(TREASURE_LIVES)
    expect(shovelLeft(defusedRound)).toBe(2)
    const scanned = scan(defusedRound, 27)!
    expect(detectedMines(scanned)).toEqual([14, 15, 28])
    expect(parseTreasure(toSaved(seed, scanned, extra))?.round).toEqual(scanned)
  })
})

describe('«Уровень дня» (Р-30)', () => {
  const day = '20261221'
  const spec = specOf(DAILY_SETUP)
  const share = mineShareOf(DAILY_SETUP.mines, DAILY_SETUP.cols, DAILY_SETUP.rows)
  const firstLand = (seed: number) => makeIsland(seed, spec).land.findIndex(Boolean)

  it('карта дня — своими числами: на ходы, 9×9, 3 клада, мины «мало», без помощника', () => {
    expect(DAILY_SETUP).toEqual({ mode: 'moves', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
    expect(dailySeed(day)).toBe(3356850016) // daySeed('20261221', 'treasure') — закреплено в src/random.test.ts
  })

  it('одна и та же для одного дня: острова, причалы, клады, бонусы; другой день — другая', () => {
    const a = makeIsland(dailySeed(day), spec)
    const b = makeIsland(dailySeed(day), specOf({ ...DAILY_SETUP }))
    expect(b.land).toEqual(a.land)
    expect(b.piers).toEqual(a.piers)
    expect(b.treasures).toEqual(a.treasures)
    expect(b.bonuses).toEqual(a.bonuses)
    expect(a.treasures).toHaveLength(3)
    const next = makeIsland(dailySeed('20261222'), spec)
    expect(next.land.join() === a.land.join() && next.treasures.join() === a.treasures.join()).toBe(false)
  })

  it('запись партии с daily переживает разбор — в зачёт и повтор', () => {
    const seed = dailySeed(day)
    const first = firstLand(seed)
    const { board, par } = makeBoard(seed, first, spec)
    const round: Round = { board, digs: [first] }
    for (const counted of [true, false]) {
      const extra: Extra = { setup: DAILY_SETUP, share, marks: {}, hints: 0, ms: 0, daily: { day, counted } }
      const saved = JSON.parse(JSON.stringify(toSaved(seed, round, extra)))
      expect(saved.daily).toEqual({ day, counted })
      expect(parseTreasure(saved)).toEqual({ seed, round: { ...round, shovel: null, scans: [] }, par, ...extra })
    }
  })

  it('испорченное daily — партия обычная; запись без поля — обычная', () => {
    const seed = dailySeed(day)
    const first = firstLand(seed)
    const round: Round = { board: makeBoard(seed, first, spec).board, digs: [first] }
    const good = toSaved(seed, round, { setup: DAILY_SETUP, share, marks: {}, hints: 0, ms: 0, daily: { day, counted: true } })
    const bad = [
      'да',
      null,
      [],
      { day },
      { day, counted: 'да' },
      { day: '2026-12-21', counted: true },
      { day: '20261332', counted: true },
      { day: '20261222', counted: true }, // зерно не этого дня
    ]
    for (const daily of bad) {
      const r = parseTreasure({ ...good, daily })
      expect(r).not.toBeNull()
      expect(r).not.toHaveProperty('daily')
    }
    // выбор не карты дня (с «Помощником») — партия обычная
    expect(parseTreasure({ ...good, helper: true })).not.toHaveProperty('daily')
    const { daily: _daily, ...plain } = good
    const r = parseTreasure(plain)
    expect(r).not.toBeNull()
    expect(r).not.toHaveProperty('daily')
    expect(toSaved(seed, round, { setup: DAILY_SETUP, share, marks: {}, hints: 0, ms: 0 })).not.toHaveProperty('daily')
  })

  it('строка итога: победа — ходы и норма, иначе — найдено кладов', () => {
    const seed = dailySeed(day)
    const first = firstLand(seed)
    const { board, par } = makeBoard(seed, first, spec)
    const won: Round = { board, digs: solve(board, first).digs }
    expect(dailyResult(won, 0, par)).toBe(`${par} ${par % 10 === 1 && par % 100 !== 11 ? 'ход' : [2, 3, 4].includes(par % 10) && ![12, 13, 14].includes(par % 100) ? 'хода' : 'ходов'} (норма ${par})`)
    // подсказка — +TREASURE_HINT_MOVES ходов
    expect(dailyResult(won, 1, par)).toMatch(new RegExp(`^${par + TREASURE_HINT_MOVES} ход\\S* \\(норма ${par}\\)$`))
    const part: Round = { board, digs: [first] }
    expect(dailyResult(part, 0, par)).toBe(`клады ${board.treasures.includes(first) ? 1 : 0} из 3`)
  })
})
