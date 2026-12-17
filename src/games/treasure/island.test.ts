import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { TREASURE_LIVES } from './config'
import { DEFAULT_SPEC, makeBoard, makeIsland, mineCount, newSeed, parseTreasure, placeMines, toSaved } from './island'
import { dig, distance, type Round } from './rules'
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

describe('запись партии', () => {
  it('закрыли — открыли: та же карта, раскопки и норма', () => {
    const seed = SEEDS[5]
    const first = firstOf(seed)
    const { board, par } = makeBoard(seed, first)
    const { digs } = solve(board, first)
    const round: Round = { board, digs: digs.slice(0, 3) }
    const saved = toSaved(seed, round)
    expect(saved).toEqual({ seed, first, digs: digs.slice(0, 3), lives: TREASURE_LIVES })
    expect(parseTreasure(JSON.parse(JSON.stringify(saved)))).toEqual({ seed, round, par })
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
