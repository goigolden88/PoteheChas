// Экран «Монетки» (Р-18) — один, без переходов: сверху серия и рекорд, монета, ставка, «Орёл» / «Решка».
// Касание стороны — ставка и бросок одной записью (bet; в серии — save): бросок выпадает сразу и лежит в партии
// до показа. Монета летит (src/anim/, tossUp), затем показ: угадал — кон вдвое (save), «Рискнуть ещё» или
// «Забрать» (finish с коном); не угадал — finish с 0, и сразу можно бросать снова с той же ставкой.
// Ребро (Р-24 п. 2) — бросок не в счёт: монета летит, встаёт на ребро и крутится (tossToEdge), затем
// «Ребро! Один бросок на тысячи», кон и серия прежние (save). Касание монеты в полёте — сразу итог; анимации
// выключены — итог без полёта. Брошенная, но не показанная монета из записи (закрыли посреди) — при открытии
// сразу её итог, без нового броска. Под монетой — карточка «Сессия» (Р-24 п. 5): записанная сессия плюс броски
// идущей серии; конец серии (finish) несёт сессию и счёт «Статистики» (Р-25 п. 5) из журнала серии
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animTiming, APPEAR, EDGE, FLASH, settleAll, TOSS, tossToEdge, tossUp } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { ANIM_APPEAR, ANIM_COIN_EDGE, ANIM_COIN_TOSS, ANIM_WIN_FLASH, COIN_BETS, SESSION_GAP_MS } from '../../config'
import { cryptoRandom } from '../../random'
import { store } from '../../store/db'
import { formatChips } from '../../wallet'
import { freshSession, parseSession, sessionKey, shownSession, type Session } from '../session'
import { parseStats, statsKey } from '../stats'
import type { GameResult, GameScreenProps } from '../types'
import {
  addLogToSession,
  canCashOut,
  canThrow,
  cashOut,
  coinCounts,
  coinSessionAfter,
  EMPTY_COIN_SESSION,
  landToss,
  parseCoin,
  parseCoinSession,
  percentOf,
  sideCount,
  startSeries,
  throwCoin,
  type CoinEnd,
  type CoinSession,
  type CoinState,
  type Landed,
  type Side,
} from './rules'

const ID = 'coin'

// Что показано после броска или «Забрать»: выпавшее и итог (ребро — бросок не в счёт); motion — вспышкой
type Shown = { landed: Landed; result: 'win' | 'loss' | 'edge'; pot: number; motion: boolean } | { took: number; motion: boolean }

