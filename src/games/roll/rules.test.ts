import { describe, expect, it } from 'vitest'
import { daySeed } from '../../random'
import { recordGame } from '../stats'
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
  type BlockKind,
  type Nominal,
} from './config'
import { makeBot, runBot } from './bot'
import { rollVariant, rollVariantLabel } from './records'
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
import { makeTrack, trackFrom, type Block, type Cellar, type Piece, type Track } from './track'

// Пробная трасса: кусок 0 — свой, дальше ровные столы
function piece(over: Partial<Piece> = {}, len = 60): Piece {
  return { index: 0, kind: 'table', hard: false, len, ground: [{ x0: 0, x1: len, y0: 0, y1: 0, pit: false }], blocks: [], arches: [], coins: [], hazards: [], loop: null, shelf: null, cellar: null, fog: null, hopper: null, found: null, shelfFound: null, ...over }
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

  it('провал — конец: несданное сгорело, в кошелёк — треть банка, в рекорд — банк целиком', () => {
    const track = trackOf(piece({ ground: [{ x0: 0, x1: 10, y0: 0, y1: 0, pit: false }, { x0: 10, x1: 13, y0: 0, y1: 0, pit: true }, { x0: 13, x1: 60, y0: 0, y1: 0, pit: false }] }))
    const s = run({ ...startRun(1), unbanked: 30, bank: 40 }, track, (s) => s.x > 15)
    expect(s).toMatchObject({ status: 'over', cause: 'fall', unbanked: 0, burned: 30, bank: 40 })
    expect(rollResult(s)).toEqual({ walletDelta: 13, score: 40, variant: 'без бонусов #2' })
    // Перепрыгнул — жив
    const jumped = run(startRun(1), track, (s) => s.x > 15, (s) => (s.x > 9.6 && s.x < 9.75 ? ['down'] : []))
    expect(jumped.status).toBe('play')
  })

  it('«Закончить забег» — тот же итог, что авария', () => {
    const s = abandon({ ...startRun(1), unbanked: 12, bank: 99 })
    expect(s).toMatchObject({ status: 'over', cause: 'quit', unbanked: 0, burned: 12 })
    expect(rollResult(s)).toEqual({ walletDelta: 33, score: 99, variant: 'без бонусов #2' })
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
      { ...good, bonuses: undefined }, // без поля бонусов
      { ...good, bonuses: 'да' },
    ]
    for (const v of bad) {
      expect(parseRoll(v)).toBeNull()
      expect(staleRoll(v)).toBe(false) // испорчена или новее — просто нет забега, без строки о прежних правилах
    }
  })

  it('версии 1–7, без версии или версии 0 — забега нет и признак «сброшен»; забег дня — так же (Р-31)', () => {
    expect(ROLL_RULES).toBe(8)
    const good = toSaved(live.state, live.log)
    // Запись версии 1 — без bonuses (до Р-29), версии 2 — с ним; журнал и по новой трассе годный — всё равно сброс
    const { bonuses: _, ...v1 } = { ...good, rules: 1 }
    const day = '20261221'
    const old: unknown[] = [
      v1,
      { ...good, rules: 1 },
      { ...good, rules: 2 },
      { ...good, rules: 3 }, // до тумана (Р-32)
      { ...good, rules: 4 }, // до полки (Р-33)
      { ...good, rules: 5 }, // до подвала (Р-34)
      { ...good, rules: 6 }, // до лопатки и кости (Р-35)
      { ...good, rules: 7 }, // до «Сейфа» и «Фальшивки» (Р-36)
      { rules: 2, seed: dailySeed(day), steps: 0, events: [], bonuses: true, daily: { day, counted: true } },
      { ...good, rules: 0 },
      { seed: 1, steps: 1, events: [] },
    ]
    for (const v of old) {
      expect(parseRoll(v)).toBeNull()
      expect(staleRoll(v)).toBe(true)
    }
    expect(staleRoll(null)).toBe(false)
    expect(staleRoll({ ...good, rules: 'x' })).toBe(false)
  })

  it('пустой забег — годная запись', () => {
    expect(parseRoll({ rules: ROLL_RULES, seed: 1, steps: 0, events: [], bonuses: true })?.state).toEqual(startRun(1, true))
  })

  it('запись с покупками — то же состояние, что вживую', () => {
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
    expect(rollResult(s).variant).toBe('с бонусами #2')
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
      // Щит на 3 с со старта (x 1, скорость ≈ 8) кончается около x 25 — посреди провала 20…30
      const track = trackOf(piece({ ground: pitAt(20, 30) }))
      const mid = run(shielded(), track, (s) => s.shield === 0)
      expect(mid.x).toBeGreaterThan(20)
      expect(mid.x).toBeLessThan(30)
      expect(mid).toMatchObject({ status: 'play', y: 0, bridge: true })
      expect(run(mid, track, (s) => s.x > 32)).toMatchObject({ status: 'play', y: 0, bridge: false })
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

  it('вариант рекорда — по настройке забега, с меткой правил рекордов', () => {
    expect(rollResult(startRun(1, true)).variant).toBe('с бонусами #2')
    expect(rollResult(startRun(1, false)).variant).toBe('без бонусов #2')
    expect(rollResult(startRun(1)).variant).toBe('без бонусов #2')
  })

  it('подпись варианта (Р-31): нынешний — без метки, прежний — с пометкой', () => {
    expect([rollVariant(true), rollVariant(false)].map(rollVariantLabel)).toEqual(['с бонусами', 'без бонусов'])
    expect(rollVariantLabel('с бонусами')).toBe('с бонусами (прежние правила)')
    expect(rollVariantLabel('без бонусов')).toBe('без бонусов (прежние правила)')
    expect(rollVariantLabel('с бонусами #1')).toBe('с бонусами (прежние правила)')
  })

  it('первый забег по новым правилам — рекорд, даже если прежний был больше; прежняя запись цела (Р-31)', () => {
    const before = { played: 7, best: { 'с бонусами': 900, 'без бонусов': 229 } }
    const s: RollState = { ...startRun(1, true), status: 'over', cause: 'crash', bank: 120 }
    const after = recordGame(before, { kind: 'earn', better: 'more' }, 0, rollResult(s), '20261223')
    expect(after.played).toBe(8)
    expect(after.best).toEqual({ 'с бонусами': 900, 'без бонусов': 229, 'с бонусами #2': 120 })
  })
})

