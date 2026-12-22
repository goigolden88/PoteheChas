import { describe, expect, it } from 'vitest'
import { makeBot, type BotLine } from './bot'
import {
  ROLL_BOT_CASH,
  ROLL_BOT_CASH_UP,
  ROLL_HOPPER_ARC,
  ROLL_HOPPER_GONE,
  ROLL_HOPPER_HEIGHT,
  ROLL_HOPPER_SPEED,
  ROLL_SHOVEL_GAP,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
} from './config'
import {
  ROLL_LOST_NOTE_STEPS,
  ROLL_SHOVEL_HOLD_STEPS,
  ROLL_SHOVEL_SHADOW_STEPS,
  ROLL_WRECK_STEPS,
  abandon,
  dailySeed,
  hopperAt,
  parseRoll,
  rollResult,
  shovelTakeOf,
  speedOf,
  startRun,
  step,
  toSaved,
  type RollEvent,
  type RollLog,
  type RollState,
} from './rules'
import { makeTrack, trackFrom, type Block, type Cellar, type Hopper, type Piece, type Track } from './track'
import { hopperWarning, shovelPose, shovelShadow } from './view'

// «Лопатка крупье» и «Кость-попрыгун» (Р-35): правила на пробных трассах, места на настоящих, вид на холсте. Туман —
// rules.test.ts, прогоны бота со столбцами монстров — bot.test.ts, botUp.test.ts, botDown.test.ts

const piece = (over: Partial<Piece> = {}, len = 140): Piece => ({
  index: 0,
  kind: 'table',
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
  ...over,
})
const trackOf = (first: Piece): Track => trackFrom((i) => (i === 0 ? first : { ...piece({}, 40), index: i }))
const from = (x: number, unbanked: number, over: Partial<RollState> = {}): RollState => ({ ...startRun(1, true), x, unbanked, ...over })
const run = (s: RollState, track: Track, until: (s: RollState) => boolean, events: (s: RollState) => RollEvent[] = () => []): RollState => {
  for (let k = 0; k < 20_000 && s.status === 'play' && !until(s); k++) s = step(s, events(s), track)
  return s
}
const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 7, 0x51ed27) ^ 0xa5a5) >>> 0)

