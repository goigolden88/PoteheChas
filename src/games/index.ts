// Список игр (Р-12): GAMES — сделанные, в порядке плиток; SOON — ещё не сделанные («скоро · этап N»).
// Сделана игра — её строка уходит из SOON, в GAMES — строка модуля
import { CoinIcon, CoinScreen } from './coin/screen'
import type { GameModule } from './types'

export type Soon = { icon: string; title: string; stage: string }

export const SOON: Soon[] = [
  { icon: '♠', title: 'Блэкджек', stage: 'этап 2' },
  { icon: '◎', title: 'Рулетка', stage: 'этап 2' },
  { icon: '⛏', title: 'Кладоискатель', stage: 'этап 3' },
  { icon: '●', title: 'Катись, фишка', stage: 'этап 4' },
]

export const GAMES: GameModule[] = [
  { id: 'coin', title: 'Монетка', note: 'проба', icon: CoinIcon, kind: 'casino', Screen: CoinScreen },
]

export function gameById(id: string): GameModule | undefined {
  return GAMES.find((g) => g.id === id)
}
