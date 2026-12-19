import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import {
  TREASURE_COLS_MAX,
  TREASURE_COLS_MIN,
  TREASURE_GOLD,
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
  choosePattern,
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
  placeMines,
  specOf,
  staleTreasure,
  toSaved,
  treasureShares,
  type Extra,
} from './island'
import { around, defaultTreasures, dig, distance, hintsOf, maxTreasures, mineShareOf, minesNear, type Marks, type Mines, type Round, type Setup } from './rules'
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
    expect({ cols: board.cols, rows: board.rows, land: board.land, treasures: board.treasures, piers: board.piers }).toEqual(island)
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
      ...DEFAULT_SETUP,
      share: 0.08,
      marks: {},
      hints: 0,
      ms: 0,
    })
    expect(parseTreasure(JSON.parse(JSON.stringify(saved)))).toEqual({ seed, round, par, ...extra() })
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

  it('версия правил 3 (архипелаг); запись версии 2 (одна подсказка, один остров) — партии нет, признак сброса есть', () => {
    expect(TREASURE_RULES).toBe(3)
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const v2 = { ...toSaved(seed, { board: makeBoard(seed, first).board, digs: [first] }, extra()), rules: 2 }
    expect(parseTreasure(v2)).toBeNull()
    expect(staleTreasure(v2)).toBe(true)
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
    expect(parseTreasure(saved)).toEqual({ seed, round, par, ...state, ms: 83_457 })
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
})
