// Блэкджек (Р-08, Р-15): один игрок против дилера, башмак из 4 колод. Чистые функции: раздача, ход → стол.
// Стол — башмак и раздача. Незаконченная партия ('game:blackjack') — только раздача (Round): башмак между входами
// не хранится (Р-15); восстановили раздачу — новый перетасованный башмак без карт со стола (shoeWithout).
import { buildDeck, isCard, type Card } from '../../cards/cards'
import { BLACKJACK_BONUS, BLACKJACK_DEALER_STANDS, BLACKJACK_DECKS, BLACKJACK_RESHUFFLE } from '../../config'
import { shuffle, type RandomBytes } from '../../random'

export type Hand = {
  cards: Card[]
  bet: number // ставка руки; удвоили — уже вдвое
  doubled: boolean
  split: boolean // рука после разделения: 21 на двух картах — не блэкджек
  done: boolean // рука закрыта: «Хватит», перебор, 21, удвоение, разделённые тузы
}

// player — ход игрока, dealer — дилер открыл закрытую и добирает, done — раздача кончена, пора платить
export type Phase = 'player' | 'dealer' | 'done'

export type Round = {
  hands: Hand[] // одна, после разделения — две
  active: number // рука, которая ходит
  dealer: Card[] // [открытая, закрытая, добор…]
  phase: Phase
}

export type Table = { shoe: Card[]; round: Round }

export type Outcome = 'bust' | 'lose' | 'push' | 'win' | 'blackjack'

// ─── Башмак ─────────────────────────────────────────────────────────────────

// Полный башмак по порядку: 4 колоды, 208 карт
export function fullShoe(): Card[] {
  return Array.from({ length: BLACKJACK_DECKS }, buildDeck).flat()
}

// Новый перетасованный башмак
export function newShoe(random: RandomBytes): Card[] {
  return shuffle(fullShoe(), random)
}

// Башмак перед раздачей: меньше четверти — новый перетасованный, иначе тот же
export function readyShoe(shoe: Card[], random: RandomBytes): Card[] {
  return shoe.length < BLACKJACK_RESHUFFLE ? newShoe(random) : shoe
}

// Перетасованный башмак без карт, что лежат на столе (восстановленная раздача)
export function shoeWithout(cards: Card[], random: RandomBytes): Card[] {
  const rest = fullShoe()
  for (const c of cards) {
    const i = rest.indexOf(c)
    if (i >= 0) rest.splice(i, 1)
  }
  return shuffle(rest, random)
}

// Все карты раздачи на столе
export function roundCards(round: Round): Card[] {
  return [...round.hands.flatMap((h) => h.cards), ...round.dealer]
}

// Верхняя карта башмака. Пустым он не бывает: раздача начинается с 52 и больше, а берёт меньше
function draw(shoe: Card[]): [Card, Card[]] {
  if (shoe.length === 0) throw new Error('башмак пуст')
  return [shoe[0], shoe.slice(1)]
}

// ─── Очки ───────────────────────────────────────────────────────────────────

// Очки карты: 2–10 по номиналу, картинки — 10, туз — 11 (handValue сбавит до 1)
export function cardPoints(card: Card): number {
  const r = card[0]
  if (r === 'A') return 11
  if ('TJQK'.includes(r)) return 10
  return Number(r)
}

// Очки руки: total — лучшие (тузы по 11, пока не перебор), soft — один туз ещё считается за 11
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0
  let elevens = 0
  for (const c of cards) {
    total += cardPoints(c)
    if (c[0] === 'A') elevens++
  }
  while (total > 21 && elevens > 0) {
    total -= 10
    elevens--
  }
  return { total, soft: elevens > 0 }
}

// Очки на экране: «мягкая» до 21 — двумя числами «7 / 17», иначе одним
export function valueLabel(cards: Card[]): string {
  const { total, soft } = handValue(cards)
  return soft && total < 21 ? `${total - 10} / ${total}` : String(total)
}

export function isBust(cards: Card[]): boolean {
  return handValue(cards).total > 21
}

// Блэкджек: туз и десятка первыми двумя картами, не после разделения
export function isBlackjack(cards: Card[], split = false): boolean {
  return !split && cards.length === 2 && handValue(cards).total === 21
}

// Дилер смотрит закрытую карту, только если открытая — туз или десятка
export function dealerPeeks(up: Card): boolean {
  return cardPoints(up) >= 10
}

