// «Катись, фишка» (Р-09, Р-28): трасса — бесконечная, из кусков. Кусок i строится от своего зерна (pieceSeed), без
// предыдущих: одно зерно — одна и та же трасса на любом устройстве («Уровень дня»). Решения генератора — только
// целыми числами (размеры в десятых долях диаметра, config.ts) и простой арифметикой; Math.random не используется.
// Каждый кусок начинается и кончается на уровне стола (0) — куски стыкуются в любом порядке.
import { randomBelow, seeded, type RandomBytes } from '../../random'
import {
  ROLL_ARCH,
  ROLL_BLOCKS,
  ROLL_COIN_ARC,
  ROLL_COIN_ARCH,
  ROLL_COIN_ARC_SHARE,
  ROLL_COIN_ARC_STEP,
  ROLL_COIN_HILL,
  ROLL_COIN_LIFT,
  ROLL_COIN_LINE,
  ROLL_COIN_LINE_MAX,
  ROLL_COIN_LINE_MIN,
  ROLL_COIN_STEP,
  ROLL_FIND_EVERY,
  ROLL_FIND_FROM,
  ROLL_FIND_KINDS,
  ROLL_FIND_SHARE,
  ROLL_FOG,
  ROLL_FOG_EVERY,
  ROLL_FOG_FIRST,
  ROLL_FOG_TABLES,
  ROLL_HARD_OF,
  ROLL_HILL,
  ROLL_LEVELS,
  ROLL_LOOP,
  ROLL_PIT,
  ROLL_RAMP,
  ROLL_REACT,
  ROLL_SHELF,
  ROLL_SHELF_COINS,
  ROLL_SHELF_CYCLE,
  ROLL_SHELF_EVERY,
  ROLL_SHELF_FIND,
  ROLL_SHELF_FIND_EDGE,
  ROLL_SHELF_FIRST,
  ROLL_SHELF_FOG,
  ROLL_SHELF_FOG_FROM,
  ROLL_SHELF_HILL,
  ROLL_SHELF_OFTEN,
  ROLL_SHELF_OFTEN_EVERY,
  ROLL_SHELF_TRAIL,
  ROLL_SHELF_UNDER,
  ROLL_STAIRS,
  ROLL_TAIL,
  ROLL_WARMUP_LEN,
  ROLL_WARMUP_PIECES,
  type BlockKind,
  type FindKind,
  type ItemKind,
  type Nominal,
  type PieceKind,
  type RollLevel,
} from './config'

// Кусок земли: от x0 до x1 высота идёт ровно от y0 до y1; провал — земли нет
export type Ground = { x0: number; x1: number; y0: number; y1: number; pit: boolean }
// Преграда на столе (стопка карт, кубик, стакан): стоит на высоте y, высотой h; floors — этажей стопки (0 — не стопка)
export type Block = { id: number; kind: BlockKind; x0: number; x1: number; y: number; h: number; floors: number }
// Арка из карт: стол на высоте y, просвет до y + ROLL_ARCH.gap, верх — y + ROLL_ARCH.top
export type Arch = { id: number; x0: number; x1: number; y: number }
// Мелкая фишка (по 1): середина в точке (x, y)
export type Coin = { id: number; x: number; y: number }
// Преграда для проверки трассы: где стоит и какой наибольший номинал её проходит (limit < 500 — «не по силам тяжёлой»)
export type Hazard = { x0: number; x1: number; limit: Nominal }
// Находимый бонус (Р-29): «Магнит» или «Двойной прыжок», середина значка в точке (x, y)
export type Found = { id: number; kind: FindKind; x: number; y: number }

// Туман «Инфляция» (Р-32): полоса стола от x0 до x1 — съедает долю несданного, пока фишка над ней (rules.ts)
export type Fog = { x0: number; x1: number }

// «Полка» (Р-33): верхний этаж от x0 до x1 на высоте y — опора только сверху: снизу фишка пролетает сквозь неё
export type Shelf = { x0: number; x1: number; y: number }

// Кусок трассы; координаты — от начала куска, в диаметрах
export type Piece = {
  index: number
  kind: PieceKind | 'warmup'
  hard: boolean
  len: number
  ground: Ground[]
  blocks: Block[]
  arches: Arch[]
  coins: Coin[]
  hazards: Hazard[]
  loop: { x0: number; x1: number } | null
  // Полка над столом (только у куска 'shelf') или null
  shelf: Shelf | null
  // Туман куска (у стола или под полкой) или null; с бонусами и без — тот же
  fog: Fog | null
  // Находимый бонус куска и находимый на полке; бонусы выключены — всегда null (остальное — то же)
  found: Found | null
  shelfFound: Found | null
}