// Сессия «Монетки» из 'session:coin' — читается при открытии экрана, пишется концом серии (finish)
type Memo = { session: Session<CoinSession> | null }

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
  const [memo, setMemo] = useState<Memo | null>(null) // null — ещё читается
  const [memoFailed, setMemoFailed] = useState(false) // не прочиталось — сессия не пишется
  const [restartFailed, setRestartFailed] = useState(false)
  const [shownAt, setShownAt] = useState(() => Date.now()) // миг показа сессии: перерыв проверяется от него
  const lock = useRef(false)
  const coinEl = useRef<HTMLDivElement>(null)

  // Рекорд серии и сессия — при открытии: рекорд только читается (пишет по-прежнему finish)
  useEffect(() => {
    let alive = true
    store()
      .then(async (db) => [await db.get(statsKey(ID)), await db.get(sessionKey(ID))] as const)
      .then(
        ([stats, session]) => {
          if (!alive) return
          setBest((b) => Math.max(b, parseStats(stats).bestStreak ?? 0))
          setMemo({ session: parseSession(session, parseCoinSession) })
          setShownAt(Date.now())
        },
        () => {
          if (!alive) return
          setMemo({ session: null })
          setMemoFailed(true)
        },
      )
    return () => {
      alive = false
    }
  }, [])

  // Перерыв проверяется и при показе: экран простоял открытым дольше 2 ч или вернулись в приложение — пустая сессия
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && setShownAt(Date.now())
    document.addEventListener('visibilitychange', look)
    const last = memo?.session?.last
    const wait = last === undefined ? -1 : last + SESSION_GAP_MS + 1 - Date.now()
    const id = wait > 0 ? setTimeout(look, Math.min(wait, 2 ** 31 - 1)) : undefined
    return () => {
      document.removeEventListener('visibilitychange', look)
      clearTimeout(id)
    }
  }, [memo, shownAt])

  // Итог серии для finish: выплата и серия, счёт «Статистики» и сессия из журнала серии (сессия не прочиталась —
  // без неё: прочитанное не затирается пустой). Вместе с новой сессией — чтобы показать её после записи
  function seriesResult(end: CoinEnd, log: Landed[], at: number): { result: GameResult; next: Memo | null } {
    const next = memo && !memoFailed ? { session: coinSessionAfter(memo.session, log, at) } : null
    return { result: { ...end, counts: coinCounts(log), records: next ? { session: next.session } : undefined }, next }
  }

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

  // Показ брошенной монеты (выпавшее — в журнал серии): угадал — серия дальше (save); ребро — бросок не в счёт,
  // кон и серия прежние (save); нет — партия окончена (finish с 0, сессией и счётом)
  async function land(state: CoinState) {
    const landing = landToss(state)
    if (!landing || lock.current) return
    lock.current = true
    setBusy(true)
    setFlying(false)
    settleAll(TOSS)
    settleAll(EDGE)
    const at = Date.now()
    let ending: ReturnType<typeof seriesResult> | null = null
    let ok: boolean
    if (landing.result === 'loss') {
      ending = seriesResult(landing.end, landing.log, at)
      ok = await finish(ending.result)
    } else {
      ok = await save(landing.state)
    }
    if (ok) {
      const motion = motionEnabled()
      const pot = landing.result === 'loss' ? state.pot : landing.state.pot
      setShown({ landed: landing.toss.landed, result: landing.result, pot, motion })
      setRound(landing.result === 'loss' ? null : landing.state)
      if (landing.result === 'loss') setBest((b) => Math.max(b, landing.end.streak))
      if (ending?.next) {
        setMemo(ending.next)
        setShownAt(at)
      }
    } else {
      setStalled(true)
    }
    lock.current = false
    setBusy(false)
  }

  // «Забрать»: весь кон в кошелёк, партия окончена (с сессией и счётом)
  async function take() {
    const end = round && cashOut(round)
    if (!end || !memo || lock.current) return
    lock.current = true
    setBusy(true)
    const at = Date.now()
    const { result, next } = seriesResult(end, round.log, at)
    if (await finish(result)) {
      setShown({ took: end.walletDelta, motion: motionEnabled() })
      setRound(null)
      setBest((b) => Math.max(b, end.streak))
      if (next) {
        setMemo(next)
        setShownAt(at)
      }
    }
    lock.current = false
    setBusy(false)
  }

  // «Начать заново» — новая пустая сессия с этой минуты; экран пишет её сам (не ставка и не партия, как у
  // блэкджека). Броски идущей серии войдут в новую сессию, когда серия кончится
  async function restart() {
    if (lock.current || !memo || memoFailed) return
    lock.current = true
    setBusy(true)
    const at = Date.now()
    const session = freshSession(at, EMPTY_COIN_SESSION)
    try {
      await (await store()).put(sessionKey(ID), session)
      setMemo({ session })
      setShownAt(at)
      setRestartFailed(false)
    } catch {
      setRestartFailed(true)
    }
    lock.current = false
    setBusy(false)
  }

  // Монета в воздухе — показ, когда упадёт (ребро — ещё и покрутится); без полёта (восстановленная, анимации
  // выключены) — сразу. Пока сессия читается — ждём: конец серии её пишет
  const loaded = memo !== null
  useEffect(() => {
    if (!round?.toss || busy || stalled || !loaded) return
    const edge = round.toss.landed === 'edge'
    const id = setTimeout(() => void land(round), flying ? ANIM_COIN_TOSS + (edge ? ANIM_COIN_EDGE : 0) : 0)
    return () => clearTimeout(id)
    // land — свежая на каждой отрисовке; запуск — по партии и флагам
  }, [round, flying, busy, stalled, loaded])

  // Полёт монеты — после отрисовки брошенной партии; ребро — полёт, затем монета на ребре крутится
  useLayoutEffect(() => {
    if (!flying) return
    if (round?.toss?.landed === 'edge') tossToEdge(coinEl.current, ANIM_COIN_TOSS, ANIM_COIN_EDGE)
    else tossUp(coinEl.current, ANIM_COIN_TOSS)
  }, [flying, round])

  // Касание монеты в полёте — сразу итог
  function skip() {
    if (flying) setFlying(false)
  }

  const streak = round?.streak ?? 0
  const tossing = !!round?.toss
  const label = !tossing && shown && 'landed' in shown ? sideName(shown.landed) : '?'
  // Сессия на экране: записанная (или пустая после перерыва) плюс показанные броски идущей серии
  const session = memo && addLogToSession(shownSession(memo.session, shownAt, EMPTY_COIN_SESSION).data, round?.log ?? [])

  const table = (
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

  return (
    <>
      {table}
      {session && (
        <SessionCard session={session} failed={memoFailed} restartFailed={restartFailed} busy={busy} onRestart={() => void restart()} />
      )}
    </>
  )
}

