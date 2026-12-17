// Экран блэкджека: ставка фишками → «Сдать» → «Ещё» / «Хватит» / «Удвоить» / «Разделить» → дилер по карте → итог.
// Ставка снимается при раздаче (bet договора), удвоение и разделение — ещё по ставке (bet), прочие ходы — save,
// итог — finish. Башмак живёт, пока открыт экран (Р-15): вход без раздачи — новый перетасованный.
// Анимации (Р-17, src/anim/) только рисуют: карты летят из башмака (порядок — deal.ts), закрытая карта дилера
// переворачивается, выигрыш вспыхивает; ходы, запись и защита от двойного касания (lock) от них не зависят
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flightsEnd, planFlights } from '../../anim/flights'
import { animTiming, APPEAR, FLASH, GLOW, playFlights, turn } from '../../anim/fly'
import { motionEnabled } from '../../anim/motion'
import { CardRow, PlayingCard } from '../../cards/PlayingCard'
import type { Card } from '../../cards/cards'
import { ANIM_APPEAR, ANIM_CARD_TURN, ANIM_WIN_FLASH, BLACKJACK_CHIPS, BLACKJACK_DEALER_PAUSE } from '../../config'
import { cryptoRandom } from '../../random'
import { Chips } from '../../screens/Chips'
import { formatChips } from '../../wallet'
import type { GameScreenProps } from '../types'
import { dealerKey, flyingCards, handKey, holeCardTurns } from './deal'
import {
  canDouble,
  canSplit,
  deal,
  dealerStep,
  double,
  handOutcome,
  hit,
  newShoe,
  parseRound,
  roundCards,
  roundPayout,
  shoeWithout,
  split,
  stand,
  valueLabel,
  type Hand,
  type Round,
  type Table,
} from './rules'

const MIN_BET = BLACKJACK_CHIPS[0]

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

  async function settle(round: Round) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    if (await finish({ walletDelta: roundPayout(round) })) setSettled(true)
    else setStalled(true)
    lock.current = false
    setBusy(false)
  }

  // Ход дилера — по карте с паузой; раздача кончилась — итог в кошелёк
  useEffect(() => {
    if (!table || busy || stalled) return
    if (table.round.phase === 'dealer') {
      const id = setTimeout(() => {
        void apply(dealerStep(table)).then((ok) => ok || setStalled(true))
      }, BLACKJACK_DEALER_PAUSE)
      return () => clearTimeout(id)
    }
    if (table.round.phase === 'done' && !settled) void settle(table.round)
    // apply и settle — свежие на каждой отрисовке; запуск — по столу и флагам
  }, [table, busy, stalled, settled])

  if (!table) {
    const canDeal = amount >= MIN_BET && amount <= balance
    return (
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
    )
  }

  const { round } = table
  const open = round.phase !== 'player' // закрытая карта дилера открыта
  const dealerCards = open ? round.dealer : [round.dealer[0], null]
  const dealerValue = valueLabel(open ? round.dealer : [round.dealer[0]])

  return (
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
