// Блэкджек (Р-08, Р-15): один игрок против дилера, башмак из 4 колод. Чистые функции: раздача, ход → стол.
// Стол — башмак и раздача. Незаконченная партия ('game:blackjack') — только раздача (Round): башмак между входами
// не хранится (Р-15); восстановили раздачу — новый перетасованный башмак без карт со стола (shoeWithout).
import { buildDeck, isCard, type Card } from '../../cards/cards'
import { BLACKJACK_BONUS, BLACKJACK_DEALER_STANDS, BLACKJACK_DECKS, BLACKJACK_JOURNAL, BLACKJACK_RESHUFFLE } from '../../config'
import { shuffle, type RandomBytes } from '../../random'
import { afterRound, type Session } from '../session'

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

// ─── Сводка раунда: сессия, «Журнал», счёт для «Статистики» (Р-24 п. 4, Р-25 п. 3) ──────────────────────────

// Итог раунда по сумме рук: выплата больше ставок раунда — победа, меньше — поражение, равно — ничья
export type RoundResult = 'win' | 'loss' | 'push'

// Рука в «Журнале»: карты, ставка (удвоили — уже вдвое), удвоена ли, итог и выплата руки
export type JournalHand = { cards: Card[]; bet: number; doubled: boolean; outcome: Outcome; payout: number }

// Раунд в «Журнале» ('journal:blackjack'): когда окончен (мс), карты дилера, руки (после разделения — две),
// чистый итог раунда (выплаты минус ставки, бывает минусом)
export type JournalRound = { at: number; dealer: Card[]; hands: JournalHand[]; net: number }

// Сводка окончённой раздачи
export type RoundSummary = {
  result: RoundResult
  stake: number // ставки раунда (с удвоением и разделением)
  payout: number // выплата в кошелёк (walletDelta)
  net: number // payout − stake
  dealer: Card[]
  hands: JournalHand[]
  split: boolean // раунд с разделением
  playerBlackjack: boolean // блэкджек сразу у игрока (после разделения — не блэкджек)
  dealerBlackjack: boolean // блэкджек сразу у дилера
  busts: number // рук с перебором
  doubles: number // удвоенных рук
  doublesNet: number // итог удвоенных рук: выплата минус ставка
}

// Сводка окончённой раздачи (phase 'done') — чистой функцией из рук, карт дилера и выплат handOutcome
export function roundSummary(round: Round): RoundSummary {
  const hands = round.hands.map((h): JournalHand => {
    const { outcome, payout } = handOutcome(h, round.dealer)
    return { cards: h.cards, bet: h.bet, doubled: h.doubled, outcome, payout }
  })
  const stake = roundStake(round)
  const payout = roundPayout(round)
  const doubled = hands.filter((h) => h.doubled)
  const first = round.hands[0]
  return {
    result: payout > stake ? 'win' : payout < stake ? 'loss' : 'push',
    stake,
    payout,
    net: payout - stake,
    dealer: round.dealer,
    hands,
    split: round.hands.length > 1,
    playerBlackjack: round.hands.length === 1 && isBlackjack(first.cards, first.split),
    dealerBlackjack: isBlackjack(round.dealer),
    busts: hands.filter((h) => h.outcome === 'bust').length,
    doubles: doubled.length,
    doublesNet: doubled.reduce((sum, h) => sum + h.payout - h.bet, 0),
  }
}

// Ключи общего счёта блэкджека в counts записи 'stats:blackjack' (Р-25 п. 3; показ — задача «Статистика»):
// win / loss / push — итог раунда (1 у одного); hands — рук в раунде; bust — рук с перебором; блэкджек сразу —
// bjPlayer только у вас, bjDealer только у дилера, bjBoth у обоих; doubles / doublesNet — удвоенных рук и их итог;
// splits / splitsNet — раунд с разделением (1) и его итог. Ключи есть и при нуле
export const BLACKJACK_COUNT = [
  'win',
  'loss',
  'push',
  'hands',
  'bust',
  'bjPlayer',
  'bjDealer',
  'bjBoth',
  'doubles',
  'doublesNet',
  'splits',
  'splitsNet',
] as const

export function roundCounts(s: RoundSummary): Record<(typeof BLACKJACK_COUNT)[number], number> {
  const one = (x: boolean) => (x ? 1 : 0)
  return {
    win: one(s.result === 'win'),
    loss: one(s.result === 'loss'),
    push: one(s.result === 'push'),
    hands: s.hands.length,
    bust: s.busts,
    bjPlayer: one(s.playerBlackjack && !s.dealerBlackjack),
    bjDealer: one(s.dealerBlackjack && !s.playerBlackjack),
    bjBoth: one(s.playerBlackjack && s.dealerBlackjack),
    doubles: s.doubles,
    doublesNet: s.doublesNet,
    splits: one(s.split),
    splitsNet: s.split ? s.net : 0,
  }
}

