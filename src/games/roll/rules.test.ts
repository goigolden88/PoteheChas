import { describe, expect, it } from 'vitest'
import { daySeed } from '../../random'
import {
  ROLL_BLOCKS,
  ROLL_FEATHER_SECONDS,
  ROLL_MAGNET_HEIGHT,
  ROLL_MAGNET_SECONDS,
  ROLL_MAX_STEPS,
  ROLL_PRICE,
  ROLL_RULES,
  ROLL_SHIELD_SECONDS,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
  ROLL_STEPS_PER_SECOND,
  ROLL_VARIANT_PLAIN,
  type BlockKind,
  type Nominal,
} from './config'
import { makeBot, runBot } from './bot'
import {
  ROLL_FEATHER_STEPS,
  ROLL_FLAT_STEPS,
  ROLL_HOLD_STEPS,
  ROLL_MAGNET_STEPS,
  ROLL_SHIELD_STEPS,
  abandon,
  baseSpeed,
  canBuy,
  cashOut,
  dailySeed,
  jumpHeight,
  jumpSpeed,
  nominalOf,
  parseRoll,
  replay,
  rollResult,
  rollShareLine,
  speedOf,
  staleRoll,
  startRun,
  step,
  toSaved,
  type RollEvent,
  type RollLog,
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
function apex(n: Nominal, events: Record<number, RollEvent[]>, from: RollState = startRun(1)): number {
  let s: RollState = { ...from, unbanked: UNBANKED[n] }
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
    expect(rollResult(s)).toEqual({ walletDelta: 40, score: 40, variant: ROLL_VARIANT_PLAIN })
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
    expect(saved).toEqual({ rules: ROLL_RULES, seed, steps: live.state.steps, events: live.log, bonuses: false })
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
      { rules: ROLL_RULES, seed, steps: 3000, events: [], bonuses: false }, // без нажатий разбился раньше
      { ...good, bonuses: undefined }, // версия 2 без поля бонусов
      { ...good, bonuses: 'да' },
      { ...good, rules: 1, events: [[1, 'shield']] }, // покупка в записи до бонусов
    ]
    for (const v of bad) expect(parseRoll(v)).toBeNull()
  })

  it('без версии или версии 0 — признак «сброшен»; версия 1 — не сброшена', () => {
    const good = toSaved(live.state, live.log)
    expect(staleRoll({ ...good, rules: 0 })).toBe(true)
    expect(staleRoll({ seed: 1, steps: 1, events: [] })).toBe(true)
    expect(parseRoll({ ...good, rules: 0 })).toBeNull()
    expect(staleRoll({ ...good, rules: 1 })).toBe(false)
    expect(staleRoll({ ...good, rules: ROLL_RULES + 1 })).toBe(false)
    expect(staleRoll(null)).toBe(false)
  })

  it('пустой забег — годная запись', () => {
    expect(parseRoll({ rules: ROLL_RULES, seed: 1, steps: 0, events: [], bonuses: true })?.state).toEqual(startRun(1, true))
  })

  // Запись версии 1 из снимков (scripts/shots.ts, ROLL_SAVED): зерно 777, журнал бота за 8110 шагов — до бонусов
  // переигрывалась в несданное 22 и банк 168
  const V1 = {
    rules: 1,
    seed: 777,
    steps: 8110,
    events: [
      [433, 'down'], [444, 'up'], [1978, 'down'], [1989, 'up'], [2098, 'lie'], [2226, 'down'], [2237, 'up'], [2321, 'down'], [2332, 'up'],
      [2962, 'down'], [2973, 'up'], [3054, 'down'], [3065, 'up'], [3238, 'down'], [3249, 'up'], [3341, 'down'], [3352, 'up'], [3416, 'down'],
      [3427, 'up'], [3673, 'lie'], [3753, 'down'], [3764, 'up'], [4015, 'down'], [4026, 'up'], [4085, 'down'], [4096, 'up'], [4212, 'down'],
      [4223, 'up'], [4291, 'down'], [4302, 'up'], [4388, 'down'], [4399, 'up'], [4461, 'down'], [4472, 'up'], [4532, 'down'], [4543, 'up'],
      [5199, 'down'], [5210, 'up'], [5292, 'down'], [5303, 'up'], [5377, 'down'], [5388, 'up'], [5439, 'down'], [5450, 'up'], [5849, 'down'],
      [5860, 'up'], [5913, 'down'], [5924, 'up'], [6271, 'down'], [6282, 'up'], [6575, 'down'], [6586, 'up'], [6740, 'down'], [6751, 'up'],
      [6759, 'cash'], [6759, 'down'], [6770, 'up'], [6855, 'down'], [6866, 'up'], [6925, 'down'], [6936, 'up'], [7114, 'down'], [7125, 'up'],
      [7185, 'down'], [7196, 'up'], [7391, 'down'], [7402, 'up'], [7467, 'lie'], [7529, 'down'], [7540, 'up'], [7597, 'down'], [7608, 'up'],
      [7995, 'down'], [8006, 'up'],
    ],
  }

  it('запись версии 1 (до бонусов) — тот же забег, вариант «без бонусов»; поле bonuses в ней не читается', () => {
    const parsed = parseRoll(V1)
    expect(parsed?.state).toMatchObject({ status: 'play', steps: 8110, unbanked: 22, bank: 168, bonuses: false, shield: 0, finds: 0 })
    expect(parseRoll({ ...V1, bonuses: true })?.state).toEqual(parsed?.state)
    expect(parsed && rollResult(parsed.state).variant).toBe('без бонусов')
    // Доигрывается дальше и пишется уже нынешней версией
    expect(parsed && toSaved(parsed.state, parsed.log)).toMatchObject({ rules: ROLL_RULES, seed: 777, steps: 8110, bonuses: false })
    expect(parsed && step(parsed.state, [], makeTrack(777)).status).toBe('play')
  })

  it('запись версии 2 с покупками — то же состояние, что вживую', () => {
    const seed = 0xbeef
    const track = makeTrack(seed, true)
    const bot = makeBot(track)
    let s = startRun(seed, true)
    const log: RollLog = []
    const bought = { shield: 0, feather: 0 }
    for (let i = 0; i < 60 * ROLL_STEPS_PER_SECOND && s.status === 'play'; i++) {
      const events = bot(s)
      for (const kind of ['shield', 'feather'] as const) {
        if (canBuy(s, kind) && s.unbanked >= 30) {
          events.push(kind)
          bought[kind]++
        }
      }
      for (const e of events) log.push([s.steps, e])
      s = step(s, events, track)
    }
    expect(s.status).toBe('play')
    expect(bought.shield).toBeGreaterThan(0)
    expect(bought.feather).toBeGreaterThan(0)
    const saved = JSON.parse(JSON.stringify(toSaved(s, log)))
    expect(saved.bonuses).toBe(true)
    expect(parseRoll(saved)?.state).toEqual(s)
    expect(rollResult(s).variant).toBe('с бонусами')
  })
})

