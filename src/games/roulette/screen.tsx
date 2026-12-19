// Экран рулетки (Р-07, Р-16, Р-19): номинал фишки → вид ставки «1 · 2 · 3 · 4 · 6» → тапы по полю (фишка
// летит из ряда фишек на место ставки) → «Крутить» → окно «Ваши ставки» (выключается в «Настройках стола») →
// крупный план колеса 4 с («Долгое вращение» в «Настройках стола» — ≈ 30 с): шарик бежит по ободу, падает в
// лунку с отскоками, число видно ≈ 0,8 с, крупный план уходит; тап или «Назад» телефона — сразу итог →
// выплата в кошелёк, итог под полем, выигравшие ставки вспыхивают. Анимации выключены — сразу итог.
// Ставки и выпавшее число — одной записью до вращения (bet договора), итог — finish. Закрыли во время
// вращения — при открытии сразу итог того же числа. Последние 20 чисел — пока открыт экран, не хранятся.
// Выпало зеро (Р-24 п. 1) — после итога фейерверк с зелёной вспышкой ≈ 2,5 с поверх экрана (только у вращения
// на глазах и при включённых анимациях; касание — сразу конец), надпись — и в карточке итога. Итог шлёт
// общий счёт для «Статистики» (Р-25 п. 2, spinCounts)
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { planFireworks } from '../../anim/fireworks'
import { animTiming, flyFrom, GLOW, SPARK, ZERO_FLASH, ZERO_TEXT } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import {
  ANIM_CHIP_FLY,
  ANIM_WIN_FLASH,
  ANIM_ZERO_FADE,
  ANIM_ZERO_MS,
  ROULETTE_CHIPS,
  ROULETTE_CLOSE_FADE,
  ROULETTE_HISTORY,
  ROULETTE_SHOW_MS,
} from '../../config'
import { cryptoRandom } from '../../random'
import { ChipSelect } from '../../screens/Chips'
import { loadRouletteSettings, ROULETTE_DEFAULTS, saveRouletteSettings, type RouletteSettings } from '../../settings'
import { formatChips, shortChips } from '../../wallet'
import type { GameScreenProps } from '../types'
import {
  addChip,
  betsTotal,
  colOf,
  COLOR_LABELS,
  colorOf,
  doubleBets,
  MODES,
  needsSecond,
  parseSpin,
  partners,
  pickSpot,
  rowOf,
  spin,
  spinCounts,
  spinPayout,
  spotKind,
  spotLabel,
  spotNumbers,
  spotPayout,
  zeroText,
  type Bets,
  type Mode,
  type Spin,
  type Spot,
} from './rules'
import { LONG_SPIN, NORMAL_SPIN, type SpinSpeed } from './spinPlan'
import { Wheel } from './Wheel'

// Окно «Ваши ставки» и крупный план колеса — шаг в истории браузера (поле rouletteLayer)
type Layer = 'ask' | 'spin'
const layerNow = (): Layer | undefined => (history.state as { rouletteLayer?: Layer } | null)?.rouletteLayer
const withLayer = (layer: Layer) => ({ ...(history.state as object | null), rouletteLayer: layer })

type Phase =
  | { at: 'bet' } // ставки на поле
  // колесо крутится; ставка снята, число известно; live — вращение на глазах (не восстановлено после закрытия)
  | { at: 'spin'; spin: Spin; speed: SpinSpeed; live: boolean }
  | { at: 'done'; spin: Spin; payout: number; flash: boolean } // итог в кошельке; flash — выигрыш вспыхивает

const NUMBERS = Array.from({ length: 37 }, (_, n) => n)

// Фейерверк зеро — один план на все вращения (без случайности)
const SPARKS = planFireworks()

const MODE_HINTS: Record<Mode, string> = {
  1: 'Тап по числу — ставка на него.',
  2: 'Тап по числу, затем по соседнему — ставка на два.',
  3: 'Тап по числу — ставка на его ряд из трёх.',
  4: 'Тап по числу, затем по числу наискосок — ставка на квадрат.',
  6: 'Тап по числу, затем по числу соседнего ряда — ставка на шесть.',
}

