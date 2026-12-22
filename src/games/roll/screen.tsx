// Экран «Катись, фишка» (Р-09, Р-28): холст во всю ширину экрана игры, над ним счётчики текстом, под ним —
// «Разменять ×N» и «Пауза». Цикл: requestAnimationFrame копит прошедшее время и зовёт step постоянным шагом
// (ROLL_DT), не больше ROLL_FRAME_STEPS_MAX шагов за кадр — скорость одна на слабом и сильном телефоне, после
// долгого кадра без «телепорта». Нажатия (касание, клавиши, «Разменять») — в следующий шаг и в журнал забега.
// Забег пишется (save — toSaved) на старте, после каждого «Разменять» и на паузе: свернули приложение, «Пауза»,
// «← Игры»; вернулись — «Продолжить» и отсчёт. Незаконченный забег открывается сразу на паузе. Авария или
// «Закончить забег» — finish (rollResult): банк в кошелёк один к трём (Р-31), несданное сгорело; не сохранилось — забег на месте,
// кнопка повтора итога. Рисование — draw.ts, камера — view.ts.
// Бонусы (Р-29): до забега — галочка «Бонусы» (часть 'roll' записи 'settings', пишется по «Начать»); в забеге с
// бонусами — «Щит · 20» и «Перо · 10» рядом с «Разменять» и строка значков над холстом (действующий бонус с
// остатком секунд, заряд двойного прыжка); рекорд — по варианту забега. «Сейф» и «Фальшивка» с полки (Р-36) — такими же
// значками, срабатывают сами; действует «Сейф» — вокруг числа несданного рамка.
// «Уровень дня» (Р-30): до забега кнопка над «Начать» — трасса дня (зерно дня, бонусы — по галочке), над холстом
// «Уровень дня · ДД.ММ»; первый законченный забег дня — в зачёт (итог с daily, после него «Поделиться» рядом с «Ещё
// забег»), повтор — без фишек и рекорда. Сегодня сыгран — «Уровень дня ✓» и «Поделиться» строкой зачёта.
// Туман «Инфляция» (Р-32): съеденное — числом «−12» у «Несданного» (место под него занято заранее), в итоге — строка
// «Забрали монстры: N» — вместе с лопаткой и костью (Р-35): они рисуются на холсте, нажатия те же. Холст высокий: в забеге, на отсчёте и паузе экран сам прокручивается к счётчикам, если они,
// холст и кнопки не видны целиком (showField).
// «Полка» (Р-33): нажатия те же; камера за «стол» считает стол под полкой (floorAt) — на полке не прыгает.
// «Подвал» (Р-34): нажатия те же — над трещиной свайп вниз у тяжёлой проламывает пол; внизу камера считает «столом» его пол.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { animTiming, FLASH } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { ANIM_WIN_FLASH } from '../../config'
import { cryptoRandom, randomBelow } from '../../random'
import { ShareButton } from '../../screens/ShareButton'
import { dayLabel } from '../../screens/statsLines'
import { store } from '../../store/db'
import { formatChips } from '../../wallet'
import { loadDaily, type Daily } from '../daily'
import { rateWords, ROLL_BANK_RATE, rollReward } from '../rewards'
import { localDay, parseStats, statsKey } from '../stats'
import type { GameScreenProps } from '../types'
import {
  ROLL_CANVAS_ASPECT,
  ROLL_CANVAS_ASPECT_MIN,
  ROLL_CASH_RATE,
  ROLL_COUNTDOWN,
  ROLL_DPR_MAX,
  ROLL_DT,
  ROLL_FRAME_STEPS_MAX,
  ROLL_PRICE,
  ROLL_STEPS_PER_SECOND,
  ROLL_SWIPE_MS,
  ROLL_SWIPE_PX,
  type BuyKind,
  type Nominal,
} from './config'
import { drawScene, readPalette, type Palette } from './draw'
import { rollVariant } from './records'
import {
  abandon,
  canBuy,
  dailySeed,
  heightOf,
  nominalOf,
  parseRoll,
  rollResult,
  speedOf,
  staleRoll,
  startRun,
  step,
  toSaved,
  type DailyPlay,
  type RollCause,
  type RollEvent,
  type RollLog,
  type RollState,
} from './rules'
import { loadRollSettings, ROLL_DEFAULTS, saveRollSettings } from './settings'
import { makeTrack, type Track } from './track'
import { cameraFor, floorAt, heroPose, type Camera } from './view'

