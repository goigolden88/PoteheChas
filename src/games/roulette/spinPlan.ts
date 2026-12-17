// План вращения рулетки (Р-19, доработка 17.12) — чистыми функциями: где колесо и шарик в каждый миг вращения.
// Углы — градусы по часовой от верха. Колесо крутится по часовой и замедляется до остановки. Шарик — отдельно от
// колеса, угол на экране: бежит по ободу против часовой (навстречу колесу) и равномерно замедляется; пока ещё
// заметно бежит — падает к лункам (по спирали внутрь), касается лунки и делает несколько коротких отскоков
// вдоль обода (с подъёмом), ложится в лунку выпавшего числа и дальше едет с колесом. В конце шарик — над лункой
// числа у нижнего края колеса (под наклоном это ближний к глазу край).
// Обычное и долгое вращение — один план с разной длительностью и числом оборотов: падение и отскоки те же.
// Одно число — один план: случайность только в самом числе (rules.ts, spin)
import {
  ROULETTE_BALL_FALL_MS,
  ROULETTE_BALL_HOPS,
  ROULETTE_BALL_RIDE_MS,
  ROULETTE_BALL_SLOW,
  ROULETTE_BALL_TURNS,
  ROULETTE_LONG_BALL_TURNS,
  ROULETTE_LONG_MS,
  ROULETTE_LONG_TURNS,
  ROULETTE_SPIN_MS,
  ROULETTE_TURNS,
} from '../../config'
import { WHEEL, wheelIndex } from './rules'

export const SECTOR = 360 / WHEEL.length
export const REST = 180 // где на экране ложится шарик: внизу колеса
export const FRAME_MS = 1000 / 60 // кадр экрана 60 Гц

// Длительность и обороты: обычное вращение и «Долгое вращение»
export type SpinSpeed = { ms: number; wheelTurns: number; ballTurns: number }
export const NORMAL_SPIN: SpinSpeed = { ms: ROULETTE_SPIN_MS, wheelTurns: ROULETTE_TURNS, ballTurns: ROULETTE_BALL_TURNS }
export const LONG_SPIN: SpinSpeed = { ms: ROULETTE_LONG_MS, wheelTurns: ROULETTE_LONG_TURNS, ballTurns: ROULETTE_LONG_BALL_TURNS }

// Отскок: угол шарика на колесе при взлёте, путь вдоль обода (градусы, против часовой), начало и длительность, высота
type Hop = { from: number; span: number; at: number; ms: number; lift: number }

export type SpinPlan = {
  number: number
  ms: number // всё вращение
  wheelFrom: number // угол колеса в начале
  wheel: number // угол колеса в конце
  ball: number // угол лунки числа на колесе
  ballFrom: number // угол шарика на экране в начале
  travel: number // путь шарика по ободу до падения (градусы на экране)
  dropAt: number // мс: шарик сходит с обода
  landAt: number // мс: первое касание лунок
  settleAt: number // мс: лёг в лунку
  fallFrom: number // угол шарика на колесе, когда он сходит с обода
  fallSpeed: [number, number] // скорость шарика относительно колеса в начале и в конце падения, градусы/мс
  hops: Hop[]
  rest: number // угол шарика на колесе в конце (≡ ball)
}

// Где колесо и шарик: wheel — угол колеса, ball — угол шарика на экране, lift — высота шарика от лунок
// (0 — в лунке, 1 — на ободе)
export type Pose = { wheel: number; ball: number; lift: number }

const mod = (a: number, m: number): number => ((a % m) + m) % m

// Число лунки под углом angle на колесе (колесо не повёрнуто: зеро наверху)
export function numberAt(angle: number): number {
  return WHEEL[Math.round(mod(angle, 360) / SECTOR) % WHEEL.length]
}

// Число под шариком: колесо повёрнуто на wheel, шарик на экране — под углом screen
export const numberUnder = (wheel: number, screen: number): number => numberAt(screen - wheel)

const SLOWING = 1 - ROULETTE_BALL_SLOW // насколько шарик замедлится по ободу

// Доля пути по ободу к доле времени x: скорость падает равномерно от 1 до ROULETTE_BALL_SLOW
const rimShare = (x: number): number => (x - (SLOWING * x * x) / 2) / (1 - SLOWING / 2)