const SECOND_HINTS: Record<Mode, string> = {
  1: '',
  2: 'Выберите соседнее число — оно подсвечено.',
  3: 'Выберите 1 или 3 — ставка «0, 1, 2» или «0, 2, 3».',
  4: 'Выберите число наискосок — оно подсвечено.',
  6: 'Выберите число соседнего ряда — ряд подсвечен.',
}

const OUTSIDE_ROWS: [Spot, string][][] = [
  [
    ['column1', '2:1'],
    ['column2', '2:1'],
    ['column3', '2:1'],
  ],
  [
    ['dozen1', '1–12'],
    ['dozen2', '13–24'],
    ['dozen3', '25–36'],
  ],
  [
    ['low', '1–18'],
    ['even', 'Чёт'],
    ['red', 'Красное'],
  ],
  [
    ['black', 'Чёрное'],
    ['odd', 'Нечет'],
    ['high', '19–36'],
  ],
]

// Где на поле фишка внутренней ставки — в той же сетке, что и числа (styles.css, .rl-numbers): колонка 1 —
// полоса слева, 2–4 — числа; ряд 1 — зеро, 2–13 — ряды чисел. Фишка встаёт посередине своей области
// (col, row и сколько колонок и рядов она занимает): на границе двух клеток — пара, на углу четырёх — квадрат.
// Как встаёт внутри области (how): num — число, внизу справа в клетке (число — вверху слева); zero — справа
// в клетке зеро; edge — в полосе слева, на внешней линии ряда: три, шесть и «0, 1, 2, 3», как на настоящем столе;
// mid — посередине. Число в клетке ни одна фишка не закрывает (замер — scripts/shots.ts)
type MarkPlace = { col: number; row: number; cols?: number; rows?: number; how: 'num' | 'zero' | 'edge' | 'mid' }

function markPlace(spot: Spot): MarkPlace | null {
  const ns = spotNumbers(spot)
  const kind = spotKind(spot)
  if (!ns || !kind) return null
  const [a, b] = ns
  const col = (n: number) => colOf(n) + 2
  const row = (n: number) => rowOf(n) + 1
  switch (kind) {
    case 'straight':
      return a === 0 ? { col: 2, row: 1, cols: 3, how: 'zero' } : { col: col(a), row: row(a), how: 'num' }
    case 'split':
      if (a === 0) return { col: col(b), row: 1, rows: 2, how: 'mid' }
      return b - a === 1 ? { col: col(a), row: row(a), cols: 2, how: 'mid' } : { col: col(a), row: row(a), rows: 2, how: 'mid' }
    case 'street':
      if (a === 0) return { col: b === 1 ? 2 : 3, row: 1, cols: 2, rows: 2, how: 'mid' }
      return { col: 1, row: row(a), how: 'edge' }
    case 'corner':
      return a === 0 ? { col: 1, row: 1, rows: 2, how: 'edge' } : { col: col(a), row: row(a), cols: 2, rows: 2, how: 'mid' }
    case 'line':
      return { col: 1, row: row(a), rows: 2, how: 'edge' }
    default:
      return null
  }
}

