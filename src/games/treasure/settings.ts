// «Кладоискатель» (Р-22): последний выбор перед картой — часть 'treasure' записи 'settings' (src/settings.ts):
// { mode, size, cols, rows, treasures, mines, helper }. size — 'small' | 'medium' | 'large' | 'custom';
// cols и rows — размер «своей» карты (у готовых размеров — свои, из config.ts). Разбор — чистой функцией;
// чужие части записи не стираются. Пишет экран игры по «Начать».
import { settingsPart, SETTINGS_KEY, withSettingsPart } from '../../settings'
import { store } from '../../store/db'
import { TREASURE_COLS_MAX, TREASURE_COLS_MIN, TREASURE_ROWS_MAX, TREASURE_ROWS_MIN, TREASURE_SIZES } from './config'
import { DEFAULT_SETUP } from './island'
import { maxTreasures, type Mines, type Mode, type Setup } from './rules'

export type Size = keyof typeof TREASURE_SIZES | 'custom'

export type TreasureSettings = {
  mode: Mode
  size: Size
  cols: number // ширина «своей» карты
  rows: number // высота «своей» карты
  treasures: number
  mines: Mines
  helper: boolean
}

export const TREASURE_DEFAULTS: TreasureSettings = {
  mode: DEFAULT_SETUP.mode,
  size: 'medium',
  cols: DEFAULT_SETUP.cols,
  rows: DEFAULT_SETUP.rows,
  treasures: DEFAULT_SETUP.treasures,
  mines: DEFAULT_SETUP.mines,
  helper: DEFAULT_SETUP.helper,
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const within = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max

// Размер карты по выбору: готовый — из config.ts, «своя» — cols × rows
export function sizeOf(s: Pick<TreasureSettings, 'size' | 'cols' | 'rows'>): { cols: number; rows: number } {
  return s.size === 'custom' ? { cols: s.cols, rows: s.rows } : TREASURE_SIZES[s.size]
}

// Выбор с кладами в пределах карты: больше предела суши — до предела
export function clampTreasures(s: TreasureSettings): TreasureSettings {
  const { cols, rows } = sizeOf(s)
  return { ...s, treasures: Math.min(s.treasures, maxTreasures(cols, rows)) }
}

// Выбор → карта партии
export function setupOf(s: TreasureSettings): Setup {
  const { cols, rows } = sizeOf(s)
  return { mode: s.mode, cols, rows, treasures: s.treasures, mines: s.mines, helper: s.helper }
}

// Часть «Кладоискателя» из записи 'settings': нет записи, испорчена или чужая — по умолчанию, без падения;
// каждое поле само по себе; кладов больше предела карты — до предела
export function parseTreasureSettings(raw: unknown): TreasureSettings {
  const part = settingsPart(raw, 'treasure')
  const v = isObject(part) ? part : {}
  const d = TREASURE_DEFAULTS
  const size: Size = v.size === 'small' || v.size === 'medium' || v.size === 'large' || v.size === 'custom' ? v.size : d.size
  return clampTreasures({
    mode: v.mode === 'moves' || v.mode === 'time' ? v.mode : d.mode,
    size,
    cols: within(v.cols, TREASURE_COLS_MIN, TREASURE_COLS_MAX) ? v.cols : d.cols,
    rows: within(v.rows, TREASURE_ROWS_MIN, TREASURE_ROWS_MAX) ? v.rows : d.rows,
    treasures: within(v.treasures, 1, Infinity) ? v.treasures : d.treasures,
    mines: v.mines === 'none' || v.mines === 'few' || v.mines === 'many' ? v.mines : d.mines,
    helper: typeof v.helper === 'boolean' ? v.helper : d.helper,
  })
}

// Запись 'settings' с выбором «Кладоискателя»: чужие части и незнакомые поля своей — как были
export function withTreasureSettings(raw: unknown, next: TreasureSettings): Record<string, unknown> {
  const part = settingsPart(raw, 'treasure')
  return withSettingsPart(raw, 'treasure', { ...(isObject(part) ? part : {}), ...next })
}

export async function loadTreasureSettings(): Promise<TreasureSettings> {
  return parseTreasureSettings(await (await store()).get(SETTINGS_KEY))
}

// Записать свою часть поверх свежепрочитанной записи
export async function saveTreasureSettings(next: TreasureSettings): Promise<void> {
  const db = await store()
  await db.put(SETTINGS_KEY, withTreasureSettings(await db.get(SETTINGS_KEY), next))
}
