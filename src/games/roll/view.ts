// «Катись, фишка» (Р-09): камера и положение фишки на холсте — чистые функции (тест view.test.ts). Рисование —
// draw.ts, числа — config.ts. Мир — в диаметрах фишки: x — по трассе вправо, y — вверх от уровня стола.
// Камера: фишка — в левой трети; впереди видно не меньше пути за время реакции на нынешней скорости (на скорости
// кадр шире — камера «отъезжает»); по высоте плавно идёт за столом и прыжком.
import {
  ROLL_FOG_WARN_SECONDS,
  ROLL_HOPPER_SIZE,
  ROLL_SHOVEL_BLADE,
  ROLL_SHOVEL_HOP,
  ROLL_VIEW_AHEAD,
  ROLL_VIEW_FLOOR,
  ROLL_VIEW_FOLLOW,
  ROLL_VIEW_HERO,
  ROLL_VIEW_MIN,
  ROLL_VIEW_PX_MAX,
  ROLL_VIEW_TOP,
  ROLL_VIEW_ZOOM,
  ROLL_REACT_SECONDS,
} from './config'
import { cellarFloor, heightOf, hopperAt, ROLL_SHOVEL_SHADOW_STEPS, speedOf, type RollState } from './rules'
import type { Piece, Track } from './track'

// Кадр: левый край и низ (в диаметрах), ширина кадра span (диаметров), px на диаметр; холст — width × height px
export type Camera = { left: number; bottom: number; span: number; scale: number; width: number; height: number }

// За чем идёт камера: середина фишки x, её низ y и верх top, стол под ней ground, скорость (диаметров в секунду)
export type Focus = { x: number; y: number; top: number; ground: number; speed: number }

// Нужная ширина кадра (диаметров) на скорости speed при холсте шириной width px: путь за время реакции впереди
// фишки и ещё ROLL_VIEW_AHEAD; не меньше ROLL_VIEW_MIN и не крупнее ROLL_VIEW_PX_MAX px на диаметр
export function spanFor(speed: number, width: number): number {
  const react = (speed * ROLL_REACT_SECONDS + ROLL_VIEW_AHEAD) / (1 - ROLL_VIEW_HERO)
  return Math.max(ROLL_VIEW_MIN, width / ROLL_VIEW_PX_MAX, react)
}

// Камера кадра: prev — камера прошлого кадра (null — сразу на месте), dt — секунд с него. Ширина кадра растёт
// сразу (меньше нужной не бывает), сжимается плавно; по высоте — плавно, но фишка всегда в кадре
export function cameraFor(f: Focus, width: number, height: number, prev: Camera | null, dt: number): Camera {
  const need = spanFor(f.speed, width)
  const span = prev ? Math.max(need, prev.span + (need - prev.span) * Math.min(1, dt * ROLL_VIEW_ZOOM)) : need
  const scale = width / span
  const tall = height / scale
  const left = f.x - span * ROLL_VIEW_HERO
  let target = Math.min(f.ground, f.y) - tall * ROLL_VIEW_FLOOR
  if (f.top + ROLL_VIEW_TOP > target + tall) target = f.top + ROLL_VIEW_TOP - tall
  let bottom = prev ? prev.bottom + (target - prev.bottom) * Math.min(1, dt * ROLL_VIEW_FOLLOW) : target
  // Фишка целиком в кадре, как бы ни отстала камера
  bottom = Math.min(bottom, f.y - 0.1)
  bottom = Math.max(bottom, f.top + 0.1 - tall)
  return { left, bottom, span, scale, width, height }
}

// Точка мира → точка холста (px от левого верхнего угла)
export const screenX = (c: Camera, x: number): number => (x - c.left) * c.scale
export const screenY = (c: Camera, y: number): number => c.height - (y - c.bottom) * c.scale

// ─── Трасса под фишкой ───────────────────────────────────────────────────────────────────────────

// Высота стола в точке x (без преград); провал — null
export function groundAt(track: Track, x: number): number | null {
  const i = track.indexAt(x)
  const lx = x - track.start(i)
  for (const g of track.piece(i).ground) {
    if (lx >= g.x0 && lx < g.x1) return g.pit ? null : g.y0 + ((g.y1 - g.y0) * (lx - g.x0)) / (g.x1 - g.x0)
  }
  return 0
}

// «Стол» для камеры: под фишкой в подвале (Р-34) — его пол (на пандусе — пандус), иначе — стол; над провалом, люком и
// проломленной трещиной и под полкой — тоже уровень стола: на нём и в прыжке кадр не двигается
export function floorAt(track: Track, s: Pick<RollState, 'x' | 'floor'>): number {
  const i = track.indexAt(s.x)
  const { cellar } = track.piece(i)
  if (s.floor === -1 && cellar) return cellarFloor(cellar, s.x - track.start(i))
  return groundAt(track, s.x) ?? 0
}

