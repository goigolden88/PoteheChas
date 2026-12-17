// Экран рулетки (Р-07, Р-16, Р-19): номинал фишки → вид ставки «1 · 2 · 3 · 4 · 6» → тапы по полю (фишка
// летит из ряда фишек на место ставки) → «Крутить» → окно «Ваши ставки» (выключается в «Настройках стола») →
// крупный план колеса ≈ 3 с: шарик падает в лунку, число видно ≈ 0,8 с, крупный план уходит; тап — сразу итог →
// выплата в кошелёк, итог под полем, выигравшие ставки вспыхивают. Анимации выключены — сразу итог.
// Ставки и выпавшее число — одной записью до вращения (bet договора), итог — finish. Закрыли во время
// вращения — при открытии сразу итог того же числа. Последние 20 чисел — пока открыт экран, не хранятся
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { animTiming, flyFrom, GLOW } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import {
  ANIM_CHIP_FLY,
  ANIM_WIN_FLASH,
  ROULETTE_CHIPS,
  ROULETTE_CLOSE_FADE,
  ROULETTE_HISTORY,
  ROULETTE_SHOW_MS,
  ROULETTE_SPIN_MS,
} from '../../config'
import { cryptoRandom } from '../../random'
import { ChipSelect } from '../../screens/Chips'
import { loadRouletteSettings, ROULETTE_DEFAULTS, saveRouletteSettings, type RouletteSettings } from '../../settings'
import { formatChips } from '../../wallet'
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
  spinPayout,
  spotKind,
  spotLabel,
  spotNumbers,
  spotPayout,
  type Bets,
  type Mode,
  type Spin,
  type Spot,
} from './rules'
import { Wheel } from './Wheel'

type Phase =
  | { at: 'bet' } // ставки на поле
  | { at: 'spin'; spin: Spin } // колесо крутится; ставка снята, число известно
  | { at: 'done'; spin: Spin; payout: number; flash: boolean } // итог в кошельке; flash — выигрыш вспыхивает

const NUMBERS = Array.from({ length: 37 }, (_, n) => n)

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

// Где на поле фишка внутренней ставки: сетка поверх чисел — 12 столбцов (четверти клетки) и 26 строк
// (половины ряда, зеро — ряд 0); фишка занимает две дорожки вокруг линии [x, y]. Число стоит у левого края
// клетки, поэтому фишка числа и пары по вертикали — в правой половине клетки (зеро — посередине ряда);
// пара по горизонтали — на границе двух клеток, квадрат — на углу четырёх; три и шесть — у левого края ряда (edge)
type MarkPlace = { x: number; y: number; edge?: boolean }

function markPlace(spot: Spot): MarkPlace | null {
  const ns = spotNumbers(spot)
  const kind = spotKind(spot)
  if (!ns || !kind) return null
  const [a, b] = ns
  const x = (n: number) => 4 * colOf(n)
  const y = (n: number) => 2 * rowOf(n)
  switch (kind) {
    case 'straight':
      return a === 0 ? { x: 6, y: 1 } : { x: x(a) + 3, y: y(a) + 1 }
    case 'split':
      if (a === 0) return { x: x(b) + 3, y: 2 }
      return b - a === 1 ? { x: x(a) + 4, y: y(a) + 1 } : { x: x(a) + 3, y: y(a) + 2 }
    case 'street':
      if (a === 0) return b === 1 ? { x: 4, y: 2 } : { x: 8, y: 2 }
      return { x: 1, y: y(a) + 1, edge: true }
    case 'corner':
      return a === 0 ? { x: 1, y: 2 } : { x: x(a) + 4, y: y(a) + 2 }
    case 'line':
      return { x: 1, y: y(a) + 2, edge: true }
    default:
      return null
  }
}

