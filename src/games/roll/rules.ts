// «Катись, фишка» (Р-09, Р-28): правила — чистые функции. Шаг игры step — один постоянный шаг времени ROLL_DT
// (02-Архитектура, «Игры с движением»); в шаге — только + − × ÷, Math.floor, min, max, sqrt: при переигрывании на
// том же устройстве итог тот же до последнего знака. Числа — config.ts, трасса — track.ts.
import type { GameResult } from '../types'
import { rollReward } from '../rewards'
import {
  ROLL_ARCH,
  ROLL_BOOST_DECAY,
  ROLL_BOOST_MAX,
  ROLL_CASH_RATE,
  ROLL_CLIMB,
  ROLL_COIN_REACH,
  ROLL_DIVE_SPEED,
  ROLL_DOWNHILL,
  ROLL_DT,
  ROLL_FALL,
  ROLL_FLAT_HEIGHT,
  ROLL_FLAT_SECONDS,
  ROLL_FOLLOW,
  ROLL_GRAVITY,
  ROLL_HOLD_MS,
  ROLL_JUMP_HEIGHT,
  ROLL_JUMP_SHARE,
  ROLL_MAX_STEPS,
  ROLL_NOMINALS,
  ROLL_NOMINAL_FROM,
  ROLL_RULES,
  ROLL_SMASH_FLOORS,
  ROLL_SPEED_GROWTH,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
  ROLL_STEPS_PER_SECOND,
  ROLL_TAP_SHARE,
  ROLL_UPHILL,
  ROLL_VARIANT,
  type Nominal,
} from './config'
import { ROLL_ID_SPAN, makeTrack, type Block, type Piece, type Track } from './track'

// События шага — нажатия: «прижал» и «отпустил» (прыжок, держать — выше), «лечь» (свайп вниз), «разменять»
export type RollEvent = 'down' | 'up' | 'lie' | 'cash'
export const ROLL_EVENTS: readonly RollEvent[] = ['down', 'up', 'lie', 'cash']

// Отчего кончился забег: врезался, упал в провал, «Закончить забег»
export type RollCause = 'crash' | 'fall' | 'quit'

// Состояние забега. Положение — x (по трассе) и y (низ фишки) в диаметрах, vy — скорость вверх; boost — добавка к
// скорости от горок; holding / held / cut — палец прижат, шагов с прыжка, отпущен рано (вверх летит тяжелее);
// flat — шагов плашмя осталось, dive — лечь при касании; unbanked — несданное, bank — банк забега, burned —
// сгорело при аварии; coins — мелких фишек собрано, cashOuts — разменов; taken и smashed — номера собранных фишек
// и снесённых преград (ближних кусков)
export type RollState = {
  seed: number
  steps: number
  status: 'play' | 'over'
  cause: RollCause | null
  x: number
  y: number
  vy: number
  onGround: boolean
  slope: number
  boost: number
  holding: boolean
  held: number
  cut: boolean
  flat: number
  dive: boolean
  unbanked: number
  bank: number
  burned: number
  coins: number
  cashOuts: number
  taken: number[]
  smashed: number[]
}

// Шагов «держать — выше» и плашмя
export const ROLL_HOLD_STEPS = Math.round((ROLL_HOLD_MS * ROLL_STEPS_PER_SECOND) / 1000)
export const ROLL_FLAT_STEPS = Math.round(ROLL_FLAT_SECONDS * ROLL_STEPS_PER_SECOND)

export function startRun(seed: number): RollState {
  return {
    seed: seed >>> 0,
    steps: 0,
    status: 'play',
    cause: null,
    x: 1,
    y: 0,
    vy: 0,
    onGround: true,
    slope: 0,
    boost: 0,
    holding: false,
    held: 0,
    cut: false,
    flat: 0,
    dive: false,
    unbanked: 0,
    bank: 0,
    burned: 0,
    coins: 0,
    cashOuts: 0,
    taken: [],
    smashed: [],
  }
}

// Номинал фишки-героя от несданного
export function nominalOf(unbanked: number): Nominal {
  let n: Nominal = 5
  for (const k of ROLL_NOMINALS) if (unbanked >= ROLL_NOMINAL_FROM[k]) n = k
  return n
}