describe('«Лопатка крупье»', () => {
  // Ровный стол; трещина 60…70, пандус 90…98, на столе над подвалом — стопка карт 82…83,4
  const stack: Block = { id: 7, kind: 'stack1', x0: 82, x1: 83.4, y: 0, h: 0.8, floors: 1 }
  const cellar: Cellar = { x0: 59, x1: 98, y: -2.5, ramp: 90, entry: { id: 9, x0: 60, x1: 70, hatch: false }, blocks: [] }
  const base = piece({ cellar, blocks: [stack] })
  const track = trackOf(base)
  const hatch = trackOf({
    ...base,
    cellar: { ...cellar, entry: { id: 9, x0: 60, x1: 62.5, hatch: true } },
    ground: [
      { x0: 0, x1: 60, y0: 0, y1: 0, pit: false },
      { x0: 60, x1: 62.5, y0: 0, y1: 0, pit: true },
      { x0: 62.5, x1: 140, y0: 0, y1: 0, pit: false },
    ],
  })
  const held = { heavy: 10_000 }
  const came = (s: RollState) => s.shovel > 0
  const past = (s: RollState) => s.x > 110
  // Лопатка едет следом: тень уже прошла
  const chased = (unbanked = 100, on = track, over: Partial<RollState> = {}) => run(from(30, unbanked, { ...held, ...over }), on, (s) => s.shovel > ROLL_SHOVEL_SHADOW_STEPS)
  const strike = (s: RollState): RollEvent[] => (s.onGround && s.floor === 0 && s.x > 62 && s.x < 68 ? ['down', 'lie', 'up'] : [])

  it('«100» держится 9,9 с — не приходит, 10 с — приходит, когда до трещины 2,5 с пути', () => {
    const start = from(30, 100)
    const first = run({ ...start, ...held }, track, came)
    expect(first.shovel).toBe(1)
    expect((60 - first.x) / speedOf(first)).toBeCloseTo(2.5, 1)
    const steps = first.steps - start.steps
    const at = (heavy: number) => run({ ...start, heavy: heavy - steps }, track, past)
    expect(ROLL_SHOVEL_HOLD_STEPS).toBe(600)
    expect(at(594).eaten).toBe(0)
    expect(at(599).eaten).toBe(0)
    expect(at(600).eaten).toBeGreaterThan(0)
  })

  it('счёт — подряд: стало меньше «100» — заново; к «25» и «5», перед ровным столом и второй раз на тот же подвал не приходит', () => {
    expect(step(from(5, 60, { heavy: 300 }), [], track).heavy).toBe(301)
    expect(step(from(5, 59, { heavy: 300 }), [], track).heavy).toBe(0)
    expect(step(from(5, 60, { heavy: 300 }), ['cash'], track).heavy).toBe(0)
    for (const unbanked of [0, 20, 59]) expect(run(from(30, unbanked, held), track, (s) => came(s) || past(s)).shovel).toBe(0)
    expect(run(from(30, 150, held), trackOf(piece()), (s) => came(s) || past(s)).shovel).toBe(0)
    // Отстала — снова набрал «100» перед той же трещиной: не вернётся
    const left = step(chased(), ['cash'], track)
    expect(run({ ...left, unbanked: 100, heavy: 10_000 }, track, (s) => came(s) || past(s)).shovel).toBe(0)
  })

  it('2 с — тень, потом разрыв ровно сокращается до начала пандуса — там догнала', () => {
    let s = run(from(30, 100, held), track, came)
    for (let k = 1; k < ROLL_SHOVEL_SHADOW_STEPS; k++) {
      expect(shovelShadow(s)).toBeCloseTo(k / ROLL_SHOVEL_SHADOW_STEPS, 9)
      expect(shovelPose(track, s)).toBeNull()
      expect(s.x - s.shovelX).toBeCloseTo(ROLL_SHOVEL_GAP, 9)
      s = step(s, [], track)
    }
    expect(s.x).toBeLessThan(60) // лопатка видна ещё до трещины
    let gap = s.x - s.shovelX
    s = step(s, [], track)
    while (s.shovel > 0) {
      expect(shovelShadow(s)).toBeNull()
      expect(s.x - s.shovelX).toBeLessThan(gap)
      gap = s.x - s.shovelX
      expect(s.eaten).toBe(0)
      s = step(s, [], track)
    }
    expect(gap).toBeCloseTo(0.5, 1)
    expect(s.x).toBeGreaterThanOrEqual(90)
    expect(s.x).toBeLessThan(90.3)
    expect(s).toMatchObject({ status: 'play', heavy: 0, wreck: null })
  })

  it('догнала — ⌊половина⌋ несданного: 60 → 30, 61 → 31, 150 → 75; число у «Несданного» — ещё секунду', () => {
    const table = [60, 61, 150].map((n) => {
      const s = run(chased(n), track, (k) => k.shovel === 0)
      return [n, s.lost, s.unbanked, s.eaten]
    })
    expect(table).toEqual([
      [60, 30, 30, 30],
      [61, 30, 31, 30],
      [150, 75, 75, 75],
    ])
    expect(shovelTakeOf(61)).toBe(30)
    let s = run(chased(60), track, (k) => k.shovel === 0)
    let shown = 0
    for (; s.lost > 0; shown++) s = step(s, [], track)
    expect(shown).toBe(ROLL_LOST_NOTE_STEPS)
    // Потеря — ни в банк, ни в «Сгорело»
    const end = abandon(run(chased(60), track, past))
    expect([end.bank, end.burned, end.eaten, rollResult(end).score]).toEqual([0, 30, 30, 0])
  })

  it('прыжок в миг касания не спасает; под ней преграда — не помеха', () => {
    const s = run(chased(100), track, (k) => k.shovel === 0, (k) => (k.onGround && k.x > 88 ? ['down'] : []))
    expect(s).toMatchObject({ eaten: 50, unbanked: 50, status: 'play', onGround: false })
  })

  it('размен за шаг до касания — отстала без награды', () => {
    const near = run(chased(100), track, (s) => s.x + speedOf(s) / 60 >= 90)
    expect(near.shovel).toBeGreaterThan(0)
    const s = step(near, ['cash'], track)
    expect(s).toMatchObject({ shovel: 0, unbanked: 0, bank: 200, eaten: 0, wreck: null })
  })

  it('покупка: осталось меньше «100» — отстала; «100» и больше — едет дальше', () => {
    expect(step(chased(70), ['shield'], track)).toMatchObject({ shovel: 0, unbanked: 50, eaten: 0, wreck: null })
    expect(step(chased(100), ['feather'], track).shovel).toBeGreaterThan(0)
  })

  it('щит в миг, когда догнала, — разбилась, +10, несданное цело', () => {
    const s = run(chased(100, track, { shield: 10_000 }), track, (k) => k.shovel === 0)
    expect(s).toMatchObject({ unbanked: 110, eaten: 0, lost: 0, wreck: { kind: 'shovel', left: ROLL_WRECK_STEPS } })
    // Щит кончился раньше — догнала как обычно
    expect(run(chased(100, track, { shield: 200 }), track, (k) => k.shovel === 0).eaten).toBe(50)
  })

  it('проломил пол — след потерян: едет прямо, разбивается о преграду стола, +10; преграды больше нет', () => {
    let s = run(chased(100), track, (k) => k.floor === -1, strike)
    expect(s).toMatchObject({ floor: -1, shovelHit: 7, shovelTo: 82 })
    const x = s.shovelX
    s = step(s, [], track)
    expect(s.shovelX - x).toBeGreaterThan(speedOf(s) / 60) // быстрее фишки
    s = run(s, track, (k) => k.shovel === 0)
    expect(s).toMatchObject({ status: 'play', unbanked: 110, eaten: 0, floor: -1, wreck: { kind: 'shovel', x: 82, y: 0, left: ROLL_WRECK_STEPS } })
    expect(s.smashed).toEqual([9, 7])
    // Разбилась впереди фишки или над ней — в кадре
    expect(s.x).toBeGreaterThan(82 - 12)
    expect(s.x).toBeLessThan(82 + 2)
    // Обломки — секунду
    let left = 0
    for (; s.wreck; left++) s = step(s, [], track)
    expect(left).toBe(ROLL_WRECK_STEPS)
  })

  it('упал через люк — так же; разменял уже внизу — +10 всё равно', () => {
    const fell = run(chased(100, hatch), hatch, (k) => k.floor === -1)
    expect(fell).toMatchObject({ shovelHit: 7 })
    expect(run(fell, hatch, (k) => k.shovel === 0)).toMatchObject({ unbanked: 110, status: 'play' })
    expect(run(step(fell, ['cash'], hatch), hatch, (k) => k.shovel === 0)).toMatchObject({ unbanked: 10, bank: 200, eaten: 0 })
  })

  it('провалился, пока видна только тень, — тоже разбивается', () => {
    const shadow = run(from(30, 100, held), track, came)
    const s = run({ ...shadow, x: 63, shovelX: 60 }, track, (k) => k.shovel === 0, strike)
    expect(s).toMatchObject({ unbanked: 110, eaten: 0, status: 'play' })
  })

  it('по дороге к трещине туман или уже скачет кость — не приходит', () => {
    const foggy = trackOf(piece({ cellar, blocks: [stack], fog: { x0: 42, x1: 54 } }))
    expect(run(from(30, 150, held), foggy, (s) => came(s) || past(s)).shovel).toBe(0)
    const behind = trackOf(piece({ cellar, blocks: [stack], fog: { x0: 20, x1: 32 } }))
    expect(run(from(33, 150, held), behind, (s) => came(s) || past(s)).shovel).toBe(1)
    const hopping = trackOf(piece({ cellar, blocks: [stack], hopper: { id: 253, x: 50, y: 0, phase: 0, x0: 34, x1: 54 } }))
    const s = run(from(30, 150, held), hopping, (k) => k.x > 59)
    expect(s.shovel).toBe(0)
  })

  it('едет следом по столу: над преградой приподнимается, к той, о которую разобьётся, — прямо', () => {
    const over = { shovel: 200, shovelHit: 0, smashed: [] }
    expect(shovelPose(track, { ...over, shovelX: 75 })).toEqual({ x: 75, y: 0 })
    expect(shovelPose(track, { ...over, shovelX: 82.5 })).toEqual({ x: 82.5, y: 0.8 })
    const lifting = shovelPose(track, { ...over, shovelX: 81 })!.y
    expect(lifting).toBeGreaterThan(0)
    expect(lifting).toBeLessThan(0.8)
    expect(shovelPose(track, { ...over, shovelX: 82.5, smashed: [7] })!.y).toBe(0)
    expect(shovelPose(track, { ...over, shovelX: 81, shovelHit: 7 })!.y).toBe(0)
    expect(shovelPose(track, { ...over, shovel: 0, shovelX: 0 })).toBeNull()
  })
})

