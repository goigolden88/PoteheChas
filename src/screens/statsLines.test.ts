import { describe, expect, it } from 'vitest'
import { PLAIN_VARIANT } from '../games/stats'
import { variant } from '../games/treasure/rules'
import { gameStatsLines, lineText, NOT_PLAYED } from './statsLines'

const casino = { kind: 'casino' as const }
const earn = { kind: 'earn' as const }
const texts = (game: typeof casino | typeof earn, record: unknown) => gameStatsLines(game, record).map(lineText)

describe('строки статистики: азартная игра', () => {
  it('нет записи — «ещё не играли»', () => {
    expect(texts(casino, undefined)).toEqual([NOT_PLAYED])
    expect(texts(casino, { played: 0 })).toEqual([NOT_PLAYED])
  })

  it('минус — знаком «−» и красным', () => {
    const [line] = gameStatsLines(casino, { played: 12, total: -350, bestWin: 500 })
    expect(lineText(line)).toBe('Партий: 12 · итог: −350 · лучший выигрыш: 500')
    expect(line.find((p) => p.text === '−350')?.tone).toBe('loss')
  })

  it('плюс — «+» и зелёным; тысячи — с неразрывным пробелом', () => {
    const [line] = gameStatsLines(casino, { played: 1200, total: 12500, bestWin: 3000 })
    expect(lineText(line)).toBe('Партий: 1 200 · итог: +12 500 · лучший выигрыш: 3 000')
    expect(line.find((p) => p.text === '+12 500')?.tone).toBe('gain')
  })

  it('ноль — без знака и цвета; выигрышей не было — лучший 0', () => {
    const [line] = gameStatsLines(casino, { played: 2, total: 0 })
    expect(lineText(line)).toBe('Партий: 2 · итог: 0 · лучший выигрыш: 0')
    expect(line.every((p) => p.tone === undefined)).toBe(true)
  })

  it('с рекордом серии — « · лучшая серия: N»; без него — строки нет', () => {
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 7 })).toEqual([
      'Партий: 3 · итог: +150 · лучший выигрыш: 350 · лучшая серия: 7',
    ])
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 0 })).toEqual(['Партий: 3 · итог: +150 · лучший выигрыш: 350'])
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 'x' })).toEqual(['Партий: 3 · итог: +150 · лучший выигрыш: 350'])
  })
})

describe('строки статистики: приносящая игра', () => {
  it('несколько вариантов рекорда — по строке на вариант', () => {
    expect(
      texts(earn, {
        played: 5,
        best: { 'на ходы · 9×9 · 3 клада · мины мало': 11, 'на время · 7×7 · 1 клад · без мин': 42 },
      }),
    ).toEqual(['Партий: 5', 'на время · 7×7 · 1 клад · без мин — 0:42', 'на ходы · 9×9 · 3 клада · мины мало — 11'])
  })

  it('«на время» — секунды часами «2:15»; «на ходы» — числом', () => {
    expect(
      texts(earn, {
        played: 2,
        best: { 'на время · 12×16 · 5 кладов · мины много · с помощником': 135, 'на ходы · 12×16 · 5 кладов · мины много · с помощником': 40 },
      }),
    ).toEqual(['Партий: 2', 'на время · 12×16 · 5 кладов · мины много · с помощником — 2:15', 'на ходы · 12×16 · 5 кладов · мины много · с помощником — 40'])
  })

  it('«Кладоискатель» (Р-23): прежний и новый ключ одного варианта — две строки, прежний с пометкой', () => {
    const treasure = { kind: 'earn' as const, id: 'treasure' }
    const old = 'на ходы · 9×9 · 3 клада · мины мало'
    const now = variant({ mode: 'moves', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
    const time = variant({ mode: 'time', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
    expect(gameStatsLines(treasure, { played: 4, best: { [old]: 11, [now]: 14, [time]: 135 } }).map(lineText)).toEqual([
      'Партий: 4',
      'на время · 9×9 · 3 клада · мины мало — 2:15',
      'на ходы · 9×9 · 3 клада · мины мало (прежние правила) — 11',
      'на ходы · 9×9 · 3 клада · мины мало — 14',
    ])
    // Другой игре метки не касаются
    expect(texts(earn, { played: 1, best: { [old]: 11 } })).toEqual(['Партий: 1', `${old} — 11`])
  })

  it('вариант без названия — «рекорд»; рекордов нет — только партии', () => {
    expect(texts(earn, { played: 3, best: { [PLAIN_VARIANT]: 1500 } })).toEqual(['Партий: 3', 'рекорд — 1 500'])
    expect(texts(earn, { played: 1 })).toEqual(['Партий: 1'])
  })
})

describe('строки статистики: испорченная запись', () => {
  it('не объект или нет полей — «ещё не играли», без падения', () => {
    for (const record of [null, 'мусор', 42, [], {}, { total: -50 }, { played: 'x' }, { played: -3 }]) {
      expect(texts(casino, record)).toEqual([NOT_PLAYED])
      expect(texts(earn, record)).toEqual([NOT_PLAYED])
    }
  })

  it('испорченные поля отброшены, годные — показаны', () => {
    expect(texts(casino, { played: 4, total: 'много', bestWin: -1 })).toEqual(['Партий: 4 · итог: 0 · лучший выигрыш: 0'])
    expect(texts(earn, { played: 2, best: { малая: 'x', большая: 7 } })).toEqual(['Партий: 2', 'большая — 7'])
  })
})
