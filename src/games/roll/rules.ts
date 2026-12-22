// «Катись, фишка» (Р-09, Р-28): правила — чистые функции. Шаг игры step — один постоянный шаг времени ROLL_DT
// (02-Архитектура, «Игры с движением»); в шаге — только + − × ÷, Math.floor, min, max, sqrt: при переигрывании на
// том же устройстве итог тот же до последнего знака. Числа — config.ts, трасса — track.ts.
import { daySeed } from '../../random'
import { shareLine } from '../daily'
import { rollReward } from '../rewards'
import { isDay } from '../stats'
import type { GameResult } from '../types'
import {
  ROLL_ARCH,
  ROLL_BOOST_DECAY,
  ROLL_BOOST_MAX,
  ROLL_CASH_RATE,
  ROLL_CLIMB,
  ROLL_COIN_REACH,
  ROLL_CRACK_FROM,
  ROLL_DECOY_CHARGES,
  ROLL_DIVE_SPEED,
  ROLL_DOUBLE_CHARGES,
  ROLL_DOWNHILL,
  ROLL_DT,
  ROLL_FALL,
  ROLL_FEATHER_SECONDS,
  ROLL_FLAT_HEIGHT,
  ROLL_FLAT_SECONDS,
  ROLL_FOG_SHARE,
  ROLL_FOLLOW,
  ROLL_GRAVITY,
  ROLL_HOLD_MS,
  ROLL_HOPPER_ARC,
  ROLL_HOPPER_BONUS,
  ROLL_HOPPER_BREAK_FROM,
  ROLL_HOPPER_GONE,
  ROLL_HOPPER_HEIGHT,
  ROLL_HOPPER_LEAD_SECONDS,
  ROLL_HOPPER_SIZE,
  ROLL_HOPPER_SPEED,
  ROLL_HOPPER_TAKE,
  ROLL_JUMP_HEIGHT,
  ROLL_JUMP_SHARE,
  ROLL_LOST_NOTE_SECONDS,
  ROLL_MAGNET_HEIGHT,
  ROLL_MAGNET_SECONDS,
  ROLL_MAX_STEPS,
  ROLL_NOMINALS,
  ROLL_NOMINAL_FROM,
  ROLL_PRICE,
  ROLL_RULES,
  ROLL_SAFE_SECONDS,
  ROLL_SHIELD_SECONDS,
  ROLL_SHOVEL_BONUS,
  ROLL_SHOVEL_FROM,
  ROLL_SHOVEL_GAP,
  ROLL_SHOVEL_HOLD_SECONDS,
  ROLL_SHOVEL_LEAD_SECONDS,
  ROLL_SHOVEL_RUSH,
  ROLL_SHOVEL_SHADOW_SECONDS,
  ROLL_SHOVEL_SHARE,
  ROLL_SHOVEL_TOUCH,
  ROLL_SMASH_FLOORS,
  ROLL_SPEED_GROWTH,
  ROLL_SPEED_MAX,
  ROLL_SPEED_START,
  ROLL_STEPS_PER_SECOND,
  ROLL_TAP_SHARE,
  ROLL_UPHILL,
  ROLL_WRECK_SECONDS,
  type BuyKind,
  type Nominal,
} from './config'
import { rollVariant } from './records'
import { ROLL_ID_SPAN, makeTrack, type Block, type Cellar, type Fog, type Piece, type Track } from './track'

// События шага — нажатия: «прижал» и «отпустил» (прыжок, держать — выше), «лечь» (свайп вниз), «разменять»;
// с бонусами (Р-29) — «купить щит», «купить перо»
export type RollEvent = 'down' | 'up' | 'lie' | 'cash' | BuyKind
export const ROLL_EVENTS: readonly RollEvent[] = ['down', 'up', 'lie', 'cash', 'shield', 'feather']
// Отчего кончился забег: врезался, упал в провал, «Закончить забег»
export type RollCause = 'crash' | 'fall' | 'quit'

// Состояние забега. Положение — x (по трассе) и y (низ фишки) в диаметрах, vy — скорость вверх; boost — добавка к
// скорости от горок; holding / held / cut — палец прижат, шагов с прыжка, отпущен рано (вверх летит тяжелее);
// flat — шагов плашмя осталось, dive — лечь при касании; unbanked — несданное, bank — банк забега, burned —
// сгорело при аварии; coins — мелких фишек собрано, cashOuts — разменов; taken и smashed — номера собранных фишек
// (и находимых бонусов) и снесённых преград, арок и проломленных трещин (ближних кусков). Бонусы (Р-29): bonuses — включены в этом
// забеге; shield, feather, magnet — шагов действия осталось (0 — не действует); double — зарядов второго прыжка;
// против монстров (Р-36) — safe: шагов «Сейфа» осталось, decoy: зарядов «Фальшивки» (0 или 1);
// bridge — фишка над провалом, который накрыл щит (мостик дотягивается до края и после щита); finds — находимых
// подобрано. Туман «Инфляция» (Р-32): fogTake — сколько съест полный проход нынешнего тумана (0 — ничего: «5», размен,
// несданного меньше 20). Потеря от любого монстра: lost — в этом тумане, лопаткой или костью (число у «Несданного»),
// lostNote — шагов ещё показывать его, eaten — забрали монстры за забег. Этаж: floor — 1, пока фишка едет по полке или
// прыгает с неё (не ниже полки, Р-33); −1 — подвал (Р-34): с мига, когда прошла сквозь стол вниз, и пока не встала на стол
// (даже если в прыжке выше него), 0 — стол и всё остальное; dive действует и на полку, и на стол над подвалом: пока летит
// вниз по «лечь», их для фишки нет.
// «Лопатка крупье» (Р-35): heavy — шагов подряд номинал «100» и больше; shovel — шагов с её прихода (0 — нет; первые
// ROLL_SHOVEL_SHADOW_STEPS — тень), shovelX — передняя кромка на трассе, shovelTo — куда едет: пока за фишкой — начало
// пандуса (там догонит), потеряла след — преграда стола с номером shovelHit (0 — ещё за фишкой).
// «Кость-попрыгун» (Р-35): hopper — шагов, как двинулась (0 — не скачет), hopperPiece — её кусок (−1 — нет); задела,
// разбита, ушла или не пришла из-за лопатки — её номер в smashed. wreck — обломки лопатки или кости
export type Wreck = { kind: 'shovel' | 'hopper'; x: number; y: number; left: number }
export type RollState = {
  seed: number
  bonuses: boolean
  steps: number
  status: 'play' | 'over'
  cause: RollCause | null
  x: number
  y: number
  vy: number
  onGround: boolean
  floor: -1 | 0 | 1
  slope: number
  boost: number
  holding: boolean
  held: number
  cut: boolean
  flat: number
  dive: boolean
  unbanked: number
  bank: number
  burned: number
  coins: number
  cashOuts: number
  taken: number[]
  smashed: number[]
  shield: number
  feather: number
  magnet: number
  double: number
  safe: number
  decoy: number
  bridge: boolean
  finds: number
  fogTake: number
  lost: number
  lostNote: number
  eaten: number
  heavy: number
  shovel: number
  shovelX: number
  shovelTo: number
  shovelHit: number
  hopper: number
  hopperPiece: number
  wreck: Wreck | null
}

