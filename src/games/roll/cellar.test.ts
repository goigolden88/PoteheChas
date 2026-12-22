import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { makeBot, type BotLine } from './bot'
import { ROLL_LEVELS, ROLL_NOMINALS, ROLL_NOMINAL_FROM, ROLL_SPEED_GROWTH, ROLL_SPEED_MAX, ROLL_SPEED_START, ROLL_STEPS_PER_SECOND, type Nominal } from './config'
import { startRun, step, type RollState } from './rules'
import { findSpots, forkNumber, forkOf, levelOf, makePiece, makeTrack, trackFrom, type Cellar, type Piece } from './track'
import { spanFor } from './view'

// «Подвал» (Р-34) на трассе: где стоит, как устроен, кто в него попадает (перебор мест удара) и сколько в нём мелочи.
// Правила пролома и этажа — rules.test.ts, линия бота «вниз» — botDown.test.ts
const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 7, 0x51ed27) ^ 0xa5a5) >>> 0)
const PIECES = 80
const TOP = ROLL_LEVELS[ROLL_LEVELS.length - 1]
const MAX_STEPS = Math.ceil(((ROLL_SPEED_MAX - ROLL_SPEED_START) / ROLL_SPEED_GROWTH) * ROLL_STEPS_PER_SECOND)

const flat = (index: number, len = 40): Piece => ({
  index,
  kind: 'warmup',
  hard: false,
  len,
  ground: [{ x0: 0, x1: len, y0: 0, y1: 0, pit: false }],
  blocks: [],
  arches: [],
  coins: [],
  hazards: [],
  loop: null,
  shelf: null,
  cellar: null,
  fog: null,
  hopper: null,
  found: null,
  shelfFound: null,
})
const second = (piece: Piece) => trackFrom((i) => (i === 1 ? piece : flat(i)))

const cellars: { p: Piece; cellar: Cellar }[] = SEEDS.flatMap((seed) => {
  const t = makeTrack(seed)
  return Array.from({ length: PIECES }, (_, i) => t.piece(i)).flatMap((p) => (p.cellar ? [{ p, cellar: p.cellar }] : []))
})

