import { describe, expect, it } from 'vitest'
import { parseRouletteSettings, ROULETTE_DEFAULTS, settingsPart, withRouletteSettings, withSettingsPart } from './settings'

describe('запись settings', () => {
  it('рулетка: нет записи, пустая, испорченная или чужая — по умолчанию «спрашивать»', () => {
    expect(ROULETTE_DEFAULTS).toEqual({ confirm: true })
    for (const raw of [undefined, null, {}, 'мусор', 42, [], { roulette: null }, { roulette: 'да' }, { roulette: { confirm: 'нет' } }, { treasure: { size: 9 } }]) {
      expect(parseRouletteSettings(raw)).toEqual({ confirm: true })
    }
  })

  it('рулетка: сохранённый выбор читается', () => {
    expect(parseRouletteSettings({ roulette: { confirm: false } })).toEqual({ confirm: false })
    expect(parseRouletteSettings({ roulette: { confirm: true }, treasure: { size: 9 } })).toEqual({ confirm: true })
  })

  it('запись своей части не стирает чужие', () => {
    const raw = { treasure: { size: 9, helper: true }, roulette: { confirm: true, later: 1 } }
    expect(withRouletteSettings(raw, { confirm: false })).toEqual({
      treasure: { size: 9, helper: true },
      roulette: { confirm: false, later: 1 },
    })
    expect(raw.roulette.confirm).toBe(true) // исходная запись не меняется
  })

  it('испорченная запись — только своя часть, без падения', () => {
    for (const raw of [undefined, null, 'мусор', [1, 2], { roulette: 'abc' }]) {
      expect(parseRouletteSettings(withRouletteSettings(raw, { confirm: false }))).toEqual({ confirm: false })
    }
    expect(withRouletteSettings('мусор', { confirm: false })).toEqual({ roulette: { confirm: false } })
    expect(withRouletteSettings({ roulette: 'abc' }, { confirm: false })).toEqual({ roulette: { confirm: false } })
  })

  it('части по имени игры', () => {
    expect(settingsPart({ roulette: { confirm: false } }, 'roulette')).toEqual({ confirm: false })
    expect(settingsPart('мусор', 'roulette')).toBeUndefined()
    expect(withSettingsPart({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 })
  })
})