// Забег: трасса, состояние правил, журнал нажатий; daily — забег «Уровня дня» (нет — обычный)
type Run = { track: Track; state: RollState; log: RollLog; daily?: DailyPlay }

// До забега — «Начать»; идёт; отсчёт перед продолжением; пауза; окончен
type Phase = 'ready' | 'run' | 'count' | 'pause' | 'over'

// Итог на экране: saved — null, пока пишется; false — не сохранилось; bonuses — вариант забега; replay — повтор
// уровня дня (без фишек и рекорда); line — строка «Поделиться» забега дня в зачёт после записи итога
type Over = {
  bank: number
  burned: number
  eaten: number
  cause: RollCause | null
  record: boolean
  saved: boolean | null
  bonuses: boolean
  replay: boolean
  line: string | null
}

// Сегодня (местная дата) и его зачёт; null — ещё читается
type Today = { day: string; done: Daily | null }

// Счётчики и значки на экране: lost — забрал нынешний монстр (0 — числа нет); бонусы — секунд осталось (вверх до
// целого), заряды двойного прыжка и «Фальшивки»
type Hud = {
  unbanked: number
  lost: number
  bank: number
  bonuses: boolean
  shield: number
  feather: number
  magnet: number
  double: number
  safe: number
  decoy: number
}

const freshRun = (seed: number, bonuses: boolean, daily?: DailyPlay): Run => ({
  track: makeTrack(seed, bonuses),
  state: startRun(seed, bonuses),
  log: [],
  ...(daily ? { daily } : {}),
})
const newSeed = () => randomBelow(0x1_0000_0000, cryptoRandom)

function restore(saved: unknown): Run | null {
  const r = parseRoll(saved)
  return r && { track: makeTrack(r.state.seed, r.state.bonuses), state: r.state, log: r.log, ...(r.daily ? { daily: r.daily } : {}) }
}

const seconds = (steps: number) => Math.ceil(steps / ROLL_STEPS_PER_SECOND)

function hudOf(s: RollState): Hud {
  return {
    unbanked: s.unbanked,
    lost: s.lost,
    bank: s.bank,
    bonuses: s.bonuses,
    shield: seconds(s.shield),
    feather: seconds(s.feather),
    magnet: seconds(s.magnet),
    double: s.double,
    safe: seconds(s.safe),
    decoy: s.decoy,
  }
}

// Значки над холстом: действующий бонус с остатком секунд, заряды двойного прыжка и «Фальшивки» (Р-29, Р-36). Двойной прыжок —
// коротко: с полным именем три значка на 360 px не встают в строку; полное — в подписи full
type Badge = { text: string; full?: string }
function badgesOf(hud: Hud): Badge[] {
  const out: Badge[] = []
  if (hud.shield > 0) out.push({ text: `Щит ${hud.shield} с` })
  if (hud.feather > 0) out.push({ text: `Перо ${hud.feather} с` })
  if (hud.magnet > 0) out.push({ text: `Магнит ${hud.magnet} с` })
  if (hud.safe > 0) out.push({ text: `Сейф ${hud.safe} с` })
  if (hud.double > 0) out.push({ text: 'Прыжок ×2', full: 'Двойной прыжок' })
  if (hud.decoy > 0) out.push({ text: 'Фальшивка' })
  return out
}
// Столько значков помещается в одну строку и на 360 px; больше — на телефоне бывает вторая (.roll-stage-more)
const BADGES_ROW = 3