// Шагов «держать — выше» и плашмя
export const ROLL_HOLD_STEPS = Math.round((ROLL_HOLD_MS * ROLL_STEPS_PER_SECOND) / 1000)
export const ROLL_FLAT_STEPS = Math.round(ROLL_FLAT_SECONDS * ROLL_STEPS_PER_SECOND)
// Шагов действия бонусов
export const ROLL_SHIELD_STEPS = Math.round(ROLL_SHIELD_SECONDS * ROLL_STEPS_PER_SECOND)
export const ROLL_FEATHER_STEPS = Math.round(ROLL_FEATHER_SECONDS * ROLL_STEPS_PER_SECOND)
export const ROLL_MAGNET_STEPS = Math.round(ROLL_MAGNET_SECONDS * ROLL_STEPS_PER_SECOND)
export const ROLL_SAFE_STEPS = Math.round(ROLL_SAFE_SECONDS * ROLL_STEPS_PER_SECOND)
// Шагов число потери видно после тумана, лопатки и кости
export const ROLL_LOST_NOTE_STEPS = Math.round(ROLL_LOST_NOTE_SECONDS * ROLL_STEPS_PER_SECOND)
// Лопатка (Р-35): сколько шагов держать «100» и сколько видна только тень; обломки
export const ROLL_SHOVEL_HOLD_STEPS = Math.round(ROLL_SHOVEL_HOLD_SECONDS * ROLL_STEPS_PER_SECOND)
export const ROLL_SHOVEL_SHADOW_STEPS = Math.round(ROLL_SHOVEL_SHADOW_SECONDS * ROLL_STEPS_PER_SECOND)
export const ROLL_WRECK_STEPS = Math.round(ROLL_WRECK_SECONDS * ROLL_STEPS_PER_SECOND)

// Новый забег; bonuses — настройка «Бонусы» (без неё — как до бонусов)
export function startRun(seed: number, bonuses = false): RollState {
  return {
    seed: seed >>> 0,
    bonuses,
    steps: 0,
    status: 'play',
    cause: null,
    x: 1,
    y: 0,
    vy: 0,
    onGround: true,
    floor: 0,
    slope: 0,
    boost: 0,
    holding: false,
    held: 0,
    cut: false,
    flat: 0,
    dive: false,
    unbanked: 0,
    bank: 0,
    burned: 0,
    coins: 0,
    cashOuts: 0,
    taken: [],
    smashed: [],
    shield: 0,
    feather: 0,
    magnet: 0,
    double: 0,
    safe: 0,
    decoy: 0,
    bridge: false,
    finds: 0,
    fogTake: 0,
    lost: 0,
    lostNote: 0,
    eaten: 0,
    heavy: 0,
    shovel: 0,
    shovelX: 0,
    shovelTo: 0,
    shovelHit: 0,
    hopper: 0,
    hopperPiece: -1,
    wreck: null,
  }
}

// Номинал фишки-героя от несданного
export function nominalOf(unbanked: number): Nominal {
  let n: Nominal = 5
  for (const k of ROLL_NOMINALS) if (unbanked >= ROLL_NOMINAL_FROM[k]) n = k
  return n
}

// Высота прыжка с полным удержанием и скорость прыжка вверх
export const jumpHeight = (n: Nominal): number => ROLL_JUMP_HEIGHT * ROLL_JUMP_SHARE[n]
export const jumpSpeed = (n: Nominal): number => Math.sqrt(2 * ROLL_GRAVITY * jumpHeight(n))

// Номинал прыжка: «Перо» — как у самой лёгкой, иначе — настоящий
export const jumpNominal = (s: Pick<RollState, 'unbanked' | 'feather'>): Nominal => (s.feather > 0 ? ROLL_NOMINALS[0] : nominalOf(s.unbanked))

// Можно ли купить бонус: бонусы включены, несданного хватает, такой же сейчас не действует
export function canBuy(s: RollState, kind: BuyKind): boolean {
  return s.status === 'play' && s.bonuses && s.unbanked >= ROLL_PRICE[kind] && s[kind] === 0
}

// Покупка: несданное − цена (номинал — сразу от остатка), бонус действует своё время. Нельзя — без изменений
export function buy(s: RollState, kind: BuyKind): RollState {
  if (!canBuy(s, kind)) return s
  const unbanked = s.unbanked - ROLL_PRICE[kind]
  return kind === 'shield' ? { ...s, unbanked, shield: ROLL_SHIELD_STEPS } : { ...s, unbanked, feather: ROLL_FEATHER_STEPS }
}

