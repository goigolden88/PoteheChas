// Договор модуля игры (Р-12, Р-14; docs/02-Архитектура.md, «Договор модуля игры»).
// Игра — папка src/games/<id>/: rules.ts (чистые функции) + screen.tsx + help.tsx (правила словами, Р-27);
// строка в GAMES (src/games/index.ts).
import type { ComponentType, ReactNode } from 'react'

// Азартная (ставит фишки кошелька) или приносит фишки
export type GameKind = 'casino' | 'earn'

export type GameModule = {
  id: string // латиницей, постоянный: ключи 'game:<id>' и 'stats:<id>'
  title: string // «Блэкджек»
  note?: string // пометка на плитке под названием (сейчас ни у одной игры)
  icon: () => ReactNode // значок плитки, рисуется кодом
  rules: () => ReactNode // правила игры — в карточке «Правила» под названием (Р-27; src/games/<id>/help.tsx)
  kind: GameKind
  better?: 'less' | 'more' // приносящие: что лучше в score — меньше (раскопок) или больше (банк забега)
  Screen: ComponentType<GameScreenProps>
}

// Итог партии: считает модуль, применяет главная — кошелёк, статистику и удаление 'game:<id>' одной транзакцией
export type GameResult = {
  walletDelta: number // целое ≥ 0 в кошелёк: у азартной — выплата (ставки сняты раньше, проигрыш — 0), у приносящей — принесённое
  score?: number // результат для рекорда приносящей игры
  variant?: string // вариант рекорда: у «Кладоискателя» — режим, размер, мины, помощник (Р-10); нет — один общий
  streak?: number // угаданных подряд в партии — для рекорда серии (у «Монетки», Р-18); другие игры не шлют
  // Общий счёт для «Статистики» (Р-25): целые (бывают минусом), ключи латиницей — свои у каждой игры;
  // прибавляются к counts записи 'stats:<id>'. Нет — партия в счёт не идёт
  counts?: Record<string, number>
  // Записи игры (Р-24): главная кладёт их той же транзакцией, что кошелёк и статистику, — 'session:<id>' и
  // 'journal:<id>'; что внутри — считает модуль (главная не разбирает). Не сохранилось — ни одна не записана
  records?: GameRecords
  // Уровень дня (Р-11, Р-30): только у партии в зачёт — день начала «ГГГГММДД» и строка «Поделиться»; главная
  // пишет 'daily:<id>:<day>' той же транзакцией, если записи этого дня ещё нет (src/games/daily.ts)
  daily?: DailyResult
}

export type DailyResult = { day: string; line: string }

export type GameRecords = { session?: unknown; journal?: unknown }

// Ключ «Журнала» игры — последних раундов (у блэкджека, Р-24 п. 4); ключ сессии — sessionKey (session.ts)
export const journalKey = (id: string) => `journal:${id}`

// Что экран игры получает от главной. В хранилище кошелька экран сам не пишет
export type GameScreenProps = {
  balance: number // фишек в кошельке сейчас
  stake: number // сумма ставок незаконченной партии (0 — ставок не было)
  saved: unknown // состояние правил незаконченной партии из 'game:<id>' или null; проверяет сам модуль
  // Снять ставку и записать партию — одной транзакцией. false — не сохранилось: ставка не снята
  bet(amount: number, state: unknown): Promise<boolean>
  // Записать партию после хода (ставки прежние)
  save(state: unknown): Promise<boolean>
  // Партия окончена: false — не сохранилось, партия на месте
  finish(result: GameResult): Promise<boolean>
}

// Запись 'game:<id>': состояние правил и сумма ставок партии (ставок бывает несколько — удвоение, разделение)
export type SavedGame = { stake: number; state: unknown }

export function parseSaved(value: unknown): SavedGame | null {
  if (typeof value !== 'object' || value === null || !('state' in value)) return null
  const { stake, state } = value as SavedGame
  return Number.isInteger(stake) && stake >= 0 ? { stake, state } : null
}
