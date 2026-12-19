// Анимации на экране (Р-17): полёт, переворот, бросок монеты (и на ребро), вспышка. Кадры — в styles.css (раздел «Анимации», имена anim-…),
// двигают только transform и opacity. Полёт: элемент уже стоит на своём месте, на время полёта он сдвинут
// transform из точки вылета и проявляется opacity — раскладку полёт не двигает. Ничего не блокирует: кнопки и
// ходы работают как без него. Ушли с вкладки или новый план поверх старого — всё на места.
// Выключены анимации (motion.ts) — ничего не делает: элементы и так на местах.
//
// Источник: Magic_Fishki, main c036a04 — src/screens/cardFly.ts (полёт из точки вылета, transform и opacity), по
// описанию задачи #13 (сам файл исполнителю был недоступен). Копия приёма, Ш-219 Штаба.
import type { Flight } from './flights'
import { motionEnabled } from './motion'

// Имена кадров в styles.css
const FLY = 'anim-fly'
const TURN = 'anim-turn'
export const TOSS = 'anim-toss' // бросок монеты: взлёт с переворотами rotateY и падение на место
export const EDGE = 'anim-edge' // ребро монеты (Р-24 п. 2): после броска стоит на ребре и крутится на месте
const PREFIX = 'anim-'

// Вспышка выигрыша и проявление надписи — классами (кадры в styles.css); задержка и длительность —
// style={animTiming(задержка, длительность)}: надпись появляется, когда карты легли, без таймера в состоянии
export const FLASH = 'anim-flash' // надпись выигрыша: проявляется с увеличением
export const GLOW = 'anim-glow' // выигравшая рука: свечение псевдоэлементом (opacity, не анимация тени)
export const APPEAR = 'anim-appear' // надпись: проявляется
// Фейерверк зеро рулетки (Р-24 п. 1): частица разлетается из залпа (кадры anim-spark, план — fireworks.ts,
// угол и дальность — переменными --a и --reach), фон вспыхивает зелёным (anim-zero-flash), надпись
// проявляется с увеличением (anim-zero-text). Ушли с вкладки — к концу, как всё в модуле (settleAll)
export const SPARK = 'anim-spark'
export const ZERO_FLASH = 'anim-zero-flash'
export const ZERO_TEXT = 'anim-zero-text'
export const animTiming = (delay: number, duration: number) => ({
  animationDelay: `${delay}ms`,
  animationDuration: `${duration}ms`,
})

type Point = { x: number; y: number }

const center = (r: DOMRect): Point => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

// Анимации модуля к концу — элементы на своих местах. name — только эти кадры
export function settleAll(name?: string): void {
  if (typeof document === 'undefined' || !document.getAnimations) return
  for (const a of document.getAnimations()) {
    const n = (a as CSSAnimation).animationName
    if (typeof n !== 'string' || !(name ? n === name : n.startsWith(PREFIX))) continue
    try {
      a.finish()
    } catch {
      // уже кончилась или отменена
    }
  }
}

// Кадры name на элементе — строкой style.animation (класс элемента ведёт React, стиль — нет)
function run(el: HTMLElement, name: string, duration: number, delay: number, vars: Record<string, string> = {}): void {
  el.style.animation = 'none'
  void el.offsetWidth // прежняя анимация забыта — новая начнётся с начала
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v)
  el.style.animation = `${name} ${duration}ms ${delay}ms both`
  const done = (e: AnimationEvent) => {
    if (e.target !== el || e.animationName !== name) return
    el.removeEventListener('animationend', done)
    el.style.animation = ''
    for (const k of Object.keys(vars)) el.style.removeProperty(k)
  }
  el.addEventListener('animationend', done)
}

function fly(el: HTMLElement, from: Point, duration: number, delay: number): void {
  el.style.animation = 'none' // место — без сдвига прежнего полёта
  const to = center(el.getBoundingClientRect())
  run(el, FLY, duration, delay, { '--fly-x': `${Math.round(from.x - to.x)}px`, '--fly-y': `${Math.round(from.y - to.y)}px` })
}

// Проиграть план внутри root: элемент [data-fly="<ключ>"] летит из элемента [data-fly-origin] (башмак).
// Прежние полёты — сразу на места
export function playFlights(root: ParentNode | null, flights: Flight[]): void {
  if (!root || flights.length === 0 || !motionEnabled()) return
  const origin = root.querySelector('[data-fly-origin]')
  if (!origin) return
  settleAll(FLY)
  const from = center(origin.getBoundingClientRect())
  for (const f of flights) {
    const el = root.querySelector<HTMLElement>(`[data-fly="${f.key}"]`)
    if (el) fly(el, from, f.duration, f.delay)
  }
}

// Полёт из элемента в элемент: el (уже на месте) прилетает из from — фишка из ряда фишек на ставку
export function flyFrom(el: HTMLElement | null, from: Element | null, duration: number, delay = 0): void {
  if (!el || !from || !motionEnabled()) return
  fly(el, center(from.getBoundingClientRect()), duration, delay)
}

// Переворот: элемент (уже лицом) разворачивается из ребра — закрытая карта дилера открывается
export function turn(el: HTMLElement | null, duration: number, delay = 0): void {
  if (!el || !motionEnabled()) return
  run(el, TURN, duration, delay)
}

// Бросок: элемент (уже на месте) взлетает, переворачиваясь вокруг вертикальной оси, и падает на место —
// монета «Монетки». Прервать — settleAll(TOSS)
export function tossUp(el: HTMLElement | null, duration: number, delay = 0): void {
  if (!el || !motionEnabled()) return
  run(el, TOSS, duration, delay)
}

// Бросок на ребро: монета летит, как в tossUp (toss мс), и, упав, встаёт на ребро и крутится на месте (spin мс).
// Обе анимации — одной строкой style.animation: ребро ждёт конца полёта (до начала ничего не двигает — заливка
// только вперёд). Прервать — settleAll(TOSS) и settleAll(EDGE)
export function tossToEdge(el: HTMLElement | null, toss: number, spin: number): void {
  if (!el || !motionEnabled()) return
  el.style.animation = 'none'
  void el.offsetWidth // прежняя анимация забыта — новая начнётся с начала
  el.style.animation = `${TOSS} ${toss}ms 0ms both, ${EDGE} ${spin}ms ${toss}ms forwards`
  const done = (e: AnimationEvent) => {
    if (e.target !== el || e.animationName !== EDGE) return
    el.removeEventListener('animationend', done)
    el.style.animation = ''
  }
  el.addEventListener('animationend', done)
}

// Ушли с вкладки или свернули приложение — по возвращении всё уже на местах
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) settleAll()
  })
}
