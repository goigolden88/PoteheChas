import { describe, expect, it } from 'vitest'
import { makeBot } from './bot'
import { ROLL_BOT_CASH_UP, ROLL_SAFE_SECONDS, ROLL_STEPS_PER_SECOND } from './config'
import {
  ROLL_MAGNET_STEPS,
  ROLL_SAFE_STEPS,
  ROLL_SHOVEL_SHADOW_STEPS,
  abandon,
  parseRoll,
  startRun,
  step,
  toSaved,
  type RollEvent,
  type RollLog,
  type RollState,
} from './rules'
import { makeTrack, trackFrom, type Block, type Cellar, type Found, type Piece, type Track } from './track'

// «Сейф» и «Фальшивка» (Р-36): против каждого монстра на пробных трассах, порядок защит, подбор на полке, запись забега.
// Где лежат на трассе — track.test.ts, прогоны бота со столбцами защит — bot.test.ts, botUp.test.ts, botDown.test.ts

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
const LONG = { safe: 10_000 }
const DECOY = { decoy: 1 }

// Туман 10…25, за ним второй — 60…75
const fogs = trackFrom((i) => (i === 0 ? piece({ fog: { x0: 10, x1: 25 } }, 50) : i === 1 ? { ...piece({ fog: { x0: 10, x1: 25 } }, 50), index: 1 } : { ...piece({}, 40), index: i }))
const oneFog = (s: RollState) => s.x > 26
const twoFogs = (s: RollState) => s.x > 80

// Лопатка: трещина 60…70, пандус 90…98, преграда над подвалом 82
const stack: Block = { id: 7, kind: 'stack1', x0: 82, x1: 83.4, y: 0, h: 0.8, floors: 1 }
const cellar: Cellar = { x0: 59, x1: 98, y: -2.5, ramp: 90, entry: { id: 9, x0: 60, x1: 70, hatch: false }, blocks: [] }
const shovelTrack = trackOf(piece({ cellar, blocks: [stack] }))
const chased = (over: Partial<RollState> = {}) => run(from(30, 100, { heavy: 10_000, ...over }), shovelTrack, (s) => s.shovel > ROLL_SHOVEL_SHADOW_STEPS)
const caught = (over: Partial<RollState> = {}) => run(chased(over), shovelTrack, (s) => s.shovel === 0)

// Кость: та дуга, на которой «25» без защиты теряет 10
const hopperTrack = (phase: number) => trackOf(piece({ hopper: { id: 253, x: 40, y: 0, phase, x0: 24, x1: 44 } }))
const past = (s: RollState) => s.x > 50
const HIT = Array.from({ length: 10 }, (_, k) => k).find((k) => run(from(10, 25), hopperTrack(k), past).eaten > 0)!
const boned = (unbanked: number, over: Partial<RollState> = {}) => run(from(10, unbanked, over), hopperTrack(HIT), past)

describe('подбор на полке', () => {
  const shelfOf = (shelfFound: Found) => trackOf(piece({ shelf: { x0: 10, x1: 50, y: 2.5 }, shelfFound }))
  const found = (kind: Found['kind']): Found => ({ id: 254, kind, x: 20, y: 3 })
  const onShelf = (over: Partial<RollState> = {}) => from(12, 30, { y: 2.5, floor: 1, ...over })
  const picked = (s: RollState) => s.finds > 0

  it(`«Сейф» — ровно ${ROLL_SAFE_SECONDS} с с шага после касания; подобран ещё раз — время заново`, () => {
    const track = shelfOf(found('safe'))
    let s = run(onShelf(), track, picked)
    expect(s).toMatchObject({ safe: ROLL_SAFE_STEPS, decoy: 0, magnet: 0, double: 0, taken: [254] })
    expect(ROLL_SAFE_STEPS).toBe(ROLL_SAFE_SECONDS * ROLL_STEPS_PER_SECOND)
    let k = 0
    for (; s.safe > 0; k++) s = step(s, [], track)
    expect(k).toBe(ROLL_SAFE_STEPS)
    expect(run(onShelf({ safe: 300 }), track, picked).safe).toBe(ROLL_SAFE_STEPS)
  })

  it('«Фальшивка» — один заряд, не копится, без срока', () => {
    const track = shelfOf(found('decoy'))
    const s = run(onShelf(), track, picked)
    expect(s).toMatchObject({ decoy: 1, safe: 0, magnet: 0, double: 0, taken: [254] })
    expect(run(onShelf(DECOY), track, picked).decoy).toBe(1)
    const later = run(s, track, (x) => x.steps > s.steps + 60 * ROLL_STEPS_PER_SECOND)
    expect(later.decoy).toBe(1)
  })

  it('«Магнит» и «Двойной прыжок» на полке — как были', () => {
    expect(run(onShelf(), shelfOf(found('magnet')), picked)).toMatchObject({ magnet: ROLL_MAGNET_STEPS, double: 0, safe: 0, decoy: 0 })
    expect(run(onShelf(), shelfOf(found('double')), picked)).toMatchObject({ magnet: 0, double: 1, safe: 0, decoy: 0 })
  })
})

