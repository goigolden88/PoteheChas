// Экран «Катись, фишка» (Р-09, Р-28): холст во всю ширину экрана игры, над ним счётчики текстом, под ним —
// «Разменять ×N» и «Пауза». Цикл: requestAnimationFrame копит прошедшее время и зовёт step постоянным шагом
// (ROLL_DT), не больше ROLL_FRAME_STEPS_MAX шагов за кадр — скорость одна на слабом и сильном телефоне, после
// долгого кадра без «телепорта». Нажатия (касание, клавиши, «Разменять») — в следующий шаг и в журнал забега.
// Забег пишется (save — toSaved) на старте, после каждого «Разменять» и на паузе: свернули приложение, «Пауза»,
// «← Игры»; вернулись — «Продолжить» и отсчёт. Незаконченный забег открывается сразу на паузе. Авария или
// «Закончить забег» — finish (rollResult): банк в кошелёк, несданное сгорело; не сохранилось — забег на месте,
// кнопка повтора итога. Рисование — draw.ts, камера — view.ts.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { animTiming, FLASH } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { ANIM_WIN_FLASH } from '../../config'
import { cryptoRandom, randomBelow } from '../../random'
import { store } from '../../store/db'
import { formatChips } from '../../wallet'
import { parseStats, statsKey } from '../stats'
import type { GameScreenProps } from '../types'
import {
  ROLL_CANVAS_ASPECT,
  ROLL_CASH_RATE,
  ROLL_COUNTDOWN,
  ROLL_DPR_MAX,
  ROLL_DT,
  ROLL_FRAME_STEPS_MAX,
  ROLL_SWIPE_MS,
  ROLL_SWIPE_PX,
  ROLL_VARIANT,
  type Nominal,
} from './config'
import { drawScene, readPalette, type Palette } from './draw'
import {
  abandon,
  heightOf,
  nominalOf,
  parseRoll,
  rollResult,
  speedOf,
  staleRoll,
  startRun,
  step,
  toSaved,
  type RollCause,
  type RollEvent,
  type RollLog,
  type RollState,
} from './rules'
import { makeTrack, type Track } from './track'
import { cameraFor, groundAt, heroPose, type Camera } from './view'

// Забег: трасса, состояние правил, журнал нажатий
type Run = { track: Track; state: RollState; log: RollLog }

// До забега — «Начать»; идёт; отсчёт перед продолжением; пауза; окончен
type Phase = 'ready' | 'run' | 'count' | 'pause' | 'over'

// Итог на экране: saved — null, пока пишется; false — не сохранилось
type Over = { bank: number; burned: number; cause: RollCause | null; record: boolean; saved: boolean | null }

const freshRun = (seed: number): Run => ({ track: makeTrack(seed), state: startRun(seed), log: [] })
const newSeed = () => randomBelow(0x1_0000_0000, cryptoRandom)

function restore(saved: unknown): Run | null {
  const r = parseRoll(saved)
  return r && { track: makeTrack(r.state.seed), state: r.state, log: r.log }
}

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

// Клавиши компьютера: пробел и ↑ — прыжок (держать — выше), ↓ — лечь, C — разменять
const JUMP_KEYS = ['Space', 'ArrowUp']
const LIE_KEY = 'ArrowDown'
const CASH_KEY = 'KeyC'