// ─── Туман «Инфляция» (Р-32) ─────────────────────────────────────────────────────────────────────

describe('туман «Инфляция»', () => {
  // Ровный стол, туман 10…25 — середина 17,5
  const foggyTrack = trackOf(piece({ fog: { x0: 10, x1: 25 } }))
  const past = (s: RollState) => s.x > 26
  const through = (unbanked: number, events: (s: RollState) => RollEvent[] = () => [], bonuses = false) =>
    run({ ...startRun(1, bonuses), unbanked }, foggyTrack, past, events)
  // Событие один раз — на первом шаге за точкой x
  const once = (x: number, e: RollEvent): ((s: RollState) => RollEvent[]) => {
    let done = false
    return (s) => {
      if (done || s.x < x) return []
      done = true
      return [e]
    }
  }

  it('полный проход: с 60 — ровно 12, с 37 — 7 (вниз до целого); с 20 — остановка на 19; «5» — ноль', () => {
    const table = [60, 37, 100, 1000, 24, 20, 19, 0].map((n) => {
      const s = through(n)
      return [n, s.eaten, s.unbanked]
    })
    expect(table).toEqual([
      [60, 12, 48],
      [37, 7, 30],
      [100, 20, 80],
      [1000, 200, 800],
      [24, 4, 20],
      [20, 1, 19],
      [19, 0, 19],
      [0, 0, 0],
    ])
  })

  it('по одной и ровно по пути: половина пути — половина потери, раньше тумана — ничего', () => {
    let s: RollState = { ...startRun(1), unbanked: 60 }
    s = run(s, foggyTrack, (x) => x.x >= 10)
    expect(s.eaten).toBe(0)
    let prev = s.unbanked
    while (s.x < 17.5) {
      s = step(s, [], foggyTrack)
      expect(prev - s.unbanked).toBeLessThanOrEqual(1)
      prev = s.unbanked
    }
    expect([s.eaten, s.unbanked, s.lost]).toEqual([6, 54, 6])
  })

  it('прыжок и «лечь» не спасают', () => {
    const jumps = through(60, (s) => (s.onGround ? ['down'] : []))
    expect([jumps.eaten, jumps.unbanked]).toEqual([12, 48])
    const lies = through(60, (s) => (s.flat === 0 ? ['lie'] : []))
    expect([lies.eaten, lies.unbanked]).toEqual([12, 48])
  })

  it('разменял посередине — съедено до размена, дальше терять нечего', () => {
    const s = through(60, once(17.5, 'cash'))
    // Съедено 6, осталось 54 — «25», размен ×1,5
    expect([s.eaten, s.unbanked, s.bank]).toEqual([6, 0, 81])
  })

  it('стало меньше 20 и снова набралось — до конца этого тумана больше не берёт; следующий — берёт', () => {
    const coins = Array.from({ length: 8 }, (_, k) => ({ id: k + 1, x: 15 + k, y: 0.5 }))
    const s = run({ ...startRun(1), unbanked: 20 }, trackOf(piece({ fog: { x0: 10, x1: 25 }, coins })), past)
    expect([s.eaten, s.unbanked]).toEqual([1, 27])
    // Мелочь, подобранная в тумане, долю не меняет: считается от несданного на входе
    const rich = run({ ...startRun(1), unbanked: 60 }, trackOf(piece({ fog: { x0: 10, x1: 25 }, coins })), past)
    expect([rich.eaten, rich.unbanked]).toEqual([12, 56])
    const two = trackFrom((i) => ({ ...piece({ fog: { x0: 10, x1: 25 } }), index: i }))
    const twice = run({ ...startRun(1), unbanked: 60 }, two, (x) => x.x > 86)
    expect([twice.eaten, twice.lost, twice.unbanked]).toEqual([12 + 9, 9, 39])
  })

  it('«Щит» на входе — не берёт; купленный посередине — цел остаток пути; кончился посередине — берёт с этого места', () => {
    const whole = through(80, once(9, 'shield'), true)
    expect([whole.eaten, whole.unbanked]).toEqual([0, 60])
    const half = through(80, once(17.5, 'shield'), true)
    // На входе 80 — полный проход съел бы 16, половина — 8; щит — 20
    expect([half.eaten, half.unbanked]).toEqual([8, 80 - 8 - 20])
    // Щита осталось на полтумана: съедено — только за вторую половину
    const steps = run(startRun(1), foggyTrack, (s) => s.x >= 17.5).steps
    const late = run({ ...startRun(1, true), unbanked: 80, shield: steps }, foggyTrack, past)
    expect([late.eaten, late.unbanked]).toEqual([8, 72])
  })

  it('число потери — пока туман идёт и ещё секунду после', () => {
    let s = run({ ...startRun(1), unbanked: 60 }, foggyTrack, (x) => x.x >= 25)
    expect(s.lost).toBe(12)
    let after = 0
    while (s.lost > 0 && after < 1000) {
      s = step(s, [], foggyTrack)
      after++
    }
    expect(after).toBe(ROLL_STEPS_PER_SECOND)
    expect(s.eaten).toBe(12)
  })

  it('съеденное — ни в банк, ни в «сгорело»; итог забега — без него', () => {
    const s = abandon(through(60))
    expect([s.bank, s.burned, s.eaten]).toEqual([0, 48, 12])
    expect(rollResult(s).score).toBe(0)
  })

  it('преграды в тумане — как обычно: «100» сносит стопку, после потери стала «25» — врезается', () => {
    const stack = (x0: number): Block => ({ id: 7, kind: 'stack1', x0, x1: x0 + 1.4, y: 0, h: 0.8, floors: 1 })
    const at = (x0: number, unbanked: number) => run({ ...startRun(1), unbanked }, trackOf(piece({ fog: { x0: 10, x1: 25 }, blocks: [stack(x0)] })), past)
    expect(at(20, 100)).toMatchObject({ status: 'play', smashed: [7], eaten: 20 })
    expect(at(20, 60)).toMatchObject({ status: 'over', cause: 'crash' })
  })

  it('переигранная запись с туманом равна живому состоянию — посреди тумана и после него', () => {
    const seed = 0xf09
    const track = makeTrack(seed) // без бонусов: «Фальшивка» с полки забрала бы туман на себя (Р-36, guards.test.ts)
    const first = track.piece(9).fog!
    for (const x of [(first.x0 + first.x1) / 2, first.x1 + 1]) {
      const bot = makeBot(track)
      let s = startRun(seed)
      const log: RollLog = []
      while (s.status === 'play' && s.x < track.start(9) + x) {
        const events = bot(s)
        for (const e of events) log.push([s.steps, e])
        s = step(s, events, track)
      }
      expect(s.status).toBe('play')
      expect(s.eaten).toBeGreaterThan(0)
      const saved = JSON.parse(JSON.stringify(toSaved(s, log)))
      expect(parseRoll(saved)?.state).toEqual(s)
    }
  })
})

