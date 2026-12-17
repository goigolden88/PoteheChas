import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { TREASURE_LIVES, TREASURE_MINES, TREASURE_MINES_FEW_V1 } from './config'
import { DEFAULT_SETUP, DEFAULT_SPEC, makeBoard, makeIsland, mineCount, newSeed, parseTreasure, placeMines, specOf, toSaved, type Extra } from './island'
import { dig, distance, type Marks, type Round, type Setup } from './rules'
import { firstZone, knowledge, solve } from './solver'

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
      expect(board.mines.length).toBeLessThanOrEqual(mineCount(island, TREASURE_MINES.many))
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

  it('доли мин: «нет» 0, «мало» 5 %, «много» 10 % суши', () => {
    expect(TREASURE_MINES).toEqual({ none: 0, few: 0.05, many: 0.1 })
    const island = makeIsland(SEEDS[0], specOf(LARGE))
    const land = island.land.filter(Boolean).length
    expect(mineCount(island, TREASURE_MINES.many)).toBe(Math.round(land * 0.1))
    expect(mineCount(island, TREASURE_MINES.none)).toBe(0)
  })
})

describe('запись партии', () => {
  const extra = (setup: Setup = DEFAULT_SETUP): Extra => ({ setup, share: TREASURE_MINES[setup.mines], marks: {}, hints: 0, ms: 0 })

  it('закрыли — открыли: та же карта, раскопки и норма', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const { board, par } = makeBoard(seed, first)
    const { digs } = solve(board, first)
    const round: Round = { board, digs: digs.slice(0, 3) }
    const saved = toSaved(seed, round, extra())
    expect(saved).toEqual({ seed, first, digs: digs.slice(0, 3), lives: TREASURE_LIVES, ...DEFAULT_SETUP, share: 0.05, marks: {}, hints: 0, ms: 0 })
    expect(parseTreasure(JSON.parse(JSON.stringify(saved)))).toEqual({ seed, round, par, ...extra() })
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
    const state = { setup, share: 0.1, marks, hints: 2, ms: 83_456.7 }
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

  it('запись до Р-22 (без режима и пометок) — «на ходы», 9×9, 3 клада, мины прежней доли, без пометок', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const old = makeBoard(seed, first, { ...DEFAULT_SPEC, mineShare: TREASURE_MINES_FEW_V1 })
    const restored = parseTreasure({ seed, first, digs: [first], lives: TREASURE_LIVES })
    expect(restored).toEqual({
      seed,
      round: { board: old.board, digs: [first] },
      par: old.par,
      setup: DEFAULT_SETUP,
      share: TREASURE_MINES_FEW_V1,
      marks: {},
      hints: 0,
      ms: 0,
    })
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
    const good = { seed, first, digs: [first], lives: TREASURE_LIVES }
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
