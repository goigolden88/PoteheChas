// Какие карты блэкджека летят из башмака и в каком порядке (Р-17) — чистые функции раздачи «до» и «после» хода.
// Анимация только рисует: правила (rules.ts), запись раздачи и порядок карт из башмака не меняются.
// Ключ карты на столе (data-fly): дилер — 'd-<номер>', рука — 'h<рука>-<номер>'.
import type { Round } from './rules'

export const dealerKey = (i: number) => `d-${i}`
export const handKey = (hand: number) => (i: number) => `h${hand}-${i}`

// Ключи новых карт по порядку полёта; before — раздача до хода, null — новая раздача.
// «Сдать» — игрок, дилер, игрок, дилер (рубашкой). «Ещё» и «Удвоить» — одна карта в руку. «Разделить» — вторая
// карта первой руки, потом второй (в правилах они приходят сразу). Дилер — по карте за шаг.
// Та же раздача (восстановили после закрытия) — пусто: карты уже лежат
export function flyingCards(before: Round | null, after: Round): string[] {
  if (before === null) return dealOrder(after)
  const keys: string[] = []
  after.hands.forEach((hand, h) => {
    // После разделения у руки своя вторая карта; до — у первой руки было две, у второй не было ни одной
    const had = before.hands.length === after.hands.length ? (before.hands[h]?.cards.length ?? 0) : 1
    for (let i = had; i < hand.cards.length; i++) keys.push(handKey(h)(i))
  })
  for (let i = before.dealer.length; i < after.dealer.length; i++) keys.push(dealerKey(i))
  return keys
}

// Новая раздача — по кругу: каждой руке по карте, потом дилеру; и так, пока у всех не кончатся
function dealOrder(round: Round): string[] {
  const keys: string[] = []
  const most = Math.max(round.dealer.length, ...round.hands.map((h) => h.cards.length))
  for (let i = 0; i < most; i++) {
    round.hands.forEach((hand, h) => {
      if (i < hand.cards.length) keys.push(handKey(h)(i))
    })
    if (i < round.dealer.length) keys.push(dealerKey(i))
  }
  return keys
}

// Закрытая карта дилера открывается: ход ушёл от игрока (к дилеру или раздача кончилась)
export function holeCardTurns(before: Round | null, after: Round): boolean {
  return before !== null && before.phase === 'player' && after.phase !== 'player'
}
