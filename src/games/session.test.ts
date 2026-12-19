import { describe, expect, it } from 'vitest'
import { SESSION_GAP_MS } from '../config'
import { afterRound, freshSession, parseSession, sessionGoing, sessionKey, shownSession, type Session } from './session'

type Data = { rounds: number }
const EMPTY: Data = { rounds: 0 }
const parseData = (v: unknown): Data | null =>
  typeof v === 'object' && v !== null && Number.isInteger((v as Data).rounds) ? { rounds: (v as Data).rounds } : null
const addOne = (d: Data): Data => ({ rounds: d.rounds + 1 })

const T0 = 1_766_000_000_000 // мс, произвольный миг
const going: Session<Data> = { start: T0 - 60_000, last: T0, data: { rounds: 4 } }

describe('сессия игры', () => {
  it('ключ записи — session:<игра>', () => {
    expect(sessionKey('blackjack')).toBe('session:blackjack')
  })

  it('перерыв ровно 2 ч — та же сессия, 2 ч + 1 мс — новая', () => {
    expect(SESSION_GAP_MS).toBe(2 * 60 * 60 * 1000)
    expect(sessionGoing(going, T0 + SESSION_GAP_MS)).toBe(true)
    expect(sessionGoing(going, T0 + SESSION_GAP_MS + 1)).toBe(false)
    expect(shownSession(going, T0 + SESSION_GAP_MS, EMPTY)).toBe(going)
    expect(shownSession(going, T0 + SESSION_GAP_MS + 1, EMPTY)).toEqual(freshSession(T0 + SESSION_GAP_MS + 1, EMPTY))
  })

  it('last позже now (часы перевели назад) — та же сессия', () => {
    expect(sessionGoing(going, T0 - 5 * SESSION_GAP_MS)).toBe(true)
    expect(shownSession(going, T0 - 5 * SESSION_GAP_MS, EMPTY)).toBe(going)
  })

  it('полночь не рвёт сессию: считается по мс, а не по дате', () => {
    const late: Session<Data> = { start: Date.UTC(2026, 11, 18, 23, 30), last: Date.UTC(2026, 11, 18, 23, 50), data: { rounds: 2 } }
    expect(sessionGoing(late, Date.UTC(2026, 11, 19, 0, 20))).toBe(true)
  })

  it('окончённый раунд: идёт — добавляет к ней, last — этот раунд', () => {
    const now = T0 + 1000
    expect(afterRound(going, now, EMPTY, addOne)).toEqual({ start: going.start, last: now, data: { rounds: 5 } })
  })

  it('окончённый раунд после перерыва дольше 2 ч — новая сессия с этого раунда', () => {
    const now = T0 + SESSION_GAP_MS + 1
    expect(afterRound(going, now, EMPTY, addOne)).toEqual({ start: now, last: now, data: { rounds: 1 } })
  })

  it('первый раунд без записи — новая сессия', () => {
    expect(afterRound(null, T0, EMPTY, addOne)).toEqual({ start: T0, last: T0, data: { rounds: 1 } })
  })

  it('«Начать заново» — пустая с новым start', () => {
    const now = T0 + 30_000
    const fresh = freshSession(now, EMPTY)
    expect(fresh).toEqual({ start: now, last: now, data: { rounds: 0 } })
    expect(fresh.start).not.toBe(going.start)
    // Следующий раунд копится уже в неё
    expect(afterRound(fresh, now + 1000, EMPTY, addOne)).toEqual({ start: now, last: now + 1000, data: { rounds: 1 } })
  })

  it('запись читается как была', () => {
    expect(parseSession(JSON.parse(JSON.stringify(going)), parseData)).toEqual(going)
  })

  it('испорченная запись — пустая сессия', () => {
    for (const bad of [
      undefined,
      null,
      'сессия',
      42,
      {},
      { start: T0, data: { rounds: 1 } },
      { start: 'вчера', last: T0, data: { rounds: 1 } },
      { start: T0, last: 1.5, data: { rounds: 1 } },
      { start: -1, last: T0, data: { rounds: 1 } },
      { start: T0, last: T0, data: null },
      { start: T0, last: T0, data: { rounds: 'много' } },
    ]) {
      const parsed = parseSession(bad, parseData)
      expect(parsed).toBeNull()
      expect(shownSession(parsed, T0, EMPTY)).toEqual(freshSession(T0, EMPTY))
    }
  })
})
