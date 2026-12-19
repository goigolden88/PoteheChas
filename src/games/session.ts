// Сессия игры (Р-24 п. 3) — одна мера для всех игр: идёт, пока нет перерыва дольше SESSION_GAP_MS (2 ч) от
// последнего окончённого раунда; «Начать заново» — новая пустая сразу. Хранится по игре — запись 'session:<id>':
// { start, last, data } — начало, последний окончённый раунд (мс, Date.now() экрана) и числа игры (считает модуль).
// Чистые функции, время — параметром. Считается по Date.now(), не по дате: полночь и часовой пояс сессию не рвут
import { SESSION_GAP_MS } from '../config'

export type Session<T> = {
  start: number // мс: начало сессии
  last: number // мс: последний окончённый раунд (у пустой — её начало)
  data: T // числа игры
}

// Ключ записи сессии игры
export const sessionKey = (id: string) => `session:${id}`

const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0

// Новая пустая сессия с этого мига — и «Начать заново»
export function freshSession<T>(now: number, empty: T): Session<T> {
  return { start: now, last: now, data: empty }
}

// Запись из хранилища: времена — целые ≥ 0, числа игры — своим разбором; испорчена — null (пустая сессия)
export function parseSession<T>(value: unknown, parseData: (data: unknown) => T | null): Session<T> | null {
  if (typeof value !== 'object' || value === null) return null
  const { start, last, data } = value as Partial<Record<keyof Session<T>, unknown>>
  if (!isTime(start) || !isTime(last)) return null
  const parsed = parseData(data)
  return parsed === null ? null : { start, last, data: parsed }
}

// Сессия идёт: с последнего раунда прошло не больше SESSION_GAP_MS; last в будущем (часы перевели назад) — идёт
export function sessionGoing(session: Session<unknown>, now: number): boolean {
  return now - session.last <= SESSION_GAP_MS
}

// Что показать сейчас: идёт — она, нет записи или перерыв дольше — пустая с этого мига
export function shownSession<T>(session: Session<T> | null, now: number, empty: T): Session<T> {
  return session && sessionGoing(session, now) ? session : freshSession(now, empty)
}

// Сессия после окончённого раунда: перерыв проверяется и здесь (экран мог простоять открытым дольше 2 ч) —
// тогда раунд начинает новую; last — этот раунд
export function afterRound<T>(session: Session<T> | null, now: number, empty: T, add: (data: T) => T): Session<T> {
  const base = shownSession(session, now, empty)
  return { start: base.start, last: now, data: add(base.data) }
}
