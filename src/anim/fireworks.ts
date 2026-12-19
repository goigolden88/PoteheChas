// План фейерверка (Р-24 п. 1, Р-17) — чистая функция без случайности: где залпы, куда и когда разлетаются
// частицы. Проигрывает экран (кружки и лучи CSS, кадры anim-spark в styles.css — только transform и opacity);
// здесь — только места и время. Залпы — по очереди через ANIM_ZERO_STEP (не влезают — шаг короче), частицы
// залпа — равномерно по кругу, у соседних залпов круг повёрнут на полшага; через одну — дальше и ближе.
// Всё кончается за ANIM_ZERO_FADE до конца ANIM_ZERO_MS: слой уходит уже без частиц.
import { ANIM_ZERO_BURSTS, ANIM_ZERO_FADE, ANIM_ZERO_MS, ANIM_ZERO_SPARK_MS, ANIM_ZERO_SPARKS, ANIM_ZERO_STEP } from '../config'

// Частица: ключ, залп, место залпа в % слоя, угол (градусы, 0 — вверх, по часовой), дальность (доля радиуса
// залпа), задержка и длительность полёта — мс от начала фейерверка
export type Spark = { key: string; burst: number; x: number; y: number; angle: number; reach: number; delay: number; duration: number }

export type FireworksTiming = { bursts: number; sparks: number; step: number; duration: number; total: number; fade: number }

export const ZERO_TIMING: FireworksTiming = {
  bursts: ANIM_ZERO_BURSTS,
  sparks: ANIM_ZERO_SPARKS,
  step: ANIM_ZERO_STEP,
  duration: ANIM_ZERO_SPARK_MS,
  total: ANIM_ZERO_MS,
  fade: ANIM_ZERO_FADE,
}

// Места залпов по очереди, % ширины и высоты слоя: выше, ниже и по бокам от надписи (она — посередине); от края
// не ближе 24 % — радиус залпа в styles.css (.rl-fx) не больше 18 % меньшей стороны окна, искры в окне
export const BURST_AT: readonly (readonly [number, number])[] = [
  [50, 24],
  [27, 38],
  [73, 36],
  [34, 72],
  [68, 74],
]

const REACH = [1, 0.7] // дальность частиц через одну

export function planFireworks(timing: FireworksTiming = ZERO_TIMING): Spark[] {
  const { bursts, sparks, step, total, fade } = timing
  const end = Math.max(0, total - fade) // к этому мигу все частицы погасли
  const duration = Math.min(timing.duration, end)
  const gap = bursts > 1 ? Math.min(step, Math.floor((end - duration) / (bursts - 1))) : 0
  const out: Spark[] = []
  for (let b = 0; b < bursts; b++) {
    const [x, y] = BURST_AT[b % BURST_AT.length]
    for (let i = 0; i < sparks; i++) {
      const angle = Math.round(((i + (b % 2) / 2) * 360) / sparks)
      out.push({ key: `${b}-${i}`, burst: b, x, y, angle, reach: REACH[i % REACH.length], delay: b * gap, duration })
    }
  }
  return out
}

// Когда погаснет последняя частица: мс от начала; пустой план — 0
export function fireworksEnd(sparks: Spark[]): number {
  return sparks.reduce((end, s) => Math.max(end, s.delay + s.duration), 0)
}
