import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import {
  PIECE_KINDS,
  ROLL_FIND_EVERY,
  ROLL_FIND_FROM,
  ROLL_FOG_FIRST,
  ROLL_LEVELS,
  ROLL_NOMINALS,
  ROLL_NOMINAL_FROM,
  ROLL_REACT,
  ROLL_SHELF_COINS,
  ROLL_SPEED_GROWTH,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
  ROLL_STEPS_PER_SECOND,
  ROLL_WARMUP_PIECES,
  type Nominal,
} from './config'
import { makeBot } from './bot'
import { baseSpeed, nominalOf, startRun, step, type RollState } from './rules'
import { buildPiece, findSpots, fogOf, levelOf, makePiece, makeTrack, trackFrom, warmupPiece, type Piece } from './track'
import { spanFor } from './view'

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
  shelf: null,
  cellar: null,
  fog: null,
  hopper: null,
  found: null,
  shelfFound: null,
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

  describe('туман «Инфляция» (Р-32)', () => {
    // Туманы трассы: номер куска и место от начала трассы
    const fogs = (seed: number, bonuses = false) => {
      const t = makeTrack(seed, bonuses)
      return Array.from({ length: PIECES }, (_, i) => t.piece(i)).flatMap((p) => (p.fog ? [{ p, x0: t.start(p.index) + p.fog.x0, x1: t.start(p.index) + p.fog.x1 }] : []))
    }

    it('кусок 9 — всегда полка с туманом под ней, раньше тумана нет; дальше — под каждой второй полкой (Р-34) и на столах с нечётным номером, около половины', () => {
      let odd = 0
      let withFog = 0
      for (const seed of SEEDS) {
        const t = makeTrack(seed)
        let shelves = 0
        expect(t.piece(ROLL_FOG_FIRST)).toMatchObject({ kind: 'shelf', fog: { x0: expect.any(Number), x1: expect.any(Number) } })
        for (let i = 0; i < PIECES; i++) {
          const p = t.piece(i)
          if (p.fog) expect(i).toBeGreaterThanOrEqual(9)
          if (p.shelf) expect(p.fog !== null).toBe(shelves++ % 2 === 1)
          else if (p.fog) {
            expect(i % 2).toBe(1)
            expect(p.kind).toBe('table')
          }
          if (i > ROLL_FOG_FIRST && i % 2 === 1 && p.kind === 'table') {
            odd++
            if (p.fog) withFog++
          }
        }
      }
      expect(withFog / odd).toBeGreaterThan(0.43)
      expect(withFog / odd).toBeLessThan(0.57)
    })

    it('под полкой — не раньше 10 диаметров от её начала и кончается до края', () => {
      let shelves = 0
      for (const seed of SEEDS) {
        for (const { p } of fogs(seed)) {
          if (!p.shelf) continue
          shelves++
          expect(p.fog!.x0).toBeGreaterThanOrEqual(p.shelf.x0 + 10 - 1e-9)
          expect(p.fog!.x1).toBeLessThan(p.shelf.x1)
        }
      }
      expect(shelves).toBeGreaterThan(0)
    })

    it('внутри куска, не ближе диаметра к краям, длиной 12–20 диаметров, в десятых долях — целыми', () => {
      for (const seed of SEEDS) {
        for (const { p } of fogs(seed)) {
          const { x0, x1 } = p.fog!
          expect(x0).toBeGreaterThanOrEqual(1)
          expect(x1).toBeLessThanOrEqual(p.len - 1 + 1e-9)
          expect(x1 - x0).toBeGreaterThanOrEqual(12 - 1e-9)
          expect(x1 - x0).toBeLessThanOrEqual(20 + 1e-9)
          for (const x of [x0, x1]) expect(x * 10).toBeCloseTo(Math.round(x * 10), 9)
        }
      }
    })

    it('стол короче — туман короче; совсем короткий — без тумана', () => {
      // Зерно, на котором жребий стола — «туман есть»
      const at = ROLL_FOG_FIRST + 2
      const seed = Array.from({ length: 50 }, (_, k) => k).find((k) => fogOf({ ...flat(at), kind: 'table' }, seeded(k), false))!
      expect(fogOf({ ...flat(at, 10), kind: 'table' }, seeded(seed), false)).toEqual({ x0: 1.5, x1: 8.5 })
      expect(fogOf({ ...flat(at, 3), kind: 'table' }, seeded(seed), false)).toBeNull()
      expect(fogOf(flat(at), seeded(seed), false)).toBeNull() // не стол
    })

    it('между туманами не меньше ширины кадра на пределе скорости (17,5 диаметра)', () => {
      const span = spanFor(ROLL_SPEED_MAX, 390)
      expect(span).toBeCloseTo(17.5, 9)
      for (const seed of SEEDS) {
        const all = fogs(seed)
        for (let k = 1; k < all.length; k++) expect(all[k].x0 - all[k - 1].x1).toBeGreaterThanOrEqual(span - 1e-6)
      }
    })

    it('с бонусами и без — те же туманы', () => {
      for (const seed of SEEDS.slice(0, 10)) expect(fogs(seed, true).map(({ p, x0 }) => [p.fog, x0])).toEqual(fogs(seed).map(({ p, x0 }) => [p.fog, x0]))
    })
  })

  describe('находимые бонусы (Р-29)', () => {
    it('бонусы выключены — трасса та же, что до бонусов; включены — та же, кроме находимых', () => {
      for (const seed of SEEDS.slice(0, 10)) {
        const off = makeTrack(seed)
        const on = makeTrack(seed, true)
        for (let i = 0; i < PIECES; i++) {
          expect([off.piece(i).found, off.piece(i).shelfFound]).toEqual([null, null])
          expect(buildPiece(seed, i, false)).toEqual(off.piece(i))
          expect({ ...on.piece(i), found: null, shelfFound: null }).toEqual(off.piece(i))
          expect(on.start(i)).toBe(off.start(i))
        }
      }
    })

    it('на столе — редко: не раньше разгона, не больше одного в группе кусков; только «Магнит» и «Двойной прыжок» (Р-36)', () => {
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
          if (p.shelf) expect(p.found.y).toBeLessThan(p.shelf.y) // у куска с полкой обычный — на столе
        }
      }
    })

    it('на полке (Р-33, Р-36) — на трёх полках из четырёх, четыре вида поровну, на высоте катящейся по ней фишки', () => {
      const kinds = { magnet: 0, double: 0, safe: 0, decoy: 0 }
      let shelves = 0
      let withFind = 0
      for (const seed of SEEDS) {
        const t = makeTrack(seed, true)
        for (let i = 0; i < PIECES; i++) {
          const { shelf, shelfFound: f } = t.piece(i)
          if (!shelf) {
            expect(f).toBeNull()
            continue
          }
          shelves++
          if (!f) continue
          withFind++
          kinds[f.kind]++
          expect(f.y).toBeCloseTo(shelf.y + 0.5, 9)
          expect(f.x).toBeGreaterThan(shelf.x0 + ROLL_SHELF_COINS)
          expect(f.x).toBeLessThan(shelf.x1)
          expect(f.id % 256).toBe(254)
        }
      }
      expect(withFind / shelves).toBeGreaterThan(0.7)
      expect(withFind / shelves).toBeLessThan(0.8)
      for (const [kind, n] of Object.entries(kinds)) {
        expect({ kind, often: n / withFind > 0.2 }).toEqual({ kind, often: true })
        expect({ kind, rare: n / withFind < 0.3 }).toEqual({ kind, rare: true })
      }
    })
  })

  describe('«Полка» (Р-33)', () => {
    const shelves = SEEDS.flatMap((seed) => {
      const t = makeTrack(seed)
      return Array.from({ length: PIECES }, (_, i) => t.piece(i)).flatMap((p) => (p.shelf ? [{ p, shelf: p.shelf }] : []))
    })

    it('куски 6 и 9 — всегда полки (остальные места — cellar.test.ts); горка — у каждой третьей по порядку', () => {
      for (const seed of SEEDS) {
        const t = makeTrack(seed)
        const own = Array.from({ length: PIECES }, (_, i) => t.piece(i)).filter((p) => p.shelf)
        expect(own.slice(0, 2).map((p) => p.index)).toEqual([6, 9])
        expect(own.map((p) => p.ground.some((g) => g.y1 > 0))).toEqual(own.map((_, k) => k % 3 === 2))
      }
    })

    it('ровная, 30–42 диаметра на высоте 2,5; кусок — 58–71; размеры — целыми в десятых', () => {
      for (const { p, shelf } of shelves) {
        expect(shelf.y).toBe(2.5)
        expect(shelf.x1 - shelf.x0).toBeGreaterThanOrEqual(30 - 1e-9)
        expect(shelf.x1 - shelf.x0).toBeLessThanOrEqual(42 + 1e-9)
        expect(p.len).toBeGreaterThanOrEqual(58 - 1e-9)
        expect(p.len).toBeLessThanOrEqual(71 + 1e-9)
        for (const x of [shelf.x0, shelf.x1, p.len]) expect(x * 10).toBeCloseTo(Math.round(x * 10), 9)
      }
    })

    it('стол под ней: преграды с обычными расстояниями, без арок и большого кубика; у края и за ним — пусто', () => {
      for (const { p, shelf } of shelves) {
        expect(p.arches).toEqual([])
        expect(p.loop).toBeNull()
        expect(p.hard).toBe(false)
        expect(p.ground.every((g) => !g.pit)).toBe(true)
        expect(p.blocks.length).toBeGreaterThan(0)
        let prev = -Infinity
        for (const b of p.blocks) {
          expect(b.kind).not.toBe('bigDie')
          expect(b.y + b.h).toBeLessThan(shelf.y)
          expect(b.x0 - prev).toBeGreaterThanOrEqual(levelOf(p.index).gap / 10 - 1e-9)
          expect(b.x0).toBeGreaterThanOrEqual(shelf.x0)
          expect(b.x1).toBeLessThanOrEqual(shelf.x1 - 4 + 1e-9)
          prev = b.x1
        }
        expect(p.len - shelf.x1).toBeGreaterThanOrEqual(18 - 1e-9)
      }
    })

    it('горка под началом — диаметр в высоту, ровная вершина в 5 — от начала полки', () => {
      for (const { p, shelf } of shelves) {
        const raised = p.ground.filter((g) => g.y0 > 0 || g.y1 > 0)
        if (!raised.length) continue
        expect(raised.map((g) => [g.y0, g.y1])).toEqual([[0, 1], [1, 1], [1, 0]])
        expect(raised[1].x0).toBeCloseTo(shelf.x0, 9)
        expect(raised[1].x1 - raised[1].x0).toBeCloseTo(5, 9)
      }
    })

    it('мелочь: на полке — 3 в начале; дорожка вверх — в последних 8 диаметрах перед ней; верхом — меньше, чем столом', () => {
      for (const { p, shelf } of shelves) {
        const up = p.coins.filter((c) => c.y > shelf.y && c.x >= shelf.x0)
        expect(up.map((c) => c.y)).toEqual([3, 3, 3])
        expect(up[2].x).toBeLessThanOrEqual(shelf.x0 + 5)
        const trail = p.coins.filter((c) => c.x < shelf.x0)
        expect(trail.length).toBeGreaterThanOrEqual(3)
        expect(trail[0].x).toBeGreaterThanOrEqual(shelf.x0 - 8 - 1e-9)
        trail.forEach((c, k) => k > 0 && expect(c.y).toBeGreaterThanOrEqual(trail[k - 1].y))
        expect(trail[trail.length - 1].y).toBeGreaterThan(1.5)
      }
    })

    it('проход верхом приносит примерно на 40 % меньше мелочи, чем столом', () => {
      // Бот на середине забега: верхом — «5» и «25», столом — любой номинал
      const ride = (piece: Piece, n: Nominal, up: boolean): number => {
        const track = trackFrom((i) => (i === 1 ? piece : flat(i)))
        const bot = makeBot(track, 1000, up ? 'up' : 'table')
        let s: RollState = { ...startRun(1), steps: 3000, x: 30, unbanked: ROLL_NOMINAL_FROM[n] }
        while (s.status === 'play' && s.x < track.start(2)) s = step(s, bot(s), track)
        expect(s.status).toBe('play')
        return s.coins
      }
      const pieces = shelves.slice(0, 80).map(({ p }) => p)
      const average = (ns: readonly Nominal[], up: boolean) => ns.reduce((sum, n) => sum + pieces.reduce((k, p) => k + ride(p, n, up), 0), 0) / ns.length / pieces.length
      const share = average([5, 25], true) / average(ROLL_NOMINALS, false)
      expect(share).toBeGreaterThan(0.5)
      expect(share).toBeLessThan(0.7)
    }, 60_000)
  })

  // Перебор мест прыжка (Р-33): кусок с полкой — вторым, прыжок с полным удержанием — с каждой половины диаметра стола
  describe('кто попадает на полку', () => {
    const top = ROLL_LEVELS[ROLL_LEVELS.length - 1]
    const maxSteps = Math.ceil(((ROLL_SPEED_MAX - ROLL_SPEED_START) / ROLL_SPEED_GROWTH) * ROLL_STEPS_PER_SECOND)
    const terrain = (p: Piece, x: number) => {
      const g = p.ground.find((k) => x >= k.x0 && x < k.x1)!
      return g.y0 + ((g.y1 - g.y0) * (x - g.x0)) / (g.x1 - g.x0)
    }
    for (const withHill of [false, true]) {
      // Мелкие фишки убраны — номинал не меняется
      const pieces = Array.from({ length: 30 }, (_, k) => ({ ...makePiece(1, seeded(500 + k), top, 'shelf', false, withHill), coins: [] }))
      for (const feather of [false, true]) {
        it(`${withHill ? 'с горкой' : 'без горки'}${feather ? ', «Перо»' : ''}: 30 кусков, четыре номинала, скорость старта и предела`, () => {
          for (const piece of pieces) {
            const shelf = piece.shelf!
            const track = trackFrom((i) => (i === 1 ? piece : flat(i)))
            const at = track.start(1)
            const end = track.start(2)
            for (const n of ROLL_NOMINALS) {
              for (const steps of [0, maxSteps]) {
                const state = (x: number): RollState => ({ ...startRun(1, true), steps, x: at + x, y: terrain(piece, x), unbanked: ROLL_NOMINAL_FROM[n], feather: feather ? 100_000 : 0 })
                let entered = 0
                for (let x = 0; x < shelf.x1; x += 0.5) {
                  if (piece.blocks.some((b) => x >= b.x0 - 0.5 && x < b.x1)) continue // с места у самой преграды не прыгнуть
                  let s = step(state(x), ['down'], track)
                  while (s.status === 'play' && !s.onGround) s = step(s, [], track)
                  if (s.floor === 1) {
                    entered++
                    // Вошёл — доезжает без нажатий
                    while (s.status === 'play' && s.x < end) s = step(s, [], track)
                    expect({ n, steps, x, status: s.status }).toEqual({ n, steps, x, status: 'play' })
                  } else if (x <= shelf.x0) {
                    // Прыгнул перед полкой и остался внизу — дальше ведёт бот, до конца куска
                    const bot = makeBot(track, 10_000) // меняет, только если преграда не по силам
                    while (s.status === 'play' && s.x < end) s = step(s, bot(s), track)
                    expect({ n, steps, x, status: s.status }).toEqual({ n, steps, x, status: 'play' })
                  }
                }
                const can = feather || withHill || n <= 25
                expect({ n, steps, entered: entered > 0 }).toEqual({ n, steps, entered: can })
              }
            }
          }
        }, 120_000)
      }
    }
  })

  describe('проходимость: каждый вид куска проходит фишка «5» на наименьшей и на наибольшей скорости', () => {
    const top = ROLL_LEVELS[ROLL_LEVELS.length - 1]
    const maxSteps = Math.ceil(((ROLL_SPEED_MAX - ROLL_SPEED_START) / ROLL_SPEED_GROWTH) * ROLL_STEPS_PER_SECOND)
    // У полки второй вариант — не «трудный», а с горкой под началом, у подвала — с люком
    const cases = PIECE_KINDS.flatMap((kind) => [false, true].map((hard) => ({ kind, hard })))
    for (const { kind, hard } of cases) {
      it(`${kind}${hard ? (kind === 'shelf' ? ' (с горкой)' : kind === 'cellar' ? ' (с люком)' : ' (трудный)') : ''}`, () => {
        for (let k = 0; k < 15; k++) {
          // Мелкие фишки убраны — фишка остаётся «5»
          const piece = { ...makePiece(1, seeded(1000 + k), top, kind, hard, hard), coins: [] }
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
