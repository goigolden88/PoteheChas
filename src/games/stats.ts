// Статистика игры — запись 'stats:<id>' (Р-14): пересчитывается на каждом finish вместе с кошельком
import type { GameKind, GameResult } from './types'

export type Stats = {
  played: number // партий окончено
  total?: number // азартные: выплаты минус все ставки за всё время, бывает минусом
  bestWin?: number // азартные: самый крупный чистый выигрыш партии (только > 0)
  best?: Record<string, number> // приносящие: лучший результат по варианту
  bestStreak?: number // лучшая серия угаданных подряд в партии (у «Монетки», Р-18; только > 0)
  // Общий счёт (Р-25) — с выкатки: суммы counts итогов по ключам игры, партий с counts и местная дата
  // первой такой партии «ГГГГММДД» (ставится один раз) — для долей и строки «с …»
  counts?: Record<string, number>
  counted?: number
  since?: string
}

// Ключ записи статистики игры
export const statsKey = (id: string) => `stats:${id}`

// Вариант рекорда, когда игра его не называет
export const PLAIN_VARIANT = 'plain'

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

// Местная дата устройства «ГГГГММДД» — как в ключах 'daily:' (docs/02-Архитектура.md, «Модель»)
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

// Сколько мс до ближайшей местной полуночи (не меньше 1): когда сменится localDay
export function msToMidnight(now: Date): number {
  return Math.max(1, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime())
}

// «ГГГГММДД» настоящей даты:восемь цифр, месяц и число есть в календаре (и ключи записи 'days', src/days.ts)
export function isDay(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{8}$/.test(x)) return false
  const y = Number(x.slice(0, 4))
  const m = Number(x.slice(4, 6))
  const d = Number(x.slice(6))
  const date = new Date(2000, m - 1, d)
  date.setFullYear(y)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

// Только целые значения; пусто — undefined
function intEntries(value: unknown): Record<string, number> | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const ok = Object.entries(value).filter(([, x]) => isInt(x))
  return ok.length ? Object.fromEntries(ok) : undefined
}

// Запись из хранилища; испорченные поля отбрасываются
export function parseStats(value: unknown): Stats {
  if (typeof value !== 'object' || value === null) return { played: 0 }
  const v = value as Partial<Stats>
  const out: Stats = { played: isInt(v.played) && v.played > 0 ? v.played : 0 }
  if (isInt(v.total)) out.total = v.total
  if (isInt(v.bestWin) && v.bestWin > 0) out.bestWin = v.bestWin
  if (typeof v.best === 'object' && v.best !== null) {
    const best = Object.entries(v.best).filter(([, x]) => typeof x === 'number' && Number.isFinite(x))
    if (best.length) out.best = Object.fromEntries(best)
  }
  if (isInt(v.bestStreak) && v.bestStreak > 0) out.bestStreak = v.bestStreak
  const counts = intEntries(v.counts)
  if (counts) out.counts = counts
  if (isInt(v.counted) && v.counted >= 0) out.counted = v.counted
  if (isDay(v.since)) out.since = v.since
  return out
}

type Game = { kind: GameKind; better?: 'less' | 'more' }

// Пересчёт после партии: stake — сумма ставок партии (из 'game:<id>'), day — местная дата партии (localDay)
export function recordGame(prev: Stats, game: Game, stake: number, result: GameResult, day: string): Stats {
  const next: Stats = { ...prev, played: prev.played + 1 }
  if (game.kind === 'casino') {
    const net = result.walletDelta - stake
    next.total = (prev.total ?? 0) + net
    if (net > 0 && net > (prev.bestWin ?? 0)) next.bestWin = net
  } else if (result.score !== undefined) {
    const variant = result.variant ?? PLAIN_VARIANT
    const old = prev.best?.[variant]
    const better = old === undefined || (game.better === 'less' ? result.score < old : result.score > old)
    if (better) next.best = { ...prev.best, [variant]: result.score }
  }
  // Рекорд серии — большее из прежнего и серии этой партии; игра без серии запись не меняет
  if (isInt(result.streak) && result.streak > (prev.bestStreak ?? 0)) next.bestStreak = result.streak
  // Общий счёт: суммы по ключам (не целые — мимо), партия в счёт, дата первой; итог без counts — как было
  if (result.counts) {
    const counts = { ...prev.counts }
    for (const [key, x] of Object.entries(result.counts)) if (isInt(x)) counts[key] = (counts[key] ?? 0) + x
    next.counts = counts
    next.counted = (prev.counted ?? 0) + 1
    if (prev.since === undefined) next.since = day
  }
  return next
}