// Номера предметов куска: index × ROLL_ID_SPAN + порядковый — собранная фишка и снесённая преграда узнаются по номеру;
// у находимого бонуса — последний номер куска, у находимого на полке — предпоследний
export const ROLL_ID_SPAN = 256

// Зерно куска i — от зерна трассы и номера, без предыдущих кусков
export const pieceSeed = (seed: number, i: number): number => (seed + Math.imul(i, 0x9e3779b1)) >>> 0

// Ступень сложности куска: последняя, чей номер начала не больше номера куска
export function levelOf(index: number): RollLevel {
  let level = ROLL_LEVELS[0]
  for (const l of ROLL_LEVELS) if (l.from <= index) level = l
  return level
}

// Которая по порядку полка в куске с этим номером (0, 1, 2…); null — куска с полкой здесь нет. Только по номеру: место
// известно без предыдущих кусков
export function shelfNumber(index: number): number | null {
  if (index < ROLL_SHELF_FIRST) return null
  const rare = (ROLL_SHELF_OFTEN - ROLL_SHELF_FIRST) / ROLL_SHELF_EVERY
  const [from, every, before] = index < ROLL_SHELF_OFTEN ? [ROLL_SHELF_FIRST, ROLL_SHELF_EVERY, 0] : [ROLL_SHELF_OFTEN, ROLL_SHELF_OFTEN_EVERY, rare]
  return (index - from) % every === 0 ? before + (index - from) / every : null
}

// Выбор по весам целыми: вес 0 — не выпадает
function pickWeighted<K extends string>(weights: Record<K, number>, rng: RandomBytes): K {
  const keys = Object.keys(weights) as K[]
  const total = keys.reduce((s, k) => s + weights[k], 0)
  let r = randomBelow(total, rng)
  for (const k of keys) {
    if (r < weights[k]) return k
    r -= weights[k]
  }
  return keys[keys.length - 1]
}

// Сборщик куска в десятых долях диаметра (целые); в диаметры переводит finish
class Builder {
  x = 0
  y = 0
  next = 0
  ground: Ground[] = []
  blocks: Block[] = []
  arches: Arch[] = []
  coins: Coin[] = []
  hazards: Hazard[] = []
  loop: { x0: number; x1: number } | null = null
  shelf: Shelf | null = null
  readonly index: number
  readonly rng: RandomBytes

  constructor(index: number, rng: RandomBytes) {
    this.index = index
    this.rng = rng
  }

  id(): number {
    return this.index * ROLL_ID_SPAN + this.next++
  }

  between(lo: number, hi: number): number {
    return lo + randomBelow(hi - lo + 1, this.rng)
  }

  // Ровно на нынешней высоте
  flat(len: number): void {
    this.ground.push({ x0: this.x, x1: this.x + len, y0: this.y, y1: this.y, pit: false })
    this.x += len
  }

  // Склон до высоты to
  slope(len: number, to: number): void {
    this.ground.push({ x0: this.x, x1: this.x + len, y0: this.y, y1: to, pit: false })
    this.x += len
    this.y = to
  }

  // Провал; за ним — стол на уровне 0
  pit(len: number): void {
    this.ground.push({ x0: this.x, x1: this.x + len, y0: 0, y1: 0, pit: true })
    this.x += len
    this.y = 0
  }

  coin(x: number, y: number): void {
    this.coins.push({ id: this.id(), x, y })
  }

  // Дорожка мелких фишек по ровному от from до to (до n штук с шагом ROLL_COIN_STEP, прижата к to)
  coinLine(from: number, to: number, n: number): void {
    const fit = Math.min(n, Math.floor((to - from) / ROLL_COIN_STEP) + 1)
    for (let k = 0; k < fit; k++) this.coin(to - (fit - 1 - k) * ROLL_COIN_STEP, this.y + ROLL_COIN_LIFT)
  }

  // Дуга мелких фишек над точкой cx (высоты — над base); always — без жребия (над трамплином)
  coinArc(cx: number, base: number, always = false): void {
    if (!always && randomBelow(4, this.rng) >= ROLL_COIN_ARC_SHARE) return
    const half = (ROLL_COIN_ARC.length - 1) / 2
    ROLL_COIN_ARC.forEach((h, k) => this.coin(cx + (k - half) * ROLL_COIN_ARC_STEP, base + h))
  }