// Скорость от времени: растёт от старта до предела
export const baseSpeed = (steps: number): number => Math.min(ROLL_SPEED_MAX, ROLL_SPEED_START + ROLL_SPEED_GROWTH * steps * ROLL_DT)

// Скорость сейчас: от времени и горок, не ниже старта и не выше предела
export const speedOf = (s: Pick<RollState, 'steps' | 'boost'>): number => Math.max(ROLL_SPEED_START, Math.min(ROLL_SPEED_MAX, baseSpeed(s.steps) + s.boost))

// Высота фишки: на ребре — диаметр, плашмя — ROLL_FLAT_HEIGHT
export const heightOf = (s: Pick<RollState, 'flat'>): number => (s.flat > 0 ? ROLL_FLAT_HEIGHT : 1)

// «Разменять»: банк += ⌊несданное × множитель номинала⌋, несданное — 0, фишка снова «5». Нечего — без изменений
export function cashOut(s: RollState): RollState {
  if (s.status !== 'play' || s.unbanked <= 0) return s
  const [num, den] = ROLL_CASH_RATE[nominalOf(s.unbanked)]
  return { ...s, bank: s.bank + Math.floor((s.unbanked * num) / den), unbanked: 0, cashOuts: s.cashOuts + 1 }
}

// Конец забега: несданное сгорело
function ended(s: RollState, cause: RollCause): RollState {
  return { ...s, status: 'over', cause, burned: s.burned + s.unbanked, unbanked: 0 }
}

// «Закончить забег» с паузы — тот же итог, что авария сейчас
export function abandon(s: RollState): RollState {
  return s.status === 'play' ? ended(s, 'quit') : s
}

// ─── Уровень дня (Р-11, Р-30) ────────────────────────────────────────────────────────────────────

// Название игры в строке «Поделиться» — как на плитке (src/games/index.ts)
export const ROLL_TITLE = 'Катись, фишка'

// Трасса дня — от зерна daySeed(день, 'roll'): у всех в этот день те же куски по порядку; находимые бонусы — только
// у тех, у кого бонусы включены (настройка игры на момент старта)
export const dailySeed = (day: string): number => daySeed(day, 'roll')

// Забег «Уровня дня»: день начала «ГГГГММДД» (местная дата, localDay) и в зачёт ли (первый законченный забег дня) —
// или повтор
export type DailyPlay = { day: string; counted: boolean }

// Строка «Поделиться»: «Потехе час · Катись, фишка · 23.12 · банк 340 · правила 8»; без бонусов — ещё пометка
// « · без бонусов» перед правилами. Номер правил — ROLL_RULES: разные у друзей — трассы разные (Р-31)
export function rollShareLine(day: string, bank: number, bonuses: boolean): string {
  return shareLine(ROLL_TITLE, day, `банк ${bank}`) + (bonuses ? '' : ' · без бонусов') + ` · правила ${ROLL_RULES}`
}

// Итог для finish: банк забега — в кошелёк один к трём (rollReward) и целиком в рекорд (rollVariant). Забег дня в зачёт —
// так же, без надбавки, плюс день и строка «Поделиться» (главная пишет 'daily:roll:<день>'); повтор — без фишек,
// рекорда и зачёта
export function rollResult(s: RollState, daily?: DailyPlay): GameResult {
  if (daily && !daily.counted) return { walletDelta: 0 }
  const result: GameResult = { walletDelta: rollReward(s.bank), score: s.bank, variant: rollVariant(s.bonuses) }
  return daily ? { ...result, daily: { day: daily.day, line: rollShareLine(daily.day, s.bank, s.bonuses) } } : result
}

// ─── Трасса под фишкой ───────────────────────────────────────────────────────────────────────────

type Spot = { piece: Piece; start: number; lx: number }

function spotAt(track: Track, x: number): Spot {
  const i = track.indexAt(x)
  const start = track.start(i)
  return { piece: track.piece(i), start, lx: x - start }
}

// Высота земли куска в точке (null — провал)
function terrainAt(p: Piece, lx: number): number | null {
  for (const g of p.ground) {
    if (lx >= g.x0 && lx < g.x1) return g.pit ? null : g.y0 + ((g.y1 - g.y0) * (lx - g.x0)) / (g.x1 - g.x0)
  }
  return 0
}

// Трещина (Р-34) в этой точке стола; проломлена ли она — вместо пола дыра
const crackAt = ({ piece, lx }: Spot): boolean =>
  piece.cellar !== null && !piece.cellar.entry.hatch && lx >= piece.cellar.entry.x0 && lx < piece.cellar.entry.x1
const brokenAt = (spot: Spot, smashed: readonly number[]): boolean => crackAt(spot) && smashed.includes(spot.piece.cellar!.entry.id)

// Стол в точке: земля; провал, люк и проломленная трещина — null
const tableAt = (spot: Spot, smashed: readonly number[]): number | null => (brokenAt(spot, smashed) ? null : terrainAt(spot.piece, spot.lx))

// Пол подвала в точке: ровный, с пандуса — вверх до уровня стола
export const cellarFloor = (c: Cellar, lx: number): number => (lx < c.ramp ? c.y : (c.y * (c.x1 - lx)) / (c.x1 - c.ramp))

// Опора этажа floor под серединой фишки: земля (в подвале — его пол) или верх несснесённой преграды этого этажа
// (block — она); bridged — над провалом мостик на уровне стола (щит)
function surfaceAt(spot: Spot, smashed: readonly number[], floor: RollState['floor'], bridged = false): { y: number | null; block: Block | null } {
  const below = floor === -1 ? spot.piece.cellar : null
  let y = below ? cellarFloor(below, spot.lx) : tableAt(spot, smashed)
  if (y === null && bridged) y = 0
  let block: Block | null = null
  for (const b of below ? below.blocks : spot.piece.blocks) {
    if (spot.lx >= b.x0 && spot.lx < b.x1 && !smashed.includes(b.id) && (y === null || b.y + b.h > y)) {
      y = b.y + b.h
      block = b
    }
  }
  return { y, block }
}

