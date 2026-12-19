import { describe, expect, it } from 'vitest'
import { DEFAULT_CASES, simulate, simVerdict } from './sim'

// «Основной геймплей не сломан» (Р-23): пробник на наборе по умолчанию. Таблица — в вывод теста (npm test -- sim)
describe('пробник правил', () => {
  it(
    'набор по умолчанию: тупиков нет, запасной узор редко, мины ложатся, карта строится быстро, подсказки всех видов',
    () => {
      const rows = simulate()
      console.table(rows)
      expect(rows).toHaveLength(DEFAULT_CASES.length)
      const warns: string[] = []
      rows.forEach((row, i) => {
        const withMines = DEFAULT_CASES[i].mines !== 'none'
        const at = `${row.карта}: ${JSON.stringify(row)}`
        expect(row.тупиков, at).toBe(0)
        expect(row.причалов, at).toBe(row.островов) // причал — на каждом острове (Р-23 п. 2)
        expect(row.мсСред, at).toBeLessThanOrEqual(150)
        expect(row.золотые, at).toBeGreaterThan(0)
        expect(row.пустые, at).toBeGreaterThan(0)
        expect(row.золотоУМин, at).toBe(0)
        // пороги в процентах — по simVerdict: до SIM_SLACK п. п. на своей карте — предупреждение (владелец 19.12, #29)
        const verdict = simVerdict(row, DEFAULT_CASES[i])
        expect(verdict.fails, at).toEqual([])
        warns.push(...verdict.warns)
        if (withMines) {
          expect(row.красные, at).toBeGreaterThan(0)
          expect(row.немые, at).toBeGreaterThan(0)
        } else {
          expect(row.красные, at).toBe(0)
          expect(row.немые, at).toBe(0)
        }
      })
      console.warn(warns.length ? `Предупреждения пробника:\n${warns.join('\n')}` : 'Предупреждений пробника нет')
    },
    300_000,
  )

  // Правило порогов (владелец 19.12, #29) — на подставных строках
  const row = simulate({ cases: [{ cols: 9, rows: 9, mines: 'few', treasures: 3 }], seeds: 3 })[0]
  const custom = { cols: 4, rows: 20, mines: 'many' as const, treasures: 7 }
  const ready = { cols: 9, rows: 9, mines: 'many' as const, treasures: 3 }
  const small = { cols: 4, rows: 5, mines: 'many' as const, treasures: 1 }
  const ok = { ...row, запасной: 0, минЛегло: 95, минБезБонусов: 95, немые: 25 }

  it('порог пробника: своя карта — до 2 п. п. предупреждение, больше — провал', () => {
    expect(simVerdict(ok, custom)).toEqual({ fails: [], warns: [] })
    const near = simVerdict({ ...ok, минЛегло: 78, минБезБонусов: 78 }, custom)
    expect(near.fails).toEqual([])
    expect(near.warns).toHaveLength(1)
    expect(simVerdict({ ...ok, минЛегло: 77.9, минБезБонусов: 77.9 }, custom).fails).toHaveLength(1)
    expect(simVerdict({ ...ok, минЛегло: 92, минБезБонусов: 95 }, custom)).toEqual({ fails: [], warns: [expect.stringContaining('без бонусов')] })
    expect(simVerdict({ ...ok, минЛегло: 91.9, минБезБонусов: 95 }, custom).fails).toHaveLength(1)
    expect(simVerdict({ ...ok, немые: 37 }, custom).warns).toHaveLength(1)
    expect(simVerdict({ ...ok, запасной: 8 }, custom).fails).toHaveLength(1)
  })

  it('порог пробника: готовая карта — любой отступ провал', () => {
    expect(simVerdict(ok, ready)).toEqual({ fails: [], warns: [] })
    expect(simVerdict({ ...ok, минЛегло: 79.9, минБезБонусов: 79.9 }, ready).fails).toHaveLength(1)
    expect(simVerdict({ ...ok, минЛегло: 93.9, минБезБонусов: 95 }, ready).fails).toHaveLength(1)
    expect(simVerdict({ ...ok, немые: 35.1 }, ready).fails).toHaveLength(1)
  })

  it('порог пробника: свои малые карты этой задачи — только «бонусы отнимают у мин не больше 1 п. п.»', () => {
    expect(simVerdict({ ...ok, минЛегло: 69, минБезБонусов: 69, немые: 40, запасной: 10 }, small)).toEqual({ fails: [], warns: [] })
    expect(simVerdict({ ...ok, минЛегло: 67, минБезБонусов: 69 }, small).warns).toHaveLength(1)
    expect(simVerdict({ ...ok, минЛегло: 64, минБезБонусов: 69 }, small).fails).toHaveLength(1)
  })

  it('перекрытие спецификации: без пустых и немых — только золотые и красные', () => {
    const [row] = simulate({ cases: [{ cols: 9, rows: 9, mines: 'few', treasures: 3 }], seeds: 10, spec: { gold: 1, silent: 0 } })
    expect(row.пустые).toBe(0)
    expect(row.немые).toBe(0)
    expect(row.золотые).toBeGreaterThan(0)
    expect(row.перестроек).toBe(0) // все золотые — узор годен с первой попытки
  })
})