  // Пусто перед преградой; с долей ROLL_COIN_LINE из 4 — дорожка мелких фишек в его конце
  lead(len: number): void {
    const from = this.x + ROLL_COIN_STEP
    this.flat(len)
    if (randomBelow(4, this.rng) < ROLL_COIN_LINE) this.coinLine(from, this.x - ROLL_COIN_STEP, this.between(ROLL_COIN_LINE_MIN, ROLL_COIN_LINE_MAX))
  }

  hazard(x0: number, x1: number, limit: Nominal): void {
    this.hazards.push({ x0, x1, limit })
  }

  finish(kind: Piece['kind'], hard: boolean, tail: number): Piece {
    this.flat(tail)
    const d = (v: number) => v / 10
    return {
      index: this.index,
      kind,
      hard,
      len: d(this.x),
      ground: this.ground.map((g) => ({ x0: d(g.x0), x1: d(g.x1), y0: d(g.y0), y1: d(g.y1), pit: g.pit })),
      blocks: this.blocks.map((b) => ({ ...b, x0: d(b.x0), x1: d(b.x1), y: d(b.y), h: d(b.h) })),
      arches: this.arches.map((a) => ({ ...a, x0: d(a.x0), x1: d(a.x1), y: d(a.y) })),
      coins: this.coins.map((c) => ({ id: c.id, x: d(c.x), y: d(c.y) })),
      hazards: this.hazards.map((h) => ({ x0: d(h.x0), x1: d(h.x1), limit: h.limit })),
      loop: this.loop && { x0: d(this.loop.x0), x1: d(this.loop.x1) },
      shelf: this.shelf && { x0: d(this.shelf.x0), x1: d(this.shelf.x1), y: d(this.shelf.y) },
      fog: null,
      found: null,
      shelfFound: null,
    }
  }
}

// Преграда на столе: стопка карт, кубик или стакан; над ней — может быть дуга мелких фишек
function obstacle(b: Builder, kind: BlockKind): void {
  const { w, h, floors } = ROLL_BLOCKS[kind]
  b.blocks.push({ id: b.id(), kind, x0: b.x, x1: b.x + w, y: b.y, h, floors })
  b.hazard(b.x, b.x + w, kind === 'bigDie' ? 100 : 500)
  b.coinArc(b.x + w / 2, b.y)
  b.flat(w)
}

// Ровный стол с преградами: perTable штук; «трудный» — первая преграда большой кубик (не по силам «500»)
function table(b: Builder, level: RollLevel, hard: boolean): void {
  for (let k = 0; k < level.perTable; k++) {
    const kind: ItemKind | 'bigDie' = hard && k === 0 ? 'bigDie' : pickWeighted(level.items, b.rng)
    b.lead(hard && k === 0 ? ROLL_REACT : level.gap)
    if (kind === 'arch') {
      const w = b.between(ROLL_ARCH.wMin, ROLL_ARCH.wMax)
      b.arches.push({ id: b.id(), x0: b.x, x1: b.x + w, y: b.y })
      b.hazard(b.x, b.x + w, 500)
      b.coinLine(b.x + 5, b.x + w - 5, ROLL_COIN_ARCH)
      b.flat(w)
    } else obstacle(b, kind)
  }
}

// Горка: подъём и спуск ломаной, вершина ровная; мелкие фишки — по спуску
function hill(b: Builder, level: RollLevel): void {
  b.lead(level.gap)
  const h = b.between(ROLL_HILL.hMin, ROLL_HILL.hMax)
  const run = h * b.between(ROLL_HILL.slopeMin, ROLL_HILL.slopeMax)
  b.slope(run, h)
  b.flat(b.between(ROLL_HILL.topMin, ROLL_HILL.topMax))
  const from = b.x
  b.slope(run, 0)
  for (let x = from + ROLL_COIN_HILL; x < from + run; x += ROLL_COIN_HILL) b.coin(x, h - ((x - from) * h) / run + ROLL_COIN_LIFT)
}

// Трамплин: подъём и обрыв; через раз — узкий провал сразу за ним; дуга мелких фишек над приземлением
function ramp(b: Builder, level: RollLevel): void {
  b.lead(level.gap)
  const l = b.between(ROLL_RAMP.lMin, ROLL_RAMP.lMax)
  b.slope(l, b.between(ROLL_RAMP.hMin, ROLL_RAMP.hMax))
  b.y = 0
  const edge = b.x
  if (randomBelow(2, b.rng) === 1) {
    const w = b.between(ROLL_RAMP.pitMin, ROLL_RAMP.pitMax)
    b.hazard(b.x, b.x + w, 500)
    b.pit(w)
  }
  b.coinArc(edge + 30, 0, true)
  b.flat(ROLL_RAMP.land)
}

