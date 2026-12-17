// Колесо рулетки — псевдо-3D кодом (SVG, Р-13, Р-19), без библиотек: колесо лежит под наклоном (rotateX
// в контейнере с perspective — styles.css), под ним тень-эллипс без наклона, обод и конус — градиентами.
// Ротор — 37 секторов с числами и лунками по порядку WHEEL. Шарик — над ротором: группа-орбита поворачивает его
// по кругу, вложенная группа сдвигает с обода к лункам и поднимает в отскоках.
// Вращение — анимациями только transform (Web Animations, кадры — каждый кадр экрана из spinPlan.ts:
// pose и frameTimes); имена анимаций — rl-spin, rl-orbit, rl-fall (по ним меряет сценарий снимков).
// Не крутится — колесо и шарик сразу на конечных местах, выпавшее число в середине.
// Крутится — число в середине проявляется, когда колесо встало
import { useId, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { animTiming, APPEAR } from '../../anim/fly'
import { ANIM_APPEAR } from '../../config'
import { colorOf, WHEEL } from './rules'
import { frameTimes, NORMAL_SPIN, pose, SECTOR, spinPlan, type Pose, type SpinSpeed } from './spinPlan'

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

// Сдвиг шарика к центру: высота 1 — на ободе, 0 — в лунке (единицы — px системы координат SVG)
const rise = (lift: number) => `translateY(${(-(TRACK - POCKET) * lift).toFixed(2)}px)`
const turn = (deg: number) => `rotate(${deg.toFixed(2)}deg)`

const TRANSFORMS: [string, (p: Pose) => string][] = [
  ['rl-spin', (p) => turn(p.wheel)],
  ['rl-orbit', (p) => turn(p.ball)],
  ['rl-fall', (p) => rise(p.lift)],
]

type Props = {
  number: number // выпавшее число
  spinning: boolean // идёт вращение (анимация)
  spinId: number // новое вращение — анимация заново
  speed?: SpinSpeed // обычное или «Долгое вращение»
}

export function Wheel({ number, spinning, spinId, speed = NORMAL_SPIN }: Props) {
  const id = `rlw${useId().replace(/[^a-zA-Z0-9_-]/g, '')}` // градиенты — свои у каждого колеса на странице
  const plan = spinPlan(number, speed)
  const end = pose(plan, plan.ms)
  const rotor = useRef<SVGGElement>(null)
  const orbit = useRef<SVGGElement>(null)
  const fall = useRef<SVGGElement>(null)

  // Вращение: колесо, орбита и высота шарика — по кадрам плана; конец кадров — конечные места (как без вращения)
  useLayoutEffect(() => {
    const els = [rotor.current, orbit.current, fall.current]
    if (!spinning || els.some((el) => !el?.animate)) return
    const p = spinPlan(number, speed)
    const times = frameTimes(p)
    const poses = times.map((t) => pose(p, t))
    const runs = TRANSFORMS.map(([name, transform], k) => {
      const frames = poses.map((q, j) => ({ offset: times[j] / p.ms, transform: transform(q) }))
      return (els[k] as SVGGElement).animate(frames, { duration: p.ms, easing: 'linear', fill: 'both', id: name })
    })
    return () => runs.forEach((a) => a.cancel())
  }, [spinning, spinId, number, speed])

  const fill = (name: string) => `url(#${id}-${name})`
  return (
    <div key={spinId} className={spinning ? 'rl-wheel3d spinning' : 'rl-wheel3d'}>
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
        <g ref={rotor} className="rl-rotor" style={{ transform: turn(end.wheel) }}>
          {SECTORS.map(({ n, angle, label, pocket }) => (
            <g key={n}>
              <path d={label} className={`rl-f-${colorOf(n)}`} />
              <path d={pocket} className={`rl-f-${colorOf(n)}`} />
              <text
                className="rl-wheel-num"
                data-wheel-n={n}
                transform={`rotate(${angle.toFixed(2)}) translate(0 ${-LABEL})`}
                textAnchor="middle"
                dominantBaseline="central"
              >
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
        </g>
        <g ref={orbit} className="rl-orbit" style={{ transform: turn(end.ball) }}>
          <g ref={fall} className="rl-fall" style={{ transform: rise(end.lift) }}>
            <circle cy={-POCKET} r={BALL} fill={fill('ball')} className="rl-wheel-ball" />
          </g>
        </g>
        <g className={spinning ? APPEAR : undefined} style={spinning ? (animTiming(plan.ms, ANIM_APPEAR) as CSSProperties) : undefined}>
          <circle r={CENTER} className={`rl-f-${colorOf(number)} rl-wheel-center`} />
          <text className="rl-wheel-result" textAnchor="middle" dominantBaseline="central">
            {number}
          </text>
        </g>
      </svg>
    </div>
  )
}