export function RouletteScreen({ balance, saved, bet, finish }: GameScreenProps) {
  // Закрыли во время вращения — то же число, сразу итог
  const [restored] = useState(() => parseSpin(saved))
  const [phase, setPhase] = useState<Phase>(() =>
    restored ? { at: 'spin', spin: restored, speed: NORMAL_SPIN, live: false } : { at: 'bet' },
  )
  const [fireworks, setFireworks] = useState(0) // идёт фейерверк зеро: номер (новый — с начала), 0 — нет
  const [skip, setSkip] = useState(restored !== null) // итог без (дальнейшего) вращения и крупного плана
  const [spinId, setSpinId] = useState(0)
  const [bets, setBets] = useState<Bets>(() => restored?.bets ?? {})
  const [last, setLast] = useState<Bets>(() => restored?.bets ?? {}) // ставки прошлого вращения
  const [recent, setRecent] = useState<number[]>([]) // последние выпавшие числа, новое — первым
  const [chip, setChip] = useState(ROULETTE_CHIPS[0])
  const [mode, setMode] = useState<Mode>(1)
  const [first, setFirst] = useState<number | null>(null) // первый тап ставки на 2, 4, 6
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState(false) // окно «Ваши ставки»
  const [table, setTable] = useState<RouletteSettings>(ROULETTE_DEFAULTS)
  const [tableOpen, setTableOpen] = useState(false)
  const [tableFailed, setTableFailed] = useState(false)
  const [stalled, setStalled] = useState(false) // итог не сохранился — ждём касания
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const stepping = useRef(false) // ушли шагом назад по истории — ждём popstate
  const root = useRef<HTMLDivElement>(null)
  const flyTo = useRef<Spot | null>(null) // ставка, на которую только что поставили фишку: она летит из ряда

  const total = betsTotal(bets)
  const lastTotal = betsTotal(last)
  const spinning = phase.at === 'spin'
  const done = phase.at === 'done' ? phase : null
  const locked = spinning || busy || fireworks > 0
  const closeUp = spinning && !skip && !stalled // крупный план колеса поверх экрана

  // Фишка поставлена тапом по полю — летит из выбранной в ряду фишек на своё место («Повторить» и «Удвоить» — без полёта)
  useLayoutEffect(() => {
    const spot = flyTo.current
    flyTo.current = null
    if (!spot || !root.current) return
    const mark = root.current.querySelector<HTMLElement>(`[data-mark="${spot}"]`)
    flyFrom(mark, root.current.querySelector('.chip-row .chip.picked'), ANIM_CHIP_FLY)
  }, [bets])

  // Настройки стола — из записи 'settings'; не прочиталось — по умолчанию
  useEffect(() => {
    let alive = true
    loadRouletteSettings().then(
      (s) => alive && setTable(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  // Вращение (4 с или «Долгое» ≈ 30 с) крупным планом, число видно ≈ 0,8 с, потом итог; «сразу итог» — без ожидания
  useEffect(() => {
    if (phase.at !== 'spin' || stalled) return
    if (skip) {
      void settle(phase.spin, phase.live)
      return
    }
    const id = setTimeout(() => setSkip(true), phase.speed.ms + ROULETTE_SHOW_MS)
    return () => clearTimeout(id)
    // settle — свежая на каждой отрисовке; запуск — по фазе и флагам
  }, [phase, skip, stalled])

  // Окно «Ваши ставки» и крупный план колеса — шаг в истории: «Назад» телефона закрывает окно (к полю) и
  // крупный план (сразу итог), а не экран. Окно сменилось крупным планом — тот же шаг; нет ни того, ни другого
  // (и ставка не в пути) — шаг убрать. Перезагрузили с окном или крупным планом — шаг тоже убирается
  useEffect(() => {
    const layer = layerNow()
    if (closeUp) {
      if (layer === 'ask') history.replaceState(withLayer('spin'), '')
      else if (layer !== 'spin') history.pushState(withLayer('spin'), '')
    } else if (layer && !asking && !busy && !stepping.current) {
      stepping.current = true
      history.back()
    }
  }, [closeUp, asking, busy])

  useEffect(() => {
    const onPop = () => {
      stepping.current = false
      if (asking) setAsking(false)
      if (closeUp) setSkip(true)
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [asking, closeUp])

  // Фейерверк зеро сам уходит через ANIM_ZERO_MS; ушли с вкладки — сразу конец (кадры к концу — settleAll модуля)
  useEffect(() => {
    if (!fireworks) return
    const id = setTimeout(() => setFireworks(0), ANIM_ZERO_MS)
    const onHide = () => document.hidden && setFireworks(0)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      clearTimeout(id)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [fireworks])

  // live — вращение было на глазах: выпало зеро — после итога фейерверк (анимации выключены — только надпись)
  async function settle(s: Spin, live: boolean) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const payout = spinPayout(s.bets, s.number)
    if (await finish({ walletDelta: payout, counts: spinCounts(s, payout) })) {
      const motion = motionEnabled()
      setPhase({ at: 'done', spin: s, payout, flash: motion })
      setRecent((h) => [s.number, ...h].slice(0, ROULETTE_HISTORY))
      if (s.number === 0 && live && motion) setFireworks((n) => n + 1)
    } else setStalled(true)
    lock.current = false
    setBusy(false)
  }

  async function startSpin() {
    if (total < 1 || total > balance || lock.current) return
    lock.current = true
    setBusy(true)
    const s = spin(bets, cryptoRandom)
    if (await bet(total, s)) {
      setLast(s.bets)
      setFirst(null)
      setNote('')
      setSkip(!motionEnabled()) // анимации выключены — без крупного плана, сразу итог
      setSpinId((id) => id + 1)
      setPhase({ at: 'spin', spin: s, speed: table.long ? LONG_SPIN : NORMAL_SPIN, live: true })
    }
    lock.current = false
    setBusy(false)
  }

  // Изменили ставки после итога — подсветка итога уходит
  function edit(next: Bets) {
    setBets(next)
    if (done) setPhase({ at: 'bet' })
  }

  function place(spot: Spot | null) {
    if (!spot) return
    const next = addChip(bets, spot, chip, balance)
    setFirst(null)
    if (!next) {
      setNote(`Не хватает фишек: на поле ${formatChips(total)}, в кошельке ${formatChips(balance)}.`)
      return
    }
    setNote('')
    flyTo.current = spot
    edit(next)
  }

  function tapNumber(n: number) {
    if (locked) return
    if (first !== null && n !== first && partners(mode, first).includes(n)) {
      place(pickSpot(mode, first, n))
      return
    }
    if (first === n) {
      setFirst(null)
      setNote('')
      return
    }
    if (needsSecond(mode, n)) {
      if (!partners(mode, n).length) {
        setFirst(null)
        setNote('С зеро ставки на шесть чисел нет.')
        return
      }
      setFirst(n)
      setNote(SECOND_HINTS[mode])
      return
    }
    place(pickSpot(mode, n))
  }

  function pickMode(m: Mode) {
    setMode(m)
    setFirst(null)
    setNote('')
  }

  function askOrSpin() {
    if (total < 1 || total > balance || locked) return
    if (!table.confirm) {
      void startSpin()
      return
    }
    if (layerNow() !== 'ask') history.pushState(withLayer('ask'), '')
    setAsking(true)
  }

  // Галочка «Настроек стола»: сразу на экране, не записалось — как было
  async function saveTable(next: RouletteSettings) {
    const prev = table
    setTable(next)
    try {
      await saveRouletteSettings(next)
      setTableFailed(false)
    } catch {
      setTable(prev)
      setTableFailed(true)
    }
  }

  const near = first !== null ? partners(mode, first) : []
  const hit = done?.spin.number ?? null
  const won = (spot: Spot) => (hit !== null ? spotPayout(spot, 1, hit) > 0 : null)
  const markClass = (spot: Spot) => {
    const w = won(spot)
    if (w === null) return 'rl-mark'
    return w ? (done?.flash ? `rl-mark won ${GLOW}` : 'rl-mark won') : 'rl-mark lost'
  }
  // Выигравшая ставка вспыхивает сразу, как итог встал на поле
  const markFlash = (spot: Spot): CSSProperties | undefined => (done?.flash && won(spot) ? animTiming(0, ANIM_WIN_FLASH) : undefined)

  function cellClass(n: number): string {
    const out = ['rl-cell', `rl-c-${colorOf(n)}`]
    if (n === 0) out.push('rl-zero')
    if (n === first) out.push('first')
    if (near.includes(n)) out.push('near')
    if (n === hit) out.push('hit')
    return out.join(' ')
  }

  const entries = Object.entries(bets)
  const canDouble = total > 0 && total * 2 <= balance && !locked
  const sameAsLast = lastTotal > 0 && entries.length === Object.keys(last).length && entries.every(([s, n]) => last[s] === n)
  const canRepeat = lastTotal > 0 && lastTotal <= balance && !sameAsLast && !locked

  return (
    <div className="rl" ref={root}>
      {recent.length > 0 && (
        <section className="card rl-history" aria-label="Последние числа">
          <p className="muted rl-history-title">Выпадало:</p>
          <div className="rl-balls">
            {recent.map((n, i) => (
              <span key={i} className={`rl-ball rl-c-${colorOf(n)}`}>
                {n}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="card rl-field">
        <p className="lead">Фишка</p>
        <ChipSelect chips={ROULETTE_CHIPS} value={chip} max={balance - total} disabled={locked} onChange={setChip} />

        <p className="lead rl-mode-title">Чисел в ставке</p>
        <div className="rl-modes" role="group" aria-label="Вид ставки">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              data-mode={m}
              className={mode === m ? 'picked' : undefined}
              aria-pressed={mode === m}
              disabled={locked}
              onClick={() => pickMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
        <p className="muted rl-hint" aria-live="polite">
          {note || MODE_HINTS[mode]}
        </p>

        <div className="rl-board">
          <div className="rl-numbers">
            {NUMBERS.map((n) => (
              <button
                key={n}
                type="button"
                data-n={n}
                className={cellClass(n)}
                aria-label={n === 0 ? 'Зеро' : String(n)}
                disabled={locked}
                onClick={() => tapNumber(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="rl-marks" aria-hidden="true">
            {entries.map(([spot, n]) => {
              const place = markPlace(spot)
              if (!place) return null
              const { col, row, cols = 1, rows = 1, how } = place
              const style: CSSProperties = { gridColumn: `${col} / span ${cols}`, gridRow: `${row} / span ${rows}`, ...markFlash(spot) }
              return (
                <span key={spot} data-mark={spot} className={`${markClass(spot)} ${how}`} style={style}>
                  {shortChips(n)}
                </span>
              )
            })}
          </div>
        </div>

        <div className="rl-outside">
          {OUTSIDE_ROWS.flat().map(([spot, label], i) => {
            const n = bets[spot]
            const w = n ? won(spot) : null
            const cls = ['rl-out']
            if (spot === 'red' || spot === 'black') cls.push(`rl-c-${spot}`)
            if (w === true) cls.push('hit')
            return (
              <button
                key={spot}
                type="button"
                data-spot={spot}
                className={cls.join(' ')}
                aria-label={i < 3 ? `${spotLabel(spot)}, 2:1` : spotLabel(spot)}
                disabled={locked}
                onClick={() => place(spot)}
              >
                <span>{label}</span>
                {n ? (
                  <span data-mark={spot} className={markClass(spot)} style={markFlash(spot)}>
                    {shortChips(n)}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        {entries.length > 0 && (
          <ul className="rl-bets">
            {entries.map(([spot, n]) => {
              const w = won(spot)
              return (
                <li key={spot} className={w ? 'gain' : undefined}>
                  {spotLabel(spot)} — {formatChips(n)}
                  {w && ` · +${formatChips(spotPayout(spot, n, hit as number))}`}
                </li>
              )
            })}
          </ul>
        )}
        <p className="lead">На поле: {formatChips(total)}</p>
        {total > balance && !locked && <p className="muted">На поле больше, чем фишек в кошельке, — уберите ставки.</p>}
        {balance < ROULETTE_CHIPS[0] && total === 0 && <p className="muted">Фишек не хватает — нажмите «Пополнить».</p>}
      </section>

      {phase.at !== 'bet' && (done || stalled) && (
        <section className="card rl-spin">
          <div className="rl-wheel">
            <Wheel number={phase.spin.number} spinning={false} spinId={spinId} />
          </div>
          {done && (
            <>
              <p className="lead rl-center">
                Выпало <span className={`rl-ball rl-c-${colorOf(done.spin.number)}`}>{done.spin.number}</span> ·{' '}
                {COLOR_LABELS[colorOf(done.spin.number)]}
              </p>
              {done.spin.number === 0 && <p className="lead rl-center rl-zero-note">{zeroText(done.spin.bets)}</p>}
              <p className={done.payout > 0 ? 'lead win rl-center' : 'lead loss rl-center'}>
                {done.payout > 0 ? `+${formatChips(done.payout)}` : 'Ставки проиграли'}
              </p>
            </>
          )}
          {stalled && (
            <div className="choices">
              <button type="button" className="big primary" onClick={() => setStalled(false)}>
                Попробовать ещё раз
              </button>
            </div>
          )}
        </section>
      )}

      <div className="choices">
        <button type="button" disabled={total === 0 || locked} onClick={() => edit({})}>
          Убрать
        </button>
        <button type="button" disabled={!canRepeat} onClick={() => edit({ ...last })}>
          Повторить
        </button>
        <button type="button" disabled={!canDouble} onClick={() => edit(doubleBets(bets))}>
          Удвоить
        </button>
      </div>
      <div className="choices">
        <button type="button" className="big primary" disabled={total < 1 || total > balance || locked} onClick={askOrSpin}>
          Крутить
        </button>
      </div>

      <div className="choices">
        <button type="button" aria-expanded={tableOpen} onClick={() => setTableOpen((o) => !o)}>
          Настройки стола
        </button>
      </div>
      {tableOpen && (
        <section className="card rl-table">
          <label className="rl-check">
            <input type="checkbox" checked={table.confirm} onChange={(e) => void saveTable({ ...table, confirm: e.target.checked })} />
            Спрашивать перед вращением
          </label>
          <p className="muted">Включено — перед вращением окно «Ваши ставки».</p>
          <label className="rl-check">
            <input type="checkbox" checked={table.long} onChange={(e) => void saveTable({ ...table, long: e.target.checked })} />
            Долгое вращение (≈ {Math.round(LONG_SPIN.ms / 1000)} с, как в казино)
          </label>
          <p className="muted">Включено — шарик долго бежит по ободу и медленно замедляется. Тап по колесу — сразу итог.</p>
          {tableFailed && <p className="error">Не сохранилось — попробуйте ещё раз.</p>}
        </section>
      )}

      <p className="muted">Европейская рулетка, одно зеро. Число 35:1, два 17:1, три 11:1, четыре 8:1, шесть 5:1, дюжины и колонки 2:1, остальное 1:1.</p>

      {closeUp && phase.at === 'spin' && (
        <div
          className="rl-close"
          role="dialog"
          aria-modal="true"
          aria-label="Колесо рулетки"
          style={{ '--rl-fade': `${ROULETTE_CLOSE_FADE}ms`, '--rl-leave': `${phase.speed.ms + ROULETTE_SHOW_MS - ROULETTE_CLOSE_FADE}ms` } as CSSProperties}
        >
          <button type="button" className="rl-close-tap" onClick={() => setSkip(true)}>
            <div className="rl-close-wheel">
              <Wheel number={phase.spin.number} spinning spinId={spinId} speed={phase.speed} />
            </div>
            <span className="rl-close-hint">Тап — сразу итог</span>
          </button>
        </div>
      )}

      {fireworks > 0 && done && (
        <div
          key={fireworks}
          className="rl-fx"
          role="dialog"
          aria-modal="true"
          aria-label="Зеро"
          style={{ '--rl-fx-fade': `${ANIM_ZERO_FADE}ms`, '--rl-fx-leave': `${ANIM_ZERO_MS - ANIM_ZERO_FADE}ms` } as CSSProperties}
        >
          <button type="button" className="rl-fx-tap" onClick={() => setFireworks(0)}>
            <span className={`rl-fx-flash ${ZERO_FLASH}`} style={animTiming(0, ANIM_ZERO_MS - ANIM_ZERO_FADE)} />
            <span className="rl-fx-sky" aria-hidden="true">
              {SPARKS.map((s) => (
                <span key={s.key} className="rl-fx-burst" style={{ left: `${s.x}%`, top: `${s.y}%` }}>
                  <span
                    className={`rl-fx-spark rl-fx-c${s.burst % 3} ${SPARK}`}
                    style={{ '--a': `${s.angle}deg`, '--reach': s.reach, ...animTiming(s.delay, s.duration) } as CSSProperties}
                  />
                </span>
              ))}
            </span>
            <span className={`rl-fx-text ${ZERO_TEXT}`} style={animTiming(0, ANIM_WIN_FLASH)}>
              {zeroText(done.spin.bets)}
            </span>
          </button>
        </div>
      )}

      {asking && (
        <div className="rl-modal" role="dialog" aria-modal="true" aria-labelledby="rl-ask-title">
          <section className="card rl-modal-card">
            <h2 id="rl-ask-title">Ваши ставки</h2>
            <ul className="rl-bets">
              {entries.map(([spot, n]) => (
                <li key={spot}>
                  {spotLabel(spot)} — {formatChips(n)}
                </li>
              ))}
            </ul>
            <p className="lead">Всего: {formatChips(total)}</p>
            <div className="choices">
              <button
                type="button"
                className="big primary"
                disabled={busy}
                onClick={() => {
                  setAsking(false) // шаг окна в истории переходит к крупному плану (или убирается)
                  void startSpin()
                }}
              >
                Крутить
              </button>
              <button type="button" className="big" onClick={() => setAsking(false)}>
                Изменить
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

// Значок плитки — колесо: красные и чёрные сектора, край цветом гаммы
export function RouletteIcon() {
  return <span className="rl-icon" />
}