describe('«Кость-попрыгун»', () => {
  const PHASES = Array.from({ length: 10 }, (_, k) => k)
  const hopper = (phase: number, over: Partial<Hopper> = {}): Hopper => ({ id: 253, x: 40, y: 0, phase, x0: 24, x1: 44, ...over })
  const on = (phase: number) => trackOf(piece({ hopper: hopper(phase) }))
  const past = (s: RollState) => s.x > 50
  const roll = (phase: number, unbanked: number, over: Partial<RollState> = {}, events?: (s: RollState) => RollEvent[]) => run(from(10, unbanked, over), on(phase), past, events)
  const hits = (events?: (s: RollState) => RollEvent[], steps = 0) => PHASES.filter((p) => roll(p, 25, { steps }, events).eaten > 0)
  const HIT = hits()[0]
  const MISS = PHASES.find((p) => !hits().includes(p))!

  it('двигается, когда до неё 2 с пути: 4 диаметра в секунду навстречу, дугами шагом 4 и высотой 2', () => {
    let s = run(from(10, 0), on(0), (k) => k.hopper > 0)
    expect((40 - s.x) / speedOf(s)).toBeCloseTo(2, 1)
    const at = [hopperAt(on(0), s)!]
    for (let k = 0; k < 60; k++) {
      s = step(s, [], on(0))
      at.push(hopperAt(on(0), s)!)
    }
    expect(at[0].x - at[60].x).toBeCloseTo(ROLL_HOPPER_SPEED, 9)
    const heights = at.map((p) => p.y)
    expect(Math.max(...heights)).toBeCloseTo(ROLL_HOPPER_HEIGHT, 2)
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0)
    expect(at[0].y).toBeCloseTo(at[60].y, 9) // дуга — ровно ROLL_HOPPER_ARC диаметров
    expect(ROLL_HOPPER_ARC / ROLL_HOPPER_SPEED).toBe(1)
  })

  it('«25»: задела — минус 10, второй раз не берёт; с 22 — 12; забег идёт', () => {
    expect(roll(HIT, 25)).toMatchObject({ status: 'play', unbanked: 15, eaten: 10 })
    expect(roll(HIT, 22)).toMatchObject({ status: 'play', unbanked: 12, eaten: 10 })
    expect(roll(HIT, 20)).toMatchObject({ unbanked: 10, eaten: 10 })
    const hit = run(from(10, 59), on(HIT), (s) => s.eaten > 0)
    expect(hit).toMatchObject({ lost: 10, lostNote: ROLL_LOST_NOTE_STEPS, unbanked: 49 })
    expect(hit.hopper).toBeGreaterThan(0) // скачет дальше — за край кадра
    expect(run(hit, on(HIT), past)).toMatchObject({ eaten: 10, hopper: 0, hopperPiece: -1 })
  })

  it('«5» — насквозь; «100» и «500» сносят: +5; щит разбивает у любой, +5', () => {
    for (const unbanked of [0, 19]) expect(roll(HIT, unbanked)).toMatchObject({ unbanked, eaten: 0, status: 'play' })
    for (const unbanked of [60, 150]) {
      const broken = run(from(10, unbanked), on(HIT), (s) => s.wreck !== null)
      expect(broken).toMatchObject({ unbanked: unbanked + 5, eaten: 0, hopper: 0, smashed: [253], wreck: { kind: 'hopper', left: ROLL_WRECK_STEPS } })
      expect(run(broken, on(HIT), past)).toMatchObject({ unbanked: unbanked + 5, hopper: 0 })
    }
    for (const unbanked of [5, 25, 100]) expect(roll(HIT, unbanked, { shield: 10_000 })).toMatchObject({ unbanked: unbanked + 5, eaten: 0 })
  })

  it('не задела — ушла и больше не вернётся', () => {
    const s = roll(MISS, 25)
    expect(s).toMatchObject({ unbanked: 25, eaten: 0, hopper: 0, smashed: [253] })
    const gone = run(from(10, 25), on(MISS), (k) => k.smashed.length > 0)
    const track = on(MISS)
    const last = run(from(10, 25), track, (k) => k.hopper > 0 && k.x - hopperAt(track, k)!.x > ROLL_HOPPER_GONE - 0.3)
    expect(gone.steps).toBeGreaterThan(last.steps)
  })

  it('на ребре проходит под дугой чаще, чем нет; плашмя — почти всегда; прыжок в неё — задела', () => {
    const lie = (s: RollState): RollEvent[] => (s.x > 28 && s.flat === 0 ? ['lie'] : [])
    for (const steps of [0, 20_000]) {
      expect(hits(undefined, steps).length).toBeGreaterThan(0)
      expect(hits(undefined, steps).length).toBeLessThanOrEqual(4)
      expect(hits(lie, steps).length).toBeLessThanOrEqual(2)
      expect(hits(lie, steps).length).toBeLessThan(hits(undefined, steps).length)
    }
    // Прошла бы под дугой, но прыгнула
    const jumped = Array.from({ length: 60 }, (_, k) => 29 + k * 0.1).some((x) => {
      let done = false
      return (
        roll(MISS, 25, {}, (s) => {
          if (done || s.x < x) return []
          done = true
          return ['down']
        }).eaten > 0
      )
    })
    expect(jumped).toBe(true)
  })

  it('за фишкой едет лопатка — кости в этом куске нет', () => {
    const s = run(from(10, 150, { shovel: 1, shovelX: 7, shovelTo: 100, heavy: 700 }), on(HIT), (k) => k.x > 45)
    expect(s).toMatchObject({ hopper: 0, smashed: [253], unbanked: 150, wreck: null })
    expect(s.shovel).toBeGreaterThan(0)
  })

  it('в подвале — только той, кто внизу', () => {
    const cellar: Cellar = { x0: 9, x1: 68, y: -2.5, ramp: 60, entry: { id: 9, x0: 10, x1: 20, hatch: false }, blocks: [] }
    const low = trackOf(piece({ cellar, hopper: hopper(HIT, { y: -2.5 }) }))
    expect(run(from(21, 25, { y: -2.5, floor: -1 }), low, past).eaten).toBe(run(from(21, 25), on(HIT), past).eaten)
    for (const p of PHASES) expect(run(from(21, 25), trackOf(piece({ cellar, hopper: hopper(p, { y: -2.5 }) })), past).eaten).toBe(0)
  })

  it('знак у правого края — с мига, как двинулась, и пока не въехала в кадр', () => {
    const track = on(0)
    const before = run(from(10, 0), track, (s) => s.x > 23)
    expect(hopperWarning(track, before, before.x + 10)).toBeNull()
    const s = run(before, track, (k) => k.hopper > 0)
    expect(hopperWarning(track, s, s.x + 10)).toBe(0)
    expect(hopperWarning(track, s, s.x + 17)).toBeNull()
    const behind = run(s, track, (k) => k.x > 37)
    expect(hopperWarning(track, behind, behind.x + 10)).toBeNull()
  })
})