// Полка (Р-33) под серединой фишки — вторая опора; в surfaceAt её нет: она держит только сверху (step). Нет — null
const shelfAt = ({ piece, lx }: Spot): number | null => (piece.shelf && lx >= piece.shelf.x0 && lx < piece.shelf.x1 ? piece.shelf.y : null)

// Есть ли куда встать на стол снизу, из подвала: стол цел (или мостик щита) и фишка не задевает его преград и арок —
// иначе она пролетает мимо и падает обратно
function tableFree(spot: Spot, smashed: readonly number[], bridged: boolean): boolean {
  if (tableAt(spot, smashed) === null && !bridged) return false
  const clear = (b: { id: number; x0: number; x1: number }) => spot.lx + 0.5 <= b.x0 || spot.lx - 0.5 >= b.x1 || smashed.includes(b.id)
  return spot.piece.blocks.every(clear) && spot.piece.arches.every(clear)
}

// Проламывает ли фишка номинала n трещину (Р-34) — по настоящему номиналу, «Перо» не считается
export const canCrack = (n: Nominal): boolean => n >= ROLL_CRACK_FROM

const loopAt = ({ piece, lx }: Spot): boolean => piece.loop !== null && lx >= piece.loop.x0 && lx < piece.loop.x1
export const inLoop = (track: Track, x: number): boolean => loopAt(spotAt(track, x))

// Сносит ли фишка номинала n преграду: только стопку карт не выше своих этажей
export const canSmash = (b: Block, n: Nominal): boolean => b.floors > 0 && b.floors <= ROLL_SMASH_FLOORS[n]

// Номер в список, без номеров кусков позади (дальше одного)
function withId(ids: readonly number[], id: number, piece: number): number[] {
  const from = (piece - 1) * ROLL_ID_SPAN
  return [...ids.filter((k) => k >= from), id]
}

// ─── Туман «Инфляция» (Р-32) ─────────────────────────────────────────────────────────────────────

// Туман трогает фишку от «25» и тяжелее: несданного меньше — ничего не берёт
const foggy = (unbanked: number): boolean => unbanked >= ROLL_NOMINAL_FROM[25]

// Сколько съест полный проход тумана, если на входе несданного столько: ⌊20 %⌋; «5» — ничего
export const fogTakeOf = (unbanked: number): number => (foggy(unbanked) ? Math.floor((unbanked * ROLL_FOG_SHARE[0]) / ROLL_FOG_SHARE[1]) : 0)

// Сколько из take положено съесть к точке lx — ровно по пути: у входа 0, на выходе — все
const fogDue = (fog: Fog, lx: number, take: number): number =>
  lx >= fog.x1 ? take : Math.max(0, Math.floor((take * (lx - fog.x0)) / (fog.x1 - fog.x0)))

// Шаг в тумане: фишка прошла от s.x до spot.lx (высота, «плашмя» и прыжок не важны — важно место стола); unbanked —
// несданное с мелочью этого шага. Съедает по одной, пока несданного не меньше 20; под щитом и на полке над туманом
// (floor — этаж после движения) путь идёт, а фишки целы. Несданного стало меньше 20 (съедено, разменяно, потрачено) —
// до конца этого тумана больше не берёт. «Сейф» (Р-36) — как щит; «Фальшивка» — вместо первой же фишки, которую туман взял
// бы: до конца этого тумана он больше не берёт
function fogStep(
  s: RollState,
  spot: Spot,
  unbanked: number,
  floor: RollState['floor'],
): Pick<RollState, 'unbanked' | 'fogTake' | 'lost' | 'lostNote' | 'eaten' | 'decoy'> {
  const fog = spot.piece.fog
  const from = s.x - spot.start
  let { decoy } = s
  if (!fog || spot.lx < fog.x0 || from >= fog.x1) {
    const lostNote = s.lostNote > 0 ? s.lostNote - 1 : 0
    return { unbanked, fogTake: 0, lost: lostNote > 0 ? s.lost : 0, lostNote, eaten: s.eaten, decoy }
  }
  const entering = from < fog.x0
  let fogTake = entering ? fogTakeOf(s.unbanked) : s.fogTake
  let lost = entering ? 0 : s.lost
  let eaten = s.eaten
  if (!foggy(s.unbanked)) fogTake = 0
  if (s.shield <= 0 && s.safe <= 0 && floor === 0) {
    let due = fogDue(fog, spot.lx, fogTake) - fogDue(fog, from, fogTake)
    if (due > 0 && decoy > 0 && foggy(unbanked)) {
      decoy -= 1
      due = 0
      fogTake = 0
    }
    for (; due > 0 && foggy(unbanked); due--) {
      unbanked -= 1
      lost += 1
      eaten += 1
    }
    if (!foggy(unbanked)) fogTake = 0
  }
  return { unbanked, fogTake, lost, lostNote: ROLL_LOST_NOTE_STEPS, eaten, decoy }
}

// ─── «Лопатка крупье» и «Кость-попрыгун» (Р-35) ──────────────────────────────────────────────────
// Обе действуют после движения фишки, мелочи и тумана: s — состояние до шага, next — новое, ещё ничьё, — его и дополняют

// Лопатка или кость берёт n несданного: под «Сейфом» — ничего, есть «Фальшивка» — её (Р-36), иначе — несданное: число у
// «Несданного» и в счёт забега
function takeAway(s: RollState, next: RollState, n: number): void {
  if (s.safe > 0) return
  if (next.decoy > 0) {
    next.decoy -= 1
    return
  }
  next.unbanked -= n
  next.eaten += n
  next.lost = n
  next.lostNote = ROLL_LOST_NOTE_STEPS
}