// ─── «Полка» (Р-33) ──────────────────────────────────────────────────────────────────────────────

describe('полка', () => {
  // Ровный стол, полка 20…50 на высоте 2,5
  const shelf = { x0: 20, x1: 50, y: 2.5 }
  const track = trackOf(piece({ shelf }, 80))
  const H = shelf.y
  const from = (x: number, unbanked = 0, over: Partial<RollState> = {}): RollState => ({ ...startRun(1, true), x, unbanked, ...over })
  // Прыжок с полным удержанием (или отпустил через hold шагов) из состояния s — до касания опоры; верх пути
  const jump = (s: RollState, on: Track = track, hold = ROLL_HOLD_STEPS): { s: RollState; top: number } => {
    let k = 0
    let top = 0
    do {
      s = step(s, k === 0 ? ['down'] : k === hold ? ['up'] : [], on)
      top = Math.max(top, s.y)
      k++
    } while (s.status === 'play' && !s.onGround)
    return { s, top }
  }
  const onShelf = (x = 25, unbanked = 0, over: Partial<RollState> = {}): RollState => from(x, unbanked, { y: H, floor: 1, ...over })

  it('с ровного стола полным прыжком — «5» и «25», «100» и «500» — нет; «Перо» пускает любую', () => {
    const enters = (n: Nominal, over: Partial<RollState> = {}) => jump(from(20, UNBANKED[n], over)).s.floor === 1
    expect(([5, 25, 100, 500] as Nominal[]).map((n) => enters(n))).toEqual([true, true, false, false])
    expect(([5, 25, 100, 500] as Nominal[]).map((n) => enters(n, { feather: 300 }))).toEqual([true, true, true, true])
    // Прежний допуск приземления (0,3) к полке не применяется: «100» взлетает до 2,24
    const heavy = jump(from(20, UNBANKED[100]))
    expect(heavy.top).toBeGreaterThan(H - 0.3)
    expect(heavy.s).toMatchObject({ y: 0, floor: 0, onGround: true })
  })

  it('короткое касание не достаёт никому; «25» — только с полным удержанием', () => {
    for (const n of [5, 25, 100, 500] as Nominal[]) expect(jump(from(20, UNBANKED[n]), track, 1).s.floor).toBe(0)
    expect(jump(from(20, UNBANKED[25]), track, ROLL_HOLD_STEPS - 1).s.floor).toBe(0)
    expect(jump(from(20, UNBANKED[25])).s.floor).toBe(1)
  })

  it('взлёт сквозь полку: снизу не бьётся, встаёт сверху ровно на её высоту и едет без преград', () => {
    let s = step(from(30), ['down'], track)
    let crossed = false
    while (!s.onGround) {
      const before = s
      s = step(s, [], track)
      if (before.y < H && s.y > H) crossed = before.vy > 0 && s.vy > 0
    }
    expect(crossed).toBe(true)
    expect(s).toMatchObject({ y: H, floor: 1, vy: 0, status: 'play' })
    const die: Block = { id: 7, kind: 'die', x0: 40, x1: 41, y: 0, h: 1, floors: 0 }
    const over = run(s, trackOf(piece({ shelf, blocks: [die] }, 80)), (k) => k.x > 45)
    expect(over).toMatchObject({ y: H, floor: 1, onGround: true, status: 'play' })
  })

  it('край без нажатий — обрыв: спрыгивает на стол сама, жизнь цела, летит до 4 диаметров', () => {
    for (const steps of [0, 20_000]) {
      const off = run(onShelf(45, 0, { steps }), track, (k) => !k.onGround)
      expect(off).toMatchObject({ floor: 0, dive: false })
      expect(off.x).toBeGreaterThanOrEqual(shelf.x1)
      const landed = run(off, track, (k) => k.onGround)
      expect(landed).toMatchObject({ status: 'play', y: 0, floor: 0, flat: 0 })
      expect(landed.x - shelf.x1).toBeLessThanOrEqual(4.2)
    }
  })

  it('«лечь» клавишей на полке — спрыгивает сразу; на столе — плашмя 0,6 с, прыжок из «плашмя» работает', () => {
    let s = step(onShelf(), ['lie'], track)
    expect(s).toMatchObject({ onGround: false, floor: 0, dive: true, flat: 0 })
    expect(s.y).toBeLessThan(H)
    s = run(s, track, (k) => k.onGround)
    expect(s).toMatchObject({ y: 0, floor: 0, dive: false, flat: ROLL_FLAT_STEPS - 1, status: 'play' })
    expect(jump(s).s).toMatchObject({ y: H, floor: 1, flat: 0 })
  })

  it('свайп: касание даёт прыжок, потом «лечь» — пока летит вниз, полки нет', () => {
    for (const wait of [1, 5, 12, 18]) {
      let s = step(onShelf(), ['down'], track)
      expect(s).toMatchObject({ onGround: false, floor: 1 })
      for (let k = 1; k < wait; k++) s = step(s, [], track)
      expect(s.y).toBeGreaterThan(H)
      s = run(step(s, ['lie'], track), track, (k) => k.onGround)
      expect(s).toMatchObject({ y: 0, floor: 0, status: 'play' })
      expect(s.flat).toBeGreaterThan(0)
    }
    // «Лечь» на взлёте со стола — на полку не встаёт
    let up = step(from(22), ['down'], track)
    for (let k = 0; k < 14; k++) up = step(up, [], track)
    expect(up.y).toBeGreaterThan(H)
    expect(run(step(up, ['lie'], track), track, (k) => k.onGround)).toMatchObject({ y: 0, floor: 0 })
    // Прыжок без «лечь» — снова на полку
    expect(jump(onShelf()).s).toMatchObject({ y: H, floor: 1 })
  })

  it('спрыгнул у самого края и прыгнул за край — на стол, жизнь цела', () => {
    for (const events of [['lie'], ['down', 'lie'], ['down']] as RollEvent[][]) {
      const s = run(step(onShelf(shelf.x1 - 0.2), events, track), track, (k) => k.onGround)
      expect(s).toMatchObject({ y: 0, floor: 0, status: 'play' })
    }
  })

  it('начало полки бок не имеет: ниже её высоты фишка проходит под ней', () => {
    expect(run(from(5), track, (k) => k.x > 60)).toMatchObject({ status: 'play', y: 0, floor: 0 })
    // Падает перед самым началом — под полку
    const low = run(from(19.8, 0, { y: 2.4, vy: -1, onGround: false }), track, (k) => k.onGround)
    expect(low).toMatchObject({ status: 'play', y: 0, floor: 0 })
  })

  it('туман под полкой: верхом не берёт ничего; спрыгнул посередине — съедено только за оставшийся путь', () => {
    const foggy = trackOf(piece({ shelf, fog: { x0: 30, x1: 45 } }, 80))
    const top = run(onShelf(25, 60), foggy, (k) => k.x > 55)
    expect(top).toMatchObject({ eaten: 0, unbanked: 60, lost: 0 })
    // Прыжок с полки над туманом — тоже
    const hop = run(onShelf(25, 60), foggy, (k) => k.x > 48, (k) => (k.onGround && k.x < 40 ? ['down'] : []))
    expect(hop.eaten).toBe(0)
    expect(run(from(25, 60), foggy, (k) => k.x > 55)).toMatchObject({ eaten: 12, unbanked: 48 })
    const down = run(onShelf(25, 60), foggy, (k) => k.x > 55, (k) => (k.floor === 1 && k.onGround && k.x >= 37.5 ? ['lie'] : []))
    expect([down.eaten, down.unbanked]).toEqual([6, 54])
  })

  it('второй прыжок: «500» с ровного стола — на полку', () => {
    let s = step(from(22, 150, { double: 1 }), ['down'], track)
    while (s.vy > 0) s = step(s, [], track)
    s = jump(s).s
    expect(s).toMatchObject({ y: H, floor: 1, double: 0 })
    // И после «лечь» второй прыжок полку возвращает
    let back = step(onShelf(25, 0, { double: 1 }), ['lie'], track)
    back = jump(back).s
    expect(back).toMatchObject({ y: H, floor: 1, dive: false })
  })

  it('мелочь — своя на каждом этаже, «Магнит» достаёт и соседний; находимый на полке подбирается', () => {
    const coins = [{ id: 1, x: 30, y: 0.5 }, { id: 2, x: 32, y: 3 }]
    const rich = trackOf(piece({ shelf, coins, shelfFound: { id: 254, kind: 'double', x: 35, y: 3 } }, 80))
    const past = (k: RollState) => k.x > 40
    expect(run(from(25), rich, past)).toMatchObject({ taken: [1], finds: 0 })
    expect(run(onShelf(), rich, past)).toMatchObject({ taken: [2, 254], finds: 1, double: 1 })
    expect(run(from(25, 0, { magnet: 300 }), rich, past).coins).toBe(2)
    expect(run(onShelf(25, 0, { magnet: 300 }), rich, past).coins).toBe(2)
  })

  it('где полки нет, этаж всегда — стол', () => {
    const live = runBot(0xabc, makeTrack(0xabc), 12)
    expect(live.state.x).toBeLessThan(makeTrack(0xabc).start(6) + 10)
    expect(live.state.floor).toBe(0)
  })

  it('переигранная запись равна живому состоянию — на полке, в прыжке с неё и после «лечь»', () => {
    const seed = 0x5e1f
    const t = makeTrack(seed, true)
    const bot = makeBot(t, 55, 'up')
    let s = startRun(seed, true)
    const log: RollLog = []
    const go = (events: RollEvent[]) => {
      for (const e of events) log.push([s.steps, e])
      s = step(s, events, t)
      if (s.steps % 7 === 0) expect(parseRoll(JSON.parse(JSON.stringify(toSaved(s, log))), t)?.state).toEqual(s)
    }
    while (s.status === 'play' && s.floor === 0) go(bot(s))
    expect(s).toMatchObject({ floor: 1, status: 'play' })
    for (let k = 0; k < 30; k++) go([])
    go(['down'])
    for (let k = 0; k < 8; k++) go([])
    expect(s.floor).toBe(1)
    go(['lie', 'up'])
    for (let k = 0; k < 10; k++) go([])
    expect(s).toMatchObject({ floor: 0, status: 'play' })
    expect(parseRoll(JSON.parse(JSON.stringify(toSaved(s, log))))?.state).toEqual(s)
  })
})

