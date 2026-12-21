import { describe, expect, it } from 'vitest'
import { parseRouletteSettings } from '../../settings'
import { parseTreasureSettings, TREASURE_DEFAULTS } from '../treasure/settings'
import { parseRollSettings, ROLL_DEFAULTS, withRollSettings } from './settings'

describe('настройка «Бонусы» в записи settings (Р-29)', () => {
  it('по умолчанию бонусы включены', () => {
    expect(ROLL_DEFAULTS).toEqual({ bonuses: true })
  })

  it('нет записи, испорченная или чужая — включены, без падения', () => {
    for (const raw of [undefined, null, {}, 'мусор', 42, [], { roll: null }, { roll: 'нет' }, { roll: [false] }, { roll: { bonuses: 'нет' } }, { roulette: { confirm: false } }]) {
      expect(parseRollSettings(raw)).toEqual({ bonuses: true })
    }
  })

  it('сохранённый выбор читается', () => {
    expect(parseRollSettings({ roll: { bonuses: false } })).toEqual({ bonuses: false })
    expect(parseRollSettings({ roll: { bonuses: true }, treasure: { helper: true } })).toEqual({ bonuses: true })
  })

  it('своя часть пишется, чужие и незнакомые поля своей — как были', () => {
    const raw = { roulette: { confirm: false, long: true }, treasure: { ...TREASURE_DEFAULTS, helper: true }, roll: { later: 1 } }
    const written = withRollSettings(raw, { bonuses: false })
    expect(written).toEqual({ roulette: { confirm: false, long: true }, treasure: { ...TREASURE_DEFAULTS, helper: true }, roll: { later: 1, bonuses: false } })
    expect(parseRollSettings(written)).toEqual({ bonuses: false })
    expect(parseRouletteSettings(written)).toEqual({ confirm: false, long: true })
    expect(parseTreasureSettings(written)).toEqual({ ...TREASURE_DEFAULTS, helper: true })
    expect(raw.roll).toEqual({ later: 1 }) // исходная запись не меняется
    expect(withRollSettings('мусор', { bonuses: true })).toEqual({ roll: { bonuses: true } })
  })
})