// Монстр разбился в точке (x, y): награда и обломки
function breakUp(next: RollState, kind: Wreck['kind'], x: number, y: number, bonus: number): void {
  next.unbanked += bonus
  next.wreck = { kind, x, y, left: ROLL_WRECK_STEPS }
}

function shovelGone(next: RollState): void {
  next.shovel = 0
  next.shovelX = 0
  next.shovelTo = 0
  next.shovelHit = 0
}

// Сколько забирает лопатка: ⌊половина⌋ несданного
export const shovelTakeOf = (unbanked: number): number => Math.floor((unbanked * ROLL_SHOVEL_SHARE[0]) / ROLL_SHOVEL_SHARE[1])

// Приходит ли лопатка в этот шаг: за него расстояние до ближайшего входа в подвал стало не больше ROLL_SHOVEL_LEAD_SECONDS
// пути. Да — где начинается пандус; нет, или по дороге к входу туман, — null
function shovelComes(s: RollState, next: RollState, track: Track): number | null {
  const far = next.x + ROLL_SHOVEL_LEAD_SECONDS * speedOf(next)
  for (let i = track.indexAt(next.x); track.start(i) <= far; i++) {
    const { fog, cellar } = track.piece(i)
    const start = track.start(i)
    if (fog && start + fog.x1 > next.x) return null
    if (!cellar || start + cellar.entry.x0 <= next.x) continue
    const entry = start + cellar.entry.x0
    return entry <= far && entry > s.x + ROLL_SHOVEL_LEAD_SECONDS * speedOf(s) ? start + cellar.ramp : null
  }
  return null
}

// Первая целая преграда или арка стола не левее x в куске, где точка to: номер и начало. Над подвалом она есть всегда
// (track.ts, cellar); на пробной трассе без преград — сама точка to с номером −1
function obstacleFrom(track: Track, x: number, to: number, smashed: readonly number[]): { id: number; x: number } {
  const i = track.indexAt(to)
  const { blocks, arches } = track.piece(i)
  let first = { id: -1, x: to }
  for (const b of [...blocks, ...arches]) {
    const at = track.start(i) + b.x0
    if (at >= x && at < first.x && !smashed.includes(b.id)) first = { id: b.id, x: at }
  }
  return first
}

// Шаг лопатки. «100» и тяжелее держится 10 с, до входа в подвал — 2,5 с пути: пришла. Две секунды — тень, потом едет
// следом; разрыв сокращается ровно по пути фишки до начала пандуса — там догнала: под щитом разбилась, иначе берёт половину
// несданного (под «Сейфом» — ничего, вместо него — «Фальшивку»: takeAway) и уезжает. Фишка провалилась — след потерян: мчится прямо и разбивается о первую преграду стола, что бы фишка ни делала
// дальше. Несданного стало меньше «100» — отстала
function shovelStep(s: RollState, next: RollState, track: Track): void {
  const held = nominalOf(next.unbanked) >= ROLL_SHOVEL_FROM
  next.heavy = held ? s.heavy + 1 : 0
  if (s.shovel === 0) {
    if (next.heavy < ROLL_SHOVEL_HOLD_STEPS || s.hopper > 0) return
    const to = shovelComes(s, next, track)
    if (to === null) return
    next.shovel = 1
    next.shovelX = next.x - ROLL_SHOVEL_GAP
    next.shovelTo = to
    return
  }
  next.shovel = s.shovel + 1
  if (s.shovelHit !== 0) {
    next.shovelX = s.shovelX + (next.x - s.x) * ROLL_SHOVEL_RUSH
    if (next.shovelX < s.shovelTo) return
    if (s.shovelHit > 0 && !next.smashed.includes(s.shovelHit)) next.smashed = withId(next.smashed, s.shovelHit, track.indexAt(next.x))
    breakUp(next, 'shovel', s.shovelTo, 0, ROLL_SHOVEL_BONUS)
    shovelGone(next)
  } else if (next.floor === -1) {
    const goal = obstacleFrom(track, s.shovelX, s.shovelTo, next.smashed)
    next.shovelTo = goal.x
    next.shovelHit = goal.id
  } else if (!held) {
    shovelGone(next)
  } else if (next.x >= s.shovelTo) {
    if (s.shield > 0) breakUp(next, 'shovel', next.x - ROLL_SHOVEL_TOUCH, 0, ROLL_SHOVEL_BONUS)
    else {
      takeAway(s, next, shovelTakeOf(next.unbanked))
      next.heavy = 0
    }
    shovelGone(next)
  } else if (next.shovel <= ROLL_SHOVEL_SHADOW_STEPS) {
    next.shovelX = next.x - ROLL_SHOVEL_GAP
  } else {
    const gap = s.x - ROLL_SHOVEL_TOUCH - s.shovelX
    next.shovelX = next.x - ROLL_SHOVEL_TOUCH - (gap * (s.shovelTo - next.x)) / (s.shovelTo - s.x)
  }
}

// Где кость сейчас: середина x, низ y и сколько дуг прошла turn (не скачет — null). Место — от куска, движение — от
// шага, на котором двинулась
export function hopperAt(track: Track, s: Pick<RollState, 'hopper' | 'hopperPiece'>): { x: number; y: number; turn: number } | null {
  if (s.hopper === 0) return null
  const h = track.piece(s.hopperPiece).hopper
  if (!h) return null
  const way = s.hopper * ROLL_DT * ROLL_HOPPER_SPEED
  const turn = h.phase / 10 + way / ROLL_HOPPER_ARC
  const f = turn - Math.floor(turn)
  return { x: track.start(s.hopperPiece) + h.x - way, y: h.y + 4 * ROLL_HOPPER_HEIGHT * f * (1 - f), turn }
}