// Высота прыжка с полным удержанием и скорость прыжка вверх
export const jumpHeight = (n: Nominal): number => ROLL_JUMP_HEIGHT * ROLL_JUMP_SHARE[n]
export const jumpSpeed = (n: Nominal): number => Math.sqrt(2 * ROLL_GRAVITY * jumpHeight(n))

// Скорость от времени: растёт от старта до предела
export const baseSpeed = (steps: number): number => Math.min(ROLL_SPEED_MAX, ROLL_SPEED_START + ROLL_SPEED_GROWTH * steps * ROLL_DT)

// Скорость сейчас: от времени и горок, не ниже старта и не выше предела
export const speedOf = (s: RollState): number => Math.max(ROLL_SPEED_START, Math.min(ROLL_SPEED_MAX, baseSpeed(s.steps) + s.boost))

// Высота фишки: на ребре — диаметр, плашмя — ROLL_FLAT_HEIGHT
export const heightOf = (s: Pick<RollState, 'flat'>): number => (s.flat > 0 ? ROLL_FLAT_HEIGHT : 1)

// «Разменять»: банк += ⌊несданное × множитель номинала⌋, несданное — 0, фишка снова «5». Нечего — без изменений
export function cashOut(s: RollState): RollState {
  if (s.status !== 'play' || s.unbanked <= 0) return s
  const [num, den] = ROLL_CASH_RATE[nominalOf(s.unbanked)]
  return { ...s, bank: s.bank + Math.floor((s.unbanked * num) / den), unbanked: 0, cashOuts: s.cashOuts + 1 }
}

// Конец забега: несданное сгорело
function ended(s: RollState, cause: RollCause): RollState {
  return { ...s, status: 'over', cause, burned: s.burned + s.unbanked, unbanked: 0 }
}

// «Закончить забег» с паузы — тот же итог, что авария сейчас
export function abandon(s: RollState): RollState {
  return s.status === 'play' ? ended(s, 'quit') : s
}

// Итог для finish: банк забега — в кошелёк и в рекорд (вариант «без бонусов»)
export function rollResult(s: RollState): GameResult {
  return { walletDelta: rollReward(s.bank), score: s.bank, variant: ROLL_VARIANT }
}

// ─── Трасса под фишкой ───────────────────────────────────────────────────────────────────────────

type Spot = { piece: Piece; lx: number }

function spotAt(track: Track, x: number): Spot {
  const i = track.indexAt(x)
  return { piece: track.piece(i), lx: x - track.start(i) }
}

// Высота земли куска в точке (null — провал)
function terrainAt(p: Piece, lx: number): number | null {
  for (const g of p.ground) {
    if (lx >= g.x0 && lx < g.x1) return g.pit ? null : g.y0 + ((g.y1 - g.y0) * (lx - g.x0)) / (g.x1 - g.x0)
  }
  return 0
}

// Опора под серединой фишки: земля или верх несснесённой преграды (block — она)
function surfaceAt(spot: Spot, smashed: readonly number[]): { y: number | null; block: Block | null } {
  let y = terrainAt(spot.piece, spot.lx)
  let block: Block | null = null
  for (const b of spot.piece.blocks) {
    if (spot.lx >= b.x0 && spot.lx < b.x1 && !smashed.includes(b.id) && (y === null || b.y + b.h > y)) {
      y = b.y + b.h
      block = b
    }
  }
  return { y, block }
}

export const inLoop = (track: Track, x: number): boolean => {
  const { piece, lx } = spotAt(track, x)
  return piece.loop !== null && lx >= piece.loop.x0 && lx < piece.loop.x1
}

// Сносит ли фишка номинала n преграду: только стопку карт не выше своих этажей
export const canSmash = (b: Block, n: Nominal): boolean => b.floors > 0 && b.floors <= ROLL_SMASH_FLOORS[n]

// Номер в список, без номеров кусков позади (дальше одного)
function withId(ids: readonly number[], id: number, piece: number): number[] {
  const from = (piece - 1) * ROLL_ID_SPAN
  return [...ids.filter((k) => k >= from), id]
}