const sideName = (landed: Landed) => (landed === 'heads' ? 'Орёл' : landed === 'tails' ? 'Решка' : 'Ребро')

// Строки под монетой: итог броска или «Забрать», «На кону: N» в серии, «Ставка N · выберите сторону»
// у старой записи (ставка снята, сторона не выбрана). Ребро — «Ребро! Один бросок на тысячи» и что ставка
// (кон) на месте: при серии 0 — «Ставка N на месте · выберите сторону», в серии — «На кону: N — на месте»
function ResultLine({ round, shown }: { round: CoinState | null; shown: Shown | null }) {
  const lines: ReactNode[] = []
  const edge = !!shown && 'result' in shown && shown.result === 'edge'
  if (round?.toss) {
    lines.push(
      <p key="toss" className="lead">
        Монета в воздухе…
      </p>,
    )
  } else if (shown && edge) {
    lines.push(
      <p
        key="shown"
        className={['lead', shown.motion ? FLASH : ''].filter(Boolean).join(' ')}
        style={shown.motion ? animTiming(0, ANIM_WIN_FLASH) : undefined}
      >
        Ребро! Один бросок на тысячи
      </p>,
    )
    if (round && round.streak === 0) {
      lines.push(
        <p key="old" className="lead">
          Ставка {formatChips(round.bet)} на месте · выберите сторону
        </p>,
      )
    }
  } else if (shown) {
    const won = 'took' in shown || shown.result === 'win'
    const text =
      'took' in shown
        ? `Забрали ${formatChips(shown.took)}`
        : `${shown.landed === 'heads' ? 'Выпал орёл' : 'Выпала решка'} — ${won ? `+${formatChips(shown.pot)}` : 'ставка проиграна'}`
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
        {edge && ' — на месте'}
      </p>,
    )
  }
  return <>{lines}</>
}

type SessionProps = {
  session: CoinSession
  failed: boolean // сессия не прочиталась
  restartFailed: boolean
  busy: boolean
  onRestart: () => void
}

// Карточка «Сессия» (Р-24 п. 5) — тем же видом, что у блэкджека: броски, орлы и решки числом и долей (проценты
// целыми, от всех бросков), сколько подряд выпала одна сторона и рекорд сессии, рёбра; «Начать заново»
function SessionCard({ session: s, failed, restartFailed, busy, onRestart }: SessionProps) {
  // Слово, число и доля не разрываются переносом: «решек 18 (45 %)»
  const pct = (n: number) => `${formatChips(n)} (${percentOf(n, s.throws)} %)`
  return (
    <section className="card coin-session">
      <h2 className="stats-title">Сессия</h2>
      {failed ? (
        <p className="muted">Хранилище недоступно — сессия не сохраняется.</p>
      ) : s.throws === 0 ? (
        <p className="stats-line muted">Сессия только началась</p>
      ) : (
        <>
          <p className="stats-line">
            {`Бросков: ${formatChips(s.throws)} · орлов ${pct(s.heads)} · решек ${pct(s.tails)}`}
          </p>
          <p className="stats-line">
            {`Подряд: ${s.side ? sideCount(s.run, s.side) : 0} · рекорд: ${formatChips(s.bestRun)} · рёбер: ${formatChips(s.edges)}`}
          </p>
        </>
      )}
      {restartFailed && <p className="muted">Не сохранилось — попробуйте ещё раз.</p>}
      {!failed && (
        <div className="choices">
          <button type="button" className="big" disabled={busy} onClick={onRestart}>
            Начать заново
          </button>
        </div>
      )}
    </section>
  )
}

// Значок плитки — маленькая монета
export function CoinIcon() {
  return <span className="coin-icon" />
}