// ─── Бонусы (Р-29) ───────────────────────────────────────────────────────────────────────────────

describe('бонусы', () => {
  const withBonuses = (over: Partial<RollState> = {}): RollState => ({ ...startRun(1, true), ...over })
  // Сколько шагов действует таймер бонуса key, начиная с состояния s (каждый шаг без нажатий)
  const lasts = (s: RollState, key: 'shield' | 'feather' | 'magnet', track: Track = flatTrack): number => {
    let k = 0
    while (s[key] > 0 && k < 10_000) {
      s = step(s, [], track)
      k++
    }
    return k
  }

  it('цены и длительности — из config.ts', () => {
    expect(ROLL_PRICE).toEqual({ shield: 20, feather: 10 })
    expect([ROLL_SHIELD_SECONDS, ROLL_FEATHER_SECONDS, ROLL_MAGNET_SECONDS]).toEqual([3, 5, 6])
    expect([ROLL_SHIELD_STEPS, ROLL_FEATHER_STEPS, ROLL_MAGNET_STEPS]).toEqual([3, 5, 6].map((x) => x * ROLL_STEPS_PER_SECOND))
  })

  it('покупка облегчает: 25 несданных, «Щит» → 5 и номинал 5; «Перо» при 100 → 90', () => {
    const before = withBonuses({ unbanked: 25 })
    expect(nominalOf(before.unbanked)).toBe(25)
    const shield = step(before, ['shield'], flatTrack)
    expect([shield.unbanked, nominalOf(shield.unbanked), shield.shield]).toEqual([5, 5, ROLL_SHIELD_STEPS - 1])
    const feather = step(withBonuses({ unbanked: 100 }), ['feather'], flatTrack)
    expect([feather.unbanked, nominalOf(feather.unbanked), feather.feather]).toEqual([90, 100, ROLL_FEATHER_STEPS - 1])
  })

  it('нехватка несданного — ничего; пока действует — такой же не покупается; бонусы выключены — покупка отвергается', () => {
    const poor = step(withBonuses({ unbanked: 19 }), ['shield'], flatTrack)
    expect([poor.unbanked, poor.shield]).toEqual([19, 0])
    expect(canBuy(withBonuses({ unbanked: 9 }), 'feather')).toBe(false)
    const once = step(withBonuses({ unbanked: 45 }), ['shield'], flatTrack)
    const twice = step(once, ['shield'], flatTrack)
    expect([twice.unbanked, twice.shield]).toEqual([25, ROLL_SHIELD_STEPS - 2])
    const off = step({ ...startRun(1, false), unbanked: 45 }, ['shield', 'feather'], flatTrack)
    expect([off.unbanked, off.shield, off.feather]).toEqual([45, 0, 0])
    expect(canBuy({ ...startRun(1, false), unbanked: 45 }, 'shield')).toBe(false)
  })

  it('каждый бонус действует ровно столько, сколько в config.ts', () => {
    expect(1 + lasts(step(withBonuses({ unbanked: 20 }), ['shield'], flatTrack), 'shield')).toBe(ROLL_SHIELD_SECONDS * ROLL_STEPS_PER_SECOND)
    expect(1 + lasts(step(withBonuses({ unbanked: 10 }), ['feather'], flatTrack), 'feather')).toBe(ROLL_FEATHER_SECONDS * ROLL_STEPS_PER_SECOND)
    // «Магнит» — с шага после касания
    const track = trackOf(piece({ found: { id: 255, kind: 'magnet', x: 3, y: 0.5 } }))
    const picked = run(withBonuses(), track, (s) => s.finds > 0)
    expect(picked.magnet).toBe(ROLL_MAGNET_STEPS)
    expect(lasts(picked, 'magnet', track)).toBe(ROLL_MAGNET_SECONDS * ROLL_STEPS_PER_SECOND)
  })

  describe('«Щит»', () => {
    const blockAt = (kind: BlockKind, x0: number): Block => {
      const { w, h, floors } = ROLL_BLOCKS[kind]
      return { id: 7, kind, x0, x1: x0 + w / 10, y: 0, h: h / 10, floors }
    }
    const shielded = (unbanked = 20) => step(withBonuses({ unbanked }), ['shield'], flatTrack)
    const pitAt = (x0: number, x1: number): Piece['ground'] => [
      { x0: 0, x1: x0, y0: 0, y1: 0, pit: false },
      { x0, x1, y0: 0, y1: 0, pit: true },
      { x0: x1, x1: 60, y0: 0, y1: 0, pit: false },
    ]

    it('кубик, стакан, большой кубик, двойная стопка и арка разбиваются; после щита — конец', () => {
      for (const kind of ['die', 'cup', 'bigDie', 'stack2'] as BlockKind[]) {
        const near = trackOf(piece({ blocks: [blockAt(kind, 10)] }))
        expect(run(shielded(), near, (s) => s.x > 15)).toMatchObject({ status: 'play', smashed: [7] })
        const far = trackOf(piece({ blocks: [blockAt(kind, 30)] }))
        expect(run(shielded(), far, (s) => s.x > 35)).toMatchObject({ status: 'over', cause: 'crash' })
      }
      const arch = trackOf(piece({ arches: [{ id: 3, x0: 10, x1: 12, y: 0 }] }))
      expect(run(shielded(), arch, (s) => s.x > 15)).toMatchObject({ status: 'play', smashed: [3] })
      const archFar = trackOf(piece({ arches: [{ id: 3, x0: 30, x1: 32, y: 0 }] }))
      expect(run(shielded(), archFar, (s) => s.x > 35)).toMatchObject({ status: 'over', cause: 'crash' })
    })

    it('стена ступени выше прыжка не кончает забег — фишка на ступени', () => {
      const wall = (x0: number) =>
        trackOf(
          piece({
            ground: [
              { x0: 0, x1: x0, y0: 0, y1: 0, pit: false },
              { x0, x1: x0 + 5, y0: 4, y1: 4, pit: false },
              { x0: x0 + 5, x1: 60, y0: 0, y1: 0, pit: false },
            ],
          }),
        )
      expect(run(shielded(), wall(10), (s) => s.x > 12)).toMatchObject({ status: 'play', y: 4, onGround: true })
      expect(run(shielded(), wall(10), (s) => s.x > 20).status).toBe('play')
      expect(run(withBonuses(), wall(10), (s) => s.x > 12)).toMatchObject({ status: 'over', cause: 'crash' })
    })

    it('провал — мостиком на уровне стола; после щита — падение', () => {
      const near = trackOf(piece({ ground: pitAt(10, 13) }))
      const over = run(shielded(), near, (s) => s.x > 11.5)
      expect(over).toMatchObject({ status: 'play', y: 0, onGround: true, bridge: true })
      expect(run(over, near, (s) => s.x > 15)).toMatchObject({ status: 'play', bridge: false })
      const far = trackOf(piece({ ground: pitAt(30, 33) }))
      expect(run(shielded(), far, (s) => s.x > 35)).toMatchObject({ status: 'over', cause: 'fall' })
    })

    it('кончился посреди провала — мостик дотягивается до края', () => {
      // Щит на 3 с со старта (x 1, скорость ≈ 6) кончается около x 19 — посреди провала 15…25
      const track = trackOf(piece({ ground: pitAt(15, 25) }))
      const mid = run(shielded(), track, (s) => s.shield === 0)
      expect(mid.x).toBeGreaterThan(15)
      expect(mid.x).toBeLessThan(25)
      expect(mid).toMatchObject({ status: 'play', y: 0, bridge: true })
      expect(run(mid, track, (s) => s.x > 27)).toMatchObject({ status: 'play', y: 0, bridge: false })
    })

    it('купленный в падении — мостик подхватывает', () => {
      const track = trackOf(piece({ ground: pitAt(10, 20) }))
      const falling = run(withBonuses({ unbanked: 20 }), track, (s) => s.y < -0.1)
      expect(falling.status).toBe('play')
      const saved = run(step(falling, ['shield'], track), track, (s) => s.x > 22)
      expect(saved.status).toBe('play')
    })
  })

  describe('«Перо»', () => {
    it('прыжок — как у «5» при несданном 100; без пера — как у «100»', () => {
      const feather = apex(100, { 0: ['feather', 'down'], [ROLL_HOLD_STEPS]: ['up'] }, withBonuses())
      expect(Math.abs(feather - jumpHeight(5)) / jumpHeight(5)).toBeLessThanOrEqual(0.01)
      const plain = apex(100, { 0: ['down'], [ROLL_HOLD_STEPS]: ['up'] }, withBonuses())
      expect(Math.abs(plain - jumpHeight(100)) / jumpHeight(100)).toBeLessThanOrEqual(0.01)
    })

    it('сносит по-прежнему по настоящему номиналу; размен — по нему же', () => {
      const stack: Block = { id: 7, kind: 'stack1', x0: 10, x1: 11.4, y: 0, h: 0.8, floors: 1 }
      const track = trackOf(piece({ blocks: [stack] }))
      const heavy = run(step(withBonuses({ unbanked: 70 }), ['feather'], flatTrack), track, (s) => s.x > 15)
      expect(heavy).toMatchObject({ status: 'play', smashed: [7], unbanked: 60 })
      expect(heavy.feather).toBeGreaterThan(0)
      expect(step(heavy, ['cash'], flatTrack).bank).toBe(120) // 60 × 2 у «100»
    })
  })

  describe('«Магнит»', () => {
    const coinAbove = trackOf(piece({ coins: [{ id: 1, x: 8, y: 2.5 }, { id: 2, x: 12, y: 0.5 + ROLL_MAGNET_HEIGHT + 0.6 }] }))

    it('мелкая фишка над фишкой собрана, без магнита — нет; дальше радиуса по высоте — нет', () => {
      const plain = run(withBonuses(), coinAbove, (s) => s.x > 20)
      expect([plain.coins, plain.taken]).toEqual([0, []])
      const magnet = run(withBonuses({ magnet: ROLL_MAGNET_STEPS }), coinAbove, (s) => s.x > 20)
      expect([magnet.coins, magnet.taken, magnet.unbanked]).toEqual([1, [1], 1])
    })

    it('и под фишкой — над прыжком мелкая фишка на столе собрана', () => {
      const track = trackOf(piece({ coins: [{ id: 1, x: 6, y: 0.5 }] }))
      // Прыжок с полным удержанием за диаметр до мелкой фишки — над ней фишка-герой на ≈ 2 диаметра выше
      const jump = (s: RollState): RollEvent[] => (s.x > 5 && s.x <= 5.1 ? ['down'] : [])
      const plain = run(withBonuses(), track, (s) => s.x > 10, jump)
      expect(plain.coins).toBe(0)
      const magnet = run(withBonuses({ magnet: ROLL_MAGNET_STEPS }), track, (s) => s.x > 10, jump)
      expect(magnet.coins).toBe(1)
    })
  })

  describe('находимые и «Двойной прыжок»', () => {
    it('находимый подбирается касанием один раз', () => {
      const track = trackOf(piece({ found: { id: 255, kind: 'double', x: 5, y: 0.5 } }))
      const s = run(withBonuses(), track, (s) => s.x > 20)
      expect([s.finds, s.double, s.taken]).toEqual([1, 1, [255]])
      // Над ним в прыжке — мимо
      const missed = run(withBonuses(), track, (s) => s.x > 20, (s) => (s.x > 3 && s.x <= 3.1 ? ['down'] : []))
      expect([missed.finds, missed.double]).toEqual([0, 0])
    })

    it('в воздухе «прижал» — второй прыжок по номиналу, один раз; на столе заряд не тратится', () => {
      const s0 = withBonuses({ double: 1, unbanked: 20 })
      const jumped = step(s0, ['down'], flatTrack)
      expect(jumped.double).toBe(1) // со стола — обычный прыжок
      let s = jumped
      for (let k = 0; k < 15; k++) s = step(s, [], flatTrack)
      expect(s.onGround).toBe(false)
      const second = step(s, ['down'], flatTrack)
      expect(second.double).toBe(0)
      expect(second.vy).toBeGreaterThan(jumpSpeed(25) - 45 / 60 - 1e-9)
      expect(second.vy).toBeLessThanOrEqual(jumpSpeed(25))
      let t = second
      for (let k = 0; k < 5; k++) t = step(t, [], flatTrack)
      const third = step(t, ['down'], flatTrack)
      expect(third.vy).toBeLessThan(t.vy) // третьего нет — летит, как летел
      // Выше, чем один прыжок
      expect(apex(25, { 0: ['down'], 15: ['down'] }, s0)).toBeGreaterThan(apex(25, { 0: ['down'] }, s0) + 0.5)
    })

    it('заряд не копится: второй подобранный — всё равно один', () => {
      const track = trackOf(piece({ found: { id: 255, kind: 'double', x: 5, y: 0.5 } }))
      expect(run(withBonuses({ double: 1 }), track, (s) => s.x > 20).double).toBe(1)
    })
  })

  it('вариант рекорда — по настройке забега', () => {
    expect(rollResult(startRun(1, true)).variant).toBe('с бонусами')
    expect(rollResult(startRun(1, false)).variant).toBe('без бонусов')
    expect(rollResult(startRun(1)).variant).toBe('без бонусов')
  })
})

