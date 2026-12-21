import { describe, expect, it } from 'vitest'
import { ROLL_BLOCKS, ROLL_MAX_STEPS, ROLL_RULES, ROLL_SPEED_MAX, ROLL_SPEED_START, ROLL_VARIANT, type BlockKind, type Nominal } from './config'
import { runBot } from './bot'
import {
  ROLL_FLAT_STEPS,
  ROLL_HOLD_STEPS,
  abandon,
  baseSpeed,
  cashOut,
  jumpHeight,
  nominalOf,
  parseRoll,
  replay,
  rollResult,
  speedOf,
  staleRoll,
  startRun,
  step,
  toSaved,
  type RollEvent,
  type RollState,
} from './rules'
import { makeTrack, trackFrom, type Block, type Piece, type Track } from './track'

// Пробная трасса: кусок 0 — свой, дальше ровные столы
function piece(over: Partial<Piece> = {}, len = 60): Piece {
  return { index: 0, kind: 'table', hard: false, len, ground: [{ x0: 0, x1: len, y0: 0, y1: 0, pit: false }], blocks: [], arches: [], coins: [], hazards: [], loop: null, found: null, ...over }
}
const trackOf = (first: Piece): Track => trackFrom((i) => (i === 0 ? first : { ...piece({}, 40), index: i }))
const flatTrack = trackOf(piece())

const UNBANKED: Record<Nominal, number> = { 5: 0, 25: 20, 100: 60, 500: 150 }
const run = (s: RollState, track: Track, until: (s: RollState) => boolean, events: (s: RollState) => RollEvent[] = () => []): RollState => {
  for (let k = 0; k < 100_000 && s.status === 'play' && !until(s); k++) s = step(s, events(s), track)
  return s
}

// Наивысшая точка прыжка с ровного стола: нажатия по шагам от прыжка
function apex(n: Nominal, events: Record<number, RollEvent[]>): number {
  let s: RollState = { ...startRun(1), unbanked: UNBANKED[n] }
  let top = 0
  for (let k = 0; k < 200; k++) {
    s = step(s, events[k] ?? [], flatTrack)
    top = Math.max(top, s.y)
    if (k > 0 && s.onGround) break
  }
  return top
}

describe('номинал и размен', () => {
  it('номинал от несданного: пороги 19/20, 59/60, 149/150', () => {
    expect([0, 19, 20, 59, 60, 149, 150, 1000].map(nominalOf)).toEqual([5, 5, 25, 25, 100, 100, 500, 500])
  })

  it('размен: 37 при «25» → 55 в банк, 151 при «500» → 453; ноль — без изменений', () => {
    const a = cashOut({ ...startRun(1), unbanked: 37, bank: 10 })
    expect([a.bank, a.unbanked, a.cashOuts, nominalOf(a.unbanked)]).toEqual([65, 0, 1, 5])
    expect(cashOut({ ...startRun(1), unbanked: 151 }).bank).toBe(453)
    expect(cashOut({ ...startRun(1), unbanked: 19 }).bank).toBe(19)
    expect(cashOut({ ...startRun(1), unbanked: 60 }).bank).toBe(120)
    const zero = { ...startRun(1), bank: 7 }
    expect(cashOut(zero)).toBe(zero)
  })

  it('«разменять» — событием шага', () => {
    const s = step({ ...startRun(1), unbanked: 37 }, ['cash'], flatTrack)
    expect([s.bank, s.unbanked]).toEqual([55, 0])
  })
})

