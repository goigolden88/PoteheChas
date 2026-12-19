import { describe, expect, it } from 'vitest'
import { TREASURE_SILENT } from './config'
import { DEFAULT_CASES, simulate } from './sim'

// «Основной геймплей не сломан» (Р-23): пробник на наборе по умолчанию. Таблица — в вывод теста (npm test -- sim)
describe('пробник правил', () => {
  it(
    'набор по умолчанию: тупиков нет, запасной узор редко, мины ложатся, карта строится быстро, подсказки всех видов',
    () => {
      const rows = simulate()
      console.table(rows)
      expect(rows).toHaveLength(DEFAULT_CASES.length)
      rows.forEach((row, i) => {
        const withMines = DEFAULT_CASES[i].mines !== 'none'
        const at = `${row.карта}: ${JSON.stringify(row)}`
        expect(row.тупиков, at).toBe(0)
        expect(row.причалов, at).toBe(row.островов) // причал — на каждом острове (Р-23 п. 2)
        expect(row.запасной, at).toBeLessThanOrEqual(5)
        expect(row.мсСред, at).toBeLessThanOrEqual(150)
        expect(row.золотые, at).toBeGreaterThan(0)
        expect(row.пустые, at).toBeGreaterThan(0)
        expect(row.золотоУМин, at).toBe(0)
        if (withMines) {
          expect(row.минЛегло, at).toBeGreaterThanOrEqual(80)
          // клетки бонусов отнимают у мин не больше 1 п. п. (граница «бонус у причала», #29)
          expect(row.минЛегло, at).toBeGreaterThanOrEqual(row.минБезБонусов - 1)
          expect(row.красные, at).toBeGreaterThan(0)
          expect(row.немые, at).toBeGreaterThan(0)
          expect(row.немые, at).toBeLessThanOrEqual((TREASURE_SILENT + 0.1) * 100)
        } else {
          expect(row.красные, at).toBe(0)
          expect(row.немые, at).toBe(0)
        }
      })
    },
    300_000,
  )

  it('перекрытие спецификации: без пустых и немых — только золотые и красные', () => {
    const [row] = simulate({ cases: [{ cols: 9, rows: 9, mines: 'few', treasures: 3 }], seeds: 10, spec: { gold: 1, silent: 0 } })
    expect(row.пустые).toBe(0)
    expect(row.немые).toBe(0)
    expect(row.золотые).toBeGreaterThan(0)
    expect(row.перестроек).toBe(0) // все золотые — узор годен с первой попытки
  })
})
