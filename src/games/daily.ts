// «Уровень дня» и «Поделиться» (Р-11, Р-30) — общая основа для игр дня.
// Запись зачёта 'daily:<игра>:<ГГГГММДД>' — { at, line }: когда окончена первая законченная партия дня (мс) и строка
// «Поделиться» этой партии. Пишет только главная — итогом партии (GameResult.daily), той же транзакцией, и только
// если записи этого дня ещё нет (dailyRecord); экран игры читает сам (loadDaily), как настройки.
import { dayLabel } from '../screens/statsLines'
import { store } from '../store/db'
import { isDay } from './stats'
import type { DailyResult } from './types'

// Адрес приложения — в текст «Поделиться» (docs/02-Архитектура.md, «Выкладка»)
export const APP_URL = 'https://goigolden88.github.io/PoteheChas/'

export type Daily = { at: number; line: string }

export const dailyKey = (game: string, day: string) => `daily:${game}:${day}`

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

// Запись зачёта: at — целое ≥ 0, line — непустая строка; иначе (испорчена) — как нет
export function parseDaily(value: unknown): Daily | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { at, line } = value as Partial<Record<keyof Daily, unknown>>
  if (!isInt(at) || at < 0 || typeof line !== 'string' || !line.trim()) return null
  return { at, line }
}

// Что записать в 'daily:<игра>:<день>' итогом партии: годная запись этого дня уже есть (вторая вкладка, повтор) —
// ничего (null), вторая не пишется; день не настоящая дата или строка пустая — тоже ничего
export function dailyRecord(existing: unknown, daily: DailyResult, at: number): Daily | null {
  if (parseDaily(existing) || !isDay(daily.day) || !daily.line.trim()) return null
  return { at, line: daily.line }
}

// Зачёт дня игры из хранилища; нет или испорчен — null
export async function loadDaily(game: string, day: string): Promise<Daily | null> {
  return parseDaily(await (await store()).get(dailyKey(game, day)))
}

// Строка «Поделиться»: «Потехе час · Кладоискатель · 21.12 · 9 ходов (норма 11)»
export function shareLine(title: string, day: string, result: string): string {
  return `Потехе час · ${title} · ${dayLabel(day)} · ${result}`
}

// Текст в чат: строка и с новой строки адрес приложения
export function shareText(line: string): string {
  return `${line}\n${APP_URL}`
}