describe('прыжок', () => {
  it('высота по номиналу — 100 / 85 / 70 / 55 % полной (наивысшая точка ± 1 %)', () => {
    for (const n of [5, 25, 100, 500] as Nominal[]) {
      const h = apex(n, { 0: ['down'], [ROLL_HOLD_STEPS]: ['up'] })
      expect(Math.abs(h - jumpHeight(n)) / jumpHeight(n)).toBeLessThanOrEqual(0.01)
    }
    expect([25, 100, 500].map((n) => jumpHeight(n as Nominal) / jumpHeight(5))).toEqual([0.85, 0.7, 0.55].map((x) => expect.closeTo(x, 9)))
  })

  it('держать — выше: короткое касание ниже удержания, отпустил посередине — между ними', () => {
    const full = apex(5, { 0: ['down'] })
    const tap = apex(5, { 0: ['down', 'up'] })
    const mid = apex(5, { 0: ['down'], 4: ['up'] })
    expect(tap).toBeLessThan(full * 0.6)
    expect(mid).toBeGreaterThan(tap)
    expect(mid).toBeLessThan(full)
  })

  it('в воздухе «прижал» не прыгает второй раз', () => {
    const once = apex(5, { 0: ['down'] })
    expect(apex(5, { 0: ['down'], 10: ['down'] })).toBe(once)
  })
})

describe('преграды', () => {
  const blockAt = (kind: BlockKind): Block => {
    const { w, h, floors } = ROLL_BLOCKS[kind]
    return { id: 7, kind, x0: 10, x1: 10 + w / 10, y: 0, h: h / 10, floors }
  }
  const rollInto = (kind: BlockKind, n: Nominal): RollState =>
    run({ ...startRun(1), unbanked: UNBANKED[n] }, trackOf(piece({ blocks: [blockAt(kind)] })), (s) => s.x > 15)

  it('«100» сносит 1 этаж и врезается во 2; «500» сносит оба', () => {
    const one = rollInto('stack1', 100)
    expect([one.status, one.smashed]).toEqual(['play', [7]])
    expect(rollInto('stack2', 100)).toMatchObject({ status: 'over', cause: 'crash' })
    expect(rollInto('stack1', 500)).toMatchObject({ status: 'play', smashed: [7] })
    expect(rollInto('stack2', 500)).toMatchObject({ status: 'play', smashed: [7] })
    expect(rollInto('stack1', 25)).toMatchObject({ status: 'over', cause: 'crash' })
    expect(rollInto('stack1', 5)).toMatchObject({ status: 'over', cause: 'crash' })
  })

  it('кубик, большой кубик и стакан не сносит никто', () => {
    for (const kind of ['die', 'bigDie', 'cup'] as BlockKind[]) {
      for (const n of [5, 25, 100, 500] as Nominal[]) expect(rollInto(kind, n)).toMatchObject({ status: 'over', cause: 'crash', smashed: [] })
    }
  })

  it('кубик перепрыгивается; снесённая преграда второй раз не встречается', () => {
    const track = trackOf(piece({ blocks: [blockAt('die')] }))
    const s = run(startRun(1), track, (s) => s.x > 20, (s) => (s.x > 8.5 && s.x < 8.65 ? ['down'] : []))
    expect(s.status).toBe('play')
    const smashed = run({ ...startRun(1), unbanked: 60 }, trackOf(piece({ blocks: [blockAt('stack1')] })), (s) => s.x > 40)
    expect([smashed.status, smashed.smashed]).toEqual(['play', [7]])
  })

  it('плашмя под аркой проходит, стоя — конец', () => {
    const track = trackOf(piece({ arches: [{ id: 3, x0: 10, x1: 12, y: 0 }] }))
    expect(run(startRun(1), track, (s) => s.x > 15)).toMatchObject({ status: 'over', cause: 'crash' })
    const lie = (s: RollState): RollEvent[] => (s.x > 9.5 && s.flat === 0 && s.x < 10 ? ['lie'] : [])
    const flat = run(startRun(1), track, (s) => s.x > 15, lie)
    expect(flat.status).toBe('play')
    // Плашмя — на время
    const lying = step(startRun(1), ['lie'], flatTrack)
    expect(lying.flat).toBe(ROLL_FLAT_STEPS - 1)
    expect(run(lying, flatTrack, (s) => s.steps > ROLL_FLAT_STEPS).flat).toBe(0)
  })

  it('«лечь» в воздухе — быстрее вниз и плашмя при касании', () => {
    let s = step(startRun(1), ['down'], flatTrack)
    for (let k = 0; k < 10; k++) s = step(s, [], flatTrack)
    const up = s
    s = step(s, ['lie'], flatTrack)
    expect(s.vy).toBeLessThan(up.vy)
    s = run(s, flatTrack, (x) => x.onGround)
    expect(s.flat).toBe(ROLL_FLAT_STEPS - 1)
  })

  it('провал — конец: несданное сгорело, walletDelta = банк', () => {
    const track = trackOf(piece({ ground: [{ x0: 0, x1: 10, y0: 0, y1: 0, pit: false }, { x0: 10, x1: 13, y0: 0, y1: 0, pit: true }, { x0: 13, x1: 60, y0: 0, y1: 0, pit: false }] }))
    const s = run({ ...startRun(1), unbanked: 30, bank: 40 }, track, (s) => s.x > 15)
    expect(s).toMatchObject({ status: 'over', cause: 'fall', unbanked: 0, burned: 30, bank: 40 })
    expect(rollResult(s)).toEqual({ walletDelta: 40, score: 40, variant: ROLL_VARIANT })
    // Перепрыгнул — жив
    const jumped = run(startRun(1), track, (s) => s.x > 15, (s) => (s.x > 9.6 && s.x < 9.75 ? ['down'] : []))
    expect(jumped.status).toBe('play')
  })

  it('«Закончить забег» — тот же итог, что авария', () => {
    const s = abandon({ ...startRun(1), unbanked: 12, bank: 99 })
    expect(s).toMatchObject({ status: 'over', cause: 'quit', unbanked: 0, burned: 12 })
    expect(rollResult(s)).toEqual({ walletDelta: 99, score: 99, variant: 'без бонусов' })
    expect(step(s, ['down'], flatTrack)).toBe(s)
  })
})

