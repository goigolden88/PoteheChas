// Статистика игры — запись 'stats:<id>' (Р-14): пересчитывается на каждом finish вместе с кошельком
import type { GameKind, GameResult } from './types'

export type Stats = {
  played: number // партий окончено
  total?: number // азартные: выплаты минус все ставки за всё время, бывает минусом
  bestWin?: number // азартные: самый крупный чистый выигрыш партии (только > 0)
  best?: Record<string, number> // приносящие: лучший результат по варианту
  bestStreak?: number // лучшая серия угаданных подряд в партии (у «Монетки», Р-18; только > 0)
}

// Ключ записи статистики игры
export const statsKey = (id: string) => `stats:${id}`

// Вариант рекорда, когда игра его не называет
export const PLAIN_VARIANT = 'plain'

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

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
  return out
}

type Game = { kind: GameKind; better?: 'less' | 'more' }

// Пересчёт после партии: stake — сумма ставок партии (из 'game:<id>')
export function recordGame(prev: Stats, game: Game, stake: number, result: GameResult): Stats {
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
  return next
}
