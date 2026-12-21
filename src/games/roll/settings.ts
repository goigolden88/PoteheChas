// «Катись, фишка» (Р-29): настройка игры — часть 'roll' записи 'settings' (src/settings.ts): { bonuses } —
// «Бонусы: вкл / выкл». Разбор — чистой функцией; чужие части записи не стираются. Пишет экран игры по «Начать».
import { settingsPart, SETTINGS_KEY, withSettingsPart } from '../../settings'
import { store } from '../../store/db'

export type RollSettings = {
  bonuses: boolean // бонусы в забеге: покупные кнопками и находимые на трассе; выключены — рекорд «без бонусов»
}

export const ROLL_DEFAULTS: RollSettings = { bonuses: true }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// Часть «Катись, фишка» из записи 'settings': нет записи, испорчена или чужая — по умолчанию (бонусы включены)
export function parseRollSettings(raw: unknown): RollSettings {
  const part = settingsPart(raw, 'roll')
  const v = isObject(part) ? part.bonuses : undefined
  return { bonuses: typeof v === 'boolean' ? v : ROLL_DEFAULTS.bonuses }
}

// Запись 'settings' с настройкой «Катись, фишка»: чужие части и незнакомые поля своей — как были
export function withRollSettings(raw: unknown, next: RollSettings): Record<string, unknown> {
  const part = settingsPart(raw, 'roll')
  return withSettingsPart(raw, 'roll', { ...(isObject(part) ? part : {}), ...next })
}

export async function loadRollSettings(): Promise<RollSettings> {
  return parseRollSettings(await (await store()).get(SETTINGS_KEY))
}

// Записать свою часть поверх свежепрочитанной записи
export async function saveRollSettings(next: RollSettings): Promise<void> {
  const db = await store()
  await db.put(SETTINGS_KEY, withRollSettings(await db.get(SETTINGS_KEY), next))
}
