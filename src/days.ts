// Кошелёк по дням (Р-25): запись 'days' — { 'ГГГГММДД': { net, end } }. Чистые функции; пишет только главная
// (src/app.tsx) той же транзакцией, что 'wallet': ставка, итог партии, «Пополнить».
// net — итог дня: выплаты минус ставки окончённых в этот день партий (у приносящих — принесённое);
// «Пополнить» в него не входит. end — кошелёк после последней записи дня.
// День — местная дата устройства на момент записи (localDay, как 'since' статистики): часы перевели назад
// или сменился пояс — запись идёт в день по часам телефона, порядок — по датам.
// До выкатки дней нет: задним числом не придумываются
import { STATS_DAYS_KEPT } from './config'
import { isDay } from './games/stats'

export const DAYS_KEY = 'days'

export type Day = { net: number; end: number }
export type Days = Record<string, Day>

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

// Последние kept дат (по порядку дат), старые — отброшены
export function trimDays(days: Days, kept = STATS_DAYS_KEPT): Days {
  const dates = Object.keys(days).sort()
  if (dates.length <= kept) return days
  return Object.fromEntries(dates.slice(dates.length - kept).map((d) => [d, days[d]]))
}

// Запись из хранилища; нет её — пусто; день не настоящей датой, net не целое, end не целое ≥ 0 — отброшены
export function parseDays(value: unknown): Days {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const out: Days = {}
  for (const [day, entry] of Object.entries(value)) {
    if (!isDay(day) || typeof entry !== 'object' || entry === null) continue
    const { net, end } = entry as Partial<Day>
    if (isInt(net) && isInt(end) && end >= 0) out[day] = { net, end }
  }
  return trimDays(out)
}

// Запись дня: net прибавляется к итогу дня, end — кошелёк сейчас; дней больше STATS_DAYS_KEPT — старые прочь
export function withDay(days: Days, day: string, net: number, end: number): Days {
  return trimDays({ ...days, [day]: { net: (days[day]?.net ?? 0) + net, end } })
}

// Итог дня; записи дня нет — 0
export function dayNet(days: Days, day: string): number {
  return days[day]?.net ?? 0
}

// Дни по порядку дат: последние count с записью
export function lastDays(days: Days, count: number): { day: string; end: number }[] {
  const dates = Object.keys(days).sort()
  return dates.slice(Math.max(0, dates.length - count)).map((day) => ({ day, end: days[day].end }))
}

// Первый день записи — с него считается «пополнено фишек»; дней нет — undefined
export function firstDay(days: Days): string | undefined {
  return Object.keys(days).sort()[0]
}
