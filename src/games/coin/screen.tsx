// Экран «Монетки»: ставка → «Орёл» / «Решка» → итог. Ставка снимается сразу (bet), бросок — finish
import { useState } from 'react'
import { COIN_BETS } from '../../config'
import { cryptoRandom } from '../../random'
import { formatChips } from '../../wallet'
import type { GameScreenProps } from '../types'
import { parseCoin, startRound, toss, type CoinState, type Side } from './rules'

type Phase = { at: 'bet' } | { at: 'pick'; round: CoinState } | { at: 'done'; bet: number; landed: Side; payout: number }

const SIDES: [Side, string][] = [
  ['heads', 'Орёл'],
  ['tails', 'Решка'],
]

export function CoinScreen({ balance, saved, bet, finish }: GameScreenProps) {
  const [phase, setPhase] = useState<Phase>(() => {
    const round = parseCoin(saved)
    return round ? { at: 'pick', round } : { at: 'bet' }
  })
  const [chosen, setChosen] = useState<number | 'all'>(COIN_BETS[0])
  const [busy, setBusy] = useState(false)

  // Выбранная ставка; больше баланса — не выбрана
  const amount = chosen === 'all' ? balance : chosen
  const canBet = amount >= 1 && amount <= balance

  async function placeBet() {
    if (!canBet || busy) return
    setBusy(true)
    const round = startRound(amount)
    if (await bet(amount, round)) setPhase({ at: 'pick', round })
    setBusy(false)
  }

  async function pick(side: Side, round: CoinState) {
    if (busy) return
    setBusy(true)
    const result = toss(round, side, cryptoRandom)
    if (await finish({ walletDelta: result.payout })) setPhase({ at: 'done', bet: round.bet, ...result })
    setBusy(false)
  }

  if (phase.at === 'pick') {
    return (
      <section className="card">
        <p className="lead">Ставка {formatChips(phase.round.bet)} · выберите сторону</p>
        <Coin />
        <div className="choices">
          {SIDES.map(([side, label]) => (
            <button key={side} type="button" className="big primary" disabled={busy} onClick={() => void pick(side, phase.round)}>
              {label}
            </button>
          ))}
        </div>
      </section>
    )
  }

  if (phase.at === 'done') {
    const won = phase.payout > 0
    return (
      <section className="card">
        <Coin side={phase.landed} />
        <p className={won ? 'lead win' : 'lead'}>
          {phase.landed === 'heads' ? 'Выпал орёл' : 'Выпала решка'} —{' '}
          {won ? `+${formatChips(phase.payout)}` : 'ставка проиграна'}
        </p>
        <div className="choices">
          <button type="button" className="big primary" onClick={() => setPhase({ at: 'bet' })}>
            Ещё раз
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="card">
      <h2>Ставка</h2>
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
      <div className="choices">
        <button type="button" className="big primary" disabled={!canBet || busy} onClick={() => void placeBet()}>
          {canBet ? `Поставить ${formatChips(amount)}` : 'Поставить'}
        </button>
      </div>
      <p className="muted">Угадали сторону — ставка возвращается вдвое.</p>
    </section>
  )
}

// Монета рисуется кодом: круг с золотым краем; после броска — надпись выпавшей стороны
function Coin({ side }: { side?: Side }) {
  return (
    <div className="coin" aria-hidden="true">
      {side === 'heads' ? 'Орёл' : side === 'tails' ? 'Решка' : '?'}
    </div>
  )
}

// Значок плитки — маленькая монета
export function CoinIcon() {
  return <span className="coin-icon" />
}