describe('«Подвал» на трассе (Р-34)', () => {
  it('развилки — на прежних местах: 6 и 9 — полки, 12 — всегда подвал, дальше поровну; у каждого четвёртого подвала — люк', () => {
    const places = [6, 9, 12, 15, ...Array.from({ length: 31 }, (_, k) => 18 + 2 * k)]
    expect(places.map(forkNumber)).toEqual(places.map((_, k) => k))
    expect([0, 5, 7, 8, 17, 19, 21].map(forkNumber)).toEqual([null, null, null, null, null, null, null])
    let later = 0
    let down = 0
    for (const seed of SEEDS) {
      const t = makeTrack(seed)
      const forks = Array.from({ length: PIECES }, (_, i) => t.piece(i)).filter((p) => p.shelf || p.cellar)
      expect(forks.map((p) => p.index)).toEqual(places)
      expect(forks.slice(0, 3).map((p) => p.kind)).toEqual(['shelf', 'shelf', 'cellar'])
      expect(forks.slice(3).map((p) => p.kind)).toEqual(forks.slice(3).map((p) => forkOf(seed, p.index)!.kind))
      later += forks.length - 3
      down += forks.slice(3).filter((p) => p.cellar).length
      // Первый подвал — с трещиной, люк — у второго, шестого…
      const hatches = forks.flatMap((p) => (p.cellar ? [p.cellar.entry.hatch] : []))
      expect(hatches).toEqual(hatches.map((_, k) => k % 4 === 1))
    }
    expect(down / later).toBeGreaterThan(0.45)
    expect(down / later).toBeLessThan(0.55)
  })

  it('кусок — 53–73 диаметра; трещина 8–12, люк 2–2,5; пол — на 2,5 ниже; размеры — целыми в десятых', () => {
    for (const { p, cellar } of cellars) {
      const { entry } = cellar
      expect(p.len).toBeGreaterThanOrEqual(53)
      expect(p.len).toBeLessThanOrEqual(73 + 1e-9)
      const w = entry.x1 - entry.x0
      const [min, max] = entry.hatch ? [2, 2.5] : [8, 12]
      expect(w).toBeGreaterThanOrEqual(min - 1e-9)
      expect(w).toBeLessThanOrEqual(max + 1e-9)
      expect(cellar.y).toBe(-2.5)
      expect(cellar.x1 - cellar.ramp).toBeCloseTo(8, 9)
      expect(p.len - cellar.x1).toBeGreaterThanOrEqual(16 - 1e-9)
      // На месте люка — провал, другого нет; у трещины стол цел
      expect(p.ground.filter((g) => g.pit).map((g) => [g.x0, g.x1])).toEqual(entry.hatch ? [[entry.x0, entry.x1]] : [])
      expect(p.ground.every((g) => g.y0 === 0 && g.y1 === 0)).toBe(true)
      for (const x of [entry.x0, entry.x1, cellar.x0, cellar.ramp, cellar.x1, p.len]) expect(x * 10).toBeCloseTo(Math.round(x * 10), 9)
      expect(p.fog).toBeNull()
      expect(p.coins.length + p.blocks.length + p.arches.length + cellar.blocks.length + 1).toBeLessThan(200) // номеров хватает
      expect(new Set([entry.id, ...[...p.coins, ...p.blocks, ...p.arches, ...cellar.blocks].map((x) => x.id)]).size).toBe(
        1 + p.coins.length + p.blocks.length + p.arches.length + cellar.blocks.length,
      )
    }
  })

  it('внизу: 6 диаметров пусто и обычное расстояние до первой преграды, обычные — между ними, без арок и большого кубика', () => {
    for (const { p, cellar } of cellars) {
      const gap = levelOf(p.index).gap / 10
      if (!p.hopper) expect(cellar.blocks.length).toBeGreaterThan(0) // у кости (Р-35) — пустой участок
      let prev = cellar.entry.x1 + 6
      for (const b of cellar.blocks) {
        expect(b.kind).not.toBe('bigDie')
        expect(b.y).toBe(cellar.y)
        expect(b.x0 - prev).toBeGreaterThanOrEqual(gap - 1e-9)
        expect(b.x1).toBeLessThanOrEqual(cellar.ramp + 1e-9)
        prev = b.x1
      }
    }
  })

  it('стол над подвалом: после входа есть преграда, все — до пандуса, на обычных расстояниях; находимый — на столе', () => {
    for (const { p, cellar } of cellars) {
      const gap = levelOf(p.index).gap / 10
      const all = [...p.blocks, ...p.arches].sort((a, b) => a.x0 - b.x0)
      expect(all.length).toBeGreaterThan(0)
      let prev = cellar.entry.x1
      for (const b of all) {
        expect(b.x0 - prev).toBeGreaterThanOrEqual(gap - 1e-9)
        expect(b.x1).toBeLessThanOrEqual(cellar.ramp + 1e-9)
        prev = b.x1
      }
      for (const { y } of findSpots(p)) expect(y).toBeGreaterThan(0)
    }
  })

  it('в кадре не больше двух этажей: от края полки до входа — не меньше ширины кадра на пределе скорости', () => {
    const span = spanFor(ROLL_SPEED_MAX, 390)
    for (const seed of SEEDS) {
      const t = makeTrack(seed)
      let shelfEnd = -Infinity
      let cellarEnd = -Infinity
      for (let i = 0; i < PIECES; i++) {
        const { shelf, cellar } = t.piece(i)
        if (shelf) {
          expect(t.start(i) + shelf.x0 - cellarEnd).toBeGreaterThanOrEqual(span)
          shelfEnd = t.start(i) + shelf.x1
        }
        if (cellar) {
          expect(t.start(i) + cellar.entry.x0 - shelfEnd).toBeGreaterThanOrEqual(span)
          cellarEnd = t.start(i) + cellar.x1
        }
      }
    }
  })

  it('мелочь внизу — вдвое богаче стола: проход ≈ 17,5 против ≈ 9', () => {
    const pieces = cellars.filter(({ cellar }) => !cellar.entry.hatch).slice(0, 100)
    const ride = (piece: Piece, n: Nominal, line: BotLine): number => {
      const track = second(piece)
      const bot = makeBot(track, Infinity, line)
      let s: RollState = { ...startRun(1), steps: 3000, x: 30, unbanked: ROLL_NOMINAL_FROM[n] }
      while (s.status === 'play' && s.x < track.start(2)) s = step(s, bot(s), track)
      expect(s.status).toBe('play')
      return s.coins
    }
    const average = (line: BotLine) => pieces.reduce((sum, { p }) => sum + ride(p, 100, line) + ride(p, 500, line), 0) / 2 / pieces.length
    const [table, down] = [average('table'), average('down')]
    console.log(`мелочи за проход: стол ${table.toFixed(1)}, подвал ${down.toFixed(1)}`)
    expect(down / table).toBeGreaterThan(1.7)
    expect(down / table).toBeLessThan(2.3)
  }, 60_000)
})

