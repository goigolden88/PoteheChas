// «Катись, фишка» (Р-09, Р-13): рисование на холсте — отдельно от правил и камеры. Всё кодом: стол, горки,
// трамплины, провалы, ступени и стопки карт, кубик, стакан, арка, петля, мелкие фишки, фишка-герой. Рисуется
// только видимое (куски трассы в кадре). Цвета — переменные гаммы (--roll-…, src/styles.css): читаются при
// открытии экрана (readPalette), цвета номиналов — одинаковые во всех гаммах. Бонусы (Р-29): сияние «Щита» вокруг
// фишки, мостик над провалом, значки находимых — «Магнит» подковой, «Двойной прыжок» двумя стрелками вверх, на полке ещё
// «Сейф» дверцей с ручкой и «Фальшивка» фишкой со знаком вопроса (Р-36). Туман
// «Инфляция» (Р-32): лиловая полоса с «%» и знак «%» у правого края перед ним. «Полка» (Р-33) — тонкая доска на
// кронштейнах над столом. «Подвал» (Р-34) — тёмная пустота под столом с полом и пандусом; вход — тонкие доски с изломом
// (проломленные — дыра с обломками) или открытый люк. «Лопатка крупье» (Р-35) — тень у левого края, потом оранжевая
// лопатка позади фишки; «Кость-попрыгун» — малиновый кубик дугами и знак у правого края; разбились — кучка обломков.
import {
  ROLL_ARCH,
  ROLL_BLOCKS,
  ROLL_CELLAR,
  ROLL_CELLAR_ROOF,
  ROLL_COIN_SIZE,
  ROLL_CRACK_BOARD,
  ROLL_DT,
  ROLL_FIND_SIZE,
  ROLL_FLAT_HEIGHT,
  ROLL_FOG_HEIGHT,
  ROLL_FOG_SIGN,
  ROLL_FOG_SIGN_PX,
  ROLL_HERO_SIZE,
  ROLL_HOPPER_SIZE,
  ROLL_SHELF,
  ROLL_SHELF_BOARD,
  ROLL_SHELF_BRACKET,
  ROLL_SHIELD_GLOW,
  ROLL_SHOVEL_BLADE,
  ROLL_SHOVEL_THICK,
  ROLL_STEPS_PER_SECOND,
  type BlockKind,
  type FindKind,
  type Nominal,
} from './config'
import { hopperAt, nominalOf, ROLL_WRECK_STEPS, speedOf, type RollState, type Wreck } from './rules'
import type { Block, Cellar, Piece, Track } from './track'
import { fogWarning, heroPose, hopperWarning, loopPath, LOOP_R, screenX, screenY, shovelPose, shovelShadow, type Camera } from './view'

export type Palette = {
  sky: string
  skyLow: string
  table: string
  tableEdge: string
  relief: string
  reliefEdge: string
  pit: string
  card: string
  cardBack: string
  cardEdge: string
  die: string
  pip: string
  cup: string
  cupHi: string
  coin: string
  coinEdge: string
  loop: string
  chip: Record<Nominal, string>
  chipStripe: string
  onChip: string
  shield: string
  bridge: string
  bridgeEdge: string
  find: string
  findEdge: string
  magnet: string
  double: string
  safeDoor: string
  decoy: string
  fog: string
  fogTop: string
  fogEdge: string
  fogSign: string
  onFogSign: string
  shelf: string
  shelfEdge: string
  cellar: string
  crack: string
  crackEdge: string
  shovel: string
  shovelEdge: string
  shovelShadow: string
  hopper: string
  hopperEdge: string
}

// Переменные гаммы → палитра; нет переменной — запасной цвет (холст не остаётся пустым)
export function readPalette(el: Element = document.documentElement): Palette {
  const css = getComputedStyle(el)
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  return {
    sky: v('--roll-sky', '#0d1626'),
    skyLow: v('--roll-sky-low', '#18233a'),
    table: v('--roll-table', '#1d4a33'),
    tableEdge: v('--roll-table-edge', '#3f8f63'),
    relief: v('--roll-relief', '#5b4632'),
    reliefEdge: v('--roll-relief-edge', '#9a7650'),
    pit: v('--roll-pit', '#05070a'),
    card: v('--roll-card', '#f4f1e8'),
    cardBack: v('--roll-card-back', '#8e2b2b'),
    cardEdge: v('--roll-card-edge', '#3a1414'),
    die: v('--roll-die', '#f4f1e8'),
    pip: v('--roll-pip', '#17212b'),
    cup: v('--roll-cup', '#5a3a22'),
    cupHi: v('--roll-cup-hi', '#b07a48'),
    coin: v('--roll-coin', '#e9ecf2'),
    coinEdge: v('--roll-coin-edge', '#5b9dff'),
    loop: v('--roll-loop', '#b8bcc6'),
    chip: {
      5: v('--roll-chip-5', '#c62828'),
      25: v('--roll-chip-25', '#2e7d32'),
      100: v('--roll-chip-100', '#1f1f24'),
      500: v('--roll-chip-500', '#6a1b9a'),
    },
    chipStripe: v('--roll-chip-stripe', '#f4f1e8'),
    onChip: v('--on-roll-chip', '#ffffff'),
    shield: v('--roll-shield', '#7fd8ff'),
    bridge: v('--roll-bridge', '#b08a5e'),
    bridgeEdge: v('--roll-bridge-edge', '#5b4632'),
    find: v('--roll-find', '#ffd54a'),
    findEdge: v('--roll-find-edge', '#8a6a00'),
    magnet: v('--roll-magnet', '#d32f2f'),
    double: v('--roll-double', '#1565c0'),
    safeDoor: v('--roll-safe-door', '#2f3b4a'),
    decoy: v('--roll-decoy', '#4a148c'),
    fog: v('--roll-fog', 'rgba(160, 105, 255, 0.6)'),
    fogTop: v('--roll-fog-top', 'rgba(160, 105, 255, 0)'),
    fogEdge: v('--roll-fog-edge', '#b48bff'),
    fogSign: v('--roll-fog-sign', '#6f35d6'),
    onFogSign: v('--on-roll-fog-sign', '#ffffff'),
    shelf: v('--roll-shelf', '#b9773f'),
    shelfEdge: v('--roll-shelf-edge', '#f0d0a4'),
    cellar: v('--roll-cellar', '#2a2233'),
    crack: v('--roll-crack', '#c98a4b'),
    crackEdge: v('--roll-crack-edge', '#ffe2b0'),
    shovel: v('--roll-shovel', '#ff8a2b'),
    shovelEdge: v('--roll-shovel-edge', '#fff0dc'),
    shovelShadow: v('--roll-shovel-shadow', 'rgba(0, 0, 0, 0.75)'),
    hopper: v('--roll-hopper', '#e0247e'),
    hopperEdge: v('--roll-hopper-edge', '#ffffff'),
  }
}

