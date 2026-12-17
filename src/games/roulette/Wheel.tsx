// Колесо рулетки — псевдо-3D кодом (SVG, Р-13, Р-19), без библиотек: колесо лежит под наклоном (rotateX
// в контейнере с perspective — styles.css), под ним тень-эллипс без наклона, обод и конус — градиентами.
// Ротор — 37 секторов с числами и лунками по порядку WHEEL. Шарик — внутри ротора: группа-орбита
// поворачивается навстречу колесу, вложенная группа сдвигает его с обода к лункам с подскоком.
// Вращение — CSS-анимациями только transform (кадры rl-spin, rl-orbit, rl-fall), углы — spinPlan.ts.
// Не крутится — колесо и шарик сразу на конечных местах, выпавшее число в середине.
// Крутится — число в середине проявляется, когда колесо встало
import { useId, type CSSProperties } from 'react'
import { animTiming, APPEAR } from '../../anim/fly'
import { ANIM_APPEAR, ROULETTE_SPIN_MS } from '../../config'
import { colorOf, WHEEL } from './rules'
import { SECTOR, spinPlan } from './spinPlan'

const RIM = 99 // край чаши
const TRACK = 93 // дорожка шарика по ободу
const OUTER = 87 // ротор: кольцо чисел снаружи
const POCKETS = 74 // кольцо лунок
const CONE = 61 // конус в середине
const LABEL = 80.5 // радиус надписей чисел
const POCKET = 67.5 // радиус шарика в лунке
const BALL = 4.3
const CENTER = 24 // кружок выпавшего числа

// Точка на окружности: угол — по часовой от верха
function at(r: number, deg: number): string {
  const rad = (deg * Math.PI) / 180
  return `${(r * Math.sin(rad)).toFixed(2)} ${(-r * Math.cos(rad)).toFixed(2)}`
}

// Сектор кольца от r0 до r1 между углами a0 и a1
function ring(r0: number, r1: number, a0: number, a1: number): string {
  return `M ${at(r1, a0)} A ${r1} ${r1} 0 0 1 ${at(r1, a1)} L ${at(r0, a1)} A ${r0} ${r0} 0 0 0 ${at(r0, a0)} Z`
}

const SECTORS = WHEEL.map((n, i) => {
  const a0 = (i - 0.5) * SECTOR
  const a1 = (i + 0.5) * SECTOR
  return { n, angle: i * SECTOR, label: ring(POCKETS, OUTER, a0, a1), pocket: ring(CONE, POCKETS, a0, a1) }
})

// Перегородки лунок: от конуса до внешнего края чисел
const FRETS = WHEEL.map((_, i) => `M ${at(CONE, (i - 0.5) * SECTOR)} L ${at(OUTER, (i - 0.5) * SECTOR)}`).join(' ')

type Props = {
  number: number // выпавшее число
  spinning: boolean // идёт вращение (анимация)
  spinId: number // новое вращение — анимация заново
}

export function Wheel({ number, spinning, spinId }: Props) {
  const id = `rlw${useId().replace(/[^a-zA-Z0-9_-]/g, '')}` // градиенты — свои у каждого колеса на странице
  const plan = spinPlan(number)
  const style = {
    '--rl-to': `${plan.wheel}deg`,
    '--rl-ball-from': `${plan.ballFrom}deg`,
    '--rl-ball-to': `${plan.ball}deg`,
    '--rl-lift': `${POCKET - TRACK}px`,
    '--rl-spin': `${ROULETTE_SPIN_MS}ms`,
    '--rl-orbit': `${Math.round(ROULETTE_SPIN_MS * plan.settle)}ms`,
    '--rl-fall-at': `${Math.round(ROULETTE_SPIN_MS * plan.drop)}ms`,
    '--rl-fall': `${Math.round(ROULETTE_SPIN_MS * (plan.settle - plan.drop))}ms`,
  } as CSSProperties
  const fill = (name: string) => `url(#${id}-${name})`
  return (
    <div key={spinId} className={spinning ? 'rl-wheel3d spinning' : 'rl-wheel3d'} style={style}>
      <span className="rl-wheel-shadow" aria-hidden="true" />
      <svg className="rl-wheel-svg" viewBox="-100 -100 200 200" role="img" aria-label={spinning ? 'Колесо крутится' : `Колесо: выпало ${number}`}>
        <defs>
          <radialGradient id={`${id}-rim`}>
            <stop offset="0.86" className="rl-s-wood" />
            <stop offset="0.93" className="rl-s-wood-hi" />
            <stop offset="1" className="rl-s-wood" />
          </radialGradient>
          <radialGradient id={`${id}-cone`} cx="0.42" cy="0.38" r="0.7">
            <stop offset="0" className="rl-s-wood-hi" />
            <stop offset="1" className="rl-s-wood" />
          </radialGradient>
          <radialGradient id={`${id}-ball`} cx="0.35" cy="0.3" r="0.75">
            <stop offset="0" className="rl-s-ball" />
            <stop offset="1" className="rl-s-ball-shade" />
          </radialGradient>
          <radialGradient id={`${id}-metal`} cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" className="rl-s-ball" />
            <stop offset="1" className="rl-s-metal" />
          </radialGradient>
        </defs>
        <circle r={RIM} fill={fill('rim')} className="rl-wheel-rim" />
        <circle r={TRACK} className="rl-wheel-track" />
        <g className="rl-rotor">
          {SECTORS.map(({ n, angle, label, pocket }) => (
            <g key={n}>
              <path d={label} className={`rl-f-${colorOf(n)}`} />
              <path d={pocket} className={`rl-f-${colorOf(n)}`} />
              <text className="rl-wheel-num" transform={`rotate(${angle.toFixed(2)}) translate(0 ${-LABEL})`} textAnchor="middle" dominantBaseline="central">
                {n}
              </text>
            </g>
          ))}
          <circle r={(CONE + POCKETS) / 2} strokeWidth={POCKETS - CONE} className="rl-wheel-pockets" />
          <path d={FRETS} className="rl-wheel-frets" />
          <circle r={POCKETS} className="rl-wheel-line" />
          <circle r={OUTER} className="rl-wheel-line" />
          <circle r={CONE} fill={fill('cone')} className="rl-wheel-cone" />
          <path d="M 0 -15 V 15 M -15 0 H 15" className="rl-wheel-turret" />
          <circle r="7" fill={fill('metal')} />
          <g className="rl-orbit">
            <g className="rl-fall">
              <circle cy={-POCKET} r={BALL} fill={fill('ball')} className="rl-wheel-ball" />
            </g>
          </g>
        </g>
        <g className={spinning ? APPEAR : undefined} style={spinning ? animTiming(ROULETTE_SPIN_MS, ANIM_APPEAR) : undefined}>
          <circle r={CENTER} className={`rl-f-${colorOf(number)} rl-wheel-center`} />
          <text className="rl-wheel-result" textAnchor="middle" dominantBaseline="central">
            {number}
          </text>
        </g>
      </svg>
    </div>
  )
}
