// Колесо рулетки рисуется кодом (SVG, Р-13): 37 секторов по порядку WHEEL, стрелка сверху.
// Вращение — CSS-анимацией от 0° к углу, при котором выпавшее число под стрелкой (≈ 3 с);
// «сразу итог» — без анимации, колесо уже стоит на числе
import type { CSSProperties } from 'react'
import { ROULETTE_SPIN_MS, ROULETTE_TURNS } from '../../config'
import { colorOf, WHEEL, wheelIndex } from './rules'

const SECTOR = 360 / WHEEL.length
const OUTER = 96
const INNER = 64
const LABEL = 81

// Точка на окружности: угол — по часовой от верха
function at(r: number, deg: number): string {
  const rad = (deg * Math.PI) / 180
  return `${(r * Math.sin(rad)).toFixed(2)} ${(-r * Math.cos(rad)).toFixed(2)}`
}

const SECTORS = WHEEL.map((n, i) => {
  const a0 = (i - 0.5) * SECTOR
  const a1 = (i + 0.5) * SECTOR
  const d = `M ${at(OUTER, a0)} A ${OUTER} ${OUTER} 0 0 1 ${at(OUTER, a1)} L ${at(INNER, a1)} A ${INNER} ${INNER} 0 0 0 ${at(INNER, a0)} Z`
  return { n, d, angle: i * SECTOR }
})

// Угол поворота колеса, при котором число под стрелкой: несколько полных оборотов по часовой
export const restAngle = (n: number): number => ROULETTE_TURNS * 360 - wheelIndex(n) * SECTOR

type Props = {
  number: number // выпавшее число
  spinning: boolean // идёт вращение (анимация)
  spinId: number // новое вращение — анимация заново
  shown: boolean // число видно в середине колеса
}

export function Wheel({ number, spinning, spinId, shown }: Props) {
  const style = { '--rl-to': `${restAngle(number)}deg`, animationDuration: `${ROULETTE_SPIN_MS}ms` } as CSSProperties
  return (
    <svg className="rl-wheel-svg" viewBox="-100 -100 200 200" role="img" aria-label={shown ? `Колесо: выпало ${number}` : 'Колесо крутится'}>
      <circle r="99" className="rl-wheel-rim" />
      <g key={spinId} className={spinning ? 'rl-rotor spinning' : 'rl-rotor'} style={style}>
        {SECTORS.map(({ n, d, angle }) => (
          <g key={n}>
            <path d={d} className={`rl-f-${colorOf(n)}`} />
            <text className="rl-wheel-num" transform={`rotate(${angle.toFixed(2)}) translate(0 ${-LABEL})`} textAnchor="middle" dominantBaseline="central">
              {n}
            </text>
          </g>
        ))}
      </g>
      <circle r={INNER - 2} className="rl-wheel-hub" />
      {shown && (
        <>
          <circle r="26" className={`rl-f-${colorOf(number)}`} />
          <text className="rl-wheel-result" textAnchor="middle" dominantBaseline="central">
            {number}
          </text>
        </>
      )}
      <path d="M -7 -100 L 7 -100 L 0 -86 Z" className="rl-wheel-pointer" />
    </svg>
  )
}