const sameHud = (a: Hud, b: Hud) => (Object.keys(a) as (keyof Hud)[]).every((k) => a[k] === b[k])

// Покупные бонусы на кнопках
const BUY_TEXT: Record<BuyKind, string> = { shield: 'Щит', feather: 'Перо' }
const BUY_KINDS: readonly BuyKind[] = ['shield', 'feather']

// Множитель размена словами: ×1, ×1,5, ×2, ×3
export function rateText(n: Nominal): string {
  const [num, den] = ROLL_CASH_RATE[n]
  return '×' + String(num / den).replace('.', ',')
}

const CAUSE_TEXT: Record<RollCause, string> = {
  crash: 'Врезались в преграду',
  fall: 'Упали в провал',
  quit: 'Забег закончен с паузы',
}

// Клавиши компьютера: пробел и ↑ — прыжок (держать — выше), ↓ — лечь (на полке — спрыгнуть), C — разменять
const JUMP_KEYS = ['Space', 'ArrowUp']

// Высота холста (.roll-stage): доля ширины; не влезает со счётчиками и кнопками — уступает, до наименьшей доли
const CANVAS_SIZE = { '--roll-aspect': 1 / ROLL_CANVAS_ASPECT, '--roll-height-min': `${ROLL_CANVAS_ASPECT_MIN * 100}cqw` } as CSSProperties

const LIE_KEY = 'ArrowDown'
const CASH_KEY = 'KeyC'