describe('кость на трассе', () => {
  const PIECES = 80
  const all = SEEDS.flatMap((seed) => {
    const t = makeTrack(seed)
    return Array.from({ length: PIECES }, (_, i) => t.piece(i))
  })

  it('половина столов с нечётным номером без тумана — с 11-го, половина подвалов — с 14-го; больше нигде', () => {
    const tables = all.filter((p) => p.kind === 'table' && p.index >= 11 && p.index % 2 === 1 && !p.fog)
    const cellars = all.filter((p) => p.cellar && p.index >= 14)
    for (const own of [tables, cellars]) {
      const share = own.filter((p) => p.hopper).length / own.length
      expect(share).toBeGreaterThan(0.42)
      expect(share).toBeLessThan(0.58)
    }
    const placed = new Set([...tables, ...cellars])
    for (const p of all) if (!placed.has(p)) expect(p.hopper).toBeNull()
  })

  it('пустой участок — 20 диаметров без преград её этажа, встреча — у его середины, весь путь — внутри; внизу — за входом и до пандуса', () => {
    for (const p of all) {
      const h = p.hopper
      if (!h) continue
      expect(h.x1 - h.x0).toBeGreaterThanOrEqual(20 - 1e-9)
      expect(h.x0).toBeGreaterThanOrEqual(0)
      expect(h.x1).toBeLessThanOrEqual((p.cellar ? p.cellar.ramp : p.len) + 1e-9)
      const obstacles = p.cellar ? p.cellar.blocks : [...p.blocks, ...p.arches, ...p.hazards]
      for (const b of obstacles) expect(b.x1 <= h.x0 || b.x0 >= h.x1).toBe(true)
      for (const v of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
        const meet = h.x - (ROLL_HOPPER_SPEED * 2 * v) / (v + ROLL_HOPPER_SPEED)
        const last = h.x - (ROLL_HOPPER_SPEED * (2 * v + ROLL_HOPPER_GONE)) / (v + ROLL_HOPPER_SPEED)
        expect(Math.abs(meet - (h.x0 + h.x1) / 2)).toBeLessThan(1)
        expect(last).toBeGreaterThan(h.x0)
        // Упавшая сверху успевает встать на пол
        if (p.cellar) expect(meet).toBeGreaterThan(p.cellar.entry.x1 + 6)
      }
      expect(h.y).toBe(p.cellar ? p.cellar.y : 0)
    }
  })

  it('с бонусами и без — те же кости', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const [on, off] = [makeTrack(seed, true), makeTrack(seed)]
      for (let i = 0; i < PIECES; i++) expect(on.piece(i).hopper).toEqual(off.piece(i).hopper)
    }
  })
})

