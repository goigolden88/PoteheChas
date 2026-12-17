// Запись 'settings' (docs/02-Архитектура.md, «Модель»): настройки игр по частям — { roulette: { confirm, long } }.
// Каждая игра читает и пишет только свою часть; чужие части и незнакомые поля остаются как были.
// Разбор — чистыми функциями (тест рядом); чтение и запись — через хранилище src/store/db.ts.
import { store } from './store/db'

export const SETTINGS_KEY = 'settings'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// Часть игры из записи; записи нет или она испорчена — undefined
export function settingsPart(raw: unknown, game: string): unknown {
  return isObject(raw) ? raw[game] : undefined
}

// Запись с новой частью игры; прочие части — как были (испорченная запись — только эта часть)
export function withSettingsPart(raw: unknown, game: string, part: unknown): Record<string, unknown> {
  return { ...(isObject(raw) ? raw : {}), [game]: part }
}

// ─── Рулетка: «Настройки стола» ───────────────────────────────────────────────────────────────
export type RouletteSettings = {
  confirm: boolean // «Спрашивать перед вращением»: окно «Ваши ставки» перед «Крутить»
  long: boolean // «Долгое вращение» (≈ 30 с, Р-19, доработка 17.12): поля нет в старой записи — выключено
}

export const ROULETTE_DEFAULTS: RouletteSettings = { confirm: true, long: false }

// Часть рулетки из записи 'settings': пустая, испорченная или чужая — значения по умолчанию; каждое поле — само
// по себе: испорчено одно — по умолчанию только оно
export function parseRouletteSettings(raw: unknown): RouletteSettings {
  const part = settingsPart(raw, 'roulette')
  const field = (name: keyof RouletteSettings): boolean => {
    const v = isObject(part) ? part[name] : undefined
    return typeof v === 'boolean' ? v : ROULETTE_DEFAULTS[name]
  }
  return { confirm: field('confirm'), long: field('long') }
}

// Запись 'settings' с новыми настройками рулетки: чужие части и незнакомые поля рулетки — как были
export function withRouletteSettings(raw: unknown, next: RouletteSettings): Record<string, unknown> {
  const part = settingsPart(raw, 'roulette')
  return withSettingsPart(raw, 'roulette', { ...(isObject(part) ? part : {}), ...next })
}

export async function loadRouletteSettings(): Promise<RouletteSettings> {
  return parseRouletteSettings(await (await store()).get(SETTINGS_KEY))
}

// Записать свою часть поверх свежепрочитанной записи
export async function saveRouletteSettings(next: RouletteSettings): Promise<void> {
  const db = await store()
  await db.put(SETTINGS_KEY, withRouletteSettings(await db.get(SETTINGS_KEY), next))
}
