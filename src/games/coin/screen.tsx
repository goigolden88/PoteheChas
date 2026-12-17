// Экран «Монетки» (Р-18) — один, без переходов: сверху серия и рекорд, монета, ставка, «Орёл» / «Решка».
// Касание стороны — ставка и бросок одной записью (bet; в серии — save): бросок выпадает сразу и лежит в партии
// до показа. Монета летит (src/anim/, tossUp), затем показ: угадал — кон вдвое (save), «Рискнуть ещё» или
// «Забрать» (finish с коном); не угадал — finish с 0, и сразу можно бросать снова с той же ставкой.
// Касание монеты в полёте — сразу итог; анимации выключены — итог без полёта. Брошенная, но не показанная
// монета из записи (закрыли посреди) — при открытии сразу её итог, без нового броска
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animTiming, APPEAR, FLASH, settleAll, TOSS, tossUp } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { ANIM_APPEAR, ANIM_COIN_TOSS, ANIM_WIN_FLASH, COIN_BETS } from '../../config'
import { cryptoRandom } from '../../random'
import { store } from '../../store/db'
import { formatChips } from '../../wallet'
import { parseStats, statsKey } from '../stats'
import type { GameScreenProps } from '../types'
import { canCashOut, canThrow, cashOut, landToss, parseCoin, startSeries, throwCoin, type CoinState, type Side } from './rules'

const ID = 'coin'

// Что показано после броска или «Забрать»: выпавшая сторона и итог; motion — вспышкой
type Shown = { landed: Side; won: boolean; pot: number; motion: boolean } | { took: number; motion: boolean }

const SIDES: [Side, string][] = [
  ['heads', 'Орёл'],
  ['tails', 'Решка'],
]

