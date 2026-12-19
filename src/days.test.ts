import { describe, expect, it } from 'vitest'
import { STATS_DAYS_KEPT } from './config'
import { dayNet, firstDay, lastDays, parseDays, trimDays, withDay } from './days'
import { localDay } from './games/stats'

// Дата «ГГГГММДД» через n дней после 1 января 2026 (местная)
const dayAfter = (n: number) => localDay(new Date(2026, 0, 1 + n))

describe('кошелёк по дням', () => {
  it('два итога за день — складываются, end — после последней записи', () => {
    let days = withDay({}, '20261218', -50, 950)
    days = withDay(days, '20261218', 120, 1070)
    expect(days).toEqual({ '20261218': { net: 70, end: 1070 } })
    expect(dayNet(days, '20261218')).toBe(70)
  })

  it('ставка (net 0) и «Пополнить» (net 0) — день есть, итог не меняют', () => {
    let days = withDay({}, '20261218', 0, 900)
    days = withDay(days, '20261218', -100, 900)
    days = withDay(days, '20261218', 0, 1000)
    expect(days).toEqual({ '20261218': { net: -100, end: 1000 } })
  })

  it('смена даты — новый день; партий сегодня не было — итог 0', () => {
    let days = withDay({}, '20261218', 30, 1030)
    days = withDay(days, '20261219', -10, 1020)
    expect(days).toEqual({ '20261218': { net: 30, end: 1030 }, '20261219': { net: -10, end: 1020 } })
    expect(dayNet(days, '20261220')).toBe(0)
    expect(dayNet({}, '20261220')).toBe(0)
  })

  it('полночь по местной дате: 23:59 и 00:00 — разные дни', () => {
    expect(localDay(new Date(2026, 11, 18, 23, 59))).toBe('20261218')
    expect(localDay(new Date(2026, 11, 19, 0, 0))).toBe('20261219')
  })

  it(`хранится ${STATS_DAYS_KEPT} дней: старые отбрасываются`, () => {
    let days = {}
    for (let n = 0; n < STATS_DAYS_KEPT + 5; n++) days = withDay(days, dayAfter(n), n, 1000 + n)
    const dates = Object.keys(days).sort()
    expect(dates).toHaveLength(STATS_DAYS_KEPT)
    expect(dates[0]).toBe(dayAfter(5))
    expect(dates[dates.length - 1]).toBe(dayAfter(STATS_DAYS_KEPT + 4))
    expect(trimDays({ '20261201': { net: 1, end: 1 }, '20261202': { net: 2, end: 2 } }, 1)).toEqual({ '20261202': { net: 2, end: 2 } })
  })

  it('часы перевели назад — запись в день по часам, порядок — по датам', () => {
    let days = withDay({}, '20261219', 10, 1010)
    days = withDay(days, '20261218', 5, 1015)
    expect(lastDays(days, 14).map((p) => p.day)).toEqual(['20261218', '20261219'])
    expect(firstDay(days)).toBe('20261218')
  })

  it('последние дни для графика: не больше count, по порядку дат', () => {
    let days = {}
    for (let n = 0; n < 20; n++) days = withDay(days, dayAfter(n), 0, 100 * n)
    const points = lastDays(days, 14)
    expect(points).toHaveLength(14)
    expect(points[0]).toEqual({ day: dayAfter(6), end: 600 })
    expect(points[13]).toEqual({ day: dayAfter(19), end: 1900 })
    expect(lastDays({}, 14)).toEqual([])
    expect(firstDay({})).toBeUndefined()
  })

  it('испорченная запись — пусто или только годные дни, без падения', () => {
    for (const record of [undefined, null, 'мусор', 42, [], {}]) expect(parseDays(record)).toEqual({})
    expect(
      parseDays({
        '20261218': { net: -50, end: 950 },
        '20261219': { net: 1.5, end: 950 },
        '20261220': { net: 10, end: -1 },
        '20261221': 'x',
        '20261332': { net: 0, end: 0 },
        вчера: { net: 0, end: 0 },
        '20261222': { net: 0 },
      }),
    ).toEqual({ '20261218': { net: -50, end: 950 } })
  })

  it('запись длиннее предела при чтении — обрезается до последних дней', () => {
    const raw: Record<string, unknown> = {}
    for (let n = 0; n < STATS_DAYS_KEPT + 3; n++) raw[dayAfter(n)] = { net: 0, end: n }
    const days = parseDays(raw)
    expect(Object.keys(days)).toHaveLength(STATS_DAYS_KEPT)
    expect(firstDay(days)).toBe(dayAfter(3))
  })
})
