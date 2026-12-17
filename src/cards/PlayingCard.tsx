import { cardFace, type Card } from './cards'

// Карта лицом или рубашкой (null). Лицо — ранг и масть строкой по центру белой карты; черви и бубны — красные.
// size: small — в строке истории, mid — в руке, big — крупно (одна карта на экране). Стили — .playing-card в styles.css.
//
// Источник: Magic_Fishki, main b54cce7 — PlayingCard из src/screens/PokerRoom.tsx:1236 (вид «Крупное», колода
// в две масти цветом); личного «Вида стола», анимации раздачи и пометок покера здесь нет (копия, Ш-219 Штаба).
// fly — ключ полёта (data-fly): по нему карту находит модуль анимаций (src/anim/fly.ts, Р-17).
export type CardSize = 'small' | 'mid' | 'big'

export function PlayingCard(props: { card: Card | null; size?: CardSize; fly?: string }) {
  const { card, size, fly } = props
  const f = card === null ? null : cardFace(card)
  const cls = ['playing-card', size, !f && 'back', f?.red && 'red'].filter(Boolean).join(' ')
  if (!f) return <span className={cls} data-fly={fly} aria-label="карта рубашкой" />
  return (
    <span className={cls} data-fly={fly}>
      {f.rank}
      {f.suit}
    </span>
  )
}

// Ряд карт. fly — ключи полёта карт по порядку (нет — карты не летают)
export function CardRow(props: { cards: (Card | null)[]; size?: CardSize; fly?: (i: number) => string }) {
  return (
    <span className="card-row">
      {props.cards.map((c, i) => (
        <PlayingCard key={i} card={c} size={props.size} fly={props.fly?.(i)} />
      ))}
    </span>
  )
}