// ─── Раздача и ходы ─────────────────────────────────────────────────────────

// Раздача: перед ней башмак готовится (readyShoe), посреди раздачи не тасуется. Карты по кругу: игроку, дилеру
// (открытая), игроку, дилеру (рубашкой). Блэкджек у дилера (подсмотр) или у игрока — раздача кончена сразу
export function deal(shoe: Card[], bet: number, random: RandomBytes): Table {
  let rest = readyShoe(shoe, random)
  const take = () => {
    const [c, r] = draw(rest)
    rest = r
    return c
  }
  const p1 = take()
  const d1 = take()
  const p2 = take()
  const d2 = take()
  const hand: Hand = { cards: [p1, p2], bet, doubled: false, split: false, done: false }
  const dealer = [d1, d2]
  const over = (dealerPeeks(d1) && isBlackjack(dealer)) || isBlackjack(hand.cards)
  if (over) hand.done = true
  return { shoe: rest, round: { hands: [hand], active: 0, dealer, phase: over ? 'done' : 'player' } }
}

// Следующая незакрытая рука; все закрыты — ход дилера, а если все с перебором — дилер не добирает
function advance(round: Round): Round {
  const next = round.hands.findIndex((h) => !h.done)
  if (next >= 0) return { ...round, active: next }
  const allBust = round.hands.every((h) => isBust(h.cards))
  return { ...round, phase: allBust ? 'done' : 'dealer' }
}

// Рука после новой карты: перебор или 21 — закрыта сама
function settleHand(hand: Hand): Hand {
  return handValue(hand.cards).total >= 21 ? { ...hand, done: true } : hand
}

function withHand(round: Round, hand: Hand): Round {
  const hands = round.hands.map((h, i) => (i === round.active ? hand : h))
  return advance({ ...round, hands })
}

function activeHand(round: Round): Hand | null {
  return round.phase === 'player' ? (round.hands[round.active] ?? null) : null
}

// «Ещё» — карта в руку
export function hit(t: Table): Table {
  const hand = activeHand(t.round)
  if (!hand) return t
  const [c, shoe] = draw(t.shoe)
  return { shoe, round: withHand(t.round, settleHand({ ...hand, cards: [...hand.cards, c] })) }
}

// «Хватит» — следующая рука или ход дилера
export function stand(t: Table): Table {
  const hand = activeHand(t.round)
  if (!hand) return t
  return { ...t, round: withHand(t.round, { ...hand, done: true }) }
}

const splitAces = (hand: Hand) => hand.split && hand.cards[0][0] === 'A'

// «Удвоить» — на двух картах руки (после разделения — тоже, кроме тузов) и если в кошельке хватает на ставку
export function canDouble(round: Round, balance: number): boolean {
  const hand = activeHand(round)
  return !!hand && hand.cards.length === 2 && !splitAces(hand) && balance >= hand.bet
}

// «Удвоить» — ставка вдвое, ровно одна карта, рука закрыта. Вторую ставку снимает экран (bet договора)
export function double(t: Table): Table {
  const hand = activeHand(t.round)
  if (!hand || hand.cards.length !== 2 || splitAces(hand)) return t
  const [c, shoe] = draw(t.shoe)
  const next: Hand = { ...hand, cards: [...hand.cards, c], bet: hand.bet * 2, doubled: true, done: true }
  return { shoe, round: withHand(t.round, next) }
}

// «Разделить» — один раз, две карты одного ранга (две дамы — да, дама и король — нет), хватает на вторую ставку
export function canSplit(round: Round, balance: number): boolean {
  const hand = activeHand(round)
  return (
    !!hand && round.hands.length === 1 && hand.cards.length === 2 && hand.cards[0][0] === hand.cards[1][0] && balance >= hand.bet
  )
}

// «Разделить» — две руки по карте, вторая ставка той же величины (снимает экран); каждая рука добирает по карте.
// Тузы — по одной карте и закрыты; 21 после добора — рука закрыта сама (не блэкджек)
export function split(t: Table): Table {
  const hand = activeHand(t.round)
  if (!hand || t.round.hands.length !== 1 || hand.cards.length !== 2 || hand.cards[0][0] !== hand.cards[1][0]) return t
  const [c1, s1] = draw(t.shoe)
  const [c2, shoe] = draw(s1)
  const aces = hand.cards[0][0] === 'A'
  const make = (first: Card, second: Card): Hand => {
    const h: Hand = { cards: [first, second], bet: hand.bet, doubled: false, split: true, done: aces }
    return settleHand(h)
  }
  const hands = [make(hand.cards[0], c1), make(hand.cards[1], c2)]
  return { shoe, round: advance({ ...t.round, hands, active: 0 }) }
}

