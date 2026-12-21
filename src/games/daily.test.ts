import { describe, expect, it } from 'vitest'
import { APP_URL, dailyKey, dailyRecord, parseDaily, shareLine, shareText } from './daily'

describe('запись зачёта дня', () => {
  it('ключ — daily:<игра>:<ГГГГММДД>', () => {
    expect(dailyKey('treasure', '20261221')).toBe('daily:treasure:20261221')
  })

  it('годная запись читается как есть', () => {
    const line = 'Потехе час · Кладоискатель · 21.12 · 9 ходов (норма 11)'
    expect(parseDaily({ at: 1766300000000, line })).toEqual({ at: 1766300000000, line })
  })

  it('испорченная — как нет', () => {
    for (const bad of [undefined, null, 5, 'x', [], {}, { at: 1 }, { line: 'x' }, { at: -1, line: 'x' }, { at: 1.5, line: 'x' }, { at: 1, line: '' }, { at: 1, line: '  ' }, { at: '1', line: 'x' }]) {
      expect(parseDaily(bad)).toBeNull()
    }
  })

  it('записи дня нет — пишется итог партии', () => {
    expect(dailyRecord(undefined, { day: '20261221', line: 'строка' }, 42)).toEqual({ at: 42, line: 'строка' })
    // испорченная — как нет
    expect(dailyRecord({ at: 'x' }, { day: '20261221', line: 'строка' }, 42)).toEqual({ at: 42, line: 'строка' })
  })

  it('уже есть запись дня — вторая не пишется', () => {
    expect(dailyRecord({ at: 1, line: 'первая' }, { day: '20261221', line: 'вторая' }, 42)).toBeNull()
  })

  it('день не настоящая дата или строка пустая — не пишется', () => {
    expect(dailyRecord(undefined, { day: '20261332', line: 'строка' }, 42)).toBeNull()
    expect(dailyRecord(undefined, { day: '2026-12-21', line: 'строка' }, 42)).toBeNull()
    expect(dailyRecord(undefined, { day: '20261221', line: ' ' }, 42)).toBeNull()
  })
})

describe('«Поделиться»', () => {
  it('строка: приложение, игра, ДД.ММ, итог', () => {
    expect(shareLine('Кладоискатель', '20261221', '9 ходов (норма 11)')).toBe('Потехе час · Кладоискатель · 21.12 · 9 ходов (норма 11)')
    expect(shareLine('Кладоискатель', '20270105', 'клады 1 из 3')).toBe('Потехе час · Кладоискатель · 05.01 · клады 1 из 3')
  })

  it('текст: строка и с новой строки адрес приложения', () => {
    expect(APP_URL).toBe('https://goigolden88.github.io/PoteheChas/')
    expect(shareText('Потехе час · Кладоискатель · 21.12 · 9 ходов (норма 11)')).toBe(
      'Потехе час · Кладоискатель · 21.12 · 9 ходов (норма 11)\nhttps://goigolden88.github.io/PoteheChas/',
    )
  })
})