// ─── «Подвал» (Р-34) ─────────────────────────────────────────────────────────────────────────────

describe('подвал', () => {
  // Ровный стол; трещина (или люк) 20…30, пол на 2,5 ниже, пандус 50…58
  const D = 2.5
  const cellarOf = (over: Partial<Cellar> = {}): Cellar => ({ x0: 19, x1: 58, y: -D, ramp: 50, entry: { id: 9, x0: 20, x1: 30, hatch: false }, blocks: [], ...over })
  const crack = piece({ cellar: cellarOf() }, 90)
  const hatchAt = (x0: number, x1: number, over: Partial<Piece> = {}): Piece =>
    piece(
      {
        cellar: cellarOf({ entry: { id: 9, x0, x1, hatch: true } }),
        ground: [
          { x0: 0, x1: x0, y0: 0, y1: 0, pit: false },
          { x0, x1, y0: 0, y1: 0, pit: true },
          { x0: x1, x1: 90, y0: 0, y1: 0, pit: false },
        ],
        ...over,
      },
      90,
    )
  const track = trackOf(crack)
  const die = (x0: number, y = 0): Block => ({ id: 7, kind: 'die', x0, x1: x0 + 1, y, h: 1, floors: 0 })
  const from = (x: number, unbanked: number, over: Partial<RollState> = {}): RollState => ({ ...startRun(1, true), x, unbanked, ...over })
  const landed = (s: RollState, on: Track = track) => run(s, on, (k) => k.onGround)
  const below = (x = 35, unbanked = 0, over: Partial<RollState> = {}): RollState => from(x, unbanked, { y: -D, floor: -1, ...over })
  // Свайп: касание даёт прыжок, через wait шагов — «лечь»
  const swipe = (s: RollState, wait: number, on: Track = track): RollState => {
    s = step(s, ['down'], on)
    for (let k = 1; k < wait; k++) s = step(s, [], on)
    return landed(step(s, wait ? ['lie'] : [], on), on)
  }
  const jump = (s: RollState, on: Track = track): RollState => landed(step(s, ['down'], on), on)

  it('свайп на трещине: «100» и «500» проламывают и лежат плашмя на полу подвала, «5» и «25» — плашмя на столе', () => {
    for (const n of [100, 500] as Nominal[]) {
      const s = swipe(from(22, UNBANKED[n]), 5)
      expect(s).toMatchObject({ y: -D, floor: -1, status: 'play', smashed: [9], flat: ROLL_FLAT_STEPS - 1, dive: false })
    }
    for (const n of [5, 25] as Nominal[]) {
      expect(swipe(from(22, UNBANKED[n]), 5)).toMatchObject({ y: 0, floor: 0, status: 'play', smashed: [], flat: ROLL_FLAT_STEPS - 1 })
    }
  })

  it('прыжок и «лечь» в один шаг — тоже удар; «лечь» с опоры — просто лечь; катиться и приземлиться без «лечь» — пол держит', () => {
    expect(step(from(22, 60), ['down', 'lie'], track)).toMatchObject({ floor: -1, smashed: [9] })
    const lying = step(from(22, 60), ['lie'], track)
    expect(lying).toMatchObject({ onGround: true, floor: 0, y: 0, flat: ROLL_FLAT_STEPS - 1 })
    expect(run(lying, track, (k) => k.x > 32)).toMatchObject({ y: 0, floor: 0, smashed: [] })
    for (const unbanked of [60, 150]) {
      expect(run(from(5, unbanked), track, (k) => k.x > 60)).toMatchObject({ y: 0, floor: 0, smashed: [], status: 'play' })
      expect(jump(from(21, unbanked))).toMatchObject({ y: 0, floor: 0, smashed: [], flat: 0 })
    }
  })

  it('решает настоящий номинал: «Перо» тяжёлой не мешает, лёгкой не помогает', () => {
    expect(swipe(from(21, 60, { feather: 300 }), 8)).toMatchObject({ floor: -1, y: -D })
    expect(swipe(from(21, 20, { feather: 300 }), 8)).toMatchObject({ floor: 0, y: 0, smashed: [] })
  })

  it('«лечь» поздно, на спуске с вершины прыжка, — проламывает; прыгнула до трещины — тоже', () => {
    let s = step(from(18, 100), ['down'], track)
    while (s.vy > 0) s = step(s, [], track)
    for (let k = 0; k < 8; k++) s = step(s, [], track)
    expect(s).toMatchObject({ onGround: false, floor: 0 })
    expect(landed(step(s, ['lie'], track))).toMatchObject({ floor: -1, y: -D, smashed: [9] })
  })

  it('удар на краю трещины: последняя десятая — проламывает и проходит под столом, за краем — нет', () => {
    for (const steps of [0, 20_000]) {
      const dx = speedOf({ steps, boost: 0 }) / ROLL_STEPS_PER_SECOND
      const edge = step(from(30 - dx - 0.05, 60, { steps }), ['down', 'lie'], track)
      expect(edge).toMatchObject({ floor: -1, status: 'play' })
      expect(run(edge, track, (k) => k.x > 70)).toMatchObject({ status: 'play', y: 0, floor: 0 })
      expect(step(from(30 - dx + 0.05, 60, { steps }), ['down', 'lie'], track)).toMatchObject({ floor: 0, smashed: [] })
      expect(step(from(20 - dx - 0.05, 60, { steps }), ['down', 'lie'], track)).toMatchObject({ floor: 0, smashed: [] })
      expect(step(from(20 - dx + 0.05, 60, { steps }), ['down', 'lie'], track)).toMatchObject({ floor: -1 })
    }
  })

  it('пролом один раз: номер трещины — в списке снесённого один', () => {
    const s = run(swipe(from(21, 150), 3), track, (k) => k.x > 45, (k) => (k.onGround && k.x < 40 ? ['down', 'lie'] : []))
    expect(s).toMatchObject({ smashed: [9], status: 'play' })
  })

  it('люк: не прыгнул — упал в подвал, жизнь цела, у любого номинала; перепрыгнул — на столе; без подвала под дырой — конец', () => {
    const hatch = trackOf(hatchAt(20, 22.5))
    for (const unbanked of [0, 20, 60, 150]) {
      for (const steps of [0, 20_000]) {
        const s = run(from(15, unbanked, { steps }), hatch, (k) => k.floor === -1 && k.onGround)
        expect(s).toMatchObject({ y: -D, status: 'play', flat: 0 })
        expect(run(s, hatch, (k) => k.x > 70)).toMatchObject({ status: 'play', y: 0, floor: 0 })
      }
    }
    expect(jump(from(19, 0), hatch)).toMatchObject({ y: 0, floor: 0 })
    const bare = trackOf({ ...hatchAt(20, 22.5), cellar: null })
    expect(run(from(15, 0), bare, (k) => k.x > 30)).toMatchObject({ status: 'over', cause: 'fall' })
  })

  it('щит над люком — мостиком, как над любым провалом; трещину под щитом тяжёлая проламывает', () => {
    const hatch = trackOf(hatchAt(20, 22.5))
    const over = run(from(15, 0, { shield: 180 }), hatch, (k) => k.x > 21)
    expect(over).toMatchObject({ y: 0, floor: 0, bridge: true, onGround: true })
    expect(run(over, hatch, (k) => k.x > 40)).toMatchObject({ y: 0, floor: 0, bridge: false, status: 'play' })
    // «Лечь» в прыжке над люком — мостик держит и её
    expect(landed(step(from(20, 150, { shield: 180 }), ['down', 'lie'], hatch), hatch)).toMatchObject({ y: 0, floor: 0, smashed: [] })
    expect(landed(step(from(22, 60, { shield: 180 }), ['down', 'lie'], track))).toMatchObject({ y: -D, floor: -1, smashed: [9] })
  })

  it('преграды чужого этажа не задевает: низом — под кубиком стола, верхом — над кубиком подвала', () => {
    const both = trackOf(piece({ cellar: cellarOf({ blocks: [die(42, -D)] }), blocks: [die(38)], arches: [{ id: 3, x0: 44, x1: 46, y: 0 }] }, 90))
    expect(run(below(35), both, (k) => k.x > 41)).toMatchObject({ status: 'play', y: -D })
    expect(run(below(35), both, (k) => k.x > 47)).toMatchObject({ status: 'over', cause: 'crash' })
    expect(run(from(40, 0), both, (k) => k.x > 43)).toMatchObject({ status: 'play', y: 0, floor: 0 })
    // В прыжке из подвала над столом — арка и кубик стола тоже мимо
    const arch = trackOf(piece({ cellar: cellarOf(), arches: [{ id: 3, x0: 36, x1: 42, y: 0 }] }, 90))
    expect(run(step(below(35), ['down'], arch), arch, (k) => k.onGround)).toMatchObject({ status: 'play', y: -D, floor: -1 })
  })

  it('разменял в подвале и выпрыгнул: «5» и «25» полным прыжком — на стол, «100» и «500» — нет; снизу стол не бьёт', () => {
    const cashed = step(swipe(from(21, 100), 3), ['cash'], track)
    expect(cashed).toMatchObject({ floor: -1, unbanked: 0, bank: 200 })
    expect(jump(run(cashed, track, (k) => k.x > 32))).toMatchObject({ y: 0, floor: 0, status: 'play', onGround: true })
    expect(([5, 25, 100, 500] as Nominal[]).map((n) => jump(below(35, UNBANKED[n])).floor)).toEqual([0, 0, -1, -1])
    expect(jump(below(35, 60, { feather: 300 }))).toMatchObject({ y: 0, floor: 0 })
    // Летит вниз по «лечь» — стола для неё нет
    let s = step(below(35), ['down'], track)
    while (s.y < 0.3) s = step(s, [], track)
    expect(landed(step(s, ['lie'], track))).toMatchObject({ y: -D, floor: -1 })
  })

  it('выпрыгнул под преградой — упал обратно, без аварии; снесённая преграда не мешает; из-под пролома — тоже обратно', () => {
    // Прыжок с 35 опускается к столу около 40
    const at = jump(below(35)).x
    const blocked = trackOf(piece({ cellar: cellarOf(), blocks: [die(at - 0.5)] }, 90))
    expect(jump(below(35), blocked)).toMatchObject({ y: -D, floor: -1, status: 'play' })
    expect(jump(below(35, 0, { smashed: [7] }), blocked)).toMatchObject({ y: 0, floor: 0 })
    // Корпусом задевает — тоже мимо
    const near = trackOf(piece({ cellar: cellarOf(), blocks: [die(at + 0.4)] }, 90))
    expect(jump(below(35), near)).toMatchObject({ y: -D, floor: -1, status: 'play' })
    expect(jump(below(22, 0, { smashed: [9] }))).toMatchObject({ y: -D, floor: -1 })
  })

  it('пандус выводит на стол сам; прыжок на пандусе — «100» и «500» встают на стол, жизнь цела', () => {
    for (const steps of [0, 20_000]) {
      for (const n of [5, 25, 100, 500] as Nominal[]) {
        expect(run(below(40, UNBANKED[n], { steps }), track, (k) => k.x > 60)).toMatchObject({ status: 'play', y: 0, floor: 0, onGround: true })
        for (let x = 49; x < 58; x += 0.5) {
          const y = x < 50 ? -D : (-D * (58 - x)) / 8
          const s = jump(below(x, UNBANKED[n], { y, steps }))
          expect({ n, x, status: s.status }).toEqual({ n, x, status: 'play' })
          expect(run(s, track, (k) => k.x > 70)).toMatchObject({ status: 'play', y: 0, floor: 0 })
        }
      }
    }
    expect(jump(below(56, 150, { y: (-D * 2) / 8 }))).toMatchObject({ y: 0, floor: 0 })
  })

  it('внизу «лечь» — плашмя, кубик — авария, «500» сносит стопку, щит разбивает; тумана и провала нет', () => {
    expect(step(below(), ['lie'], track)).toMatchObject({ floor: -1, onGround: true, y: -D, flat: ROLL_FLAT_STEPS - 1 })
    const low = trackOf(piece({ cellar: cellarOf({ blocks: [die(40, -D)] }) }, 90))
    expect(run(below(35, 150), low, (k) => k.x > 42)).toMatchObject({ status: 'over', cause: 'crash' })
    expect(run(below(35, 0, { shield: 180 }), low, (k) => k.x > 42)).toMatchObject({ status: 'play', smashed: [7], floor: -1 })
    const stack: Block = { id: 8, kind: 'stack2', x0: 40, x1: 41.4, y: -D, h: 1.6, floors: 2 }
    expect(run(below(35, 150), trackOf(piece({ cellar: cellarOf({ blocks: [stack] }) }, 90)), (k) => k.x > 42)).toMatchObject({ status: 'play', smashed: [8] })
  })

  it('мелочь — своя на каждом этаже; «Магнит» достаёт и соседний', () => {
    const rich = trackOf(piece({ cellar: cellarOf(), coins: [{ id: 1, x: 40, y: 0.5 }, { id: 2, x: 42, y: 0.5 - D }] }, 90))
    const past = (k: RollState) => k.x > 45
    expect(run(from(35, 0), rich, past).taken).toEqual([1])
    expect(run(below(35), rich, past).taken).toEqual([2])
    expect(run(from(35, 0, { magnet: 300 }), rich, past).coins).toBe(2)
  })

  it('переигранная запись равна живому состоянию — в проломе, внизу, после размена и прыжка на стол', () => {
    const seed = 0xce11
    const t = makeTrack(seed, true)
    const bot = makeBot(t, Infinity, 'down')
    let s = startRun(seed, true)
    const log: RollLog = []
    const go = (events: RollEvent[]) => {
      for (const e of events) log.push([s.steps, e])
      s = step(s, events, t)
      if (s.floor === -1 && s.steps % 5 === 0) expect(parseRoll(JSON.parse(JSON.stringify(toSaved(s, log))), t)?.state).toEqual(s)
    }
    while (s.status === 'play' && s.floor !== -1 && s.x < t.start(40)) go(bot(s))
    expect(s).toMatchObject({ floor: -1, status: 'play' })
    while (!s.onGround) go([])
    go(['cash'])
    for (let k = 0; k < 10; k++) go([])
    go(['down'])
    while (s.status === 'play' && !s.onGround) go([])
    expect(s.status).toBe('play')
    expect(parseRoll(JSON.parse(JSON.stringify(toSaved(s, log))))?.state).toEqual(s)
  })
})