type Ctx = CanvasRenderingContext2D

// Прямоугольник со скруглёнными углами (px)
function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + k, y)
  ctx.arcTo(x + w, y, x + w, y + h, k)
  ctx.arcTo(x + w, y + h, x, y + h, k)
  ctx.arcTo(x, y + h, x, y, k)
  ctx.arcTo(x, y, x + w, y, k)
  ctx.closePath()
}

// Мировой прямоугольник x0…x1 × y0…y1 → px: левый верх, ширина, высота
function box(c: Camera, x0: number, x1: number, y0: number, y1: number): [number, number, number, number] {
  const sx = screenX(c, x0)
  const sy = screenY(c, y1)
  return [sx, sy, screenX(c, x1) - sx, screenY(c, y0) - sy]
}

// ─── Предметы ────────────────────────────────────────────────────────────────────────────────────

// Стопка карт: рубашки краем, лицевая карта сверху, этажи — разделены
function cardStack(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number, y0: number, y1: number, floors: number): void {
  const [sx, sy, w, h] = box(c, x0, x1, y0, y1)
  const r = c.scale * 0.04
  ctx.fillStyle = p.cardBack
  rrect(ctx, sx, sy, w, h, r)
  ctx.fill()
  ctx.strokeStyle = p.cardEdge
  ctx.lineWidth = Math.max(1, c.scale * 0.025)
  ctx.stroke()
  // Края карт — тонкие линии через каждую четверть диаметра
  ctx.globalAlpha = 0.35
  ctx.beginPath()
  for (let y = y0 + 0.25; y < y1 - 0.05; y += 0.25) {
    const ly = screenY(c, y)
    ctx.moveTo(sx + w * 0.06, ly)
    ctx.lineTo(sx + w * 0.94, ly)
  }
  ctx.stroke()
  ctx.globalAlpha = 1
  // Этажи — лицевая карта сверху каждого этажа
  const n = Math.max(1, floors)
  for (let k = 1; k <= n; k++) {
    const top = y0 + ((y1 - y0) * k) / n
    const [fx, fy, fw] = box(c, x0 - 0.05, x1 + 0.05, top - 0.07, top)
    ctx.fillStyle = p.card
    rrect(ctx, fx, fy, fw, Math.max(2, c.scale * 0.07), r)
    ctx.fill()
    ctx.stroke()
  }
}

// Кубик: скруглённый квадрат с точками (большой — шесть, обычный — пять)
function die(ctx: Ctx, c: Camera, p: Palette, b: Pick<Block, 'x0' | 'x1' | 'y' | 'h'>, six: boolean): void {
  const [sx, sy, w, h] = box(c, b.x0, b.x1, b.y, b.y + b.h)
  ctx.fillStyle = p.die
  rrect(ctx, sx, sy, w, h, Math.min(w, h) * 0.18)
  ctx.fill()
  ctx.strokeStyle = p.pip
  ctx.lineWidth = Math.max(1, c.scale * 0.03)
  ctx.stroke()
  ctx.fillStyle = p.pip
  const dot = Math.min(w, h) * 0.09
  const at = (fx: number, fy: number) => {
    ctx.beginPath()
    ctx.arc(sx + w * fx, sy + h * fy, dot, 0, Math.PI * 2)
    ctx.fill()
  }
  const spots: [number, number][] = six
    ? [[0.28, 0.25], [0.28, 0.5], [0.28, 0.75], [0.72, 0.25], [0.72, 0.5], [0.72, 0.75]]
    : [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]]
  for (const [fx, fy] of spots) at(fx, fy)
}

// Стакан для костей: шире кверху, ободок и блик
function cup(ctx: Ctx, c: Camera, p: Palette, b: Pick<Block, 'x0' | 'x1' | 'y' | 'h'>): void {
  const inset = (b.x1 - b.x0) * 0.12
  ctx.fillStyle = p.cup
  ctx.beginPath()
  ctx.moveTo(screenX(c, b.x0 + inset), screenY(c, b.y))
  ctx.lineTo(screenX(c, b.x1 - inset), screenY(c, b.y))
  ctx.lineTo(screenX(c, b.x1), screenY(c, b.y + b.h))
  ctx.lineTo(screenX(c, b.x0), screenY(c, b.y + b.h))
  ctx.closePath()
  ctx.fill()
  const [rx, ry, rw, rh] = box(c, b.x0 - 0.04, b.x1 + 0.04, b.y + b.h - 0.16, b.y + b.h)
  ctx.fillStyle = p.cupHi
  rrect(ctx, rx, ry, rw, rh, rh / 2)
  ctx.fill()
  const [hx, hy, hw, hh] = box(c, b.x0 + inset * 1.6, b.x0 + inset * 2.3, b.y + 0.15, b.y + b.h - 0.3)
  ctx.globalAlpha = 0.45
  ctx.fillRect(hx, hy, hw, hh)
  ctx.globalAlpha = 1
}

// Преграда на столе по виду
export function drawBlock(ctx: Ctx, c: Camera, p: Palette, b: Pick<Block, 'kind' | 'x0' | 'x1' | 'y' | 'h' | 'floors'>): void {
  const kind: BlockKind = b.kind
  if (kind === 'stack1' || kind === 'stack2') cardStack(ctx, c, p, b.x0, b.x1, b.y, b.y + b.h, b.floors)
  else if (kind === 'cup') cup(ctx, c, p, b)
  else die(ctx, c, p, b, kind === 'bigDie')
}

// Арка из карт: «домик» из карт над просветом; ниже просвета — только тень на столе
export function drawArch(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number, y: number): void {
  const gap = y + ROLL_ARCH.gap / 10
  const top = y + ROLL_ARCH.top / 10
  const [sx, sy, w, h] = box(c, x0, x1, gap, top)
  ctx.fillStyle = p.cardBack
  rrect(ctx, sx, sy, w, h, c.scale * 0.05)
  ctx.fill()
  ctx.strokeStyle = p.cardEdge
  ctx.lineWidth = Math.max(1, c.scale * 0.03)
  ctx.stroke()
  // Карты домиком — «шевроны» по рядам
  const rows = Math.max(2, Math.round((top - gap) / 1.1))
  const cols = Math.max(1, Math.round((x1 - x0) / 0.8))
  ctx.strokeStyle = p.card
  ctx.lineWidth = Math.max(1, c.scale * 0.05)
  ctx.beginPath()
  for (let r = 0; r < rows; r++) {
    const yb = screenY(c, gap + ((top - gap) * r) / rows)
    const yt = screenY(c, gap + ((top - gap) * (r + 1)) / rows)
    for (let k = 0; k < cols; k++) {
      const xa = sx + (w * k) / cols
      const xb = sx + (w * (k + 1)) / cols
      ctx.moveTo(xa + 2, yb - 2)
      ctx.lineTo((xa + xb) / 2, yt + 2)
      ctx.lineTo(xb - 2, yb - 2)
    }
  }
  ctx.stroke()
  // Тень под аркой — видно, что под ней просвет
  const [tx, ty, tw, th] = box(c, x0, x1, y, y + 0.06)
  ctx.globalAlpha = 0.35
  ctx.fillStyle = p.pit
  ctx.fillRect(tx, ty, tw, th)
  ctx.globalAlpha = 1
}

