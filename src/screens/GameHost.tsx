import type { ReactNode } from 'react'
import { motionEnabled } from '../anim/motion'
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

// Экран игры: шапка «← Игры», баланс, «Пополнить»; название и карточка «Правила»; ниже — экран модуля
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
      <RulesCard rules={game.rules} />
      {failed && (
        <p className="error" role="alert">
          {SAVE_FAILED}
        </p>
      )}
      <Screen balance={wallet.balance} {...props} />
    </main>
  )
}

// Карточка «Правила» (Р-27): родной <details> — свёрнута одной строкой, касание раскрывает (клавиатура и чтение
// с экрана — даром). Раскрыта или нет — не хранится: снова открыли игру — свёрнута. Стрелка нарисована кодом и
// поворачивается при раскрытии; анимации выключены — без перехода. Текст правил — help.tsx игры
function RulesCard({ rules }: { rules: () => ReactNode }) {
  return (
    <details className={motionEnabled() ? 'card help' : 'card help still'}>
      <summary>
        <span>Правила</span>
        <svg className="help-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </summary>
      <div className="help-body">{rules()}</div>
    </details>
  )
}