export function spinPlan(n: number, speed: SpinSpeed = NORMAL_SPIN): SpinPlan {
  const i = wheelIndex(n)
  if (i < 0) throw new RangeError(`на колесе нет числа ${n}`)
  const { ms } = speed
  const ball = i * SECTOR
  // Колесо — заданные обороты и встаёт так, что лунка числа внизу
  const wheel = mod(REST - ball, 360)
  const wheelTotal = speed.wheelTurns * 360
  const wheelFrom = wheel - wheelTotal
  const wheelAt = (t: number) => wheel - wheelTotal * (1 - t / ms) ** 2

  const hopsMs = ROULETTE_BALL_HOPS.reduce((sum, [, hopMs]) => sum + hopMs, 0)
  const dropAt = ms - ROULETTE_BALL_FALL_MS - hopsMs - ROULETTE_BALL_RIDE_MS
  if (dropAt <= 0) throw new RangeError(`вращение ${ms} мс короче падения и отскоков`)
  const landAt = dropAt + ROULETTE_BALL_FALL_MS
  const travel = speed.ballTurns * 360

  // Скорость шарика относительно колеса: при падении — по ободу плюс встречная колеса; в конце падения — как у
  // первого отскока, чтобы шарик не дёргался
  const rimSpeed = (travel * ROULETTE_BALL_SLOW) / ((1 - SLOWING / 2) * dropAt)
  const wheelSpeed = (2 * wheelTotal * (1 - dropAt / ms)) / ms
  const first = ROULETTE_BALL_HOPS.length > 0 ? ROULETTE_BALL_HOPS[0] : null
  const fallSpeed: [number, number] = [rimSpeed + wheelSpeed, first ? (first[0] * SECTOR) / first[1] : 0]
  const fallPath = (ROULETTE_BALL_FALL_MS * (fallSpeed[0] + fallSpeed[1])) / 2
  const hopsPath = ROULETTE_BALL_HOPS.reduce((sum, [sectors]) => sum + sectors * SECTOR, 0)

  // Откуда пустить шарик, чтобы после падения и отскоков он лёг в лунку числа: пробуем с 0° и сдвигаем
  const trialRest = -travel - wheelAt(dropAt) - fallPath - hopsPath
  const ballFrom = mod(ball - trialRest, 360)
  const fallFrom = ballFrom - travel - wheelAt(dropAt)

  const hops: Hop[] = []
  let from = fallFrom - fallPath
  let at = landAt
  for (const [sectors, hopMs, lift] of ROULETTE_BALL_HOPS) {
    hops.push({ from, span: sectors * SECTOR, at, ms: hopMs, lift })
    from -= sectors * SECTOR
    at += hopMs
  }
  return { number: n, ms, wheelFrom, wheel, ball, ballFrom, travel, dropAt, landAt, settleAt: at, fallFrom, fallSpeed, hops, rest: from }
}

// Поза в миг t (мс от начала; за пределами — начало или конец)
export function pose(plan: SpinPlan, t: number): Pose {
  const time = Math.min(Math.max(t, 0), plan.ms)
  const wheel = plan.wheel - (plan.wheel - plan.wheelFrom) * (1 - time / plan.ms) ** 2
  if (time <= plan.dropAt) {
    return { wheel, ball: plan.ballFrom - plan.travel * rimShare(time / plan.dropAt), lift: 1 }
  }
  if (time < plan.landAt) {
    const s = (time - plan.dropAt) / (plan.landAt - plan.dropAt)
    const [v0, v1] = plan.fallSpeed
    const path = (plan.landAt - plan.dropAt) * (v0 * s + ((v1 - v0) * s * s) / 2)
    return { wheel, ball: wheel + plan.fallFrom - path, lift: 1 - s * s }
  }
  const hop = plan.hops.find((h) => time < h.at + h.ms)
  if (!hop) return { wheel, ball: wheel + plan.rest, lift: 0 }
  const s = (time - hop.at) / hop.ms
  return { wheel, ball: wheel + hop.from - hop.span * s, lift: hop.lift * Math.sin(Math.PI * s) }
}

// Моменты для кадров анимации: каждый кадр экрана и точные моменты падения, касаний и остановки
export function frameTimes(plan: SpinPlan, step = FRAME_MS): number[] {
  const times = new Set<number>()
  for (let k = 0; k * step < plan.ms; k++) times.add(k * step)
  for (const t of [plan.dropAt, plan.landAt, plan.settleAt, plan.ms, ...plan.hops.map((h) => h.at)]) times.add(t)
  return [...times].sort((a, b) => a - b)
}