export function RollScreen({ saved, save, finish }: GameScreenProps) {
  const [restored] = useState(() => restore(saved))
  const [stale, setStale] = useState(() => staleRoll(saved))
  const [phase, setPhase] = useState<Phase>(restored ? 'pause' : 'ready')
  const [count, setCount] = useState(ROLL_COUNTDOWN)
  const [bonuses, setBonuses] = useState(ROLL_DEFAULTS.bonuses) // галочка «Бонусы» для следующего забега
  const run = useRef<Run>(restored ?? freshRun(newSeed(), ROLL_DEFAULTS.bonuses))
  const [hud, setHud] = useState<Hud>(() => hudOf(run.current.state))
  const [flash, setFlash] = useState(0) // сколько раз сменился номинал на глазах (вспышка числа)
  const [over, setOver] = useState<Over | null>(null)
  // Забег дня на экране (подпись над холстом) — тот же, что run.current.daily; сегодня и его зачёт — читаются, пока
  // виден выбор перед забегом
  const [daily, setDaily] = useState<DailyPlay | null>(restored?.daily ?? null)
  const [today, setToday] = useState<Today | null>(null)

  const shown = useRef(hud) // счётчики на экране сейчас
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const props = useRef({ save, finish })
  props.current = { save, finish }
  const best = useRef<Record<string, number>>({}) // лучший банк по варианту из 'stats:roll' (нынешние правила — rollVariant)
  const pending = useRef<RollEvent[]>([]) // нажатия до следующего шага
  const held = useRef(false) // прыжок прижат (палец, мышь, клавиша) — «отпустил» только после «прижал»
  const press = useRef<{ id: number; y: number; t: number; lied: boolean } | null>(null)
  const finishing = useRef(false)

  const field = useRef<HTMLElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const motion = motionEnabled()
  const motionRef = useRef(motion) // для кадров холста: спрашивать систему каждый кадр — дорого
  motionRef.current = motion

  const canvas = useRef<HTMLCanvasElement>(null)
  const size = useRef({ w: 0, h: 0, dpr: 1 })
  const camera = useRef<Camera | null>(null)
  const palette = useRef<Palette | null>(null)

  // Рекорды — из 'stats:roll' при открытии, как «Кладоискатель» читает настройки; не прочиталось — рекорда нет.
  // Галочка «Бонусы» — из 'settings'; не прочиталась — включена
  useEffect(() => {
    let alive = true
    store()
      .then((db) => db.get(statsKey('roll')))
      .then(
        (v) => {
          if (alive) best.current = { ...(parseStats(v).best ?? {}) }
        },
        () => undefined,
      )
    loadRollSettings().then(
      (s) => {
        if (alive) setBonuses(s.bonuses)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  // Зачёт уровня дня — при каждом показе выбора перед забегом (до первого и после записанного итога — уже с ✓);
  // не прочиталось — как нет
  const choosing = phase === 'ready' || (phase === 'over' && over?.saved === true)
  useEffect(() => {
    if (!choosing) return
    let alive = true
    const day = localDay(new Date())
    setToday(null)
    loadDaily('roll', day).then(
      (done) => alive && setToday({ day, done }),
      () => alive && setToday({ day, done: null }),
    )
    return () => {
      alive = false
    }
  }, [choosing])

  // Записать забег, пока идёт: на старте, после «Разменять», на паузе и при уходе с экрана
  function saveRun(): Promise<boolean> {
    const r = run.current
    if (r.state.status !== 'play') return Promise.resolve(false)
    return props.current.save(toSaved(r.state, r.log, r.daily)).then((ok) => {
      if (ok) setStale(false) // запись прежних правил перезаписана
      return ok
    })
  }

  // Кадр на холсте: камера идёт за фишкой (dt — секунд с прошлого кадра; 0 — сразу на месте)
  function paint(dt: number) {
    const cv = canvas.current
    const ctx = cv?.getContext('2d')
    const { w, h, dpr } = size.current
    if (!cv || !ctx || !w || !h) return
    if (!palette.current) palette.current = readPalette()
    const r = run.current
    const s = r.state
    const pose = heroPose(r.track, s)
    const focus = { x: pose.x, y: pose.y, top: pose.y + heightOf(s), ground: floorAt(r.track, s), speed: speedOf(s) }
    camera.current = cameraFor(focus, w, h, dt > 0 ? camera.current : null, dt)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawScene(ctx, camera.current, palette.current, r.track, s, motionRef.current)
  }

  // Счётчики и значки над холстом — только когда изменились (бонусы — по целым секундам); смена номинала — вспышка
  // числа (анимации включены)
  function syncHud() {
    const next = hudOf(run.current.state)
    const prev = shown.current
    if (sameHud(prev, next)) return
    if (nominalOf(prev.unbanked) !== nominalOf(next.unbanked) && motionEnabled()) setFlash((f) => f + 1)
    shown.current = next
    setHud(next)
  }

  // Конец забега: итог в кошелёк и статистику (finish); не сохранилось — забег на месте, повтор кнопкой
  // Забег дня в зачёт — итог с daily (главная пишет 'daily:roll:<день>'), строка «Поделиться» — после записи;
  // повтор — без фишек и рекорда
  async function settle() {
    const { state: s, daily: d } = run.current
    if (finishing.current || s.status !== 'over') return
    finishing.current = true
    const replay = !!d && !d.counted
    const base = { bank: s.bank, burned: s.burned, eaten: s.eaten, cause: s.cause, bonuses: s.bonuses, replay }
    setOver((o) => ({ ...base, record: o?.record ?? false, saved: null, line: null }))
    const result = rollResult(s, d)
    const ok = await props.current.finish(result)
    finishing.current = false
    const variant = rollVariant(s.bonuses)
    const prev = best.current[variant]
    const record = ok && !replay && s.bank > 0 && (prev === undefined || s.bank > prev)
    if (ok) {
      if (record) best.current = { ...best.current, [variant]: s.bank }
      setStale(false)
    }
    setOver({ ...base, record, saved: ok, line: ok && result.daily ? result.daily.line : null })
  }

  // Пауза: шаги стоят, палец отпущен, забег пишется
  function pause() {
    if (phaseRef.current !== 'run' && phaseRef.current !== 'count') return
    held.current = false
    press.current = null
    pending.current = []
    setPhase('pause')
    void saveRun()
  }

  // Счётчики, холст и кнопки — в окне без прокрутки: не видны целиком — экран встаёт счётчиками к верху (шапка игры
  // уходит за край, Р-32). Видны — не двигаемся
  function showField() {
    const top = bar.current
    const buttons = field.current?.querySelectorAll('button')
    if (!top || !buttons?.length) return
    const bottom = Math.max(...[...buttons].map((b) => b.getBoundingClientRect().bottom))
    if (top.getBoundingClientRect().top < 0 || bottom > window.innerHeight) top.scrollIntoView({ block: 'start', behavior: 'instant' })
  }

  const badges = badgesOf(hud)
  const manyBadges = badges.length > BADGES_ROW

  // На старте, отсчёте и паузе; появилась вторая строка значков; повернули телефон или сменилось окно — пока забег идёт (на
  // паузе экран листает человек)
  useLayoutEffect(() => {
    if (phase !== 'run' && phase !== 'count' && phase !== 'pause') return
    showField()
    if (phase === 'pause') return
    window.addEventListener('resize', showField)
    return () => window.removeEventListener('resize', showField)
  }, [phase, manyBadges])

  // ─── Цикл шагов ───────────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (phase !== 'run') return
    let raf = 0
    let last = performance.now()
    let acc = 0
    const frame = (now: number) => {
      const r = run.current
      acc += Math.max(0, now - last) / 1000
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000)
      last = now
      let n = 0
      let cashed = false
      while (acc >= ROLL_DT && n < ROLL_FRAME_STEPS_MAX && r.state.status === 'play') {
        const events = pending.current
        pending.current = []
        for (const e of events) r.log.push([r.state.steps, e])
        const before = r.state.cashOuts
        r.state = step(r.state, events, r.track)
        if (r.state.cashOuts !== before) cashed = true
        acc -= ROLL_DT
        n++
      }
      // Долгий кадр — остаток не догоняем: фишка не «телепортируется»
      if (n === ROLL_FRAME_STEPS_MAX) acc = Math.min(acc, ROLL_DT)
      paint(dt)
      syncHud()
      if (r.state.status !== 'play') {
        setPhase('over')
        void settle()
        return
      }
      if (cashed) void saveRun()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // Цикл живёт, пока забег идёт; остальное — через ссылки
  }, [phase])

  // Отсчёт перед «Продолжить»: 3, 2, 1 — и забег идёт
  useEffect(() => {
    if (phase !== 'count') return
    const id = setTimeout(() => {
      if (count > 1) setCount(count - 1)
      else setPhase('run')
    }, 1000)
    return () => clearTimeout(id)
  }, [phase, count])

  // Холст: размер по месту на экране, чёткость по плотности экрана; перерисовать при смене размера
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const fit = () => {
      const w = cv.clientWidth
      const h = cv.clientHeight
      const dpr = Math.min(ROLL_DPR_MAX, Math.max(1, window.devicePixelRatio || 1))
      size.current = { w, h, dpr }
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      paint(0)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(cv)
    return () => ro.disconnect()
  }, [])

  // Пока забег стоит — кадр рисуется один раз на смену шага экрана
  useEffect(() => {
    if (phase !== 'run') paint(0)
  }, [phase])

  // Свернули приложение — пауза; ушли с экрана («← Игры») — забег пишется. Свайп вниз не тянет и не
  // перезагружает страницу (Android «потянуть, чтобы обновить»)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', onVisibility)
    const root = document.documentElement
    const before = root.style.overscrollBehavior
    root.style.overscrollBehavior = 'none'
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      root.style.overscrollBehavior = before
      const p = phaseRef.current
      if (p === 'run' || p === 'count' || p === 'pause') void saveRun()
    }
  }, [])

  // ─── Ввод ─────────────────────────────────────────────────────────────────────────────────────

  const playing = () => phaseRef.current === 'run' && run.current.state.status === 'play'
  const push = (e: RollEvent) => {
    if (playing()) pending.current.push(e)
  }
  const jumpDown = () => {
    if (!playing()) return
    held.current = true
    push('down')
  }
  const jumpUp = () => {
    if (!held.current) return
    held.current = false
    push('up')
  }
  const cash = () => {
    if (playing() && run.current.state.unbanked > 0) push('cash')
  }
  // Купить бонус: нехватка несданного или такой уже действует — события нет
  const buyBonus = (kind: BuyKind) => {
    if (playing() && canBuy(run.current.state, kind)) push(kind)
  }

  // Клавиши компьютера — только пока забег идёт; пробел не нажимает кнопку в фокусе и не листает страницу
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (!playing()) return
      if (JUMP_KEYS.includes(e.code)) {
        e.preventDefault()
        if (!e.repeat && !held.current) jumpDown()
      } else if (e.code === LIE_KEY) {
        e.preventDefault()
        if (!e.repeat) push('lie')
      } else if (e.code === CASH_KEY) {
        e.preventDefault()
        if (!e.repeat) cash()
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (JUMP_KEYS.includes(e.code)) {
        if (playing()) e.preventDefault()
        jumpUp()
      }
    }
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    return () => {
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
    }
  }, [])

  // Касание холста (и мышь): прижал — прыжок, отпустил — «отпустил»; свайп вниз — «лечь»
  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !playing()) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    press.current = { id: e.pointerId, y: e.clientY, t: e.timeStamp, lied: false }
    held.current = false // новое касание — новый прыжок
    jumpDown()
  }
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = press.current
    if (!p || p.lied || p.id !== e.pointerId) return
    if (e.clientY - p.y >= ROLL_SWIPE_PX && e.timeStamp - p.t <= ROLL_SWIPE_MS) {
      p.lied = true
      push('lie')
    }
  }
  const onPointerEnd = (e: PointerEvent<HTMLCanvasElement>) => {
    if (press.current?.id !== e.pointerId) return
    press.current = null
    jumpUp()
  }

  // ─── Кнопки ───────────────────────────────────────────────────────────────────────────────────

  // Новый забег с выбранной галочкой «Бонусы»; выбор пишется в 'settings' (не записался — забег всё равно идёт).
  // Забег дня — трасса от зерна дня, бонусы — по той же галочке
  function start(day?: DailyPlay) {
    run.current = day ? freshRun(dailySeed(day.day), bonuses, day) : freshRun(newSeed(), bonuses)
    setDaily(day ?? null)
    void saveRollSettings({ bonuses }).catch(() => undefined)
    camera.current = null
    held.current = false
    pending.current = []
    setOver(null)
    setFlash(0)
    syncHud()
    setPhase('run')
    void saveRun()
  }

  // «Уровень дня»: день — местная дата старта; зачёт этого дня уже есть — повтор без зачёта
  function startDaily() {
    if (!today) return
    const day = localDay(new Date())
    start({ day, counted: !(today.day === day && today.done) })
  }

  function resume() {
    setCount(ROLL_COUNTDOWN)
    setPhase('count')
  }

  function quit() {
    const r = run.current
    r.state = abandon(r.state)
    syncHud()
    setPhase('over')
    void settle()
  }

  const nominal = nominalOf(hud.unbanked)
  const rate = rateText(nominal)
  const going = phase === 'run' || phase === 'count' || phase === 'pause'
  const safe = going && hud.safe > 0 // рамка вокруг числа несданного (Р-36)

  // Галочка «Бонусы» до забега (и перед «Ещё забег»): посреди забега не меняется
  const bonusesChoice = (
    <>
      <label className="check-line roll-check">
        <input type="checkbox" checked={bonuses} onChange={(e) => setBonuses(e.target.checked)} />
        Бонусы
      </label>
      <p className="muted roll-note">Рекорды с бонусами и без — отдельно</p>
    </>
  )

  // «Уровень дня» над «Начать» и «Ещё забег»: сегодня сыгран — «Уровень дня ✓» (повтор) и, если share, «Поделиться»
  // строкой зачёта; пока зачёт читается — кнопка выключена
  const dailyChoice = (share: boolean) => {
    const button = (
      <button type="button" className="big" disabled={!today} onClick={startDaily}>
        {today?.done ? 'Уровень дня ✓' : 'Уровень дня'}
      </button>
    )
    return today?.done && share ? <ShareButton line={today.done.line}>{button}</ShareButton> : <div className="choices">{button}</div>
  }
  const replayNote = <p className="muted roll-note">Повтор — без фишек и рекорда</p>

  return (
    <section className="roll-game" ref={field}>
      {daily && phase !== 'ready' && (
        <>
          <p className="lead roll-note">Уровень дня · {dayLabel(daily.day)}</p>
          {!daily.counted && replayNote}
        </>
      )}
      <div className="roll-bar" ref={bar}>
        <span className="roll-unbanked-line">
          Несданное:{' '}
          <b
            className={safe ? `roll-unbanked roll-unbanked-safe${motion ? ` ${FLASH}` : ''}` : 'roll-unbanked'}
            style={safe && motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}
            title={safe ? 'Под сейфом' : undefined}
          >
            {formatChips(hud.unbanked)}
          </b>{' '}
          <span className="roll-loss">
            {hud.lost > 0 && phase !== 'over' && (
              <b className={motion ? FLASH : undefined} style={motion ? animTiming(0, ANIM_WIN_FLASH) : undefined} title="Забрали монстры">
                −{formatChips(hud.lost)}
              </b>
            )}
          </span>
        </span>
        <span className="roll-nominal-line">
          номинал{' '}
          <b key={flash} className={flash > 0 && motion ? `roll-nominal ${FLASH}` : 'roll-nominal'} style={flash > 0 && motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}>
            {nominal}
          </b>{' '}
          · {rate}
        </span>
        <span className="roll-bank-line">
          Банк: <b>{formatChips(hud.bank)}</b>
        </span>
      </div>
      {going && hud.bonuses && (
        <div className="roll-badges" aria-live="polite">
          {badges.map(({ text, full }) => (
            <span key={text} className="roll-badge" title={full} aria-label={full}>
              {text}
            </span>
          ))}
        </div>
      )}

      <div className={going && manyBadges ? 'roll-stage roll-stage-more' : 'roll-stage'} style={CANVAS_SIZE}>
        <canvas
          ref={canvas}
          className="roll-canvas"
          aria-label="Трасса: касание — прыжок, держать — выше, свайп вниз — лечь, на полке — спрыгнуть"
          role="img"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onContextMenu={(e) => e.preventDefault()}
        />
        {phase === 'count' && (
          <div className="roll-veil" aria-live="assertive">
            <span key={count} className={motion ? 'roll-countdown anim-roll-count' : 'roll-countdown'}>
              {count}
            </span>
          </div>
        )}
      </div>

      {phase === 'ready' && (
        <div className="card roll-card">
          {stale && <p className="lead tr-note">Незаконченный забег был по прежним правилам — начните новый</p>}
          <p className="roll-note">Тап — прыжок (держать — выше), свайп вниз — лечь, на полке — спрыгнуть, на треснувшем полу тяжёлой фишкой — проломить. Собирайте фишки и вовремя жмите «Разменять»: врезались — несданное сгорит.</p>
          {bonusesChoice}
          <p className="muted roll-note">
            Уровень дня — одна трасса на всех в этот день, бонусы — по галочке. В зачёт — первый законченный забег, повтор — без
            фишек и рекорда.
          </p>
          {dailyChoice(true)}
          <div className="choices">
            <button type="button" className="big primary" onClick={() => start()}>
              Начать
            </button>
          </div>
        </div>
      )}

      {(phase === 'run' || phase === 'count') && (
        <>
          <div className={hud.bonuses ? 'choices roll-actions roll-actions-bonus' : 'choices roll-actions'}>
            <button type="button" className="big primary roll-cash" disabled={phase !== 'run' || hud.unbanked <= 0} onClick={cash}>
              Разменять {rate}
            </button>
            {hud.bonuses &&
              BUY_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`big roll-buy roll-buy-${kind}`}
                  disabled={phase !== 'run' || hud.unbanked < ROLL_PRICE[kind] || hud[kind] > 0}
                  onClick={() => buyBonus(kind)}
                >
                  {BUY_TEXT[kind]} · {ROLL_PRICE[kind]}
                </button>
              ))}
            <button type="button" className="big roll-pause" onClick={pause}>
              Пауза
            </button>
          </div>
          <p className="muted roll-keys">Компьютер: пробел или ↑ — прыжок (держать — выше), ↓ — лечь (на полке — спрыгнуть; в прыжке над трещиной тяжёлой — проломить пол), C — разменять.</p>
        </>
      )}

      {phase === 'pause' && (
        <div className="card roll-card">
          <p className="lead roll-note">
            Забег на паузе · банк {formatChips(hud.bank)} · несданное {formatChips(hud.unbanked)}
          </p>
          <div className="choices roll-pause-choices">
            <button type="button" className="big primary" onClick={resume}>
              Продолжить
            </button>
            <button type="button" className="big" onClick={quit}>
              Закончить забег
            </button>
          </div>
          <p className="muted roll-note">
            {daily && !daily.counted ? '«Закончить забег» — повтор без фишек, несданное сгорит.' : `«Закончить забег»: банк в кошелёк — ${rateWords(ROLL_BANK_RATE)}, несданное сгорит.`}
          </p>
        </div>
      )}

      {phase === 'over' && over && (
        <div className="card roll-card" role="status">
          <p className="lead loss roll-note">Забег окончен</p>
          {over.cause && <p className="muted roll-note">{CAUSE_TEXT[over.cause]}</p>}
          <p className="roll-note">
            Банк: <b>{formatChips(over.bank)}</b>
            {!over.replay && (
              <>
                {' '}
                → в кошелёк <b>{formatChips(rollReward(over.bank))}</b>
              </>
            )}
          </p>
          {over.replay && replayNote}
          <p className="roll-note">Сгорело несданного: {formatChips(over.burned)}</p>
          {over.eaten > 0 && <p className="roll-note">Забрали монстры: {formatChips(over.eaten)}</p>}
          {over.record && (
            <p className={motion ? `lead win roll-note ${FLASH}` : 'lead win roll-note'} style={motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}>
              Рекорд {over.bonuses ? 'с бонусами' : 'без бонусов'}!
            </p>
          )}
          {over.saved !== false && bonusesChoice}
          {over.saved === true && dailyChoice(!over.line)}
          {over.saved === false ? (
            <div className="choices">
              <button type="button" className="big primary" onClick={() => void settle()}>
                Записать итог ещё раз
              </button>
            </div>
          ) : over.line ? (
            <ShareButton line={over.line}>
              <button type="button" className="big primary" onClick={() => start()}>
                Ещё забег
              </button>
            </ShareButton>
          ) : (
            <div className="choices">
              <button type="button" className="big primary" disabled={over.saved === null} onClick={() => start()}>
                Ещё забег
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

// Значок плитки — фишка «5» на ребре с чертами движения (кодом, цвета номинала — те же, что на холсте)
export function RollIcon() {
  return (
    <svg className="roll-icon" viewBox="0 0 32 32" aria-hidden="true">
      <path className="roll-icon-trail" d="M2 12h7M1 17h6M3 22h6" />
      <circle className="roll-icon-chip" cx="20" cy="17" r="10" />
      <circle className="roll-icon-ring" cx="20" cy="17" r="6.2" />
      <path className="roll-icon-stripe" d="M20 7v3M20 24v3M10 17h3M27 17h3M13 10l2 2M25 22l2 2M27 10l-2 2M13 24l2-2" />
    </svg>
  )
}