// Шаг кости. До неё 2 с пути — двинулась (за фишкой лопатка — в этом куске её не будет). Задела на своём этаже: под щитом
// и у «100» с «500» — разбита, «25» — теряет ROLL_HOPPER_TAKE (под «Сейфом» — ничего, вместо него — «Фальшивку»), «5» —
// насквозь. Второй раз не берёт
function hopperStep(s: RollState, next: RollState, track: Track): void {
  if (s.hopper === 0) {
    const far = next.x + ROLL_HOPPER_LEAD_SECONDS * speedOf(next)
    for (let i = track.indexAt(next.x); track.start(i) <= far; i++) {
      const h = track.piece(i).hopper
      if (!h || next.smashed.includes(h.id)) continue
      const at = track.start(i) + h.x
      if (at <= next.x || at > far) continue
      if (next.shovel > 0) next.smashed = withId(next.smashed, h.id, track.indexAt(next.x))
      else {
        next.hopper = 1
        next.hopperPiece = i
      }
      return
    }
    return
  }
  next.hopper = s.hopper + 1
  const at = hopperAt(track, next)
  const h = track.piece(next.hopperPiece).hopper
  if (!at || !h) return
  const met = next.smashed.includes(h.id)
  const done = () => {
    if (!met) next.smashed = withId(next.smashed, h.id, track.indexAt(next.x))
  }
  const leave = () => {
    next.hopper = 0
    next.hopperPiece = -1
  }
  if (next.x - at.x > ROLL_HOPPER_GONE) {
    done()
    leave()
    return
  }
  // Касание: середина фишки — в ширине кости (как у преград), по высоте — перекрылись
  if (met || Math.abs(at.x - next.x) > ROLL_HOPPER_SIZE / 2 || next.floor !== (h.y < 0 ? -1 : 0)) return
  if (next.y >= at.y + ROLL_HOPPER_SIZE || next.y + heightOf(next) <= at.y) return
  const n = nominalOf(next.unbanked)
  if (s.shield > 0 || n >= ROLL_HOPPER_BREAK_FROM) {
    breakUp(next, 'hopper', at.x, at.y, ROLL_HOPPER_BONUS)
    done()
    leave()
  } else if (n > ROLL_NOMINALS[0]) {
    takeAway(s, next, Math.min(ROLL_HOPPER_TAKE, next.unbanked))
    done()
  }
}

// ─── Нажатия ─────────────────────────────────────────────────────────────────────────────────────

function press(s: RollState, e: RollEvent, looping: boolean): RollState {
  if (e === 'cash') return cashOut(s)
  if (e === 'shield' || e === 'feather') return buy(s, e)
  if (e === 'up') {
    if (!s.holding) return s
    const cut = s.cut || (!s.onGround && s.vy > 0 && s.held < ROLL_HOLD_STEPS)
    return { ...s, holding: false, cut }
  }
  if (looping) return s // петля проходится сама
  if (e === 'down') {
    if (s.onGround) return { ...s, onGround: false, vy: jumpSpeed(jumpNominal(s)), holding: true, held: 0, cut: false, flat: 0, slope: 0 }
    // В воздухе — второй прыжок, если есть заряд «Двойного прыжка»
    if (s.double <= 0) return s
    return { ...s, vy: jumpSpeed(jumpNominal(s)), holding: true, held: 0, cut: false, dive: false, double: s.double - 1 }
  }
  // 'lie': на столе и в подвале — плашмя; на полке — спрыгнуть; в воздухе — быстрее вниз и плашмя при касании опоры
  // (сквозь полку, а тяжёлая — и сквозь трещину)
  if (s.onGround && s.floor !== 1) return { ...s, flat: ROLL_FLAT_STEPS }
  return { ...s, onGround: false, floor: s.floor === 1 ? 0 : s.floor, vy: Math.min(s.vy, -ROLL_DIVE_SPEED), dive: true, cut: false }
}

// ─── Шаг ─────────────────────────────────────────────────────────────────────────────────────────