describe('«Сейф»', () => {
  it('туман не берёт; кончился посреди тумана — берёт только за остаток пути; подобран посередине — остаток цел', () => {
    expect(run(from(1, 80, LONG), fogs, oneFog)).toMatchObject({ unbanked: 80, eaten: 0, lost: 0 })
    // На входе 80 — полный проход съел бы 16, половина — 8
    const steps = run(from(1, 80), fogs, (s) => s.x >= 17.5).steps
    expect(run(from(1, 80, { safe: steps }), fogs, oneFog)).toMatchObject({ unbanked: 72, eaten: 8 })
    const half = run(from(1, 80), fogs, (s) => s.x >= 17.5)
    expect(run({ ...half, ...LONG }, fogs, oneFog)).toMatchObject({ unbanked: 72, eaten: 8 })
  })

  it('лопатка догнала — уходит ни с чем: без потери, без +10 и обломков, счёт «100» заново', () => {
    expect(caught()).toMatchObject({ unbanked: 50, eaten: 50 })
    expect(caught(LONG)).toMatchObject({ status: 'play', unbanked: 100, eaten: 0, lost: 0, wreck: null, heavy: 0, shovel: 0 })
    // Кончился раньше, чем догнала, — забрала половину
    expect(caught({ safe: 100 })).toMatchObject({ unbanked: 50, eaten: 50 })
  })

  it('кость пролетает: без потери и без +5, второй раз не берёт; «100» под «Сейфом» сносит её как обычно', () => {
    expect(boned(25)).toMatchObject({ unbanked: 15, eaten: 10 })
    expect(boned(25, LONG)).toMatchObject({ unbanked: 25, eaten: 0, wreck: null, smashed: [253], hopper: 0 })
    // «Сейф» кончился сразу после касания — та же кость уже не берёт
    const touch = run(from(10, 25, LONG), hopperTrack(HIT), (s) => s.smashed.length > 0)
    expect(run({ ...touch, safe: 0 }, hopperTrack(HIT), past)).toMatchObject({ unbanked: 25, eaten: 0 })
    expect(boned(60, LONG)).toMatchObject({ unbanked: 65, eaten: 0 })
  })

  it('от аварии и провала не спасает: несданное сгорает', () => {
    const wall = trackOf(piece({ blocks: [{ id: 5, kind: 'die', x0: 20, x1: 21, y: 0, h: 1, floors: 0 }] }))
    expect(run(from(1, 40, { ...LONG, ...DECOY }), wall, past)).toMatchObject({ status: 'over', cause: 'crash', burned: 40, unbanked: 0 })
    const pit = trackOf(
      piece({
        ground: [
          { x0: 0, x1: 20, y0: 0, y1: 0, pit: false },
          { x0: 20, x1: 24, y0: 0, y1: 0, pit: true },
          { x0: 24, x1: 140, y0: 0, y1: 0, pit: false },
        ],
      }),
    )
    expect(run(from(1, 40, { ...LONG, ...DECOY }), pit, past)).toMatchObject({ status: 'over', cause: 'fall', burned: 40 })
    expect(abandon(from(1, 40, LONG))).toMatchObject({ burned: 40, unbanked: 0 })
  })
})