// Провал между столами: обычный — по силам всем; «трудный» — широкий (не по силам «100» и «500» на скорости старта)
function pit(b: Builder, level: RollLevel, hard: boolean): void {
  b.lead(hard ? ROLL_REACT : level.gap)
  const w = hard ? b.between(ROLL_PIT.wideMin, ROLL_PIT.wideMax) : b.between(ROLL_PIT.wMin, ROLL_PIT.wMax)
  b.hazard(b.x, b.x + w, hard ? 25 : 500)
  b.coinArc(b.x + w / 2, 0)
  b.pit(w)
}

// Ступени из стопок карт вверх и вниз; «трудные» — одна высокая ступень (не по силам «500»)
function stairs(b: Builder, level: RollLevel, hard: boolean): void {
  b.lead(hard ? ROLL_REACT : level.gap)
  const ups = hard ? [ROLL_STAIRS.high] : Array.from({ length: b.between(ROLL_STAIRS.nMin, ROLL_STAIRS.nMax) }, () => b.between(ROLL_STAIRS.hMin, ROLL_STAIRS.hMax))
  ups.forEach((h, k) => {
    b.hazard(b.x, b.x, hard ? 100 : 500)
    b.y += h
    const w = k === ups.length - 1 ? b.between(ROLL_STAIRS.topMin, ROLL_STAIRS.topMax) : b.between(ROLL_STAIRS.wMin, ROLL_STAIRS.wMax)
    const from = b.x
    b.flat(w)
    if (k === ups.length - 1) b.coinLine(from + 10, b.x - 10, ROLL_COIN_LINE_MIN)
  })
  for (const h of [...ups].reverse()) {
    b.y -= h
    b.flat(b.between(ROLL_STAIRS.downMin, ROLL_STAIRS.downMax))
  }
}

// Петля: проходится сама; мелкие фишки по ней; за выходом — пусто на расстоянии реакции
function loop(b: Builder, level: RollLevel): void {
  b.lead(level.gap)
  b.loop = { x0: b.x, x1: b.x + ROLL_LOOP.len }
  const step = ROLL_LOOP.len / (ROLL_LOOP.coins + 1)
  for (let k = 1; k <= ROLL_LOOP.coins; k++) b.coin(b.x + k * step, ROLL_COIN_LIFT)
  b.flat(ROLL_LOOP.len)
}

// «Полка» (Р-33): перед ней — пустой стол с дорожкой мелких фишек вверх, под ней — обычные преграды стола (без арок и
// большого кубика) с обычными расстояниями, после края — пустой стол: фишка спрыгивает на него сама. withHill — под
// началом полки горка-подставка: с неё достаёт любая
function shelf(b: Builder, level: RollLevel, withHill: boolean): void {
  const { h, lead, clear, hill } = ROLL_SHELF
  const run = withHill ? hill * b.between(ROLL_SHELF.slopeMin, ROLL_SHELF.slopeMax) : 0
  const x0 = b.x + lead
  const x1 = x0 + b.between(ROLL_SHELF.lenMin, ROLL_SHELF.lenMax)
  b.shelf = { x0, x1, y: h }
  for (const [back, y] of ROLL_SHELF_TRAIL) b.coin(x0 - back, y)
  for (let k = 1; k <= ROLL_SHELF_COINS; k++) b.coin(x0 + k * ROLL_COIN_STEP, h + ROLL_COIN_LIFT)
  b.flat(lead - run)
  if (withHill) {
    b.slope(run, hill)
    b.flat(ROLL_SHELF.top)
    b.slope(run, 0)
  }
  for (;;) {
    const kind = pickWeighted({ ...level.items, arch: 0 }, b.rng) as Exclude<ItemKind, 'arch'>
    if (b.x + level.gap + ROLL_BLOCKS[kind].w > x1 - clear) break
    b.lead(level.gap)
    obstacle(b, kind)
  }
  b.flat(x1 - b.x)
  b.coinLine(x1 - clear, x1 - ROLL_COIN_STEP, ROLL_SHELF_UNDER)
}

