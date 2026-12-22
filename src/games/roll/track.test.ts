import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import {
  PIECE_KINDS,
  ROLL_FIND_EVERY,
  ROLL_FIND_FROM,
  ROLL_LEVELS,
  ROLL_REACT,
  ROLL_SPEED_GROWTH,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
  ROLL_STEPS_PER_SECOND,
  ROLL_WARMUP_PIECES,
} from './config'
import { makeBot } from './bot'
import { baseSpeed, nominalOf, startRun, step, type RollState } from './rules'
import { buildPiece, findSpots, levelOf, makePiece, makeTrack, trackFrom, warmupPiece, type Piece } from './track'

const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 7, 0x51ed27) ^ 0xa5a5) >>> 0)
const PIECES = 80

// Ровный стол без всего — для пробных трасс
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
  found: null,
})

describe('трасса «Катись, фишка» по зерну', () => {
  it('одно зерно — одна трасса; кусок строится по номеру без предыдущих', () => {
    const a = makeTrack(123)
    const b = makeTrack(123)
    const late = b.piece(40) // ни одного куска до него ещё не строили
    for (let i = 0; i <= 40; i++) expect(a.piece(i)).toEqual(buildPiece(123, i))
    expect(late).toEqual(a.piece(40))
    expect(b.start(40)).toBe(a.start(40))
    const other = makeTrack(124)
    let same = 0
    for (let i = 1; i <= 40; i++) if (JSON.stringify(other.piece(i)) === JSON.stringify(a.piece(i))) same++
    expect(same).toBeLessThan(10)
  })

  it('куски стыкуются: земля сплошная от 0 до длины, начало и конец — на уровне стола', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const t = makeTrack(seed)
      for (let i = 0; i < PIECES; i++) {
        const p = t.piece(i)
        expect(p.ground[0].x0).toBe(0)
        expect(p.ground[0].y0).toBe(0)
        expect(p.ground[p.ground.length - 1].x1).toBeCloseTo(p.len, 9)
        expect(p.ground[p.ground.length - 1].y1).toBe(0)
        p.ground.forEach((g, k) => k > 0 && expect(g.x0).toBeCloseTo(p.ground[k - 1].x1, 9))
        expect(t.start(i + 1)).toBeCloseTo(t.start(i) + p.len, 9)
      }
    }
  })

  it('первые секунды — разгон без преград', () => {
    for (let i = 0; i < ROLL_WARMUP_PIECES; i++) {
      const p = makeTrack(5).piece(i)
      expect(p).toEqual(warmupPiece(i))
      expect(p.hazards).toEqual([])
      expect(p.ground.every((g) => !g.pit && g.y0 === 0 && g.y1 === 0)).toBe(true)
    }
    // 24 диаметра — 3 с на скорости старта (Р-31)
    expect(makeTrack(5).start(ROLL_WARMUP_PIECES) / ROLL_SPEED_START).toBeCloseTo(3, 9)
  })

  it('сложность растёт с номером куска: ступени, петля, арка и «трудные» — не с первых кусков', () => {
    const early = new Set<string>()
    const late = new Set<string>()
    for (const seed of SEEDS) {
      const t = makeTrack(seed)
      for (let i = ROLL_WARMUP_PIECES; i < PIECES; i++) {
        const p = t.piece(i)
        const tags = [p.kind, ...(p.hard ? ['hard'] : []), ...(p.arches.length ? ['arch'] : []), ...(p.blocks.length > 1 ? ['two'] : [])]
        tags.forEach((tag) => (i < ROLL_LEVELS[1].from ? early : late).add(tag))
      }
    }
    for (const tag of ['stairs', 'loop', 'hard', 'arch', 'two']) expect(early.has(tag)).toBe(false)
    for (const tag of [...PIECE_KINDS, 'hard', 'arch', 'two']) expect(late.has(tag)).toBe(true)
    expect(levelOf(0)).toBe(ROLL_LEVELS[0])
    expect(levelOf(1000)).toBe(ROLL_LEVELS[ROLL_LEVELS.length - 1])
  })

  it('не по силам тяжёлой — не ближе расстояния реакции от предыдущей преграды; за петлёй пусто', () => {
    const react = ROLL_REACT / 10
    let hard = 0
    for (const seed of SEEDS) {
      const t = makeTrack(seed)
      let prevEnd = -Infinity
      let loopEnd = -Infinity
      for (let i = 0; i < PIECES; i++) {
        const p = t.piece(i)
        const at = t.start(i)
        for (const h of p.hazards) {
          if (h.limit < 500) {
            hard++
            expect(at + h.x0 - prevEnd).toBeGreaterThanOrEqual(react - 1e-9)
          }
          expect(at + h.x0 - loopEnd).toBeGreaterThanOrEqual(react - 1e-9)
          prevEnd = Math.max(prevEnd, at + h.x1)
        }
        if (p.loop) loopEnd = at + p.loop.x1
      }
    }
    expect(hard).toBeGreaterThan(0)
  })

  describe('находимые бонусы (Р-29)', () => {
    it('бонусы выключены — трасса та же, что до бонусов; включены — та же, кроме находимых', () => {
      for (const seed of SEEDS.slice(0, 10)) {
        const off = makeTrack(seed)
        const on = makeTrack(seed, true)
        for (let i = 0; i < PIECES; i++) {
          expect(off.piece(i).found).toBeNull()
          expect(buildPiece(seed, i, false)).toEqual(off.piece(i))
          expect({ ...on.piece(i), found: null }).toEqual(off.piece(i))
          expect(on.start(i)).toBe(off.start(i))
        }
      }
    })

    it('редко: не раньше разгона, не больше одного в группе кусков; оба вида попадаются', () => {
      const kinds = new Set<string>()
      let total = 0
      for (const seed of SEEDS) {
        const t = makeTrack(seed, true)
        for (let g = 0; g * ROLL_FIND_EVERY < PIECES; g++) {
          let inGroup = 0
          for (let i = g * ROLL_FIND_EVERY; i < (g + 1) * ROLL_FIND_EVERY; i++) {
            const f = t.piece(i).found
            if (!f) continue
            expect(i).toBeGreaterThanOrEqual(Math.max(ROLL_FIND_FROM, ROLL_WARMUP_PIECES))
            inGroup++
            kinds.add(f.kind)
          }
          expect(inGroup).toBeLessThanOrEqual(1)
          total += inGroup
        }
      }
      expect([...kinds].sort()).toEqual(['double', 'magnet'])
      const groups = SEEDS.length * Math.ceil(PIECES / ROLL_FIND_EVERY)
      expect(total).toBeGreaterThan(groups / 4)
      expect(total).toBeLessThan(groups)
    })

    it('лежат там, где их берёт «5»: между соседними мелкими фишками дорожки или дуги, иначе — на пустом столе на высоте мелкой фишки', () => {
      for (const seed of SEEDS.slice(0, 20)) {
        const t = makeTrack(seed, true)
        for (let i = 0; i < PIECES; i++) {
          const p = t.piece(i)
          if (!p.found) continue
          expect(findSpots(p)).toContainEqual({ x: p.found.x, y: p.found.y })
          expect(p.found.x).toBeGreaterThan(0)
          expect(p.found.x).toBeLessThan(p.len)
          expect(p.found.id % 256).toBe(255)
          if (p.loop) expect(p.found.x < p.loop.x0 || p.found.x > p.loop.x1).toBe(true)
        }
      }
    })
  })

  describe('проходимость: каждый вид куска проходит фишка «5» на наименьшей и на наибольшей скорости', () => {
    const top = ROLL_LEVELS[ROLL_LEVELS.length - 1]
    const maxSteps = Math.ceil(((ROLL_SPEED_MAX - ROLL_SPEED_START) / ROLL_SPEED_GROWTH) * ROLL_STEPS_PER_SECOND)
    const cases = PIECE_KINDS.flatMap((kind) => [false, true].map((hard) => ({ kind, hard })))
    for (const { kind, hard } of cases) {
      it(`${kind}${hard ? ' (трудный)' : ''}`, () => {
        for (let k = 0; k < 15; k++) {
          // Мелкие фишки убраны — фишка остаётся «5»
          const piece = { ...makePiece(1, seeded(1000 + k), top, kind, hard), coins: [] }
          for (const steps of [0, maxSteps]) {
            const track = trackFrom((i) => (i === 1 ? piece : flat(i)))
            const bot = makeBot(track)
            let s: RollState = { ...startRun(k), steps, x: 20 }
            expect(baseSpeed(s.steps)).toBe(steps ? ROLL_SPEED_MAX : ROLL_SPEED_START)
            const end = track.start(2) + 5
            while (s.status === 'play' && s.x < end) s = step(s, bot(s), track)
            expect({ kind, hard, k, steps, status: s.status, nominal: nominalOf(s.unbanked) }).toEqual({ kind, hard, k, steps, status: 'play', nominal: 5 })
          }
        }
      })
    }
  })
})