describe('монстры в забеге', () => {
  const LINES: [BotLine, number][] = [
    ['table', ROLL_BOT_CASH],
    ['up', ROLL_BOT_CASH_UP],
    ['down', ROLL_BOT_CASH],
  ]

  it('одновременно — один: в тумане нет ни лопатки, ни кости, лопатка и кость не вместе; разбивается — о преграду', () => {
    let seen = 0
    const places: number[] = []
    for (const seed of SEEDS.slice(0, 12)) {
      const track = makeTrack(seed, true)
      for (const [line, cash] of LINES) {
        const bot = makeBot(track, cash, line)
        let s = startRun(seed, true)
        while (s.status === 'play' && s.steps < 120 * 60) {
          s = step(s, bot(s), track)
          const i = track.indexAt(s.x)
          const { fog } = track.piece(i)
          const lx = s.x - track.start(i)
          const active = [fog !== null && lx >= fog.x0 && lx < fog.x1, s.shovel > 0, s.hopper > 0].filter(Boolean).length
          if (active > 1) expect({ seed, line, x: s.x, active }).toEqual({ seed, line, x: s.x, active: 1 })
          if (s.wreck?.kind === 'shovel' && s.wreck.left === ROLL_WRECK_STEPS) places.push(s.wreck.x - s.x)
          if (s.shovelHit !== 0) {
            seen++
            expect(s.shovelHit).toBeGreaterThan(0)
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(0)
    // Разбивается в кадре: впереди фишки, но не дальше секунды пути
    expect(places.length).toBeGreaterThan(0)
    expect(Math.min(...places)).toBeGreaterThan(0)
    expect(Math.max(...places)).toBeLessThan(ROLL_SPEED_START)
  }, 60_000)

  it('уровень дня: одна запись — один итог; переигранная равна живой — с лопаткой и костью посреди пути', () => {
    const day = '20261222'
    const seed = dailySeed(day)
    const track = makeTrack(seed, true)
    const bot = makeBot(track, ROLL_BOT_CASH, 'table')
    let s = startRun(seed, true)
    const log: RollLog = []
    let shovels = 0
    let hoppers = 0
    while (s.status === 'play' && s.steps < 180 * 60) {
      const events = bot(s)
      for (const e of events) log.push([s.steps, e])
      s = step(s, events, track)
      if (s.shovel !== ROLL_SHOVEL_SHADOW_STEPS + 60 && s.hopper !== 40) continue
      if (s.shovel) shovels++
      else hoppers++
      const saved = JSON.parse(JSON.stringify(toSaved(s, log, { day, counted: true })))
      const again = parseRoll(saved)
      expect(again?.state).toEqual(s)
      expect(again?.daily).toEqual({ day, counted: true })
      expect(rollResult(abandon(again!.state), again!.daily)).toEqual(rollResult(abandon(s), { day, counted: true }))
    }
    expect(shovels).toBeGreaterThan(0)
    expect(hoppers).toBeGreaterThan(0)
  })
})