// Кусок вида kind ступени level; rng — от зерна куска; withHill — у полки горка под началом. Для тестов — любой вид на
// любой ступени
export function makePiece(index: number, rng: RandomBytes, level: RollLevel, kind: PieceKind, hard: boolean, withHill = false): Piece {
  const b = new Builder(index, rng)
  const isHard = hard && (kind === 'table' || kind === 'pit' || kind === 'stairs')
  if (kind === 'table') table(b, level, isHard)
  else if (kind === 'hill') hill(b, level)
  else if (kind === 'ramp') ramp(b, level)
  else if (kind === 'pit') pit(b, level, isHard)
  else if (kind === 'stairs') stairs(b, level, isHard)
  else if (kind === 'shelf') shelf(b, level, withHill)
  else loop(b, level)
  return b.finish(kind, isHard, kind === 'loop' ? ROLL_REACT : kind === 'shelf' ? ROLL_SHELF.tail : ROLL_TAIL)
}

// Разгон: ровный стол без преград с дорожкой мелких фишек
export function warmupPiece(index: number): Piece {
  const b = new Builder(index, seeded(0))
  b.flat(ROLL_WARMUP_LEN / 2)
  b.coinLine(b.x - 60, b.x, ROLL_COIN_LINE_MAX)
  return b.finish('warmup', false, ROLL_WARMUP_LEN / 2)
}

// ─── Находимые бонусы (Р-29) ─────────────────────────────────────────────────────────────────────
// Отдельный поток от зерна трассы: поток куска (вид, преграды, мелкие фишки) не трогается — с бонусами и без
// трасса та же, кроме значка. Куски — группами по ROLL_FIND_EVERY: жребий группы решает, есть ли в ней находимый
// (доля ROLL_FIND_SHARE из 4), в каком куске и какого вида, — кусок узнаёт это без соседей

// Зерно группы находимых: другое смешение, чем у куска
export const findSeed = (seed: number, group: number): number => pieceSeed((seed ^ 0x6b6f6e75) >>> 0, group + 0x40000)

// Где находимый можно взять фишкой «5»: между двумя соседними мелкими фишками одной дорожки или дуги (шаг не
// больше ROLL_COIN_STEP по длине, не больше шага дуги по высоте; не в петле; у куска с полкой — только на столе под
// ней: у полки свой находимый); нет таких — посреди пустого стола перед преградой на высоте мелкой фишки (катящаяся
// фишка берёт сама)
export function findSpots(p: Piece): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  const eps = 1e-6
  const inLoop = (x: number) => p.loop !== null && x >= p.loop.x0 - eps && x <= p.loop.x1 + eps
  const rise = (Math.max(...ROLL_COIN_ARC) - Math.min(...ROLL_COIN_ARC)) / 10
  for (let k = 1; k < p.coins.length; k++) {
    const a = p.coins[k - 1]
    const b = p.coins[k]
    if (Math.abs(b.x - a.x) > ROLL_COIN_STEP / 10 + eps || Math.abs(b.y - a.y) > rise + eps) continue
    if (inLoop(a.x) || inLoop(b.x)) continue
    if (p.shelf && (a.x < p.shelf.x0 || Math.max(a.y, b.y) > p.shelf.y)) continue
    out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  }
  if (!out.length) out.push({ x: (p.ground[0].x0 + p.ground[0].x1) / 2, y: p.ground[0].y0 + ROLL_COIN_LIFT / 10 })
  return out
}

// Находимый бонус куска p трассы seed или null
export function foundOf(seed: number, p: Piece): Found | null {
  if (p.index < ROLL_FIND_FROM) return null
  const group = Math.floor(p.index / ROLL_FIND_EVERY)
  const rng = seeded(findSeed(seed, group))
  if (randomBelow(4, rng) >= ROLL_FIND_SHARE) return null
  if (group * ROLL_FIND_EVERY + randomBelow(ROLL_FIND_EVERY, rng) !== p.index) return null
  const kind = ROLL_FIND_KINDS[randomBelow(ROLL_FIND_KINDS.length, rng)]
  const spots = findSpots(p)
  const at = spots[randomBelow(spots.length, rng)]
  return { id: p.index * ROLL_ID_SPAN + ROLL_ID_SPAN - 1, kind, x: at.x, y: at.y }
}