// Фишка (герой и мелкая): круг цвета номинала, полосы по краю, кольцо, число; angle — поворот (радианы)
export function drawChip(ctx: Ctx, cx: number, cy: number, r: number, fill: string, p: Palette, angle: number, label: string | null): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(angle)
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  // Полосы по краю — видно вращение
  ctx.fillStyle = p.chipStripe
  for (let k = 0; k < 6; k++) {
    ctx.save()
    ctx.rotate((k * Math.PI) / 3)
    ctx.fillRect(-r * 0.14, -r, r * 0.28, r * 0.24)
    ctx.restore()
  }
  ctx.strokeStyle = p.chipStripe
  ctx.lineWidth = Math.max(1, r * 0.08)
  ctx.setLineDash([r * 0.22, r * 0.16])
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  if (label && r >= 7) {
    ctx.fillStyle = p.onChip
    ctx.font = `700 ${Math.round(r * (label.length > 2 ? 0.62 : 0.8))}px system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 0, r * 0.04)
  }
  ctx.restore()
}

// Фишка плашмя — сплющенная: вид с ребра, полосы по ребру
export function drawFlatChip(ctx: Ctx, cx: number, bottom: number, w: number, h: number, fill: string, p: Palette): void {
  ctx.fillStyle = fill
  rrect(ctx, cx - w / 2, bottom - h, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = p.chipStripe
  for (let k = 0; k < 4; k++) ctx.fillRect(cx - w / 2 + (w * (k * 2 + 1)) / 9, bottom - h, w / 12, h)
}

// ─── Бонусы (Р-29) ───────────────────────────────────────────────────────────────────────────────

// «Сейф» (Р-36) с серединой в начале координат: жёлтый квадрат — рама, в нём тёмная дверца, на ней — ручка штурвалом
function safeIcon(ctx: Ctx, r: number, p: Palette): void {
  const half = r * 0.95
  ctx.fillStyle = p.find
  ctx.strokeStyle = p.findEdge
  ctx.lineWidth = Math.max(1, r * 0.14)
  rrect(ctx, -half, -half, half * 2, half * 2, r * 0.26)
  ctx.fill()
  ctx.stroke()
  const door = half * 0.7
  ctx.fillStyle = p.safeDoor
  rrect(ctx, -door, -door, door * 2, door * 2, r * 0.14)
  ctx.fill()
  // Штурвал — кольцо и четыре спицы наружу
  ctx.strokeStyle = p.find
  ctx.lineWidth = Math.max(1.2, r * 0.15)
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.27, 0, Math.PI * 2)
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    ctx.moveTo(dx * r * 0.27, dy * r * 0.27)
    ctx.lineTo(dx * r * 0.52, dy * r * 0.52)
  }
  ctx.stroke()
}

// «Фальшивка» (Р-36) с серединой в начале координат: жёлтая фишка с тёмными полосами по краю и знаком вопроса
function decoyIcon(ctx: Ctx, r: number, p: Palette): void {
  ctx.fillStyle = p.find
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = p.decoy
  for (let k = 0; k < 6; k++) {
    ctx.save()
    ctx.rotate((k * Math.PI) / 3)
    ctx.fillRect(-r * 0.17, -r, r * 0.34, r * 0.3)
    ctx.restore()
  }
  ctx.strokeStyle = p.decoy
  ctx.lineWidth = Math.max(1, r * 0.1)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.font = `800 ${Math.round(r * 1.35)}px system-ui, -apple-system, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('?', 0, r * 0.08)
}

// Значок находимого бонуса: жёлтый кружок с каймой; внутри «Магнит» — подкова с красными концами, «Двойной
// прыжок» — две стрелки вверх; «Сейф» — квадратная дверца с ручкой, «Фальшивка» — фишка со знаком вопроса
export function drawFind(ctx: Ctx, cx: number, cy: number, r: number, kind: FindKind, p: Palette): void {
  ctx.save()
  ctx.translate(cx, cy)
  if (kind === 'safe' || kind === 'decoy') {
    if (kind === 'safe') safeIcon(ctx, r, p)
    else decoyIcon(ctx, r, p)
    ctx.restore()
    return
  }
  ctx.fillStyle = p.find
  ctx.strokeStyle = p.findEdge
  ctx.lineWidth = Math.max(1, r * 0.14)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (kind === 'magnet') {
    // Подкова концами вниз: дуга сверху, ножки, концы — полюсами
    const w = r * 0.42
    ctx.strokeStyle = p.magnet
    ctx.lineWidth = Math.max(1.5, r * 0.26)
    ctx.beginPath()
    ctx.moveTo(-w, r * 0.45)
    ctx.lineTo(-w, -r * 0.05)
    ctx.arc(0, -r * 0.05, w, Math.PI, 0)
    ctx.lineTo(w, r * 0.45)
    ctx.stroke()
    ctx.strokeStyle = p.findEdge
    ctx.lineCap = 'butt'
    ctx.beginPath()
    ctx.moveTo(-w, r * 0.32)
    ctx.lineTo(-w, r * 0.58)
    ctx.moveTo(w, r * 0.32)
    ctx.lineTo(w, r * 0.58)
    ctx.stroke()
  } else {
    ctx.strokeStyle = p.double
    ctx.lineWidth = Math.max(1.5, r * 0.22)
    ctx.beginPath()
    for (const dy of [-r * 0.3, r * 0.22]) {
      ctx.moveTo(-r * 0.45, dy + r * 0.25)
      ctx.lineTo(0, dy - r * 0.2)
      ctx.lineTo(r * 0.45, dy + r * 0.25)
    }
    ctx.stroke()
  }
  ctx.restore()
}

