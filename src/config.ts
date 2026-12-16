// Числа игр в одном месте (CLAUDE.md, «Фишки — целыми»): кошелёк, ставки и выплаты.
// Подбираются после проб человека — правка здесь, а не по коду.

// Кошелёк (Р-05): старт и «Пополнить» — до этой суммы; кнопка видна, пока баланс ниже
export const START_CHIPS = 1000

// «Монетка» (проба договора, Р-14): ставки кнопками и выплата — возврат ставки вдвое (1:1)
export const COIN_BETS = [10, 50, 100]
export const COIN_PAYOUT = 2

// Блэкджек (Р-08, Р-15): фишки ставки (ставка кратна меньшей), башмак, перетасовка, дилер, выплата блэкджека
export const BLACKJACK_CHIPS = [10, 50, 100, 500]
export const BLACKJACK_DECKS = 4 // колод в башмаке: 208 карт
export const BLACKJACK_RESHUFFLE = 52 // в башмаке меньше — перетасовка перед раздачей (четверть башмака)
export const BLACKJACK_DEALER_STANDS = 17 // дилер берёт, пока меньше; на любых 17 (и «мягких») стоит
export const BLACKJACK_BONUS = [3, 2] // блэкджек 3:2 — ставка + ⌊ставка · 3 / 2⌋
export const BLACKJACK_DEALER_PAUSE = 500 // мс между картами дилера на экране

// Рулетка (Р-07, Р-16): номиналы фишек — те же, что у блэкджека; вращение колеса; сколько выпавших чисел видно.
// Выплаты — правила игры, таблицей в src/games/roulette/rules.ts
export const ROULETTE_CHIPS = BLACKJACK_CHIPS
export const ROULETTE_SPIN_MS = 3000 // вращение колеса, мс
export const ROULETTE_TURNS = 5 // полных оборотов за вращение
export const ROULETTE_HISTORY = 20 // последних выпавших чисел над полем