// Один шаг времени: нажатия этого шага по порядку, движение, столкновения, мелкие фишки, монстры (туман, лопатка, кость)
export function step(state: RollState, events: readonly RollEvent[], track: Track): RollState {
  if (state.status !== 'play') return state
  let s = state
  if (events.length) {
    const looping = inLoop(track, s.x)
    for (const e of events) s = press(s, e, looping)
  }

  const n = nominalOf(s.unbanked)
  const v = speedOf(s)
  const dx = v * ROLL_DT
  const x = s.x + dx
  const spot = spotAt(track, x)
  let { y, vy, onGround, floor, slope, smashed, flat, dive, cut, held } = s
  const shelf = shelfAt(spot)
  // Подвал (Р-34) кончился верхом пандуса — этажи сошлись, дальше обычный стол
  const { cellar } = spot.piece
  if (floor === -1 && (cellar === null || spot.lx >= cellar.x1)) floor = 0
  let cause: RollCause | null = null
  // «Щит»: преграды и арки разбиваются, стена ступени не останавливает (фишка вскакивает на неё), провал —
  // мостиком; мостик под фишкой — до края провала и после щита
  const shielded = s.shield > 0
  const bridged = shielded || s.bridge
  const smashes = (b: Block) => shielded || canSmash(b, n)

  if (loopAt(spot)) {
    // Петля: фишка идёт по ней сама, ввод не действует
    y = surfaceAt(spot, smashed, floor).y ?? 0
    vy = 0
    onGround = true
    slope = 0
    flat = 0
    dive = false
    cut = false
  } else {
    if (onGround && floor === 1) {
      // На полке — ровно, пока она не кончилась; край — обрыв: дальше по воздуху
      slope = 0
      if (shelf === null) {
        onGround = false
        floor = 0
        vy = 0
      }
    } else if (onGround) {
      let surf = surfaceAt(spot, smashed, floor, bridged)
      let lift = false
      while (surf.y !== null && surf.y > y + dx * ROLL_FOLLOW + ROLL_CLIMB) {
        if (surf.block && smashes(surf.block)) {
          smashed = withId(smashed, surf.block.id, spot.piece.index)
          surf = surfaceAt(spot, smashed, floor, bridged)
        } else if (shielded) {
          lift = true // стена ступени под щитом — наверх
          break
        } else {
          cause = 'crash'
          break
        }
      }
      if (!cause) {
        if (surf.y === null || surf.y < y - dx * ROLL_FOLLOW) {
          onGround = false // обрыв, край стола, конец трамплина — дальше по воздуху
          vy = slope * v
        } else {
          slope = lift ? 0 : Math.max(-ROLL_FOLLOW, Math.min(ROLL_FOLLOW, (surf.y - y) / dx))
          y = surf.y
        }
      }
    }
    if (!cause && !onGround) {
      const g = cut && vy > 0 ? ROLL_GRAVITY / ROLL_TAP_SHARE : ROLL_GRAVITY
      const ny = y + vy * ROLL_DT - (g * ROLL_DT * ROLL_DT) / 2
      vy -= g * ROLL_DT
      let surf = surfaceAt(spot, smashed, floor, bridged)
      // Верхняя опора — полка, а для фишки из подвала — стол (если под ней свободное место) — держит только сверху и ровно
      // на своей высоте: был не ниже неё — стал ниже. Летит вниз по «лечь» — её нет
      const above = floor === -1 ? 0 : shelf
      const lands = above !== null && !dive && y >= above && ny <= above && (floor !== -1 || tableFree(spot, smashed, bridged))
      if (lands) {
        y = above
        vy = 0
        onGround = true
        floor = floor === -1 ? 0 : 1
        slope = 0
        cut = false
      }
      while (!lands) {
        if (surf.y === null || ny > surf.y) {
          y = ny
          // Под дырой подвал: ниже стола — уже его этаж, край дыры не заденет
          if (floor === 0 && surf.y === null && cellar !== null && y < 0) floor = -1
          break
        }
        if (dive && floor === 0 && cellar !== null && canCrack(n) && crackAt(spot) && !brokenAt(spot, smashed)) {
          // Тяжёлая ударила по трещине сверху — проломила и летит дальше, в подвал
          smashed = withId(smashed, cellar.entry.id, spot.piece.index)
          y = ny
          floor = -1
          break
        }
        if (y >= surf.y - ROLL_CLIMB || (shielded && !(surf.block && smashes(surf.block)))) {
          // Приземлился (под щитом — и на стену ступени сбоку)
          y = surf.y
          vy = 0
          onGround = true
          slope = 0
          cut = false
          if (dive) {
            flat = ROLL_FLAT_STEPS
            dive = false
          }
          break
        }
        if (surf.block && smashes(surf.block)) {
          smashed = withId(smashed, surf.block.id, spot.piece.index)
          surf = surfaceAt(spot, smashed, floor, bridged)
          continue
        }
        cause = 'crash' // врезался в бок
        break
      }
      if (floor === 1 && shelf === null) floor = 0 // прыжок с полки перелетел её край
      if (!cause && floor !== -1 && y < -ROLL_FALL) cause = 'fall'
    }
  }

  // Арка: просвет снизу — только плашмя; под щитом — разбивается. Фишке из подвала арки стола не мешают
  const h = flat > 0 ? ROLL_FLAT_HEIGHT : 1
  if (!cause && floor !== -1) {
    for (const a of spot.piece.arches) {
      if (spot.lx >= a.x0 && spot.lx < a.x1 && y + h > a.y + ROLL_ARCH.gap / 10 && y < a.y + ROLL_ARCH.top / 10 && !smashed.includes(a.id)) {
        if (shielded) smashed = withId(smashed, a.id, spot.piece.index)
        else cause = 'crash'
      }
    }
  }

  // Мелкие фишки: коснулся — +1 несданного; «Магнит» — и над фишкой и под ней по высоте до ROLL_MAGNET_HEIGHT
  let { taken, unbanked, coins, finds, double } = s
  let magnet = s.magnet > 0 ? s.magnet - 1 : 0
  const cy = y + h / 2
  const reach2 = ROLL_COIN_REACH * ROLL_COIN_REACH
  for (const c of spot.piece.coins) {
    const ddx = c.x - spot.lx
    if (Math.abs(ddx) > ROLL_COIN_REACH) continue
    const ddy = c.y - cy
    const near = ddx * ddx + ddy * ddy <= reach2 || (s.magnet > 0 && Math.abs(ddy) <= ROLL_MAGNET_HEIGHT)
    if (near && !taken.includes(c.id)) {
      taken = withId(taken, c.id, spot.piece.index)
      unbanked += 1
      coins += 1
    }
  }
  // Туман: съедает долю несданного по пути, на полке — нет; номинал полегчает со следующего шага
  const fog = fogStep(s, spot, unbanked, floor)

  // Находимый бонус: коснулся — действует («Магнит» и «Сейф» — заново на всё время, «Двойной прыжок» и «Фальшивка» —
  // заряд, не копится)
  let safe = s.safe > 0 ? s.safe - 1 : 0
  let { decoy } = fog
  for (const found of [spot.piece.found, spot.piece.shelfFound]) {
    if (!found || taken.includes(found.id)) continue
    const ddx = found.x - spot.lx
    const ddy = found.y - cy
    if (ddx * ddx + ddy * ddy <= reach2) {
      taken = withId(taken, found.id, spot.piece.index)
      finds += 1
      if (found.kind === 'magnet') magnet = ROLL_MAGNET_STEPS
      else if (found.kind === 'double') double = ROLL_DOUBLE_CHARGES
      else if (found.kind === 'safe') safe = ROLL_SAFE_STEPS
      else decoy = ROLL_DECOY_CHARGES
    }
  }

  // Горки: под горку разгон, в горку потеря (тяжёлая — сильнее); добавка гаснет
  let boost = s.boost
  if (onGround) boost -= slope * (slope < 0 ? ROLL_DOWNHILL[n] : ROLL_UPHILL[n]) * ROLL_DT
  boost -= boost * ROLL_BOOST_DECAY * ROLL_DT
  boost = Math.max(-ROLL_BOOST_MAX, Math.min(ROLL_BOOST_MAX, boost))

  if (s.holding) held += 1
  if (flat > 0) flat -= 1
  const shield = shielded ? s.shield - 1 : 0
  const feather = s.feather > 0 ? s.feather - 1 : 0
  // Мостик держится, пока фишка над провалом, который накрыл щит
  const bridge = bridged && floor !== -1 && tableAt(spot, smashed) === null

  // Поля — поимённо, без «...s»: шаг зовут и бот-тесты, десятки миллионов раз, а так он заметно быстрее
  const next: RollState = {
    seed: s.seed,
    bonuses: s.bonuses,
    steps: s.steps + 1,
    status: s.status,
    cause: s.cause,
    x,
    y,
    vy,
    onGround,
    floor,
    slope,
    boost,
    holding: s.holding,
    held,
    cut,
    flat,
    dive,
    unbanked: fog.unbanked,
    bank: s.bank,
    burned: s.burned,
    coins,
    cashOuts: s.cashOuts,
    taken,
    smashed,
    shield,
    feather,
    magnet,
    double,
    safe,
    decoy,
    bridge,
    finds,
    fogTake: fog.fogTake,
    lost: fog.lost,
    lostNote: fog.lostNote,
    eaten: fog.eaten,
    heavy: s.heavy,
    shovel: s.shovel,
    shovelX: s.shovelX,
    shovelTo: s.shovelTo,
    shovelHit: s.shovelHit,
    hopper: s.hopper,
    hopperPiece: s.hopperPiece,
    wreck: s.wreck && s.wreck.left > 1 ? { ...s.wreck, left: s.wreck.left - 1 } : null,
  }
  if (cause) return ended(next, cause)
  shovelStep(s, next, track)
  hopperStep(s, next, track)
  return next
}

