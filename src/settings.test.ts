import { describe, expect, it } from 'vitest'
import { parseRouletteSettings, ROULETTE_DEFAULTS, settingsPart, withRouletteSettings, withSettingsPart } from './settings'

const DEFAULTS = { confirm: true, long: false }

describe('запись settings', () => {
  it('рулетка: нет записи, пустая, испорченная или чужая — по умолчанию «спрашивать», вращение обычное', () => {
    expect(ROULETTE_DEFAULTS).toEqual(DEFAULTS)
    for (const raw of [undefined, null, {}, 'мусор', 42, [], { roulette: null }, { roulette: 'да' }, { roulette: { confirm: 'нет' } }, { treasure: { size: 9 } }]) {
      expect(parseRouletteSettings(raw)).toEqual(DEFAULTS)
    }
  })

  it('рулетка: сохранённый выбор читается', () => {
    expect(parseRouletteSettings({ roulette: { confirm: false, long: false } })).toEqual({ confirm: false, long: false })
    expect(parseRouletteSettings({ roulette: { confirm: true, long: true }, treasure: { size: 9 } })).toEqual({ confirm: true, long: true })
  })

  it('рулетка: старая запись без поля «Долгое вращение» — выключено, «Спрашивать» — как было', () => {
    expect(parseRouletteSettings({ roulette: { confirm: false } })).toEqual({ confirm: false, long: false })
    expect(parseRouletteSettings({ roulette: { confirm: true } })).toEqual({ confirm: true, long: false })
  })

  it('рулетка: испорчено одно поле — по умолчанию только оно', () => {
    expect(parseRouletteSettings({ roulette: { confirm: false, long: 'да' } })).toEqual({ confirm: false, long: false })
    expect(parseRouletteSettings({ roulette: { confirm: 1, long: true } })).toEqual({ confirm: true, long: true })
  })

  it('запись своей части не стирает чужие', () => {
    const raw = { treasure: { size: 9, helper: true }, roulette: { confirm: true, later: 1 } }
    expect(withRouletteSettings(raw, { confirm: false, long: true })).toEqual({
      treasure: { size: 9, helper: true },
      roulette: { confirm: false, long: true, later: 1 },
    })
    expect(raw.roulette.confirm).toBe(true) // исходная запись не меняется
  })

  it('испорченная запись — только своя часть, без падения', () => {
    const next = { confirm: false, long: true }
    for (const raw of [undefined, null, 'мусор', [1, 2], { roulette: 'abc' }]) {
      expect(parseRouletteSettings(withRouletteSettings(raw, next))).toEqual(next)
    }
    expect(withRouletteSettings('мусор', next)).toEqual({ roulette: next })
    expect(withRouletteSettings({ roulette: 'abc' }, next)).toEqual({ roulette: next })
  })

  it('части по имени игры', () => {
    expect(settingsPart({ roulette: { confirm: false } }, 'roulette')).toEqual({ confirm: false })
    expect(settingsPart('мусор', 'roulette')).toBeUndefined()
    expect(withSettingsPart({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 })
  })
})