// ─── Нажатия ─────────────────────────────────────────────────────────────────────────────────────

function press(s: RollState, e: RollEvent, looping: boolean): RollState {
  if (e === 'cash') return cashOut(s)
  if (e === 'up') {
    if (!s.holding) return s
    const cut = s.cut || (!s.onGround && s.vy > 0 && s.held < ROLL_HOLD_STEPS)
    return { ...s, holding: false, cut }
  }
  if (looping) return s // петля проходится сама
  if (e === 'down') {
    if (!s.onGround) return s
    return { ...s, onGround: false, vy: jumpSpeed(nominalOf(s.unbanked)), holding: true, held: 0, cut: false, flat: 0, slope: 0 }
  }
  // 'lie': на столе — плашмя; в воздухе — быстрее вниз и плашмя при касании
  if (s.onGround) return { ...s, flat: ROLL_FLAT_STEPS }
  return { ...s, vy: Math.min(s.vy, -ROLL_DIVE_SPEED), dive: true, cut: false }
}

// ─── Шаг ─────────────────────────────────────────────────────────────────────────────────────────

// Один шаг времени: нажатия этого шага по порядку, движение, столкновения, мелкие фишки
export function step(state: RollState, events: readonly RollEvent[], track: Track): RollState {
  if (state.status !== 'play') return state
  let s = state
  const looping = inLoop(track, s.x)
  for (const e of events) s = press(s, e, looping)

  const n = nominalOf(s.unbanked)
  const v = speedOf(s)
  const dx = v * ROLL_DT
  const x = s.x + dx
  const spot = spotAt(track, x)
  let { y, vy, onGround, slope, smashed, flat, dive, cut, held } = s
  let cause: RollCause | null = null

  if (inLoop(track, x)) {
    // Петля: фишка идёт по ней сама, ввод не действует
    y = surfaceAt(spot, smashed).y ?? 0
    vy = 0
    onGround = true
    slope = 0
    flat = 0
    dive = false
    cut = false
  } else {
    if (onGround) {
      let surf = surfaceAt(spot, smashed)
      while (surf.y !== null && surf.y > y + dx * ROLL_FOLLOW + ROLL_CLIMB) {
        if (surf.block && canSmash(surf.block, n)) {
          smashed = withId(smashed, surf.block.id, spot.piece.index)
          surf = surfaceAt(spot, smashed)
        } else {
          cause = 'crash'
          break
        }
      }
      if (!cause) {
        if (surf.y === null || surf.y < y - dx * ROLL_FOLLOW) {
          onGround = false // обрыв, край стола, конец трамплина — дальше по воздуху
          vy = slope * v
        } else {
          slope = Math.max(-ROLL_FOLLOW, Math.min(ROLL_FOLLOW, (surf.y - y) / dx))
          y = surf.y
        }
      }
    }
    if (!cause && !onGround) {
      const g = cut && vy > 0 ? ROLL_GRAVITY / ROLL_TAP_SHARE : ROLL_GRAVITY
      const ny = y + vy * ROLL_DT - (g * ROLL_DT * ROLL_DT) / 2
      vy -= g * ROLL_DT
      let surf = surfaceAt(spot, smashed)
      for (;;) {
        if (surf.y === null || ny > surf.y) {
          y = ny
          break
        }
        if (y >= surf.y - ROLL_CLIMB) {
          // Приземлился
          y = surf.y
          vy = 0
          onGround = true
          slope = 0
          cut = false
          if (dive) {
            flat = ROLL_FLAT_STEPS
            dive = false
          }
          break
        }
        if (surf.block && canSmash(surf.block, n)) {
          smashed = withId(smashed, surf.block.id, spot.piece.index)
          surf = surfaceAt(spot, smashed)
          continue
        }
        cause = 'crash' // врезался в бок
        break
      }
      if (!cause && y < -ROLL_FALL) cause = 'fall'
    }
  }

  // Арка: просвет снизу — только плашмя
  const h = flat > 0 ? ROLL_FLAT_HEIGHT : 1
  if (!cause) {
    for (const a of spot.piece.arches) {
      if (spot.lx >= a.x0 && spot.lx < a.x1 && y + h > a.y + ROLL_ARCH.gap / 10 && y < a.y + ROLL_ARCH.top / 10) cause = 'crash'
    }
  }

  // Мелкие фишки: коснулся — +1 несданного
  let { taken, unbanked, coins } = s
  const cy = y + h / 2
  for (const c of spot.piece.coins) {
    const ddx = c.x - spot.lx
    const ddy = c.y - cy
    if (ddx * ddx + ddy * ddy <= ROLL_COIN_REACH * ROLL_COIN_REACH && !taken.includes(c.id)) {
      taken = withId(taken, c.id, spot.piece.index)
      unbanked += 1
      coins += 1
    }
  }

  // Горки: под горку разгон, в горку потеря (тяжёлая — сильнее); добавка гаснет
  let boost = s.boost
  if (onGround) boost -= slope * (slope < 0 ? ROLL_DOWNHILL[n] : ROLL_UPHILL[n]) * ROLL_DT
  boost -= boost * ROLL_BOOST_DECAY * ROLL_DT
  boost = Math.max(-ROLL_BOOST_MAX, Math.min(ROLL_BOOST_MAX, boost))

  if (s.holding) held += 1
  if (flat > 0) flat -= 1

  const next: RollState = { ...s, steps: s.steps + 1, x, y, vy, onGround, slope, boost, held, cut, flat, dive, unbanked, coins, taken, smashed }
  return cause ? ended(next, cause) : next
}