// ─── Уровень дня (Р-11, Р-30) ────────────────────────────────────────────────────────────────────

describe('уровень дня', () => {
  const day = '20261221'
  const seed = dailySeed(day)
  // Куски трассы без находимых бонусов — что видит каждый в этот день
  const pieces = (track: Track, n = 40) => Array.from({ length: n }, (_, i) => ({ ...track.piece(i), found: null, shelfFound: null }))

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
      daily: { day, line: 'Потехе час · Катись, фишка · 21.12 · банк 340 · правила 8' },
    })
    const plain: RollState = { ...s, bonuses: false }
    expect(rollResult(plain, { day, counted: true })).toEqual({
      walletDelta: 113,
      score: 340,
      variant: 'без бонусов #2',
      daily: { day, line: 'Потехе час · Катись, фишка · 21.12 · банк 340 · без бонусов · правила 8' },
    })
    expect(rollShareLine('20270105', 0, true)).toBe(`Потехе час · Катись, фишка · 05.01 · банк 0 · правила ${ROLL_RULES}`)
  })

  it('повтор — без фишек, рекорда и зачёта', () => {
    const s: RollState = { ...startRun(seed, true), status: 'over', cause: 'crash', bank: 340 }
    expect(rollResult(s, { day, counted: false })).toEqual({ walletDelta: 0 })
  })
})