describe('горки, петля, скорость, мелкие фишки', () => {
  // С высоты 3 вниз уклоном 1:4, потом ровно
  const downhill = trackOf(
    piece({
      ground: [
        { x0: 0, x1: 6, y0: 3, y1: 3, pit: false },
        { x0: 6, x1: 18, y0: 3, y1: 0, pit: false },
        { x0: 18, x1: 60, y0: 0, y1: 0, pit: false },
      ],
    }),
  )
  const uphill = trackOf(
    piece({
      ground: [
        { x0: 0, x1: 6, y0: 0, y1: 0, pit: false },
        { x0: 6, x1: 18, y0: 0, y1: 3, pit: false },
        { x0: 18, x1: 60, y0: 3, y1: 3, pit: false },
      ],
    }),
  )

  it('тяжёлая под горку набирает больше, чем «5», в горку теряет больше', () => {
    const down = (n: Nominal) => speedOf(run({ ...startRun(1), y: 3, unbanked: UNBANKED[n] }, downhill, (s) => s.x > 18))
    const v5 = down(5)
    const v500 = down(500)
    expect(v5).toBeGreaterThan(baseSpeed(0) + 0.1)
    expect(v500).toBeGreaterThan(v5)
    const up = (n: Nominal) => speedOf(run({ ...startRun(1), steps: 3000, unbanked: UNBANKED[n] }, uphill, (s) => s.x > 18))
    expect(up(5)).toBeLessThan(baseSpeed(3000))
    expect(up(500)).toBeLessThan(up(5))
  })

  it('петля пройдена сама: ввод в ней не действует, мелкие фишки по ней собраны', () => {
    const coins = [12, 14, 16].map((x, k) => ({ id: k + 1, x, y: 0.5 }))
    const track = trackOf(piece({ loop: { x0: 10, x1: 22 }, coins }))
    const press = (s: RollState): RollEvent[] => (s.x > 11 && s.x < 21 ? ['down', 'lie'] : [])
    const s = run(startRun(1), track, (s) => s.x > 25, press)
    expect(s).toMatchObject({ status: 'play', unbanked: 3, coins: 3, onGround: true, flat: 0 })
    // В петле ни прыжка, ни «лечь»
    const inside = run(startRun(1), track, (s) => s.x > 15)
    const after = step(inside, ['down', 'lie'], track)
    expect([after.onGround, after.y, after.flat]).toEqual([true, 0, 0])
  })

  it('скорость растёт со временем и не выше предела', () => {
    let s = startRun(1)
    let prev = speedOf(s)
    expect(prev).toBe(ROLL_SPEED_START)
    for (let k = 0; k < 200 * 60; k++) {
      s = step(s, [], flatTrack)
      const v = speedOf(s)
      expect(v).toBeGreaterThanOrEqual(prev)
      expect(v).toBeLessThanOrEqual(ROLL_SPEED_MAX)
      prev = v
    }
    expect(prev).toBe(ROLL_SPEED_MAX)
    // и под горку — не выше предела
    const fast = run({ ...startRun(1), steps: 20000, y: 3, unbanked: 150 }, downhill, (s) => s.x > 18)
    expect(speedOf(fast)).toBeLessThanOrEqual(ROLL_SPEED_MAX)
  })

  it('мелкая фишка — +1 несданного, второй раз не собирается', () => {
    const track = trackOf(piece({ coins: [{ id: 1, x: 5, y: 0.5 }, { id: 2, x: 8, y: 2.5 }] }))
    const s = run(startRun(1), track, (s) => s.x > 20)
    expect([s.unbanked, s.coins, s.taken]).toEqual([1, 1, [1]])
  })
})