// Перебор мест удара: кусок с подвалом — вторым; мелкие фишки убраны — номинал не меняется
describe('кто попадает в подвал', () => {
  const pieces = (hatch: boolean) => Array.from({ length: 30 }, (_, k) => ({ ...makePiece(1, seeded(700 + k), TOP, 'cellar', false, hatch), coins: [] }))
  const speeds = [0, MAX_STEPS]

  // До конца куска ведёт бот, который не меняет вовсе
  const finish = (s: RollState, piece: Piece): RollState => {
    const track = second(piece)
    const bot = makeBot(track, Infinity)
    while (s.status === 'play' && s.x < track.start(2)) s = step(s, bot(s), track)
    return s
  }

  it('трещина, удар через каждые полдиаметра: «100» и «500» — всегда, «5» и «25» — никогда; вошедший доживает без размена', () => {
    for (const piece of pieces(false)) {
      const track = second(piece)
      const { entry } = piece.cellar!
      for (const n of ROLL_NOMINALS) {
        for (const steps of speeds) {
          for (let x = entry.x0; x < entry.x1 - 0.25; x += 0.5) {
            const from: RollState = { ...startRun(1, true), steps, x: track.start(1) + x, unbanked: ROLL_NOMINAL_FROM[n] }
            const s = step(from, ['down', 'lie', 'up'], track)
            expect({ n, steps, x, floor: s.floor }).toEqual({ n, steps, x, floor: n >= 100 ? -1 : 0 })
            if (n < 100 && x > entry.x0) continue // отскочила на стол — дальше путь один и тот же, хватит одного места
            const end = finish(s, piece)
            expect({ n, steps, x, status: end.status, cashOuts: end.cashOuts }).toEqual({ n, steps, x, status: 'play', cashOuts: 0 })
          }
        }
      }
    }
  }, 120_000)

  it('люк: без прыжка в подвал падают все, жизнь цела; доживают до конца куска', () => {
    for (const piece of pieces(true)) {
      const track = second(piece)
      const { entry } = piece.cellar!
      for (const n of ROLL_NOMINALS) {
        for (const steps of speeds) {
          for (let x = entry.x0 - 1; x < entry.x1 - 0.25; x += 0.5) {
            let s: RollState = { ...startRun(1, true), steps, x: track.start(1) + x, unbanked: ROLL_NOMINAL_FROM[n] }
            if (x >= entry.x0) s = { ...s, onGround: false } // приземлялась бы прямо в люк
            while (s.status === 'play' && s.x < track.start(1) + entry.x1 + 5 && !(s.floor === -1 && s.onGround)) s = step(s, [], track)
            expect({ n, steps, x, floor: s.floor, status: s.status }).toEqual({ n, steps, x, floor: -1, status: 'play' })
            const end = finish(s, piece)
            expect({ n, steps, x, status: end.status, cashOuts: end.cashOuts }).toEqual({ n, steps, x, status: 'play', cashOuts: 0 })
          }
        }
      }
    }
  }, 120_000)

  it('разменяла внизу — доживает и «пятёркой»', () => {
    for (const piece of pieces(false)) {
      const track = second(piece)
      const { entry } = piece.cellar!
      for (const steps of speeds) {
        for (let x = entry.x0; x < entry.x1 - 0.25; x += 2) {
          const from: RollState = { ...startRun(1, true), steps, x: track.start(1) + x, unbanked: 150 }
          const end = finish(step(step(from, ['down', 'lie', 'up'], track), ['cash'], track), piece)
          expect({ steps, x, status: end.status, cashOuts: end.cashOuts }).toEqual({ steps, x, status: 'play', cashOuts: 1 })
        }
      }
    }
  }, 60_000)
})