// Сияние «Щита» вокруг фишки (середина cx, cy; r — радиус сияния, px): гаснет к краю; в последнюю секунду —
// мигает (steps — шагов щита осталось)
export function drawShieldGlow(ctx: Ctx, cx: number, cy: number, r: number, p: Palette, steps: number): void {
  if (steps < ROLL_STEPS_PER_SECOND && Math.floor(steps / 6) % 2 === 1) return
  const glow = ctx.createRadialGradient(cx, cy, r * 0.45, cx, cy, r)
  glow.addColorStop(0, p.shield)
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.save()
  ctx.globalAlpha = 0.75
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.strokeStyle = p.shield
  ctx.lineWidth = Math.max(1.5, r * 0.06)
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

// Мостик над провалом x0…x1 на уровне стола: доски поперёк и кромка
function drawBridge(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number): void {
  const [bx, by, bw, bh] = box(c, x0, x1, -0.14, 0)
  ctx.fillStyle = p.bridge
  ctx.fillRect(bx, by, bw, bh)
  ctx.strokeStyle = p.bridgeEdge
  ctx.lineWidth = Math.max(1, c.scale * 0.03)
  ctx.beginPath()
  for (let x = x0 + 0.3; x < x1 - 0.05; x += 0.3) {
    const sx = screenX(c, x)
    ctx.moveTo(sx, by)
    ctx.lineTo(sx, by + bh)
  }
  ctx.rect(bx, by, bw, bh)
  ctx.stroke()
}

// ─── Туман «Инфляция» (Р-32) ─────────────────────────────────────────────────────────────────────

// Туман над столом x0…x1 высотой tall: столб, гаснущий кверху (выше прыжка — прыжок не спасает), клубы, блёклые «%»
// и лиловая кромка стола — по ней видно, где он начинается и кончается. drift — секунд для движения клубов
// (0 — неподвижен)
export function drawFog(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number, tall: number, drift: number): void {
  const [fx, fy, fw, fh] = box(c, x0, x1, 0, tall)
  ctx.save()
  ctx.beginPath()
  ctx.rect(fx, fy, fw, fh)
  ctx.clip()
  const haze = ctx.createLinearGradient(0, fy, 0, fy + fh)
  haze.addColorStop(0, p.fogTop)
  haze.addColorStop(1, p.fog)
  ctx.fillStyle = haze
  ctx.fillRect(fx, fy, fw, fh)
  // Клубы — через полтора диаметра, вразнобой по высоте; медленно ходят вбок
  ctx.fillStyle = p.fog
  ctx.globalAlpha = 0.4
  const n = Math.max(2, Math.round((x1 - x0) / 1.5))
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n + 0.5 * Math.sin(drift * 0.6 + k * 1.7)
    const y = tall * (0.12 + 0.13 * (k % 3))
    ctx.beginPath()
    ctx.ellipse(screenX(c, x), screenY(c, y), c.scale * (1 + 0.2 * (k % 2)), c.scale * 0.5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = p.fogEdge
  ctx.globalAlpha = 0.7
  ctx.font = `700 ${Math.round(c.scale * 0.8)}px system-ui, -apple-system, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const signs = Math.max(1, Math.round((x1 - x0) / 4))
  for (let k = 0; k < signs; k++) {
    const x = x0 + ((x1 - x0) * (k + 0.5)) / signs + 0.3 * Math.sin(drift * 0.6 + k * 2.3)
    ctx.fillText('%', screenX(c, x), screenY(c, tall * (k % 2 ? 0.4 : 0.54)))
  }
  ctx.restore()
  ctx.fillStyle = p.fogEdge
  ctx.fillRect(fx, fy + fh, fw, Math.max(3, c.scale * 0.14))
}

// Предупреждение «впереди туман»: знак «%» у правого края холста на уровне стола — на сукне под самой кромкой, чтобы
// не закрывать преграду, которая входит в кадр
export function drawFogSign(ctx: Ctx, c: Camera, p: Palette): void {
  const r = Math.max(ROLL_FOG_SIGN_PX, ROLL_FOG_SIGN * c.scale)
  const cx = c.width - r - 4
  const cy = Math.min(c.height - r - 4, screenY(c, 0) + r + Math.max(5, c.scale * 0.25))
  ctx.fillStyle = p.fogSign
  ctx.strokeStyle = p.onFogSign
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = p.onFogSign
  ctx.font = `800 ${Math.round(r * 1.2)}px system-ui, -apple-system, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('%', cx, cy + r * 0.06)
}

// ─── «Лопатка крупье» и «Кость-попрыгун» (Р-35) ──────────────────────────────────────────────────

// Очертание лопатки: полотно со скошенной передней кромкой x на высоте y и длинная ручка назад и вверх; k — во сколько раз
// крупнее настоящей (тень)
function shovelPath(ctx: Ctx, c: Camera, x: number, y: number, k = 1): void {
  const [long, top] = [ROLL_SHOVEL_BLADE, ROLL_SHOVEL_THICK]
  const outline: [number, number][] = [
    [0, 0.03],
    [-0.22, top],
    [0.3 - long, top + 0.06],
    [-long - 2.4, top + 1.75],
    [-long - 2.5, top + 1.6],
    [-long, 0.12],
    [0.12 - long, 0.03],
  ]
  path(ctx, c, outline.map(([dx, dy]): [number, number] => [x + dx * k, y + dy * k]))
  ctx.closePath()
}

export function drawShovel(ctx: Ctx, c: Camera, p: Palette, x: number, y: number): void {
  shovelPath(ctx, c, x, y)
  ctx.lineJoin = 'round'
  ctx.fillStyle = p.shovel
  ctx.fill()
  ctx.strokeStyle = p.shovelEdge
  ctx.lineWidth = Math.max(2, c.scale * 0.07)
  ctx.stroke()
  ctx.lineJoin = 'miter'
}

// Тень лопатки у левого края кадра: темнеет край и выдвигается её силуэт, вдвое крупнее её самой; share — доля двух секунд (0…1)
export function drawShovelShadow(ctx: Ctx, c: Camera, p: Palette, share: number): void {
  const wide = c.scale * 2.2
  const dark = ctx.createLinearGradient(0, 0, wide, 0)
  dark.addColorStop(0, p.shovelShadow)
  dark.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.save()
  ctx.globalAlpha = 0.35 + 0.65 * share
  ctx.fillStyle = dark
  ctx.fillRect(0, 0, wide, c.height)
  shovelPath(ctx, c, c.left + 0.6 + 1.2 * share, 0.05, 2)
  ctx.lineJoin = 'round'
  ctx.fillStyle = p.shovelShadow
  ctx.fill()
  ctx.strokeStyle = p.shovel
  ctx.lineWidth = Math.max(1.5, c.scale * 0.05)
  ctx.stroke()
  ctx.restore()
}

// Кубик-попрыгун с серединой в точке холста (cx, cy), сторона size px: малиновый, со светлой каймой и тремя точками —
// не как кубик-преграда
function hopperCube(ctx: Ctx, cx: number, cy: number, size: number, angle: number, p: Palette): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(angle)
  ctx.fillStyle = p.hopper
  rrect(ctx, -size / 2, -size / 2, size, size, size * 0.24)
  ctx.fill()
  ctx.strokeStyle = p.hopperEdge
  ctx.lineWidth = Math.max(1.5, size * 0.09)
  ctx.stroke()
  ctx.fillStyle = p.hopperEdge
  for (const k of [-0.24, 0, 0.24]) {
    ctx.beginPath()
    ctx.arc(size * k, -size * k, size * 0.09, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// Кость: середина x, низ y (диаметры); за ней — две черты движения (скачет влево)
export function drawHopper(ctx: Ctx, c: Camera, p: Palette, x: number, y: number, angle: number): void {
  const size = ROLL_HOPPER_SIZE * c.scale
  const [cx, cy] = [screenX(c, x), screenY(c, y + ROLL_HOPPER_SIZE / 2)]
  ctx.strokeStyle = p.hopper
  ctx.lineWidth = Math.max(2, c.scale * 0.08)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (const dy of [-0.2, 0.2]) {
    ctx.moveTo(cx + size * 0.75, cy + size * dy)
    ctx.lineTo(cx + size * 1.25, cy + size * dy)
  }
  ctx.stroke()
  ctx.lineCap = 'butt'
  hopperCube(ctx, cx, cy, size, angle, p)
}

// Предупреждение «навстречу скачет кость»: кубик со стрелкой влево у правого края, под кромкой стола (в подвале — его
// пола y): преграду, которая входит в кадр, не закрывает
export function drawHopperSign(ctx: Ctx, c: Camera, p: Palette, y: number): void {
  const r = Math.max(ROLL_FOG_SIGN_PX, ROLL_FOG_SIGN * c.scale)
  const cx = c.width - r - 4
  const cy = Math.min(c.height - r - 4, screenY(c, y) + r + Math.max(5, c.scale * 0.25))
  hopperCube(ctx, cx, cy, r * 1.8, 0, p)
  ctx.fillStyle = p.hopper
  ctx.strokeStyle = p.hopperEdge
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(cx - r * 2.1, cy)
  ctx.lineTo(cx - r * 1.2, cy - r * 0.75)
  ctx.lineTo(cx - r * 1.2, cy + r * 0.75)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
}

// Обломки лопатки или кости: короткая кучка на месте, без разлёта; motion — куски укладываются и гаснут, иначе лежат
export function drawWreck(ctx: Ctx, c: Camera, p: Palette, w: Wreck, motion: boolean): void {
  const gone = 1 - w.left / ROLL_WRECK_STEPS
  const settle = motion ? Math.max(0, 1 - gone * 4) : 0
  const shovel = w.kind === 'shovel'
  // Куски: сдвиг, высота, длина, толщина (диаметры), наклон
  const parts: [number, number, number, number, number][] = shovel
    ? [
        [-0.7, 0.3, 1.05, 0.36, 0.35],
        [0.35, 0.32, 0.95, 0.36, -0.45],
        [-0.2, 0.75, 1.35, 0.22, -0.9],
        [0.95, 0.18, 0.65, 0.3, 0.15],
      ]
    : [
        [-0.28, 0.2, 0.42, 0.36, 0.3],
        [0.22, 0.18, 0.4, 0.34, -0.4],
        [0, 0.48, 0.26, 0.24, 0.8],
      ]
  ctx.save()
  ctx.globalAlpha = motion ? Math.min(1, (1 - gone) * 3) : 1
  ctx.fillStyle = shovel ? p.shovel : p.hopper
  ctx.strokeStyle = shovel ? p.shovelEdge : p.hopperEdge
  ctx.lineWidth = Math.max(1.5, c.scale * 0.05)
  for (const [dx, dy, long, thick, tilt] of parts) {
    ctx.save()
    ctx.translate(screenX(c, w.x + dx), screenY(c, w.y + dy))
    ctx.rotate(tilt * (1 + settle))
    rrect(ctx, (-long / 2) * c.scale, (-thick / 2) * c.scale, long * c.scale, thick * c.scale, c.scale * 0.04)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  ctx.restore()
}

// Монстры кадра: обломки, кость, лопатка (или её тень) и знак кости у правого края
function drawMonsters(ctx: Ctx, c: Camera, p: Palette, track: Track, s: RollState, motion: boolean): void {
  if (s.wreck) drawWreck(ctx, c, p, s.wreck, motion)
  const hopper = hopperAt(track, s)
  // Четверть оборота за дугу: на стол встаёт гранью
  if (hopper) drawHopper(ctx, c, p, hopper.x, hopper.y, -(hopper.turn * Math.PI) / 2)
  const shadow = shovelShadow(s)
  if (shadow !== null) drawShovelShadow(ctx, c, p, shadow)
  const shovel = shovelPose(track, s)
  if (shovel) drawShovel(ctx, c, p, shovel.x, shovel.y)
  const sign = hopperWarning(track, s, c.left + c.span)
  if (sign !== null) drawHopperSign(ctx, c, p, sign)
}

// ─── «Полка» (Р-33) ──────────────────────────────────────────────────────────────────────────────

// Полка x0…x1, верх — на высоте y: тонкая доска со светлой (в «Дне» — тёмной) верхней кромкой, под ней — кронштейны:
// стойка и подкос через каждые ROLL_SHELF_BRACKET диаметров; между ними виден стол
export function drawShelf(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number, y: number): void {
  const under = y - ROLL_SHELF_BOARD
  const n = Math.max(1, Math.round((x1 - x0) / ROLL_SHELF_BRACKET))
  ctx.strokeStyle = p.shelf
  ctx.lineWidth = Math.max(2, c.scale * 0.1)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let k = 0; k < n; k++) {
    const x = x0 + ((x1 - x0) * (k + 0.5)) / n
    ctx.moveTo(screenX(c, x), screenY(c, under))
    ctx.lineTo(screenX(c, x), screenY(c, under - 0.6))
    ctx.lineTo(screenX(c, x + 0.55), screenY(c, under))
  }
  ctx.stroke()
  ctx.lineCap = 'butt'
  const [sx, sy, w, h] = box(c, x0, x1, under, y)
  const top = Math.round(sy) // по целым точкам — тонкая доска не размывается
  ctx.fillStyle = p.shelf
  rrect(ctx, sx, top, w, Math.round(h), c.scale * 0.06)
  ctx.fill()
  ctx.fillStyle = p.shelfEdge
  ctx.fillRect(sx, top, w, Math.max(2, Math.round(c.scale * 0.08)))
}

// ─── «Подвал» (Р-34) ─────────────────────────────────────────────────────────────────────────────

// Ломаная по точкам мира
function path(ctx: Ctx, c: Camera, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath()
  points.forEach(([x, y], k) => (k ? ctx.lineTo(screenX(c, x), screenY(c, y)) : ctx.moveTo(screenX(c, x), screenY(c, y))))
}

// Трещина x0…x1: доски тоньше стола, через одну просели; посреди каждой — излом зубцом сквозь всю доску и вниз от неё
export function drawCrack(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number): void {
  const n = Math.max(2, Math.round(x1 - x0))
  const w = (x1 - x0) / n
  const edge = Math.max(2, c.scale * 0.08)
  for (let k = 0; k < n; k++) {
    const a = x0 + k * w
    const mid = a + w * (k % 2 ? 0.4 : 0.6)
    const sag = k % 2 ? 0.1 : 0.05
    const top: [number, number][] = [
      [a + 0.04, 0],
      [mid, -sag],
      [a + w - 0.04, 0],
    ]
    path(ctx, c, [...top, [a + w - 0.04, -ROLL_CRACK_BOARD], [mid, -ROLL_CRACK_BOARD - sag], [a + 0.04, -ROLL_CRACK_BOARD]])
    ctx.closePath()
    ctx.fillStyle = p.crack
    ctx.fill()
    path(ctx, c, top)
    ctx.strokeStyle = p.crackEdge
    ctx.lineWidth = edge
    ctx.stroke()
    path(ctx, c, [
      [mid - 0.07, 0.03],
      [mid + 0.07, -0.1],
      [mid - 0.05, -0.2],
      [mid + 0.05, -ROLL_CRACK_BOARD - sag - 0.02],
    ])
    ctx.strokeStyle = p.cellar
    ctx.lineWidth = Math.max(1.5, c.scale * 0.07)
    ctx.stroke()
  }
}

// Проломленная трещина: обломки досок торчат по краям дыры и лежат на полу подвала floor
function drawBroken(ctx: Ctx, c: Camera, p: Palette, x0: number, x1: number, floor: number): void {
  ctx.fillStyle = p.crack
  const shard = (points: [number, number][]) => {
    path(ctx, c, points)
    ctx.closePath()
    ctx.fill()
  }
  for (const [x, side] of [
    [x0, 1],
    [x1, -1],
  ]) {
    shard([
      [x, 0],
      [x + side * 0.55, -0.12],
      [x + side * 0.35, -0.2],
      [x + side * 0.7, -0.42],
      [x, -ROLL_CRACK_BOARD],
    ])
  }
  const n = Math.max(2, Math.round((x1 - x0) / 2))
  for (let k = 0; k < n; k++) {
    const x = x0 + ((x1 - x0) * (k + 0.5)) / n
    const tilt = k % 2 ? 0.16 : -0.16
    shard([
      [x - 0.4, floor + 0.08 + Math.max(0, tilt)],
      [x + 0.4, floor + 0.08 + Math.max(0, -tilt)],
      [x + 0.4, floor + Math.max(0, -tilt)],
      [x - 0.4, floor + Math.max(0, tilt)],
    ])
  }
}

// Подвал со сдвигом start поверх уже нарисованного стола: пустота до пола и пандуса, над ней — стол толщиной
// ROLL_CELLAR_ROOF; вход — трещина, пролом или люк (крышка висит внутрь)
export function drawCellar(ctx: Ctx, c: Camera, p: Palette, start: number, cellar: Cellar, broken: boolean): void {
  const { entry, y } = cellar
  const [x0, x1, ramp] = [start + cellar.x0, start + cellar.x1, start + cellar.ramp]
  const [e0, e1] = [start + entry.x0, start + entry.x1]
  const edge = Math.max(2, c.scale * 0.07)
  path(ctx, c, [[x0, 0], [x1, 0], [ramp, y], [x0, y]])
  ctx.closePath()
  ctx.fillStyle = p.cellar
  ctx.fill()
  path(ctx, c, [[x0, y], [ramp, y], [x1, 0]])
  ctx.strokeStyle = p.tableEdge
  ctx.lineWidth = edge
  ctx.stroke()
  for (const [a, b] of [
    [x0, e0],
    [e1, x1],
  ]) {
    const [tx, ty, tw, th] = box(c, a, b, -ROLL_CELLAR_ROOF, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw, th)
    ctx.fillStyle = p.tableEdge
    ctx.fillRect(tx, ty, tw, edge)
  }
  if (entry.hatch) {
    const [lx, ly, lw, lh] = box(c, e0, e0 + 0.16, -(e1 - e0) * 0.75, 0)
    ctx.fillStyle = p.crack
    ctx.fillRect(lx, ly, lw, lh)
    ctx.fillStyle = p.crackEdge
    for (const x of [e0, e1]) ctx.fillRect(screenX(c, x) - edge, screenY(c, 0), edge * 2, c.scale * ROLL_CELLAR_ROOF)
  } else if (broken) drawBroken(ctx, c, p, e0, e1, y)
  else drawCrack(ctx, c, p, e0, e1)
}

// ─── Трасса ──────────────────────────────────────────────────────────────────────────────────────

// Кусок земли выше стола: горка и трамплин — дерево, ступени — стопки карт
function raised(ctx: Ctx, c: Camera, p: Palette, piece: Piece, x0: number, x1: number, y0: number, y1: number): void {
  if (y0 <= 0 && y1 <= 0) return
  if (piece.kind === 'stairs' && y0 === y1) {
    cardStack(ctx, c, p, x0, x1, 0, y0, Math.max(1, Math.round(y0 / 0.6)))
    return
  }
  ctx.fillStyle = p.relief
  ctx.beginPath()
  ctx.moveTo(screenX(c, x0), screenY(c, 0))
  ctx.lineTo(screenX(c, x0), screenY(c, y0))
  ctx.lineTo(screenX(c, x1), screenY(c, y1))
  ctx.lineTo(screenX(c, x1), screenY(c, 0))
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = p.reliefEdge
  ctx.lineWidth = Math.max(2, c.scale * 0.08)
  ctx.beginPath()
  ctx.moveTo(screenX(c, x0), screenY(c, y0))
  ctx.lineTo(screenX(c, x1), screenY(c, y1))
  ctx.stroke()
}

// Докуда мостик «Щита» накрывает провалы: до места, где щит кончится на нынешней скорости (провал, начатый под
// щитом, — до края); щита и мостика нет — null
function bridgeReach(s: RollState): number | null {
  if (s.shield > 0) return s.x + s.shield * speedOf(s) * ROLL_DT
  return s.bridge ? s.x : null
}

// Кусок трассы со сдвигом start: стол, рельеф, провалы (под щитом — с мостиком), подвал, туман (за преградами — их
// видно), полка, петля, преграды, мелкие фишки, находимые бонусы
function drawPiece(ctx: Ctx, c: Camera, p: Palette, piece: Piece, start: number, s: RollState, drift: number): void {
  const floor = c.bottom - 1
  const reach = bridgeReach(s)
  const { shelf, cellar } = piece
  for (const g of piece.ground) {
    const x0 = start + g.x0
    const x1 = start + g.x1
    if (g.pit && !cellar) {
      const [px, py, pw, ph] = box(c, x0, x1, floor, 0)
      ctx.fillStyle = p.pit
      ctx.fillRect(px, py, pw, ph)
      if (reach !== null && x0 <= reach) drawBridge(ctx, c, p, x0, x1)
      continue
    }
    // Стол — сукно ниже уровня 0 и кромка сверху
    const [tx, ty, tw, th] = box(c, x0, x1, floor, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx - 0.5, ty, tw + 1, th)
    raised(ctx, c, p, piece, x0, x1, g.y0, g.y1)
    if (g.y0 <= 0 && g.y1 <= 0) {
      ctx.fillStyle = p.tableEdge
      ctx.fillRect(tx - 0.5, ty, tw + 1, Math.max(2, c.scale * 0.07))
    }
  }
  if (cellar) {
    const { entry } = cellar
    const broken = s.smashed.includes(entry.id)
    drawCellar(ctx, c, p, start, cellar, broken)
    if ((entry.hatch || broken) && reach !== null && start + entry.x0 <= reach) drawBridge(ctx, c, p, start + entry.x0, start + entry.x1)
  }
  // Под полкой туман ей по кромку: видно, что наверху его нет
  if (piece.fog) drawFog(ctx, c, p, start + piece.fog.x0, start + piece.fog.x1, shelf ? shelf.y - ROLL_SHELF_BOARD : ROLL_FOG_HEIGHT, drift)
  if (shelf) drawShelf(ctx, c, p, start + shelf.x0, start + shelf.x1, shelf.y)
  if (piece.loop) {
    const cx = start + (piece.loop.x0 + piece.loop.x1) / 2
    ctx.strokeStyle = p.loop
    ctx.lineWidth = Math.max(2, c.scale * 0.22)
    ctx.beginPath()
    ctx.arc(screenX(c, cx), screenY(c, 0.5 + LOOP_R), (LOOP_R + 0.62) * c.scale, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (const b of cellar ? [...piece.blocks, ...cellar.blocks] : piece.blocks) {
    if (s.smashed.includes(b.id)) continue
    drawBlock(ctx, c, p, { ...b, x0: start + b.x0, x1: start + b.x1 })
  }
  for (const a of piece.arches) if (!s.smashed.includes(a.id)) drawArch(ctx, c, p, start + a.x0, start + a.x1, a.y)
  for (const f of [piece.found, piece.shelfFound]) {
    if (f && !s.taken.includes(f.id)) drawFind(ctx, screenX(c, start + f.x), screenY(c, f.y), (ROLL_FIND_SIZE / 2) * c.scale, f.kind, p)
  }
  const r = (ROLL_COIN_SIZE / 2) * c.scale
  for (const coin of piece.coins) {
    if (s.taken.includes(coin.id)) continue
    let x = start + coin.x
    let y = coin.y
    if (piece.loop && coin.x >= piece.loop.x0 && coin.x < piece.loop.x1) {
      const len = piece.loop.x1 - piece.loop.x0
      const at = loopPath(len, (coin.x - piece.loop.x0) / len)
      x = start + piece.loop.x0 + at.dx
      y = at.y
    }
    if (x < c.left - 1 || x > c.left + c.span + 1) continue
    drawChip(ctx, screenX(c, x), screenY(c, y), r, p.coin, { ...p, chipStripe: p.coinEdge }, 0, null)
  }
}

// Кадр: фон, видимые куски трассы, предупреждение о тумане, лопатка и кость, фишка-герой; motion — туман плывёт (по времени
// забега: на паузе стоит), обломки укладываются; лопатка и кость едут и без motion — это игра
export function drawScene(ctx: Ctx, c: Camera, p: Palette, track: Track, s: RollState, motion: boolean): void {
  const sky = ctx.createLinearGradient(0, 0, 0, c.height)
  sky.addColorStop(0, p.sky)
  sky.addColorStop(1, p.skyLow)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, c.width, c.height)

  const right = c.left + c.span
  // До начала трассы — тот же стол (фишка стартует не с обрыва)
  if (c.left < 0) {
    const [tx, ty, tw, th] = box(c, c.left, 0, c.bottom - 1, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw + 0.5, th)
    ctx.fillStyle = p.tableEdge
    ctx.fillRect(tx, ty, tw + 0.5, Math.max(2, c.scale * 0.07))
  }
  const first = track.indexAt(Math.max(0, c.left - 1))
  const last = track.indexAt(right + 1)
  const drift = motion ? s.steps * ROLL_DT : 0
  for (let i = first; i <= last; i++) drawPiece(ctx, c, p, track.piece(i), track.start(i), s, drift)
  if (fogWarning(track, s, right)) drawFogSign(ctx, c, p)
  drawMonsters(ctx, c, p, track, s, motion)

  const n = nominalOf(s.unbanked)
  const size = ROLL_HERO_SIZE[n] * c.scale
  const pose = heroPose(track, s)
  const cx = screenX(c, pose.x)
  const bottom = screenY(c, pose.y)
  if (s.shield > 0) drawShieldGlow(ctx, cx, bottom - (pose.flat ? ROLL_FLAT_HEIGHT * c.scale : size) / 2, ROLL_SHIELD_GLOW * c.scale, p, s.shield)
  if (pose.flat) drawFlatChip(ctx, cx, bottom, size, ROLL_FLAT_HEIGHT * c.scale, p.chip[n], p)
  else drawChip(ctx, cx, bottom - size / 2, size / 2, p.chip[n], p, pose.angle, String(n))
  if (s.floor === -1) {
    // В подвале темно, а «100» — чёрная: светлый ободок по краю фишки
    const h = pose.flat ? ROLL_FLAT_HEIGHT * c.scale : size
    rrect(ctx, cx - size / 2, bottom - h, size, h, h / 2)
    ctx.strokeStyle = p.chipStripe
    ctx.lineWidth = Math.max(1.5, c.scale * 0.06)
    ctx.stroke()
  }
}

// ─── Образцы для правил (help.tsx) ───────────────────────────────────────────────────────────────

// Что показать образцом: преграда, арка, провал, мелкая фишка, фишка номинала
export type Sample =
  | { kind: BlockKind }
  | { kind: 'arch' }
  | { kind: 'pit' }
  | { kind: 'coin' }
  | { kind: 'chip'; nominal: Nominal }
  | { kind: 'shield' }
  | { kind: 'bridge' }
  | { kind: 'find'; find: FindKind }
  | { kind: 'fog' }
  | { kind: 'shovel' }
  | { kind: 'hopper' }
  | { kind: 'shelf' }
  | { kind: 'crack' }
  | { kind: 'hatch' }

// Образец на маленьком холсте w × h px: кусок стола и предмет посередине, тем же видом, что в игре
export function drawSample(ctx: Ctx, w: number, h: number, p: Palette, sample: Sample): void {
  const span = 3.2
  const scale = w / span
  const c: Camera = { left: -span / 2, bottom: -0.5, span, scale, width: w, height: h }
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, p.sky)
  sky.addColorStop(1, p.skyLow)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  const tableAt = (x0: number, x1: number) => {
    const [tx, ty, tw, th] = box(c, x0, x1, -1, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw, th)
    ctx.fillStyle = p.tableEdge
    ctx.fillRect(tx, ty, tw, Math.max(2, scale * 0.07))
  }
  if (sample.kind === 'pit' || sample.kind === 'bridge') {
    tableAt(-2, -0.8)
    tableAt(0.8, 2)
    const [px, py, pw, ph] = box(c, -0.8, 0.8, -1, 0)
    ctx.fillStyle = p.pit
    ctx.fillRect(px, py, pw, ph)
    if (sample.kind === 'bridge') drawBridge(ctx, c, p, -0.8, 0.8)
    return
  }
  tableAt(-2, 2)
  if (sample.kind === 'shield') {
    const r = ROLL_HERO_SIZE[5] * h * 0.3
    const cy = screenY(c, 0) - r
    drawShieldGlow(ctx, w / 2, cy, r * 1.9, p, ROLL_STEPS_PER_SECOND)
    drawChip(ctx, w / 2, cy, r, p.chip[5], p, 0, '5')
  } else if (sample.kind === 'fog') {
    drawFog(ctx, c, p, -1.2, 1.2, 1.9, 0)
  } else if (sample.kind === 'shovel') {
    drawShovel(ctx, c, p, 1.1, 0)
  } else if (sample.kind === 'hopper') {
    drawHopper(ctx, c, p, -0.2, 0.5, -0.4)
  } else if (sample.kind === 'find') {
    drawFind(ctx, w / 2, screenY(c, 0.5), ROLL_FIND_SIZE * h * 0.32, sample.find, p)
  } else if (sample.kind === 'chip') {
    // Фишки в правилах — крупнее, чем на трассе (число читается), разница номиналов — та же
    const r = ROLL_HERO_SIZE[sample.nominal] * h * 0.36
    drawChip(ctx, w / 2, screenY(c, 0) - r, r, p.chip[sample.nominal], p, 0, String(sample.nominal))
  } else if (sample.kind === 'coin') {
    const r = ROLL_COIN_SIZE * h * 0.3
    drawChip(ctx, w / 2, screenY(c, 0.5), r, p.coin, { ...p, chipStripe: p.coinEdge }, 0, null)
  } else if (sample.kind === 'arch') {
    const top = ROLL_ARCH.top / 10
    const fit: Camera = { ...c, scale: h / (top + 0.6), bottom: -0.3, left: -(w / (h / (top + 0.6))) / 2 }
    fit.span = w / fit.scale
    const [tx, ty, tw, th] = box(fit, fit.left, fit.left + fit.span, -1, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw, th)
    drawArch(ctx, fit, p, -0.9, 0.9, 0)
  } else if (sample.kind === 'shelf') {
    // Полка и на ней фишка «5»: размеры — как на трассе
    const y = ROLL_SHELF.h / 10
    const zoom = h / (y + 1.6)
    const fit: Camera = { ...c, scale: zoom, bottom: -0.4, left: -w / zoom / 2, span: w / zoom }
    const [tx, ty, tw, th] = box(fit, fit.left, fit.left + fit.span, -1, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw, th)
    drawShelf(ctx, fit, p, fit.left + 0.5, -fit.left + 1, y)
    const r = (ROLL_HERO_SIZE[5] * zoom) / 2
    drawChip(ctx, w / 2, screenY(fit, y) - r, r, p.chip[5], p, 0, '5')
  } else if (sample.kind === 'crack' || sample.kind === 'hatch') {
    // Вход в подвал и пол внизу: размеры — как на трассе, трещина короче
    const deep = ROLL_CELLAR.h / 10
    const zoom = h / (deep + 1.2)
    const fit: Camera = { ...c, scale: zoom, bottom: -deep - 0.5, left: -w / zoom / 2, span: w / zoom }
    const [tx, ty, tw, th] = box(fit, fit.left, fit.left + fit.span, -deep - 1, 0)
    ctx.fillStyle = p.table
    ctx.fillRect(tx, ty, tw, th)
    const half = sample.kind === 'hatch' ? ROLL_CELLAR.hatchMin / 20 : fit.span * 0.32
    const far = fit.span
    drawCellar(ctx, fit, p, 0, { x0: -far, x1: far + 1, y: -deep, ramp: far, entry: { id: 0, x0: -half, x1: half, hatch: sample.kind === 'hatch' }, blocks: [] }, false)
  } else {
    // Размеры — как на трассе (в десятых — в диаметры)
    const b = ROLL_BLOCKS[sample.kind]
    const spec = { w: b.w / 10, h: b.h / 10, floors: b.floors }
    const fit: Camera = spec.h > 1.6 ? { ...c, scale: h / (spec.h + 0.8), bottom: -0.4 } : c
    if (fit !== c) {
      fit.span = w / fit.scale
      fit.left = -fit.span / 2
      const [tx, ty, tw, th] = box(fit, fit.left, fit.left + fit.span, -1, 0)
      ctx.fillStyle = p.table
      ctx.fillRect(tx, ty, tw, th)
    }
    drawBlock(ctx, fit, p, { kind: sample.kind, x0: -spec.w / 2, x1: spec.w / 2, y: 0, h: spec.h, floors: spec.floors })
  }
}
