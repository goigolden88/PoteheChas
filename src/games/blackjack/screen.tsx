// Экран блэкджека: ставка фишками → «Сдать» → «Ещё» / «Хватит» / «Удвоить» / «Разделить» → дилер по карте → итог.
// Ставка снимается при раздаче (bet договора), удвоение и разделение — ещё по ставке (bet), прочие ходы — save,
// итог — finish. Башмак живёт, пока открыт экран (Р-15): вход без раздачи — новый перетасованный.
// Анимации (Р-17, src/anim/) только рисуют: карты летят из башмака (порядок — deal.ts), закрытая карта дилера
// переворачивается, выигрыш вспыхивает; ходы, запись и защита от двойного касания (lock) от них не зависят.
// Под столом — карточка «Сессия» (Р-24 п. 3–4: итоги, «Журнал», «Начать заново»); итог раунда несёт в finish
// счёт для «Статистики» (Р-25 п. 3), сессию и «Журнал» — одной транзакцией с кошельком
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flightsEnd, planFlights } from '../../anim/flights'
import { animTiming, APPEAR, FLASH, GLOW, playFlights, turn } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { CardRow, PlayingCard } from '../../cards/PlayingCard'
import type { Card } from '../../cards/cards'
import {
  ANIM_APPEAR,
  ANIM_CARD_TURN,
  ANIM_WIN_FLASH,
  BLACKJACK_CHIPS,
  BLACKJACK_DEALER_PAUSE,
  SESSION_GAP_MS,
} from '../../config'
import { cryptoRandom } from '../../random'
import { Chips } from '../../screens/Chips'
import { store } from '../../store/db'
import { formatChips } from '../../wallet'
import { freshSession, parseSession, sessionKey, shownSession, type Session } from '../session'
import { journalKey, type GameScreenProps } from '../types'
import { dealerKey, flyingCards, handKey, holeCardTurns } from './deal'
import {
  canDouble,
  canSplit,
  deal,
  dealerStep,
  double,
  EMPTY_BLACKJACK_SESSION,
  handOutcome,
  handValue,
  hit,
  isBlackjack,
  journalRound,
  newShoe,
  parseBlackjackSession,
  parseJournal,
  parseRound,
  roundCards,
  roundCounts,
  roundSummary,
  sessionAfter,
  shoeWithout,
  split,
  stand,
  valueLabel,
  withJournalRound,
  type BlackjackSession,
  type Hand,
  type JournalHand,
  type JournalRound,
  type Outcome,
  type Round,
  type Table,
} from './rules'

const MIN_BET = BLACKJACK_CHIPS[0]
const ID = 'blackjack'

// Сессия и «Журнал» (Р-24 п. 3–4) — читаются при открытии экрана, пишутся вместе с итогом раунда (finish)
type Memo = { session: Session<BlackjackSession> | null; journal: JournalRound[] }

async function loadMemo(): Promise<Memo> {
  const db = await store()
  return {
    session: parseSession(await db.get(sessionKey(ID)), parseBlackjackSession),
    journal: parseJournal(await db.get(journalKey(ID))),
  }
}

// «Журнал» открыт — шаг в истории браузера (поле bjJournal): «Назад» телефона закрывает его, а не экран
const journalInHistory = () => !!(history.state as { bjJournal?: boolean } | null)?.bjJournal

// Первая ставка раздачи — для «Повторить ставку»
const firstBet = (round: Round) => (round.hands[0].doubled ? round.hands[0].bet / 2 : round.hands[0].bet)

