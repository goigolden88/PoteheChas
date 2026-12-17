import { describe, expect, it } from 'vitest'
import { parseRouletteSettings } from '../../settings'
import { clampTreasures, parseTreasureSettings, setupOf, sizeOf, TREASURE_DEFAULTS, withTreasureSettings, type TreasureSettings } from './settings'

const DEFAULTS: TreasureSettings = { mode: 'moves', size: 'medium', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false }

describe('выбор карты в записи settings (Р-22)', () => {
  it('по умолчанию: «На ходы», «Средняя», 3 клада, мины «Мало», без «Помощника»', () => {
    expect(TREASURE_DEFAULTS).toEqual(DEFAULTS)
  })

  it('нет записи, испорченная или чужая — по умолчанию, без падения', () => {
    for (const raw of [undefined, null, {}, 'мусор', 42, [], { treasure: null }, { treasure: 'да' }, { treasure: [1] }, { roulette: { confirm: false } }]) {
      expect(parseTreasureSettings(raw)).toEqual(DEFAULTS)
    }
  })

  it('сохранённый выбор читается', () => {
    const chosen: TreasureSettings = { mode: 'time', size: 'custom', cols: 12, rows: 20, treasures: 8, mines: 'many', helper: true }
    expect(parseTreasureSettings({ treasure: chosen, roulette: { confirm: true } })).toEqual(chosen)
    expect(parseTreasureSettings({ treasure: { ...DEFAULTS, size: 'large', treasures: 10 } })).toEqual({ ...DEFAULTS, size: 'large', treasures: 10 })
  })

  it('испорчено одно поле — по умолчанию только оно', () => {
    const good: TreasureSettings = { mode: 'time', size: 'small', cols: 5, rows: 7, treasures: 2, mines: 'none', helper: true }
    expect(parseTreasureSettings({ treasure: { ...good, mode: 'бегом' } })).toEqual({ ...good, mode: 'moves' })
    expect(parseTreasureSettings({ treasure: { ...good, size: 'огромная' } })).toEqual({ ...good, size: 'medium' })
    expect(parseTreasureSettings({ treasure: { ...good, cols: 13 } })).toEqual({ ...good, cols: 9 })
    expect(parseTreasureSettings({ treasure: { ...good, rows: 3 } })).toEqual({ ...good, rows: 9 })
    expect(parseTreasureSettings({ treasure: { ...good, treasures: 0 } })).toEqual({ ...good, treasures: 3 })
    expect(parseTreasureSettings({ treasure: { ...good, treasures: 1.5 } })).toEqual({ ...good, treasures: 3 })
    expect(parseTreasureSettings({ treasure: { ...good, mines: 7 } })).toEqual({ ...good, mines: 'few' })
    expect(parseTreasureSettings({ treasure: { ...good, helper: 'да' } })).toEqual({ ...good, helper: false })
  })

  it('кладов больше предела карты — до предела', () => {
    expect(parseTreasureSettings({ treasure: { ...DEFAULTS, size: 'small', treasures: 10 } }).treasures).toBe(3)
    expect(parseTreasureSettings({ treasure: { ...DEFAULTS, size: 'custom', cols: 4, rows: 4, treasures: 5 } }).treasures).toBe(1)
    expect(clampTreasures({ ...DEFAULTS, size: 'medium', treasures: 10 }).treasures).toBe(7)
  })

  it('своя часть пишется, чужие и незнакомые поля своей — как были', () => {
    const raw = { roulette: { confirm: false, long: true }, treasure: { later: 1 } }
    const next: TreasureSettings = { ...DEFAULTS, mode: 'time', helper: true }
    const written = withTreasureSettings(raw, next)
    expect(written).toEqual({ roulette: { confirm: false, long: true }, treasure: { later: 1, ...next } })
    expect(parseTreasureSettings(written)).toEqual(next)
    expect(parseRouletteSettings(written)).toEqual({ confirm: false, long: true })
    expect(raw.treasure).toEqual({ later: 1 }) // исходная запись не меняется
    expect(withTreasureSettings('мусор', next)).toEqual({ treasure: next })
  })

  it('размер и карта по выбору: готовые размеры и своя', () => {
    expect(sizeOf({ size: 'small', cols: 4, rows: 4 })).toEqual({ cols: 6, rows: 6 })
    expect(sizeOf({ size: 'medium', cols: 4, rows: 4 })).toEqual({ cols: 9, rows: 9 })
    expect(sizeOf({ size: 'large', cols: 4, rows: 4 })).toEqual({ cols: 12, rows: 16 })
    expect(sizeOf({ size: 'custom', cols: 4, rows: 20 })).toEqual({ cols: 4, rows: 20 })
    expect(setupOf({ ...DEFAULTS, size: 'large', treasures: 5, mines: 'many', helper: true })).toEqual({
      mode: 'moves',
      cols: 12,
      rows: 16,
      treasures: 5,
      mines: 'many',
      helper: true,
    })
  })
})
