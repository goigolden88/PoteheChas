// План вращения рулетки (Р-19) — чистой функцией: где встанут колесо и шарик для выпавшего числа.
// Углы — градусы по часовой от верха колеса. Колесо крутится по часовой от 0° к wheel. Шарик нарисован
// внутри колеса (его группа поворачивается вместе с колесом) и бежит от ballFrom к ball против часовой —
// навстречу колесу; к доле drop падает с обода внутрь, к доле settle лёг в лунку и дальше едет с колесом.
// В конце шарик — над лункой выпавшего числа у нижнего края колеса (под наклоном это ближний к глазу край).
// Одно число — один план: случайность только в самом числе (rules.ts, spin)
import { ROULETTE_BALL_DROP, ROULETTE_BALL_SETTLE, ROULETTE_BALL_TURNS, ROULETTE_TURNS } from '../../config'
import { WHEEL, wheelIndex } from './rules'

export const SECTOR = 360 / WHEEL.length
export const REST = 180 // где на экране ложится шарик: внизу колеса
export const THROW = 180 // откуда на экране шарик пущен по ободу

export type SpinPlan = {
  wheel: number // конечный угол колеса
  ballFrom: number // угол шарика на колесе в начале
  ball: number // угол шарика на колесе в конце — середина лунки числа
  ballTurns: number // полных оборотов шарика навстречу колесу (считая от колеса)
  drop: number // доля вращения: шарик падает с обода к лункам
  settle: number // доля вращения: шарик лёг в лунку
}

const mod = (a: number, m: number): number => ((a % m) + m) % m

// Число лунки под углом angle на колесе (колесо не повёрнуто: зеро наверху)
export function numberAt(angle: number): number {
  return WHEEL[Math.round(mod(angle, 360) / SECTOR) % WHEEL.length]
}

// Число под шариком: колесо повёрнуто на wheel, шарик на экране — под углом screen
export const numberUnder = (wheel: number, screen: number): number => numberAt(screen - wheel)

export function spinPlan(n: number): SpinPlan {
  const i = wheelIndex(n)
  if (i < 0) throw new RangeError(`на колесе нет числа ${n}`)
  const ball = i * SECTOR
  // Колесо — полные обороты и ещё до того, чтобы лунка числа встала внизу
  const wheel = ROULETTE_TURNS * 360 + mod(REST - ball, 360)
  // В начале колесо на 0°: шарик на экране там же, где на колесе, — у THROW
  const ballFrom = ball + ROULETTE_BALL_TURNS * 360 + mod(THROW - ball, 360)
  return { wheel, ballFrom, ball, ballTurns: ROULETTE_BALL_TURNS, drop: ROULETTE_BALL_DROP, settle: ROULETTE_BALL_SETTLE }
}