export function BlackjackScreen({ balance, saved, bet, save, finish }: GameScreenProps) {
  // Незаконченная раздача: те же карты, ставки и чей ход; башмак — новый, без карт со стола
  const [restored] = useState<Table | null>(() => {
    const round = parseRound(saved)
    return round ? { round, shoe: shoeWithout(roundCards(round), cryptoRandom) } : null
  })
  const [table, setTable] = useState<Table | null>(restored)
  const shoe = useRef<Card[] | null>(null)
  shoe.current ??= restored?.shoe ?? newShoe(cryptoRandom)
  const [amount, setAmount] = useState(0)
  const [lastBet, setLastBet] = useState(() => (restored ? firstBet(restored.round) : 0))
  const [settled, setSettled] = useState(false) // итог раздачи в кошельке
  const [stalled, setStalled] = useState(false) // ход дилера или итог не сохранились — ждём касания
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [memo, setMemo] = useState<Memo | null>(null) // null — ещё читается
  const [memoFailed, setMemoFailed] = useState(false) // не прочиталось — сессия и журнал не пишутся
  const [restartFailed, setRestartFailed] = useState(false)
  const [shownAt, setShownAt] = useState(() => Date.now()) // миг показа сессии: перерыв проверяется от него
  const [journalOpen, setJournalOpen] = useState(false)

  // Сессия и «Журнал» — при открытии экрана (как рекорд серии «Монетки»)
  useEffect(() => {
    let alive = true
    loadMemo().then(
      (m) => {
        if (!alive) return
        setMemo(m)
        setShownAt(Date.now())
      },
      () => {
        if (!alive) return
        setMemo({ session: null, journal: [] })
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

  // «Журнал» — шаг истории: «Назад» телефона закрывает. Перезагрузили с открытым — шаг без журнала
  useEffect(() => {
    if (journalInHistory()) history.replaceState({ ...(history.state as object), bjJournal: false }, '')
    const onPop = () => setJournalOpen(journalInHistory())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  function openJournal() {
    if (!journalInHistory()) history.pushState({ ...(history.state as object | null), bjJournal: true }, '')
    setJournalOpen(true)
  }

  // Анимации: раздача, которую стол уже показал (восстановленная — показана: ничего не летит); null — новая
  const tableEl = useRef<HTMLElement>(null)
  const shown = useRef<Round | null>(restored?.round ?? null)
  const now = table?.round ?? null
  // Что летит, переворачивается ли закрытая карта и когда всё ляжет — раз на каждую новую раздачу «после».
  // Включены ли анимации — тоже на каждую: системное «Уменьшить движение» действует со следующего хода
  const anim = useMemo(() => {
    const motion = motionEnabled()
    if (!now || !motion) return { motion, flights: [], turns: false, land: 0 }
    const flights = planFlights(flyingCards(shown.current, now))
    const turns = holeCardTurns(shown.current, now)
    return { motion, flights, turns, land: Math.max(flightsEnd(flights), turns ? ANIM_CARD_TURN : 0) }
  }, [now])
  useLayoutEffect(() => {
    if (!now || shown.current === now) return
    shown.current = now
    playFlights(tableEl.current, anim.flights)
    if (anim.turns) turn(tableEl.current?.querySelector<HTMLElement>(`[data-fly="${dealerKey(1)}"]`) ?? null, ANIM_CARD_TURN)
  }, [now, anim])

  // Записать ход: extra > 0 — ещё ставка (удвоение, разделение), иначе — сохранение раздачи
  async function apply(next: Table, extra = 0): Promise<boolean> {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    const ok = extra > 0 ? await bet(extra, next.round) : await save(next.round)
    if (ok) {
      shoe.current = next.shoe
      setTable(next)
    }
    lock.current = false
    setBusy(false)
    return ok
  }

  async function dealWith(stake: number) {
    if (stake < MIN_BET || stake > balance || lock.current) return
    lock.current = true
    setBusy(true)
    const next = deal(shoe.current ?? newShoe(cryptoRandom), stake, cryptoRandom)
    if (await bet(stake, next.round)) {
      shown.current = null // новая раздача: все четыре карты летят
      shoe.current = next.shoe
      setTable(next)
      setSettled(false)
      setLastBet(stake)
    }
    lock.current = false
    setBusy(false)
  }

  // Итог раунда: выплата, счёт для «Статистики», сессия и «Журнал» — одной транзакцией (finish). Сессия и журнал
  // не прочитались — итог без них (прочитанное не затирается пустым)
  async function settle(round: Round) {
    if (lock.current || !memo) return
    lock.current = true
    setBusy(true)
    const at = Date.now()
    const summary = roundSummary(round)
    const next: Memo | null = memoFailed
      ? null
      : { session: sessionAfter(memo.session, summary, at), journal: withJournalRound(memo.journal, journalRound(summary, at)) }
    const records = next ? { session: next.session, journal: next.journal } : undefined
    if (await finish({ walletDelta: summary.payout, counts: roundCounts(summary), records })) {
      setSettled(true)
      if (next) {
        setMemo(next)
        setShownAt(at)
      }
    } else setStalled(true)
    lock.current = false
    setBusy(false)
  }

  // «Начать заново» — новая пустая сессия с этой минуты; экран пишет её сам (не ставка и не партия, как настройки
  // игр). Пока пишется итог раунда, не нажимается: запись итога несёт сессию и затёрла бы сброс
  async function restart() {
    if (lock.current || !memo || memoFailed) return
    lock.current = true
    setBusy(true)
    const at = Date.now()
    const session = freshSession(at, EMPTY_BLACKJACK_SESSION)
    try {
      await (await store()).put(sessionKey(ID), session)
      setMemo({ ...memo, session })
      setShownAt(at)
      setRestartFailed(false)
    } catch {
      setRestartFailed(true)
    }
    lock.current = false
    setBusy(false)
  }

  // Ход дилера — по карте с паузой; раздача кончилась — итог в кошелёк (когда сессия и журнал прочитаны)
  useEffect(() => {
    if (!table || busy || stalled) return
    if (table.round.phase === 'dealer') {
      const id = setTimeout(() => {
        void apply(dealerStep(table)).then((ok) => ok || setStalled(true))
      }, BLACKJACK_DEALER_PAUSE)
      return () => clearTimeout(id)
    }
    if (table.round.phase === 'done' && !settled && memo) void settle(table.round)
    // apply и settle — свежие на каждой отрисовке; запуск — по столу и флагам
  }, [table, busy, stalled, settled, memo])

  // Под столом — карточка «Сессия» и окно «Журнал»
  const below = (
    <>
      {memo && (
        <SessionCard
          session={shownSession(memo.session, shownAt, EMPTY_BLACKJACK_SESSION).data}
          failed={memoFailed}
          restartFailed={restartFailed}
          busy={busy}
          onJournal={openJournal}
          onRestart={() => void restart()}
        />
      )}
      {journalOpen && memo && <JournalView rounds={memo.journal} onClose={() => history.back()} />}
    </>
  )

  if (!table) {
    const canDeal = amount >= MIN_BET && amount <= balance
    return (
      <>
        <section className="card">
          <Chips chips={BLACKJACK_CHIPS} amount={amount} max={balance} disabled={busy} onChange={setAmount} />
          {balance < MIN_BET && <p className="muted">Фишек не хватает — нажмите «Пополнить».</p>}
          <div className="choices">
            <button type="button" className="big primary" disabled={!canDeal || busy} onClick={() => void dealWith(amount)}>
              Сдать
            </button>
          </div>
          <p className="muted">Дилер добирает до 17, блэкджек платит 3:2.</p>
        </section>
        {below}
      </>
    )
  }

  const { round } = table
  const open = round.phase !== 'player' // закрытая карта дилера открыта
  const dealerCards = open ? round.dealer : [round.dealer[0], null]
  const dealerValue = valueLabel(open ? round.dealer : [round.dealer[0]])

  const tableView = (
    <section className="card bj-table" ref={tableEl}>
      <div className="bj-dealer">
        <div className="bj-dealer-main">
          <div className="bj-cards">
            <CardRow cards={dealerCards} size="mid" fly={dealerKey} />
          </div>
          <p className="bj-value">Дилер: {dealerValue}</p>
        </div>
        {/* Башмак — стопка рубашек: из него вылетают карты */}
        <span className="bj-shoe" data-fly-origin role="img" aria-label="башмак" />
      </div>

      <div className="bj-hands">
        {round.hands.map((hand, i) => (
          <HandView
            key={i}
            hand={hand}
            fly={handKey(i)}
            title={round.hands.length > 1 ? `Рука ${i + 1}` : 'Вы'}
            active={round.phase === 'player' && i === round.active}
            result={round.phase === 'done' ? handOutcome(hand, round.dealer) : null}
            motion={anim.motion}
            land={anim.land}
          />
        ))}
      </div>

      {round.phase === 'player' && (
        <div className="choices bj-actions">
          <button type="button" className="big" disabled={busy} onClick={() => void apply(hit(table))}>
            Ещё
          </button>
          <button type="button" className="big" disabled={busy} onClick={() => void apply(stand(table))}>
            Хватит
          </button>
          <button
            type="button"
            className="big"
            disabled={busy || !canDouble(round, balance)}
            onClick={() => void apply(double(table), round.hands[round.active].bet)}
          >
            Удвоить
          </button>
          <button
            type="button"
            className="big"
            disabled={busy || !canSplit(round, balance)}
            onClick={() => void apply(split(table), round.hands[round.active].bet)}
          >
            Разделить
          </button>
        </div>
      )}

      {round.phase === 'dealer' && !stalled && <p className="lead">Ход дилера…</p>}

      {stalled && (
        <div className="choices">
          <button type="button" className="big primary" onClick={() => setStalled(false)}>
            Попробовать ещё раз
          </button>
        </div>
      )}

      {round.phase === 'done' && settled && (
        <div className="choices">
          <button
            type="button"
            className="big primary"
            disabled={busy || lastBet < MIN_BET || lastBet > balance}
            onClick={() => void dealWith(lastBet)}
          >
            Повторить ставку {formatChips(lastBet)}
          </button>
          <button
            type="button"
            className="big"
            disabled={busy}
            onClick={() => {
              setTable(null)
              setAmount(0)
            }}
          >
            Новая ставка
          </button>
        </div>
      )}
    </section>
  )

  return (
    <>
      {tableView}
      {below}
    </>
  )
}

// Итог в фишках: плюс — «+» и зелёным, минус — «−» и красным, ноль — без цвета (как в «Статистике»)
function Signed({ n }: { n: number }) {
  if (n > 0) return <b className="gain">+{formatChips(n)}</b>
  if (n < 0) return <b className="loss">{formatChips(n)}</b>
  return <b>0</b>
}

type SessionProps = {
  session: BlackjackSession
  failed: boolean // сессия и журнал не прочитались
  restartFailed: boolean
  busy: boolean
  onJournal: () => void
  onRestart: () => void
}

// Карточка «Сессия» (Р-24 п. 3–4): итоги сессии, «Журнал», «Начать заново»
function SessionCard({ session: s, failed, restartFailed, busy, onJournal, onRestart }: SessionProps) {
  return (
    <section className="card bj-session">
      <h2 className="stats-title">Сессия</h2>
      {failed ? (
        <p className="muted">Хранилище недоступно — сессия и журнал не сохраняются.</p>
      ) : s.rounds === 0 ? (
        <p className="stats-line muted">Сессия только началась</p>
      ) : (
        <>
          <p className="stats-line">
            Раундов: {formatChips(s.rounds)} · победы {formatChips(s.wins)} · поражения {formatChips(s.losses)} · ничьи{' '}
            {formatChips(s.pushes)}
          </p>
          <p className="stats-line">
            Блэкджеков: {formatChips(s.blackjacks)} · итог: <Signed n={s.net} /> · лучшая серия: {formatChips(s.bestStreak)}
          </p>
        </>
      )}
      {restartFailed && <p className="muted">Не сохранилось — попробуйте ещё раз.</p>}
      {!failed && (
        <div className="choices">
          <button type="button" className="big" onClick={onJournal}>
            Журнал
          </button>
          <button type="button" className="big" disabled={busy} onClick={onRestart}>
            Начать заново
          </button>
        </div>
      )}
    </section>
  )
}

const OUTCOME_WORD: Record<Outcome, string> = {
  blackjack: 'блэкджек',
  win: 'победа',
  push: 'ничья',
  lose: 'проигрыш',
  bust: 'перебор',
}

// Строка раунда в «Журнале»: «Ставка 100 · +150 · блэкджек», «Ставка 200 · −200 · перебор · удвоение»;
// после разделения — «разделение» вместо итога руки
function JournalLine({ round }: { round: JournalRound }) {
  const stake = round.hands.reduce((sum, h) => sum + h.bet, 0)
  const words: string[] = []
  if (round.hands.length > 1) words.push('разделение')
  else {
    const [h] = round.hands
    words.push(h.outcome === 'lose' && isBlackjack(round.dealer) ? 'блэкджек у дилера' : OUTCOME_WORD[h.outcome])
  }
  if (round.hands.some((h) => h.doubled)) words.push('удвоение')
  return (
    <>
      Ставка {formatChips(stake)} · <Signed n={round.net} /> · {words.join(' · ')}
    </>
  )
}

// Итог руки в раскрытом раунде
function handResult({ outcome, payout }: JournalHand): string {
  if (outcome === 'blackjack') return `блэкджек, +${formatChips(payout)}`
  if (outcome === 'win') return `победа, +${formatChips(payout)}`
  if (outcome === 'push') return 'ничья — ставка вернулась'
  return outcome === 'bust' ? 'перебор' : 'проигрыш'
}

// «Журнал» (Р-24 п. 4): последние раунды, новый сверху; касание — раскрыть: карты дилера и каждой руки, ставка,
// удвоение, итог руки. Окно поверх экрана — шаг истории: «Назад» телефона и кнопка «Назад» закрывают
function JournalView({ rounds, onClose }: { rounds: JournalRound[]; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(null) // раскрытый раунд — по at
  return (
    <div className="bj-modal" role="dialog" aria-modal="true" aria-labelledby="bj-journal-title">
      <section className="card bj-modal-card">
        <h2 id="bj-journal-title">Журнал</h2>
        {rounds.length === 0 ? (
          <p className="muted">Раундов ещё нет</p>
        ) : (
          <ul className="bj-journal">
            {rounds.map((r, i) => {
              const shown = open === r.at
              return (
                <li key={`${r.at}-${i}`}>
                  <button
                    type="button"
                    className="bj-journal-row"
                    aria-expanded={shown}
                    onClick={() => setOpen(shown ? null : r.at)}
                  >
                    <JournalLine round={r} />
                  </button>
                  {shown && <RoundDetails round={r} />}
                </li>
              )
            })}
          </ul>
        )}
        <div className="choices">
          <button type="button" className="big" onClick={onClose}>
            Назад
          </button>
        </div>
      </section>
    </div>
  )
}

// Раскрытый раунд: дилер и руки — карты малого размера, очки, ставка, удвоение, итог руки
function RoundDetails({ round }: { round: JournalRound }) {
  const many = round.hands.length > 1
  return (
    <div className="bj-journal-detail">
      <div className="bj-journal-hand">
        <p className="bj-value">Дилер: {handValue(round.dealer).total}</p>
        <div className="bj-cards">
          <CardRow cards={round.dealer} size="small" />
        </div>
      </div>
      {round.hands.map((h, i) => (
        <div key={i} className="bj-journal-hand">
          <p className="bj-value">
            {many ? `Рука ${i + 1}` : 'Вы'}: {handValue(h.cards).total}
          </p>
          <div className="bj-cards">
            <CardRow cards={h.cards} size="small" />
          </div>
          <p className="muted bj-bet">
            Ставка {formatChips(h.bet)}
            {h.doubled && ' · удвоена'} · {handResult(h)}
          </p>
        </div>
      ))}
    </div>
  )
}

type Result = ReturnType<typeof handOutcome>

type HandProps = {
  hand: Hand
  fly: (i: number) => string // ключи полёта карт руки
  title: string
  active: boolean
  result: Result | null
  motion: boolean // анимации включены
  land: number // мс, когда лягут карты хода: тогда появляется итог
}

// Рука игрока: карты, очки «7 / 17», ставка; кончилась раздача — итог руки (появляется, когда карты легли;
// выигрыш — вспышкой надписи и свечением руки)
function HandView({ hand, fly, title, active, result, motion, land }: HandProps) {
  const won = !!result && (result.outcome === 'win' || result.outcome === 'blackjack')
  const glow = motion && won
  const cls = ['bj-hand', active && 'active', glow && GLOW].filter(Boolean).join(' ')
  return (
    <div className={cls} style={glow ? animTiming(land, ANIM_WIN_FLASH) : undefined}>
      <div className="bj-cards">
        <CardRow cards={hand.cards} size="mid" fly={fly} />
      </div>
      <p className="bj-value">
        {title}: {valueLabel(hand.cards)}
      </p>
      <p className="muted bj-bet">
        Ставка {formatChips(hand.bet)}
        {hand.doubled && ' · удвоена'}
      </p>
      {result && (
        <p
          className={motion ? `${resultClass(result)} ${won ? FLASH : APPEAR}` : resultClass(result)}
          style={motion ? animTiming(land, won ? ANIM_WIN_FLASH : ANIM_APPEAR) : undefined}
        >
          {resultText(result)}
        </p>
      )}
    </div>
  )
}

function resultText({ outcome, payout }: Result): string {
  if (outcome === 'bust') return 'Перебор'
  if (outcome === 'lose') return 'Ставка проиграна'
  if (outcome === 'push') return 'Ничья — ставка вернулась'
  if (outcome === 'blackjack') return `Блэкджек! +${formatChips(payout)}`
  return `+${formatChips(payout)}`
}

function resultClass({ outcome }: Result): string {
  if (outcome === 'win' || outcome === 'blackjack') return 'lead win'
  if (outcome === 'push') return 'lead'
  return 'lead loss'
}

// Значок плитки — туз пик
export function BlackjackIcon() {
  return <PlayingCard card="As" size="small" />
}