// ─── Запись забега ───────────────────────────────────────────────────────────────────────────────

// Журнал нажатий: [шаг, событие] по порядку шагов
export type RollLog = [number, RollEvent][]

// Запись 'game:roll' (state договора): версия правил, зерно трассы, шагов прошло, журнал нажатий, включены ли
// бонусы (Р-29); daily — забег «Уровня дня»: день начала и в зачёт ли (Р-30; поле необязательное, нет — обычный
// забег). Положение и скорость в запись не идут —
// восстанавливаются переигрыванием step с того же зерна
export type SavedRoll = { rules: number; seed: number; steps: number; events: RollLog; bonuses: boolean; daily?: DailyPlay }

export function toSaved(s: RollState, log: RollLog, daily?: DailyPlay): SavedRoll {
  const saved: SavedRoll = { rules: ROLL_RULES, seed: s.seed, steps: s.steps, events: log.map(([k, e]) => [k, e]), bonuses: s.bonuses }
  return daily ? { ...saved, daily: { day: daily.day, counted: daily.counted } } : saved
}

// Забег дня из записи: день — настоящая дата, в зачёт — да / нет, зерно — зерно этого дня. Иное (испорчено) — null:
// забег обычный
function parseDailyPlay(value: unknown, seed: number): DailyPlay | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { day, counted } = value as Partial<Record<keyof DailyPlay, unknown>>
  if (!isDay(day) || typeof counted !== 'boolean' || seed !== dailySeed(day)) return null
  return { day, counted }
}

// Переигрывание: steps шагов с зерна seed по журналу; bonuses — настройка забега (трасса — с ней же)
export function replay(seed: number, steps: number, log: RollLog, bonuses = false, track: Track = makeTrack(seed, bonuses)): RollState {
  let s = startRun(seed, bonuses)
  let k = 0
  for (let i = 0; i < steps && s.status === 'play'; i++) {
    const events: RollEvent[] = []
    while (k < log.length && log[k][0] === i) events.push(log[k++][1])
    s = step(s, events, track)
  }
  return s
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)

// Запись забега прежних правил: объект без версии или с версией меньше ROLL_RULES — не доигрывается (по новой трассе
// те же нажатия — другой забег, Р-31), экран пишет, что забег сброшен. Версия больше нынешней или испорчена — просто
// забега нет
export function staleRoll(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { rules } = value as { rules?: unknown }
  return rules === undefined || (isInt(rules) && rules < ROLL_RULES)
}

// Разбор записи: версия — нынешняя, зерно — 32 бита, шагов — не больше ROLL_MAX_STEPS, журнал — по порядку шагов
// (каждый меньше steps), события знакомые, bonuses — да / нет, забег по переигрыванию не окончен. Иное — забега нет
// (null). daily — забег дня (parseDailyPlay); испорчено — забег обычный
export function parseRoll(value: unknown, track?: Track): { state: RollState; log: RollLog; daily?: DailyPlay } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Partial<Record<keyof SavedRoll, unknown>>
  if (v.rules !== ROLL_RULES) return null
  const { seed, steps, events, bonuses } = v
  if (typeof bonuses !== 'boolean') return null
  if (!isInt(seed) || seed < 0 || seed > 0xffff_ffff) return null
  if (!isInt(steps) || steps < 0 || steps > ROLL_MAX_STEPS) return null
  if (!Array.isArray(events)) return null
  const log: RollLog = []
  let last = 0
  for (const entry of events) {
    if (!Array.isArray(entry) || entry.length !== 2) return null
    const [k, e] = entry as unknown[]
    if (!isInt(k) || k < last || k >= steps || !ROLL_EVENTS.includes(e as RollEvent)) return null
    log.push([k, e as RollEvent])
    last = k
  }
  const state = replay(seed, steps, log, bonuses, track ?? makeTrack(seed, bonuses))
  if (state.status !== 'play') return null
  const daily = parseDailyPlay(v.daily, seed)
  return daily ? { state, log, daily } : { state, log }
}
