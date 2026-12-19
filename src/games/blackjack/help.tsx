// Правила блэкджека словами — карточка «Правила» на экране игры (Р-27). Числа — из настроек (src/config.ts):
// текст не врёт после подбора чисел. Правила — Р-08, Р-15; сессия и «Журнал» — Р-24 п. 3–4
import { CardRow } from '../../cards/PlayingCard'
import {
  BLACKJACK_BONUS,
  BLACKJACK_CHIPS,
  BLACKJACK_DEALER_STANDS,
  BLACKJACK_DECKS,
  BLACKJACK_JOURNAL,
  SESSION_GAP_MS,
} from '../../config'
import { formatChips } from '../../wallet'

const HOUR = 60 * 60 * 1000

export function BlackjackRules() {
  const [num, den] = BLACKJACK_BONUS
  return (
    <>
      <p>
        Цель — набрать ближе к 21, чем дилер, и не перебрать: больше 21 — перебор, рука проиграна. Колод в башмаке:{' '}
        {BLACKJACK_DECKS}.
      </p>

      <h3>Очки карт</h3>
      <table className="help-table">
        <tbody>
          <tr>
            <td className="help-sample">
              <CardRow cards={['2c', '9d']} />
            </td>
            <td>2–10 — по числу на карте</td>
          </tr>
          <tr>
            <td className="help-sample">
              <CardRow cards={['Js', 'Qh', 'Kc']} />
            </td>
            <td>J, Q, K — по 10</td>
          </tr>
          <tr>
            <td className="help-sample">
              <CardRow cards={['As', '6h']} />
            </td>
            <td>A (туз) — 11 или 1, как выгодней: здесь «7 / 17»</td>
          </tr>
          <tr>
            <td className="help-sample">
              <CardRow cards={['Ad', 'Ks']} />
            </td>
            <td>туз и десятка первыми двумя картами — блэкджек</td>
          </tr>
        </tbody>
      </table>

      <h3>Ход</h3>
      <ul>
        <li>Ставка — фишками {BLACKJACK_CHIPS.map(formatChips).join(' · ')}, затем «Сдать»: вам две карты, дилеру две, одна из них закрыта.</li>
        <li>«Ещё» — ещё карта; 21 — рука закрыта сама.</li>
        <li>«Хватит» — остановиться.</li>
        <li>«Удвоить» — на первых двух картах: ставка вдвое и ровно одна карта.</li>
        <li>
          «Разделить» — две карты одного ранга (две дамы — да, дама и король — нет): две руки, вторая ставка такая же, каждая
          играется по очереди. Один раз за раунд; тузы после разделения получают по одной карте; туз и десятка после
          разделения — 21, не блэкджек.
        </li>
        <li>Страховки и сдачи нет. После раунда — «Повторить ставку» или «Новая ставка».</li>
      </ul>

      <h3>Дилер</h3>
      <ul>
        <li>
          Открывает закрытую карту и берёт до {BLACKJACK_DEALER_STANDS}: пока меньше — ещё карта, на любых{' '}
          {BLACKJACK_DEALER_STANDS} и выше стоит.
        </li>
        <li>Открытая карта дилера — туз или десятка: он сразу смотрит, нет ли у него блэкджека, — тогда раунд кончен.</li>
      </ul>

      <h3>Выплаты</h3>
      <table className="help-table pay">
        <tbody>
          <tr>
            <td>Блэкджек</td>
            <td>
              {num}:{den}
            </td>
          </tr>
          <tr>
            <td>Выигрыш — ближе к 21 или перебор у дилера</td>
            <td>1:1</td>
          </tr>
          <tr>
            <td>Ничья — ставка назад</td>
            <td>возврат</td>
          </tr>
          <tr>
            <td>Проигрыш, перебор</td>
            <td>0</td>
          </tr>
        </tbody>
      </table>

      <h3>Сессия и «Журнал»</h3>
      <ul>
        <li>
          Под столом — итоги сессии: раунды, победы, поражения, ничьи, блэкджеки, итог в фишках и лучшая серия побед. Сессия
          идёт, пока перерыв не дольше {SESSION_GAP_MS / HOUR} ч; «Начать заново» — новая с этой минуты.
        </li>
        <li>«Журнал» — последние {BLACKJACK_JOURNAL} раундов; касание раунда — его карты и итог каждой руки.</li>
      </ul>
    </>
  )
}