// Числа сессии блэкджека (data записи 'session:blackjack'): раунды, победы / поражения / ничьи, блэкджеки игрока,
// итог в фишках (выплаты минус ставки), текущая серия побед подряд и лучшая серия сессии
export type BlackjackSession = {
  rounds: number
  wins: number
  losses: number
  pushes: number
  blackjacks: number
  net: number
  streak: number
  bestStreak: number
}

export const EMPTY_BLACKJACK_SESSION: BlackjackSession = {
  rounds: 0,
  wins: 0,
  losses: 0,
  pushes: 0,
  blackjacks: 0,
  net: 0,
  streak: 0,
  bestStreak: 0,
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const isCount = (x: unknown): x is number => isInt(x) && x >= 0

// Числа сессии из записи; не целое (net) или не целое ≥ 0 (прочие) — испорчена: null
export function parseBlackjackSession(data: unknown): BlackjackSession | null {
  if (typeof data !== 'object' || data === null) return null
  const v = data as Partial<Record<keyof BlackjackSession, unknown>>
  const { rounds, wins, losses, pushes, blackjacks, net, streak, bestStreak } = v
  if (!isCount(rounds) || !isCount(wins) || !isCount(losses) || !isCount(pushes) || !isCount(blackjacks)) return null
  if (!isCount(streak) || !isCount(bestStreak) || !isInt(net)) return null
  return { rounds, wins, losses, pushes, blackjacks, net, streak, bestStreak }
}

// Числа сессии после раунда; серия — побед подряд: поражение и ничья её обрывают
export function addRoundToSession(data: BlackjackSession, s: RoundSummary): BlackjackSession {
  const won = s.result === 'win'
  const streak = won ? data.streak + 1 : 0
  return {
    rounds: data.rounds + 1,
    wins: data.wins + (won ? 1 : 0),
    losses: data.losses + (s.result === 'loss' ? 1 : 0),
    pushes: data.pushes + (s.result === 'push' ? 1 : 0),
    blackjacks: data.blackjacks + (s.playerBlackjack ? 1 : 0),
    net: data.net + s.net,
    streak,
    bestStreak: Math.max(data.bestStreak, streak),
  }
}

// (прежняя сессия, сводка, now) → новая: перерыв дольше 2 ч — раунд начинает новую (session.ts)
export function sessionAfter(prev: Session<BlackjackSession> | null, s: RoundSummary, now: number): Session<BlackjackSession> {
  return afterRound(prev, now, EMPTY_BLACKJACK_SESSION, (data) => addRoundToSession(data, s))
}

// Раунд для «Журнала»
export function journalRound(s: RoundSummary, at: number): JournalRound {
  return { at, dealer: s.dealer, hands: s.hands, net: s.net }
}

// «Журнал» с новым раундом первым; больше BLACKJACK_JOURNAL — самый старый вытесняется
export function withJournalRound(journal: JournalRound[], round: JournalRound): JournalRound[] {
  return [round, ...journal].slice(0, BLACKJACK_JOURNAL)
}

const OUTCOMES: readonly Outcome[] = ['bust', 'lose', 'push', 'win', 'blackjack']

function parseJournalHand(value: unknown): JournalHand | null {
  if (typeof value !== 'object' || value === null) return null
  const { cards, bet, doubled, outcome, payout } = value as Partial<Record<keyof JournalHand, unknown>>
  if (!isCards(cards) || cards.length < 2) return null
  if (!isInt(bet) || bet < 1 || !isCount(payout) || !isBool(doubled)) return null
  if (!OUTCOMES.includes(outcome as Outcome)) return null
  return { cards, bet, doubled, outcome: outcome as Outcome, payout }
}

function parseJournalRound(value: unknown): JournalRound | null {
  if (typeof value !== 'object' || value === null) return null
  const { at, dealer, hands, net } = value as Partial<Record<keyof JournalRound, unknown>>
  if (!isCount(at) || !isCards(dealer) || dealer.length < 2 || !isInt(net)) return null
  if (!Array.isArray(hands) || hands.length < 1 || hands.length > 2) return null
  const parsed = hands.map(parseJournalHand)
  if (parsed.some((h) => h === null)) return null
  const ok = parsed as JournalHand[]
  // Итог раунда сходится с руками: выплаты минус ставки
  if (net !== ok.reduce((sum, h) => sum + h.payout - h.bet, 0)) return null
  return { at, dealer, hands: ok, net }
}

// «Журнал» из 'journal:blackjack': испорченные раунды отбрасываются, больше BLACKJACK_JOURNAL — обрезается
export function parseJournal(value: unknown): JournalRound[] {
  if (!Array.isArray(value)) return []
  return value
    .map(parseJournalRound)
    .filter((r): r is JournalRound => r !== null)
    .slice(0, BLACKJACK_JOURNAL)
}