// Находимый на полке куска p (Р-33) или null: свой поток от зерна трассы и номера куска, сверх обычных находимых; место —
// на высоте мелкой фишки над полкой, катящаяся по ней берёт сама
export function shelfFoundOf(seed: number, p: Piece): Found | null {
  if (!p.shelf) return null
  const rng = seeded(findSeed(seed, p.index + 0x100000))
  if (randomBelow(4, rng) >= ROLL_SHELF_FIND) return null
  const kind = ROLL_FIND_KINDS[randomBelow(ROLL_FIND_KINDS.length, rng)]
  const room = Math.round((p.shelf.x1 - p.shelf.x0) * 10) - 2 * ROLL_SHELF_FIND_EDGE
  const x = Math.round(p.shelf.x0 * 10) + ROLL_SHELF_FIND_EDGE + randomBelow(room + 1, rng)
  return { id: p.index * ROLL_ID_SPAN + ROLL_ID_SPAN - 2, kind, x: x / 10, y: p.shelf.y + ROLL_COIN_LIFT / 10 }
}

// Кусок i трассы с зерном seed; bonuses — с находимыми бонусами (остальное в куске то же)
export function buildPiece(seed: number, index: number, bonuses = false): Piece {
  const piece = basePiece(seed, index)
  return bonuses ? { ...piece, found: foundOf(seed, piece), shelfFound: shelfFoundOf(seed, piece) } : piece
}

function basePiece(seed: number, index: number): Piece {
  if (index < ROLL_WARMUP_PIECES) return warmupPiece(index)
  const rng = seeded(pieceSeed(seed, index))
  const level = levelOf(index)
  const drawn = pickWeighted(level.kinds, rng)
  const hard = randomBelow(ROLL_HARD_OF, rng) < level.hard
  const n = shelfNumber(index) // полки — по номеру куска, жребий вида им не нужен
  const piece = n === null ? makePiece(index, rng, level, drawn, hard) : makePiece(index, rng, level, 'shelf', false, n % ROLL_SHELF_CYCLE === ROLL_SHELF_HILL)
  return { ...piece, fog: fogOf(piece, rng) }
}

// Туман куска p или null — из того же потока зерна куска, после всего остального (преграды и мелкие фишки от него
// не зависят). Под полкой — у каждой третьей (первый туман трассы — ROLL_FOG_FIRST — под ней), на столах — через
// ROLL_FOG_EVERY после него, по жребию. Решения — целыми, в десятых долях диаметра; места меньше — туман короче
export function fogOf(p: Piece, rng: RandomBytes): Fog | null {
  let from: number = ROLL_FOG.edge
  let to = Math.round(p.len * 10) - ROLL_FOG.edge
  if (p.shelf) {
    if ((shelfNumber(p.index) ?? 0) % ROLL_SHELF_CYCLE !== ROLL_SHELF_FOG) return null
    from = Math.round(p.shelf.x0 * 10) + ROLL_SHELF_FOG_FROM
    to = Math.round(p.shelf.x1 * 10) - ROLL_FOG.edge
  } else {
    if (p.kind !== 'table' || p.index <= ROLL_FOG_FIRST || (p.index - ROLL_FOG_FIRST) % ROLL_FOG_EVERY !== 0) return null
    if (randomBelow(4, rng) >= ROLL_FOG_TABLES) return null
  }
  if (to <= from) return null
  const len = Math.min(to - from, ROLL_FOG.lenMin + randomBelow(ROLL_FOG.lenMax - ROLL_FOG.lenMin + 1, rng))
  const x0 = from + randomBelow(to - from - len + 1, rng)
  return { x0: x0 / 10, x1: (x0 + len) / 10 }
}

// Трасса: куски по номеру (каждый строится один раз), начало куска — сумма длин предыдущих
export type Track = {
  piece(i: number): Piece
  start(i: number): number
  indexAt(x: number): number
}

export function trackFrom(build: (i: number) => Piece): Track {
  const cache = new Map<number, Piece>()
  const starts = [0]
  let hint = 0
  const piece = (i: number): Piece => {
    let p = cache.get(i)
    if (!p) {
      p = build(i)
      cache.set(i, p)
    }
    return p
  }
  const start = (i: number): number => {
    while (starts.length <= i + 1) {
      const k = starts.length - 1
      starts.push(starts[k] + piece(k).len)
    }
    return starts[i]
  }
  const indexAt = (x: number): number => {
    if (x < 0) return 0
    while (start(hint + 1) <= x) hint++
    while (hint > 0 && start(hint) > x) hint--
    return hint
  }
  return { piece, start, indexAt }
}

export const makeTrack = (seed: number, bonuses = false): Track => trackFrom((i) => buildPiece(seed, i, bonuses))