describe('запись забега', () => {
  const seed = 0xc0ffee
  const live = runBot(seed, makeTrack(seed), 30)

  it('переигранная запись = живое состояние в тот же шаг', () => {
    expect(live.state.status).toBe('play')
    const saved = JSON.parse(JSON.stringify(toSaved(live.state, live.log)))
    expect(saved).toEqual({ rules: ROLL_RULES, seed, steps: live.state.steps, events: live.log })
    const parsed = parseRoll(saved)
    expect(parsed?.state).toEqual(live.state)
    expect(parsed?.log).toEqual(live.log)
    expect(replay(seed, live.state.steps, live.log)).toEqual(live.state)
    expect(staleRoll(saved)).toBe(false)
  })

  it('испорченная запись — забега нет', () => {
    const good = toSaved(live.state, live.log)
    const bad: unknown[] = [
      null,
      [],
      'x',
      { ...good, rules: ROLL_RULES + 1 },
      { ...good, seed: -1 },
      { ...good, seed: 2 ** 32 },
      { ...good, seed: 1.5 },
      { ...good, steps: -1 },
      { ...good, steps: ROLL_MAX_STEPS + 1 },
      { ...good, events: 'x' },
      { ...good, events: [[5, 'down'], [3, 'up']] }, // не по порядку
      { ...good, events: [[good.steps, 'down']] }, // за последним шагом
      { ...good, events: [[1, 'jump']] }, // незнакомое
      { ...good, events: [[1]] },
      { rules: ROLL_RULES, seed, steps: 3000, events: [] }, // без нажатий разбился раньше
    ]
    for (const v of bad) expect(parseRoll(v)).toBeNull()
  })

  it('прежние правила — признак «сброшен»', () => {
    const good = toSaved(live.state, live.log)
    expect(staleRoll({ ...good, rules: ROLL_RULES - 1 })).toBe(true)
    expect(staleRoll({ seed: 1, steps: 1, events: [] })).toBe(true)
    expect(parseRoll({ ...good, rules: ROLL_RULES - 1 })).toBeNull()
    expect(staleRoll({ ...good, rules: ROLL_RULES + 1 })).toBe(false)
    expect(staleRoll(null)).toBe(false)
  })

  it('пустой забег — годная запись', () => {
    expect(parseRoll({ rules: ROLL_RULES, seed: 1, steps: 0, events: [] })?.state).toEqual(startRun(1))
  })
})
