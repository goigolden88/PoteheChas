// «Катись, фишка» (Р-28): простой игрок для бот-теста (02-Архитектура, «Игры с движением»). Смотрит вперёд по трассе
// тем же шагом step: если без нажатий впереди авария — прыгает с полным удержанием (в миг, после которого больше
// разбега до следующей преграды), под аркой ложится; не выходит на нынешнем номинале — меняет. Несданного
// ROLL_BOT_CASH и больше — меняет, когда катится по опоре и после размена жив ещё ROLL_BOT_CASH_STEPS шагов (Р-31).
// Бонусов не покупает (Р-29).
import { ROLL_BOT_CASH, ROLL_BOT_CASH_STEPS, ROLL_BOT_LOOK, ROLL_BOT_SETTLE, ROLL_DT, ROLL_GRAVITY } from './config'
import { ROLL_HOLD_STEPS, jumpSpeed, nominalOf, speedOf, step, startRun, type RollEvent, type RollLog, type RollState } from './rules'
import type { Track } from './track'

type Plan = { now: RollEvent[]; delay: number }

// Прогон без нажатий (кроме плана) до limit шагов: где кончился и жив ли
function simulate(s0: RollState, track: Track, plan: Plan | null, limit: number, until?: (s: RollState) => boolean): RollState {
  let s = s0
  for (let k = 0; k < limit && s.status === 'play'; k++) {
    const events = plan && k === plan.delay ? plan.now : []
    const pressed = plan && plan.now.includes('down') ? plan.delay : -1
    s = step(s, pressed >= 0 && k === pressed + ROLL_HOLD_STEPS ? [...events, 'up'] : events, track)
    if (until && until(s)) break
  }
  return s
}

// Годность плана: −1 — фишка не дожила до опоры за местом аварии; иначе — сколько шагов (до ROLL_BOT_SETTLE) она
// катится без нажатий после приземления: больше — больше разбега перед следующей преградой (на ступенях — прыгать
// раньше, над одиночной преградой — как можно позже с полным разбегом)
function quality(s0: RollState, track: Track, plan: Plan, dangerX: number): number {
  let landed = -1
  const end = simulate(s0, track, plan, ROLL_BOT_LOOK * 2, (s) => {
    if (landed < 0 && s.x > dangerX + 1 && s.onGround && s.status === 'play') landed = s.steps
    return landed >= 0 && s.steps >= landed + ROLL_BOT_SETTLE
  })
  if (landed < 0) return -1
  return end.status === 'play' ? ROLL_BOT_SETTLE : end.steps - 1 - landed
}

export type Bot = (s: RollState) => RollEvent[]

// cashFrom — со скольких несданных меняет
export function makeBot(track: Track, cashFrom = ROLL_BOT_CASH): Bot {
  let safeUntil = -1
  let releaseAt = -1
  let danger: { step: number; x: number } | null = null

  return (s) => {
    const out: RollEvent[] = []
    if (releaseAt === s.steps) {
      out.push('up')
      releaseAt = -1
    }
    if (s.status !== 'play') return out
    if (s.unbanked >= cashFrom && s.onGround && simulate(s, track, { now: ['cash'], delay: 0 }, ROLL_BOT_CASH_STEPS).status === 'play') {
      safeUntil = -1
      danger = null
      return [...out, 'cash']
    }
    if (s.steps <= safeUntil) return out
    if (!danger || danger.step <= s.steps) {
      const end = simulate(s, track, null, ROLL_BOT_LOOK)
      if (end.status === 'play') {
        safeUntil = s.steps + ROLL_BOT_LOOK / 2
        danger = null
        return out
      }
      danger = { step: end.steps, x: end.x }
    }
    // Впереди авария. Прыжок с места дальше полёта — рано. План — сейчас, если шагом позже он хуже
    const v = speedOf(s)
    const reach = v * ((2 * jumpSpeed(nominalOf(s.unbanked))) / ROLL_GRAVITY) + 2
    const plans: RollEvent[][] = [['down'], ['lie']]
    if (s.unbanked > 0) plans.push(['cash', 'down'], ['cash', 'lie'], ['cash'])
    for (const now of plans) {
      if (now.includes('down') && danger.x - s.x > reach) continue
      const q = quality(s, track, { now, delay: 0 }, danger.x)
      if (q < 0) continue
      if (quality(s, track, { now, delay: 1 }, danger.x) >= q) return out // шагом позже не хуже — ждём
      if (now.includes('down')) releaseAt = s.steps + ROLL_HOLD_STEPS
      safeUntil = -1
      danger = null
      return [...out, ...now]
    }
    return out
  }
}

// Итог бота на зерне: прожито, собрано, разменов, банк, скорость в конце, журнал нажатий; coinSteps — на каком шаге
// собрана каждая мелкая фишка по порядку (coinSteps[19] — двадцатая); fogSteps — на каком шаге фишка въехала в каждый
// туман (Р-32)
export type BotRun = { state: RollState; log: RollLog; seconds: number; coinsAt: number; coinSteps: number[]; fogSteps: number[] }

// Бот играет seconds игрового времени (или до аварии); coinsAt — собрано за первые atSeconds; bonuses — забег с
// бонусами (трасса — с находимыми; бот их подбирает, если по пути, но ничего не покупает); cashFrom — со скольких
// несданных меняет
export function runBot(seed: number, track: Track, seconds: number, atSeconds = seconds, bonuses = false, cashFrom = ROLL_BOT_CASH): BotRun {
  const bot = makeBot(track, cashFrom)
  let s = startRun(seed, bonuses)
  const log: RollLog = []
  const total = Math.round(seconds / ROLL_DT)
  const at = Math.round(atSeconds / ROLL_DT)
  let coinsAt = 0
  const coinSteps: number[] = []
  const fogSteps: number[] = []
  let fogPiece = -1 // кусок последнего тумана, в который въехали
  for (let i = 0; i < total && s.status === 'play'; i++) {
    const events = bot(s)
    for (const e of events) log.push([s.steps, e])
    s = step(s, events, track)
    if (s.steps <= at) coinsAt = s.coins
    while (coinSteps.length < s.coins) coinSteps.push(s.steps)
    const p = track.indexAt(s.x)
    const fog = track.piece(p).fog
    if (fog && p !== fogPiece && s.x - track.start(p) >= fog.x0) {
      fogPiece = p
      fogSteps.push(s.steps)
    }
  }
  return { state: s, log, seconds: s.steps * ROLL_DT, coinsAt, coinSteps, fogSteps }
}