// ─── Запись забега ───────────────────────────────────────────────────────────────────────────────

// Журнал нажатий: [шаг, событие] по порядку шагов
export type RollLog = [number, RollEvent][]

// Запись 'game:roll' (state договора): версия правил, зерно трассы, шагов прошло, журнал нажатий. Положение и
// скорость в запись не идут — восстанавливаются переигрыванием step с того же зерна
export type SavedRoll = { rules: number; seed: number; steps: number; events: RollLog }

export function toSaved(s: RollState, log: RollLog): SavedRoll {
  return { rules: ROLL_RULES, seed: s.seed, steps: s.steps, events: log.map(([k, e]) => [k, e]) }
}

// Переигрывание: steps шагов с зерна seed по журналу
export function replay(seed: number, steps: number, log: RollLog, track: Track = makeTrack(seed)): RollState {
  let s = startRun(seed)
  let k = 0
  for (let i = 0; i < steps && s.status === 'play'; i++) {
    const events: RollEvent[] = []
    while (k < log.length && log[k][0] === i) events.push(log[k++][1])
    s = step(s, events, track)
  }
  return s
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

// Запись забега прежних правил: объект без версии или с версией меньше нынешней — не доигрывается, экран пишет,
// что забег сброшен. Версия больше нынешней или испорчена — просто забега нет
export function staleRoll(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { rules } = value as { rules?: unknown }
  return rules === undefined || (isInt(rules) && rules < ROLL_RULES)
}

// Разбор записи: версия — нынешняя, зерно — 32 бита, шагов — не больше ROLL_MAX_STEPS, журнал — по порядку шагов
// (каждый меньше steps), события знакомые, забег по переигрыванию не окончен. Иное — забега нет (null)
export function parseRoll(value: unknown, track?: Track): { state: RollState; log: RollLog } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Partial<Record<keyof SavedRoll, unknown>>
  if (v.rules !== ROLL_RULES) return null
  const { seed, steps, events } = v
  if (!isInt(seed) || seed < 0 || seed > 0xffff_ffff) return null
  if (!isInt(steps) || steps < 0 || steps > ROLL_MAX_STEPS) return null
  if (!Array.isArray(events)) return null
  const log: RollLog = []
  let last = 0
  for (const entry of events) {
    if (!Array.isArray(entry) || entry.length !== 2) return null
    const [k, e] = entry as unknown[]
    if (!isInt(k) || k < last || k >= steps || !ROLL_EVENTS.includes(e as RollEvent)) return null
    log.push([k, e as RollEvent])
    last = k
  }
  const state = replay(seed, steps, log, track ?? makeTrack(seed))
  return state.status === 'play' ? { state, log } : null
}