// ─── Уровень дня (Р-11, Р-30) ────────────────────────────────────────────────────────────────────

describe('уровень дня', () => {
  const day = '20261221'
  const seed = dailySeed(day)
  // Куски трассы без находимых бонусов — что видит каждый в этот день
  const pieces = (track: Track, n = 40) => Array.from({ length: n }, (_, i) => ({ ...track.piece(i), found: null }))

  it('зерно дня — daySeed(день, «roll»), закреплено в src/random.test.ts', () => {
    expect(seed).toBe(daySeed(day, 'roll'))
    expect(seed).toBe(2647183714)
  })

  it('трасса дня одна для одного дня (и с бонусами, и без) и другая для другого дня', () => {
    expect(pieces(makeTrack(dailySeed(day)))).toEqual(pieces(makeTrack(seed)))
    expect(pieces(makeTrack(seed, true))).toEqual(pieces(makeTrack(seed, false)))
    expect(pieces(makeTrack(dailySeed('20261222')))).not.toEqual(pieces(makeTrack(seed)))
  })

  it('запись с daily переигрывается в то же состояние — в зачёт и повтор', () => {
    const live = runBot(seed, makeTrack(seed, true), 30, 30, true)
    expect(live.state.status).toBe('play')
    for (const counted of [true, false]) {
      const saved = JSON.parse(JSON.stringify(toSaved(live.state, live.log, { day, counted })))
      expect(saved).toEqual({ rules: ROLL_RULES, seed, steps: live.state.steps, events: live.log, bonuses: true, daily: { day, counted } })
      const parsed = parseRoll(saved)
      expect(parsed?.state).toEqual(live.state)
      expect(parsed?.log).toEqual(live.log)
      expect(parsed?.daily).toEqual({ day, counted })
    }
  })

  it('без поля или с испорченным полем — обычный забег', () => {
    const live = runBot(seed, makeTrack(seed), 10)
    const plain = toSaved(live.state, live.log)
    expect(plain).not.toHaveProperty('daily')
    expect(parseRoll(plain)).not.toHaveProperty('daily')
    const good = toSaved(live.state, live.log, { day, counted: true })
    const bad: unknown[] = [
      null,
      'x',
      [],
      { day },
      { day, counted: 'да' },
      { day: '20261332', counted: true }, // не дата
      { day: '2026-12-21', counted: true },
      { day: '20261222', counted: true }, // зерно — не этого дня
    ]
    for (const daily of bad) {
      const r = parseRoll({ ...good, daily })
      expect(r?.state).toEqual(live.state)
      expect(r).not.toHaveProperty('daily')
    }
    // Обычный забег с зерном не дня — поле не принимается
    const other = runBot(7, makeTrack(7), 10)
    expect(parseRoll({ ...toSaved(other.state, other.log), daily: { day, counted: true } })).not.toHaveProperty('daily')
  })

  it('итог в зачёт — как обычный забег плюс строка «Поделиться»; без бонусов — с пометкой', () => {
    const s: RollState = { ...startRun(seed, true), status: 'over', cause: 'crash', bank: 340 }
    expect(rollResult(s, { day, counted: true })).toEqual({
      ...rollResult(s),
      daily: { day, line: 'Потехе час · Катись, фишка · 21.12 · банк 340' },
    })
    const plain: RollState = { ...s, bonuses: false }
    expect(rollResult(plain, { day, counted: true })).toEqual({
      walletDelta: 340,
      score: 340,
      variant: ROLL_VARIANT_PLAIN,
      daily: { day, line: 'Потехе час · Катись, фишка · 21.12 · банк 340 · без бонусов' },
    })
    expect(rollShareLine('20270105', 0, true)).toBe('Потехе час · Катись, фишка · 05.01 · банк 0')
  })

  it('повтор — без фишек, рекорда и зачёта', () => {
    const s: RollState = { ...startRun(seed, true), status: 'over', cause: 'crash', bank: 340 }
    expect(rollResult(s, { day, counted: false })).toEqual({ walletDelta: 0 })
  })
})