export function RollScreen({ saved, save, finish }: GameScreenProps) {
  const [restored] = useState(() => restore(saved))
  const [stale, setStale] = useState(() => staleRoll(saved))
  const [phase, setPhase] = useState<Phase>(restored ? 'pause' : 'ready')
  const [count, setCount] = useState(ROLL_COUNTDOWN)
  const [hud, setHud] = useState(() => ({ unbanked: restored?.state.unbanked ?? 0, bank: restored?.state.bank ?? 0 }))
  const [flash, setFlash] = useState(0) // сколько раз сменился номинал на глазах (вспышка числа)
  const [over, setOver] = useState<Over | null>(null)

  const shown = useRef(hud) // счётчики на экране сейчас
  const run = useRef<Run>(restored ?? freshRun(newSeed()))
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const props = useRef({ save, finish })
  props.current = { save, finish }
  const best = useRef<number | null>(null) // лучший банк из 'stats:roll' (вариант «без бонусов»)
  const pending = useRef<RollEvent[]>([]) // нажатия до следующего шага
  const held = useRef(false) // прыжок прижат (палец, мышь, клавиша) — «отпустил» только после «прижал»
  const press = useRef<{ id: number; y: number; t: number; lied: boolean } | null>(null)
  const finishing = useRef(false)

  const canvas = useRef<HTMLCanvasElement>(null)
  const size = useRef({ w: 0, h: 0, dpr: 1 })
  const camera = useRef<Camera | null>(null)
  const palette = useRef<Palette | null>(null)

  // Рекорд — из 'stats:roll' при открытии, как «Кладоискатель» читает настройки; не прочиталось — рекорда нет
  useEffect(() => {
    let alive = true
    store()
      .then((db) => db.get(statsKey('roll')))
      .then(
        (v) => {
          if (alive) best.current = parseStats(v).best?.[ROLL_VARIANT] ?? null
        },
        () => undefined,
      )
    return () => {
      alive = false
    }
  }, [])

  // Записать забег, пока идёт: на старте, после «Разменять», на паузе и при уходе с экрана
  function saveRun(): Promise<boolean> {
    const r = run.current
    if (r.state.status !== 'play') return Promise.resolve(false)
    return props.current.save(toSaved(r.state, r.log)).then((ok) => {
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
    const focus = { x: pose.x, y: pose.y, top: pose.y + heightOf(s), ground: groundAt(r.track, s.x) ?? 0, speed: speedOf(s) }
    camera.current = cameraFor(focus, w, h, dt > 0 ? camera.current : null, dt)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawScene(ctx, camera.current, palette.current, r.track, s)
  }

  // Счётчики над холстом — только когда изменились; смена номинала — вспышка числа (анимации включены)
  function syncHud() {
    const { unbanked, bank } = run.current.state
    const prev = shown.current
    if (prev.unbanked === unbanked && prev.bank === bank) return
    if (nominalOf(prev.unbanked) !== nominalOf(unbanked) && motionEnabled()) setFlash((f) => f + 1)
    shown.current = { unbanked, bank }
    setHud(shown.current)
  }

  // Конец забега: итог в кошелёк и статистику (finish); не сохранилось — забег на месте, повтор кнопкой
  async function settle() {
    const s = run.current.state
    if (finishing.current || s.status !== 'over') return
    finishing.current = true
    setOver((o) => ({ bank: s.bank, burned: s.burned, cause: s.cause, record: o?.record ?? false, saved: null }))
    const ok = await props.current.finish(rollResult(s))
    finishing.current = false
    const prev = best.current
    const record = ok && s.bank > 0 && (prev === null || s.bank > prev)
    if (ok) {
      if (record) best.current = s.bank
      setStale(false)
    }
    setOver({ bank: s.bank, burned: s.burned, cause: s.cause, record, saved: ok })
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

  function start(fresh: boolean) {
    if (fresh) run.current = freshRun(newSeed())
    camera.current = null
    held.current = false
    pending.current = []
    setOver(null)
    setFlash(0)
    syncHud()
    setPhase('run')
    void saveRun()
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
  const motion = motionEnabled()

  return (
    <section className="roll-game">
      <div className="roll-bar">
        <span className="roll-count-line">
          Несданное: <b>{formatChips(hud.unbanked)}</b> · номинал{' '}
          <b key={flash} className={flash > 0 && motion ? `roll-nominal ${FLASH}` : 'roll-nominal'} style={flash > 0 && motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}>
            {nominal}
          </b>{' '}
          · {rate}
        </span>
        <span className="roll-bank-line">
          Банк: <b>{formatChips(hud.bank)}</b>
        </span>
      </div>

      <div className="roll-stage">
        <canvas
          ref={canvas}
          className="roll-canvas"
          style={{ aspectRatio: String(1 / ROLL_CANVAS_ASPECT) }}
          aria-label="Трасса: касание — прыжок, держать — выше, свайп вниз — лечь"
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
          <p className="roll-note">Тап — прыжок (держать — выше), свайп вниз — лечь. Собирайте фишки и вовремя жмите «Разменять»: врезались — несданное сгорит.</p>
          <div className="choices">
            <button type="button" className="big primary" onClick={() => start(false)}>
              Начать
            </button>
          </div>
        </div>
      )}

      {(phase === 'run' || phase === 'count') && (
        <>
          <div className="choices roll-actions">
            <button type="button" className="big primary" disabled={phase !== 'run' || hud.unbanked <= 0} onClick={cash}>
              Разменять {rate}
            </button>
            <button type="button" className="big" onClick={pause}>
              Пауза
            </button>
          </div>
          <p className="muted roll-keys">Компьютер: пробел или ↑ — прыжок (держать — выше), ↓ — лечь, C — разменять.</p>
        </>
      )}

      {phase === 'pause' && (
        <div className="card roll-card">
          <p className="lead roll-note">
            Забег на паузе · банк {formatChips(hud.bank)} · несданное {formatChips(hud.unbanked)}
          </p>
          <div className="choices">
            <button type="button" className="big primary" onClick={resume}>
              Продолжить
            </button>
            <button type="button" className="big" onClick={quit}>
              Закончить забег
            </button>
          </div>
          <p className="muted roll-note">«Закончить забег» — банк в кошелёк, несданное сгорит.</p>
        </div>
      )}

      {phase === 'over' && over && (
        <div className="card roll-card" role="status">
          <p className="lead loss roll-note">Забег окончен</p>
          {over.cause && <p className="muted roll-note">{CAUSE_TEXT[over.cause]}</p>}
          <p className="roll-note">
            Банк: <b>{formatChips(over.bank)}</b> → в кошелёк
          </p>
          <p className="roll-note">Сгорело несданного: {formatChips(over.burned)}</p>
          {over.record && (
            <p className={motion ? `lead win roll-note ${FLASH}` : 'lead win roll-note'} style={motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}>
              Рекорд!
            </p>
          )}
          <div className="choices">
            {over.saved === false ? (
              <button type="button" className="big primary" onClick={() => void settle()}>
                Записать итог ещё раз
              </button>
            ) : (
              <button type="button" className="big primary" disabled={over.saved === null} onClick={() => start(true)}>
                Ещё забег
              </button>
            )}
          </div>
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
