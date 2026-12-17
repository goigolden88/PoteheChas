// План полёта (Р-17) — чистые функции: какие элементы летят, с какой задержкой и сколько. Проигрывает план
// экран (src/anim/fly.ts); здесь — только время. Раздача: карты вылетают по очереди через шаг ANIM_CARD_STEP;
// вся раздача — не дольше ANIM_DEAL_MAX: не влезает — шаг короче, полёт тот же.
//
// Источник: Magic_Fishki, main c036a04 — src/calc/dealAnimation.ts, строки 1–50 (план раздачи и время), по
// описанию задачи #13 (сам файл исполнителю был недоступен); числа — свои, в src/config.ts. Копия приёма,
// Ш-219 Штаба: правка в «Фишках» сюда сама не дойдёт.
import { ANIM_CARD_FLY, ANIM_CARD_STEP, ANIM_DEAL_MAX } from '../config'

// Полёт одного элемента: ключ — значение его data-fly, задержка и длительность — мс от начала плана
export type Flight = { key: string; delay: number; duration: number }

export type FlightTiming = { duration: number; step: number; max: number }

export const CARD_TIMING: FlightTiming = { duration: ANIM_CARD_FLY, step: ANIM_CARD_STEP, max: ANIM_DEAL_MAX }

// Полёты по порядку ключей: первый — сразу, каждый следующий — через шаг; конец последнего — не позже max
export function planFlights(keys: string[], timing: FlightTiming = CARD_TIMING): Flight[] {
  const { duration, step, max } = timing
  const room = Math.max(0, max - duration) // на все шаги раздачи
  const gap = keys.length > 1 ? Math.min(step, Math.floor(room / (keys.length - 1))) : 0
  return keys.map((key, i) => ({ key, delay: i * gap, duration }))
}

// Когда сядет последний: мс от начала плана; пустой план — 0
export function flightsEnd(flights: Flight[]): number {
  return flights.reduce((end, f) => Math.max(end, f.delay + f.duration), 0)
}
