import type { GameModule, GameScreenProps } from '../games/types'
import { canRefill, formatChips, type Wallet } from '../wallet'
import { SAVE_FAILED } from './Home'

type Props = Omit<GameScreenProps, 'balance'> & {
  game: GameModule
  wallet: Wallet
  failed: boolean
  onRefill: () => void
  onLeave: () => void
}

// Экран игры: шапка «← Игры», баланс, «Пополнить»; ниже — экран модуля
export function GameHost({ game, wallet, failed, onRefill, onLeave, ...props }: Props) {
  const Screen = game.Screen
  return (
    <main className="screen">
      <header className="game-bar">
        <button type="button" onClick={onLeave}>
          ← Игры
        </button>
        <span className="game-balance">
          Фишки: <b>{formatChips(wallet.balance)}</b>
        </span>
        {canRefill(wallet) && (
          <button type="button" className="primary" onClick={onRefill}>
            Пополнить
          </button>
        )}
      </header>
      <h1>
        {game.title}
        {game.note && <span className="muted title-note"> · {game.note}</span>}
      </h1>
      {failed && (
        <p className="error" role="alert">
          {SAVE_FAILED}
        </p>
      )}
      <Screen balance={wallet.balance} {...props} />
    </main>
  )
}