describe('«Фальшивка»', () => {
  it('туман берёт её вместо первой же фишки и до своего конца не ест; следующий — ест', () => {
    const one = run(from(1, 60, DECOY), fogs, oneFog)
    expect(one).toMatchObject({ unbanked: 60, eaten: 0, lost: 0, decoy: 0 })
    expect(run(from(1, 60, DECOY), fogs, twoFogs)).toMatchObject({ unbanked: 48, eaten: 12, decoy: 0 })
    // Спрыгнул с полки посреди тумана — то же: дальше этот туман не берёт
    const half = run(from(1, 60), fogs, (s) => s.x >= 17.5)
    expect(half.eaten).toBe(6)
    expect(run({ ...half, ...DECOY }, fogs, oneFog)).toMatchObject({ unbanked: 54, eaten: 6, decoy: 0 })
  })

  it('верхом над туманом не тратится', () => {
    const track = trackOf(piece({ shelf: { x0: 5, x1: 50, y: 2.5 }, fog: { x0: 15, x1: 30 } }))
    expect(run(from(8, 50, { y: 2.5, floor: 1, ...DECOY }), track, (s) => s.x > 40)).toMatchObject({ decoy: 1, eaten: 0 })
  })

  it('лопатка уезжает с ней: без потери, без +10; провалился от неё — разбилась, заряд цел', () => {
    expect(caught(DECOY)).toMatchObject({ unbanked: 100, eaten: 0, lost: 0, wreck: null, decoy: 0, shovel: 0, heavy: 0 })
    const strike = (s: RollState): RollEvent[] => (s.onGround && s.floor === 0 && s.x > 62 && s.x < 68 ? ['down', 'lie', 'up'] : [])
    const fell = run(chased(DECOY), shovelTrack, (s) => s.shovel === 0, strike)
    expect(fell).toMatchObject({ unbanked: 110, decoy: 1, wreck: { kind: 'shovel' } })
  })

  it('кость пролетает с ней: без потери, без +5', () => {
    expect(boned(25, DECOY)).toMatchObject({ unbanked: 25, eaten: 0, wreck: null, decoy: 0, hopper: 0 })
  })

  it('«5» монстры не трогают — заряд цел; тяжёлая сносит кость сама — тоже', () => {
    expect(run(from(1, 19, DECOY), fogs, twoFogs)).toMatchObject({ unbanked: 19, decoy: 1 })
    expect(boned(19, DECOY)).toMatchObject({ unbanked: 19, decoy: 1 })
    for (const unbanked of [60, 150]) expect(boned(unbanked, DECOY)).toMatchObject({ unbanked: unbanked + 5, decoy: 1 })
  })
})

describe('порядок: «Щит», «Сейф», «Фальшивка»', () => {
  const shield = { shield: 10_000 }

  it('под «Щитом» — награда как обычно, заряд цел', () => {
    const over = { ...shield, ...LONG, ...DECOY }
    expect(run(from(1, 60, over), fogs, oneFog)).toMatchObject({ unbanked: 60, decoy: 1 })
    expect(caught(over)).toMatchObject({ unbanked: 110, decoy: 1, wreck: { kind: 'shovel' } })
    expect(boned(25, over)).toMatchObject({ unbanked: 30, decoy: 1 })
  })

  it('под «Сейфом» заряд цел; «Сейф» кончился посреди тумана — остаток берёт на себя «Фальшивка»', () => {
    const over = { ...LONG, ...DECOY }
    expect(run(from(1, 60, over), fogs, twoFogs)).toMatchObject({ unbanked: 60, decoy: 1 })
    expect(caught(over)).toMatchObject({ unbanked: 100, decoy: 1, wreck: null })
    expect(boned(25, over)).toMatchObject({ unbanked: 25, decoy: 1 })
    const steps = run(from(1, 80), fogs, (s) => s.x >= 17.5).steps
    expect(run(from(1, 80, { safe: steps, ...DECOY }), fogs, oneFog)).toMatchObject({ unbanked: 80, eaten: 0, decoy: 0 })
  })
})

describe('в забеге', () => {
  it('переигранная запись равна живому состоянию — под «Сейфом», с «Фальшивкой» и после того, как её взяли', () => {
    const seen = { safe: 0, decoy: 0, spent: 0 }
    for (let seed = 1; seed <= 12 && Object.values(seen).some((n) => n === 0); seed++) {
      const track = makeTrack(seed, true)
      const bot = makeBot(track, ROLL_BOT_CASH_UP, 'up')
      const log: RollLog = []
      let s = startRun(seed, true)
      while (s.status === 'play' && s.steps < 120 * ROLL_STEPS_PER_SECOND) {
        const before = s
        const events = bot(s)
        for (const e of events) log.push([s.steps, e])
        s = step(s, events, track)
        const what = s.safe === 100 ? 'safe' : s.decoy > before.decoy ? 'decoy' : s.decoy < before.decoy ? 'spent' : null
        if (!what || seen[what]) continue
        seen[what]++
        expect(parseRoll(JSON.parse(JSON.stringify(toSaved(s, log))))?.state).toEqual(s)
      }
    }
    expect(seen).toEqual({ safe: 1, decoy: 1, spent: 1 })
  })

  it('без бонусов на трассе нет ни того ни другого', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const track = makeTrack(seed)
      for (let i = 0; i < 60; i++) expect([track.piece(i).found, track.piece(i).shelfFound]).toEqual([null, null])
    }
  })
})