export function CoinScreen({ balance, saved, bet, save, finish }: GameScreenProps) {
  const [round, setRound] = useState<CoinState | null>(() => parseCoin(saved))
  const [chosen, setChosen] = useState<number | 'all'>(COIN_BETS[0]) // выбор ставки — пока открыт экран
  const [shown, setShown] = useState<Shown | null>(null)
  const [flying, setFlying] = useState(false) // монета в воздухе
  const [stalled, setStalled] = useState(false) // показ не сохранился — ждём касания
  const [busy, setBusy] = useState(false)
  const [best, setBest] = useState(0) // рекорд серии из 'stats:coin'
  const lock = useRef(false)
  const coinEl = useRef<HTMLDivElement>(null)

  // Рекорд серии — из статистики при открытии: только чтение, пишет по-прежнему finish
  useEffect(() => {
    let alive = true
    store()
      .then((db) => db.get(statsKey(ID)))
      .then(
        (record) => alive && setBest((b) => Math.max(b, parseStats(record).bestStreak ?? 0)),
        () => undefined,
      )
    return () => {
      alive = false
    }
  }, [])

  // Выбранная ставка; больше баланса — не выбрана
  const amount = chosen === 'all' ? balance : chosen
  const canBet = amount >= 1 && amount <= balance

  // Касание стороны: бросок пишется в партию до показа — ставкой (начало серии) или сохранением (серия идёт)
  async function pick(side: Side) {
    if (lock.current) return
    const from = round ?? (canBet ? startSeries(amount) : null)
    const next = from && throwCoin(from, side, cryptoRandom)
    if (!next) return
    lock.current = true
    setBusy(true)
    const ok = round ? await save(next) : await bet(amount, next)
    if (ok) {
      settleAll() // вспышка прошлого итога — к концу
      setShown(null)
      setStalled(false)
      setRound(next)
      setFlying(motionEnabled())
    }
    lock.current = false
    setBusy(false)
  }

  // Показ брошенной монеты: угадал — серия дальше (save), нет — партия окончена (finish с 0)
  async function land(state: CoinState) {
    const landing = landToss(state)
    if (!landing || lock.current) return
    lock.current = true
    setBusy(true)
    setFlying(false)
    settleAll(TOSS)
    const ok = landing.won ? await save(landing.state) : await finish(landing.end)
    if (ok) {
      const motion = motionEnabled()
      setShown({ landed: landing.toss.landed, won: landing.won, pot: landing.won ? landing.state.pot : state.pot, motion })
      setRound(landing.won ? landing.state : null)
      if (!landing.won) setBest((b) => Math.max(b, landing.end.streak))
    } else {
      setStalled(true)
    }
    lock.current = false
    setBusy(false)
  }

  // «Забрать»: весь кон в кошелёк, партия окончена
  async function take() {
    const end = round && cashOut(round)
    if (!end || lock.current) return
    lock.current = true
    setBusy(true)
    if (await finish(end)) {
      setShown({ took: end.walletDelta, motion: motionEnabled() })
      setRound(null)
      setBest((b) => Math.max(b, end.streak))
    }
    lock.current = false
    setBusy(false)
  }

  // Монета в воздухе — показ, когда упадёт; без полёта (восстановленная, анимации выключены) — сразу
  useEffect(() => {
    if (!round?.toss || busy || stalled) return
    const id = setTimeout(() => void land(round), flying ? ANIM_COIN_TOSS : 0)
    return () => clearTimeout(id)
    // land — свежая на каждой отрисовке; запуск — по партии и флагам
  }, [round, flying, busy, stalled])

  // Полёт монеты — после отрисовки брошенной партии
  useLayoutEffect(() => {
    if (flying) tossUp(coinEl.current, ANIM_COIN_TOSS)
  }, [flying, round])

  // Касание монеты в полёте — сразу итог
  function skip() {
    if (flying) setFlying(false)
  }

  const streak = round?.streak ?? 0
  const tossing = !!round?.toss
  const label = !tossing && shown && 'landed' in shown ? sideName(shown.landed) : '?'

  return (
    <section className="card coin-table">
      <p className="coin-streak">
        Серия: {formatChips(streak)} · рекорд: {formatChips(Math.max(best, streak))}
      </p>
      <div ref={coinEl} className="coin" aria-hidden="true" onClick={skip}>
        {label}
      </div>

      <ResultLine round={round} shown={tossing ? null : shown} />

      {!round && (
        <>
          <div className="choices">
            {COIN_BETS.map((n) => (
              <button
                key={n}
                type="button"
                className={chosen === n ? 'big picked' : 'big'}
                aria-pressed={chosen === n}
                disabled={n > balance}
                onClick={() => setChosen(n)}
              >
                {formatChips(n)}
              </button>
            ))}
            <button
              type="button"
              className={chosen === 'all' ? 'big picked' : 'big'}
              aria-pressed={chosen === 'all'}
              disabled={balance < 1}
              onClick={() => setChosen('all')}
            >
              Всё
            </button>
          </div>
          {balance < 1 && <p className="muted">Фишек нет — нажмите «Пополнить».</p>}
        </>
      )}

      {streak === 0 ? (
        <div className="choices">
          {SIDES.map(([side, name]) => (
            <button
              key={side}
              type="button"
              className="big primary"
              disabled={busy || tossing || (!round && !canBet)}
              onClick={() => void pick(side)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : (
        round && (
          <>
            <div className="choices">
              {SIDES.map(([side, name]) => (
                <button key={side} type="button" className="big" disabled={busy || !canThrow(round)} onClick={() => void pick(side)}>
                  Рискнуть ещё: {name}
                </button>
              ))}
            </div>
            <div className="choices">
              <button type="button" className="big primary" disabled={busy || !canCashOut(round)} onClick={() => void take()}>
                Забрать {formatChips(round.pot)}
              </button>
            </div>
            {!tossing && !canThrow(round) && <p className="muted">Предел лесенки — только «Забрать».</p>}
          </>
        )
      )}

      {stalled && (
        <div className="choices">
          <button type="button" className="big primary" onClick={() => setStalled(false)}>
            Попробовать ещё раз
          </button>
        </div>
      )}

      {!round && !shown && <p className="muted">Угадали сторону — ставка вдвое; можно рискнуть ещё.</p>}
    </section>
  )
}

const sideName = (side: Side) => (side === 'heads' ? 'Орёл' : 'Решка')

// Строки под монетой: итог броска или «Забрать», «На кону: N» в серии, «Ставка N · выберите сторону»
// у старой записи (ставка снята, сторона не выбрана)
function ResultLine({ round, shown }: { round: CoinState | null; shown: Shown | null }) {
  const lines: ReactNode[] = []
  if (round?.toss) {
    lines.push(
      <p key="toss" className="lead">
        Монета в воздухе…
      </p>,
    )
  } else if (shown) {
    const won = 'took' in shown || shown.won
    const text =
      'took' in shown
        ? `Забрали ${formatChips(shown.took)}`
        : `${shown.landed === 'heads' ? 'Выпал орёл' : 'Выпала решка'} — ${shown.won ? `+${formatChips(shown.pot)}` : 'ставка проиграна'}`
    const anim = shown.motion ? (won ? FLASH : APPEAR) : ''
    lines.push(
      <p
        key="shown"
        className={[won ? 'lead win' : 'lead loss', anim].filter(Boolean).join(' ')}
        style={shown.motion ? animTiming(0, won ? ANIM_WIN_FLASH : ANIM_APPEAR) : undefined}
      >
        {text}
      </p>,
    )
  } else if (round && round.streak === 0) {
    lines.push(
      <p key="old" className="lead">
        Ставка {formatChips(round.bet)} · выберите сторону
      </p>,
    )
  }
  if (round && round.streak > 0 && !round.toss) {
    lines.push(
      <p key="pot" className="lead coin-pot">
        На кону: {formatChips(round.pot)}
      </p>,
    )
  }
  return <>{lines}</>
}

// Значок плитки — маленькая монета
export function CoinIcon() {
  return <span className="coin-icon" />
}