// Предупреждение о тумане (Р-32): знак «%» у правого края кадра — до ближайшего тумана впереди осталось не больше
// ROLL_FOG_WARN_SECONDS пути на нынешней скорости. Въехали или туман в кадре целиком (правый край кадра right —
// не левее его конца) — знака нет
export function fogWarning(track: Track, s: Pick<RollState, 'x' | 'steps' | 'boost'>, right: number): boolean {
  const far = s.x + speedOf(s) * ROLL_FOG_WARN_SECONDS
  for (let i = track.indexAt(s.x); track.start(i) <= far; i++) {
    const fog = track.piece(i).fog
    if (!fog) continue
    const x0 = track.start(i) + fog.x0
    if (x0 <= s.x) continue // въехали (или уже позади)
    return x0 <= far && track.start(i) + fog.x1 > right
  }
  return false
}

// ─── «Лопатка крупье» и «Кость-попрыгун» (Р-35) ──────────────────────────────────────────────────

// Знак «скачет кость» у правого края кадра: двинулась (до неё — не больше 2 с пути), но в кадр ещё не въехала целиком;
// null — знака нет, иначе высота её опоры (стол или пол подвала)
export function hopperWarning(track: Track, s: Pick<RollState, 'x' | 'hopper' | 'hopperPiece'>, right: number): number | null {
  const at = hopperAt(track, s)
  if (!at || at.x < s.x || at.x + ROLL_HOPPER_SIZE / 2 <= right) return null
  return track.piece(s.hopperPiece).hopper?.y ?? null
}

// Тень лопатки у левого края: доля её двух секунд (0…1); тени нет — null
export const shovelShadow = (s: Pick<RollState, 'shovel' | 'shovelHit'>): number | null =>
  s.shovel > 0 && s.shovel <= ROLL_SHOVEL_SHADOW_STEPS && s.shovelHit === 0 ? s.shovel / ROLL_SHOVEL_SHADOW_STEPS : null

// Где рисовать лопатку: передняя кромка x и низ полотна y. Едет по столу и рельефу, над преградами приподнимается — тем же
// путём, что фишка; преграду, о которую разобьётся, встречает в лоб. Лопатки не видно (нет или только тень) — null
export function shovelPose(track: Track, s: Pick<RollState, 'shovel' | 'shovelX' | 'shovelHit' | 'smashed'>): { x: number; y: number } | null {
  if (s.shovel === 0 || shovelShadow(s) !== null) return null
  const x = s.shovelX
  let y = groundAt(track, x) ?? 0
  if (s.shovelHit === 0) {
    for (let i = track.indexAt(Math.max(0, x - ROLL_SHOVEL_BLADE - ROLL_SHOVEL_HOP)); track.start(i) <= x + ROLL_SHOVEL_HOP; i++) {
      for (const b of track.piece(i).blocks) {
        if (s.smashed.includes(b.id)) continue
        const away = Math.max(0, track.start(i) + b.x0 - x, x - ROLL_SHOVEL_BLADE - track.start(i) - b.x1) / ROLL_SHOVEL_HOP
        if (away < 1) y = Math.max(y, (b.y + b.h) * (1 - away * away))
      }
    }
  }
  return { x, y }
}

// ─── Петля ───────────────────────────────────────────────────────────────────────────────────────

// Петля на холсте — круг: середина фишки идёт по кругу радиуса LOOP_R (кольцо касается стола в середине петли).
// По трассе петля — отрезок длины len (правила ведут фишку прямо); на холсте путь — половина до середины, круг,
// половина после: доля пройденного по трассе = доля пути на холсте. LOOP_R = 1,5: круг — 3π ≈ 9,4 диаметра,
// поворот фишки за круг — ровно три оборота, вращение после петли без скачка
export const LOOP_R = 1.5

// Точка пути в петле: f — доля отрезка (0…1); dx — от начала петли, y — середина фишки над столом, along — путь
// на холсте от начала петли (для вращения)
export function loopPath(len: number, f: number): { dx: number; y: number; along: number } {
  const half = len / 2
  const ring = 2 * Math.PI * LOOP_R
  const s = Math.max(0, Math.min(1, f)) * (len + ring)
  if (s <= half) return { dx: s, y: 0.5, along: s }
  if (s >= half + ring) return { dx: s - ring, y: 0.5, along: s }
  const a = (s - half) / LOOP_R
  return { dx: half + LOOP_R * Math.sin(a), y: 0.5 + LOOP_R - LOOP_R * Math.cos(a), along: s }
}

// Фишка на холсте: середина x, низ y, поворот (радианы, по пройденному пути: оборот — π диаметра), плашмя ли
export type Pose = { x: number; y: number; angle: number; flat: boolean }

// Где рисовать фишку: обычно — где она по правилам; в петле — на круге
export function heroPose(track: Track, s: Pick<RollState, 'x' | 'y' | 'flat'>): Pose {
  const i = track.indexAt(s.x)
  const start = track.start(i)
  const p: Piece = track.piece(i)
  const lx = s.x - start
  if (p.loop && lx >= p.loop.x0 && lx < p.loop.x1) {
    const len = p.loop.x1 - p.loop.x0
    const at = loopPath(len, (lx - p.loop.x0) / len)
    return { x: start + p.loop.x0 + at.dx, y: s.y + at.y - 0.5, angle: 2 * (start + p.loop.x0 + at.along), flat: false }
  }
  return { x: s.x, y: s.y, angle: 2 * s.x, flat: heightOf(s) < 1 }
}