export function RouletteScreen({ balance, saved, bet, finish }: GameScreenProps) {
  // Закрыли во время вращения — то же число, сразу итог
  const [restored] = useState(() => parseSpin(saved))
  const [phase, setPhase] = useState<Phase>(() => (restored ? { at: 'spin', spin: restored } : { at: 'bet' }))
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
  const root = useRef<HTMLDivElement>(null)
  const flyTo = useRef<Spot | null>(null) // ставка, на которую только что поставили фишку: она летит из ряда

  const total = betsTotal(bets)
  const lastTotal = betsTotal(last)
  const spinning = phase.at === 'spin'
  const done = phase.at === 'done' ? phase : null
  const locked = spinning || busy
  const closeUp = spinning && !skip && !stalled // крупный план колеса поверх экрана

  // Фишка поставлена тапом по полю — летит из выбранной в ряду фишек на своё место («Повторить» и «Удвоить» — без полёта)
  useLayoutEffect(() => {
    const spot = flyTo.current
    flyTo.current = null
    if (!spot || !root.current) return
    const mark = root.current.querySelector<HTMLElement>(`[data-mark="${spot}"]`)
    flyFrom(mark, root.current.querySelector('.chip-row .chip.picked'), ANIM_CHIP_FLY)
  }, [bets])

  // Настройки стола — из записи 'settings'; не прочиталось — по умолчанию.
  // Перезагрузили при открытом окне «Ваши ставки» — его шаг в истории убрать: окна уже нет
  useEffect(() => {
    if ((history.state as { rouletteAsk?: boolean } | null)?.rouletteAsk) history.back()
    let alive = true
    loadRouletteSettings().then(
      (s) => alive && setTable(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  // Вращение ≈ 3 с крупным планом, число видно ≈ 0,8 с, потом итог; «сразу итог» — без ожидания
  useEffect(() => {
    if (phase.at !== 'spin' || stalled) return
    if (skip) {
      void settle(phase.spin)
      return
    }
    const id = setTimeout(() => setSkip(true), ROULETTE_SPIN_MS + ROULETTE_SHOW_MS)
    return () => clearTimeout(id)
    // settle — свежая на каждой отрисовке; запуск — по фазе и флагам
  }, [phase, skip, stalled])

  // Окно «Ваши ставки» — шаг в истории: «Назад» телефона закрывает окно, а не экран
  useEffect(() => {
    if (!asking) return
    const onPop = () => setAsking(false)
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [asking])

  async function settle(s: Spin) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const payout = spinPayout(s.bets, s.number)
    if (await finish({ walletDelta: payout })) {
      setPhase({ at: 'done', spin: s, payout, flash: motionEnabled() })
      setRecent((h) => [s.number, ...h].slice(0, ROULETTE_HISTORY))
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
      setPhase({ at: 'spin', spin: s })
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
    history.pushState({ ...(history.state as object | null), rouletteAsk: true }, '')
    setAsking(true)
  }

  // Закрыть окно шагом назад по истории (его и открыли шагом вперёд)
  function closeAsk() {
    setAsking(false)
    if ((history.state as { rouletteAsk?: boolean } | null)?.rouletteAsk) history.back()
  }

  async function toggleConfirm(confirm: boolean) {
    const prev = table
    setTable({ confirm })
    try {
      await saveRouletteSettings({ confirm })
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
              const { x, y, edge } = place
              const style: CSSProperties = { gridColumn: `${x} / ${x + 2}`, gridRow: `${y} / ${y + 2}`, ...markFlash(spot) }
              return (
                <span key={spot} data-mark={spot} className={edge ? `${markClass(spot)} edge` : markClass(spot)} style={style}>
                  {formatChips(n)}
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
                    {formatChips(n)}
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
            <input type="checkbox" checked={table.confirm} onChange={(e) => void toggleConfirm(e.target.checked)} />
            Спрашивать перед вращением
          </label>
          <p className="muted">Включено — перед вращением окно «Ваши ставки».</p>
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
          style={{ '--rl-fade': `${ROULETTE_CLOSE_FADE}ms`, '--rl-leave': `${ROULETTE_SPIN_MS + ROULETTE_SHOW_MS - ROULETTE_CLOSE_FADE}ms` } as CSSProperties}
        >
          <button type="button" className="rl-close-tap" onClick={() => setSkip(true)}>
            <div className="rl-close-wheel">
              <Wheel number={phase.spin.number} spinning spinId={spinId} />
            </div>
            <span className="rl-close-hint">Тап — сразу итог</span>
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
                  closeAsk()
                  void startSpin()
                }}
              >
                Крутить
              </button>
              <button type="button" className="big" onClick={closeAsk}>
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
