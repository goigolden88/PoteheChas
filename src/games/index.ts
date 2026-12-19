// Список игр (Р-12): GAMES — сделанные, в порядке плиток; SOON — ещё не сделанные («скоро · этап N»).
// Сделана игра — её строка уходит из SOON, в GAMES — строка модуля
import { BlackjackRules } from './blackjack/help'
import { BlackjackIcon, BlackjackScreen } from './blackjack/screen'
import { CoinRules } from './coin/help'
import { CoinIcon, CoinScreen } from './coin/screen'
import { RouletteRules } from './roulette/help'
import { RouletteIcon, RouletteScreen } from './roulette/screen'
import { TreasureRules } from './treasure/help'
import { TreasureIcon, TreasureScreen } from './treasure/screen'
import type { GameModule } from './types'

export type Soon = { icon: string; title: string; stage: string }

export const SOON: Soon[] = [{ icon: '●', title: 'Катись, фишка', stage: 'этап 4' }]

// rules — правила игры для карточки «Правила» на её экране (Р-27), обязательно: игра без правил не соберётся
export const GAMES: GameModule[] = [
  { id: 'roulette', title: 'Рулетка', icon: RouletteIcon, rules: RouletteRules, kind: 'casino', Screen: RouletteScreen },
  { id: 'blackjack', title: 'Блэкджек', icon: BlackjackIcon, rules: BlackjackRules, kind: 'casino', Screen: BlackjackScreen },
  {
    id: 'treasure',
    title: 'Кладоискатель',
    icon: TreasureIcon,
    rules: TreasureRules,
    kind: 'earn',
    better: 'less',
    Screen: TreasureScreen,
  },
  { id: 'coin', title: 'Монетка', icon: CoinIcon, rules: CoinRules, kind: 'casino', Screen: CoinScreen },
]

export function gameById(id: string): GameModule | undefined {
  return GAMES.find((g) => g.id === id)
}