// Ход дилера по шагу (экран — с паузой): меньше 17 — карта; 17 и больше (и «мягкие») — раздача кончена
export function dealerStep(t: Table): Table {
  if (t.round.phase !== 'dealer') return t
  let { shoe } = t
  let dealer = t.round.dealer
  if (handValue(dealer).total < BLACKJACK_DEALER_STANDS) {
    const [c, rest] = draw(shoe)
    shoe = rest
    dealer = [...dealer, c]
  }
  const phase: Phase = handValue(dealer).total >= BLACKJACK_DEALER_STANDS ? 'done' : 'dealer'
  return { shoe, round: { ...t.round, dealer, phase } }
}

// Ход дилера целиком
export function playDealer(t: Table): Table {
  let cur = t
  while (cur.round.phase === 'dealer') cur = dealerStep(cur)
  return cur
}

// ─── Выплаты ────────────────────────────────────────────────────────────────

// Выплата блэкджека 3:2 — ставка + полторы ставки, целым вниз
export function blackjackPayout(bet: number): number {
  const [num, den] = BLACKJACK_BONUS
  return bet + Math.floor((bet * num) / den)
}

// Итог руки против дилера и выплата в кошелёк: проигрыш — 0, ничья — ставка, выигрыш — две ставки,
// блэкджек — ставка + ⌊1,5 ставки⌋, блэкджек против блэкджека — ничья
export function handOutcome(hand: Hand, dealer: Card[]): { outcome: Outcome; payout: number } {
  const player = handValue(hand.cards).total
  if (player > 21) return { outcome: 'bust', payout: 0 }
  const dealerBj = isBlackjack(dealer)
  if (isBlackjack(hand.cards, hand.split)) {
    return dealerBj ? { outcome: 'push', payout: hand.bet } : { outcome: 'blackjack', payout: blackjackPayout(hand.bet) }
  }
  if (dealerBj) return { outcome: 'lose', payout: 0 }
  const d = handValue(dealer).total
  if (d > 21 || player > d) return { outcome: 'win', payout: hand.bet * 2 }
  if (player === d) return { outcome: 'push', payout: hand.bet }
  return { outcome: 'lose', payout: 0 }
}

// Выплата раздачи — сумма по рукам (walletDelta для finish)
export function roundPayout(round: Round): number {
  return round.hands.reduce((sum, h) => sum + handOutcome(h, round.dealer).payout, 0)
}

// Сумма ставок раздачи
export function roundStake(round: Round): number {
  return round.hands.reduce((sum, h) => sum + h.bet, 0)
}

// ─── Сохранённая раздача ────────────────────────────────────────────────────

const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isCards = (x: unknown): x is Card[] => Array.isArray(x) && x.every(isCard)

function parseHand(value: unknown): Hand | null {
  if (typeof value !== 'object' || value === null) return null
  const { cards, bet, doubled, split, done } = value as Partial<Hand>
  if (!isCards(cards) || cards.length < 1) return null
  if (typeof bet !== 'number' || !Number.isInteger(bet) || bet < 1) return null
  if (!isBool(doubled) || !isBool(split) || !isBool(done)) return null
  return { cards, bet, doubled, split, done }
}

// Раздача из 'game:blackjack'; испорчена — null
export function parseRound(value: unknown): Round | null {
  if (typeof value !== 'object' || value === null) return null
  const { hands, active, dealer, phase } = value as Partial<Record<keyof Round, unknown>>
  if (!Array.isArray(hands) || hands.length < 1 || hands.length > 2) return null
  const parsed = hands.map(parseHand)
  if (parsed.some((h) => h === null)) return null
  if (typeof active !== 'number' || !Number.isInteger(active) || active < 0 || active >= hands.length) return null
  if (!isCards(dealer) || dealer.length < 2) return null
  if (phase !== 'player' && phase !== 'dealer' && phase !== 'done') return null
  return { hands: parsed as Hand[], active, dealer, phase }
}
