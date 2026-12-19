// Правила рулетки словами — карточка «Правила» на экране игры (Р-27). Числа — из настроек и таблицы выплат
// (PAYOUTS), надписи зеро — zeroText правил: текст не врёт после подбора чисел. Правила — Р-07, Р-16, Р-24 п. 1
import { ROULETTE_CHIPS, ROULETTE_HISTORY } from '../../config'
import { formatChips } from '../../wallet'
import { colorOf, PAYOUTS, WHEEL, zeroText } from './rules'

const pay = (n: number) => `${n}:1`

// Шарики чисел тем же видом, что «Выпадало» над полем
function Balls({ numbers }: { numbers: number[] }) {
  return (
    <span className="rl-balls">
      {numbers.map((n) => (
        <span key={n} className={`rl-ball rl-c-${colorOf(n)}`}>
          {n}
        </span>
      ))}
    </span>
  )
}

export function RouletteRules() {
  const chip = ROULETTE_CHIPS[0]
  const rows: [string, number][] = [
    ['Одно число', PAYOUTS.straight],
    ['Два соседних числа', PAYOUTS.split],
    ['Ряд из трёх', PAYOUTS.street],
    ['Квадрат из четырёх', PAYOUTS.corner],
    ['Шесть — два ряда', PAYOUTS.line],
    ['Дюжина, колонка «2:1»', PAYOUTS.dozen],
    ['Красное · чёрное, чёт · нечет, 1–18 · 19–36', PAYOUTS.red],
  ]
  return (
    <>
      <p>
        Европейская рулетка, одно зеро: {WHEEL.length} чисел — от 1 до 36 и 0. Угадайте, где остановится шарик.
      </p>
      <table className="help-table">
        <tbody>
          <tr>
            <td className="help-sample">
              <Balls numbers={[0]} />
            </td>
            <td>зеро — зелёное</td>
          </tr>
          <tr>
            <td className="help-sample">
              <Balls numbers={[32, 15]} />
            </td>
            <td>остальные — красные и чёрные</td>
          </tr>
        </tbody>
      </table>

      <h3>Как ставить</h3>
      <ul>
        <li>Выберите фишку ({ROULETTE_CHIPS.map(formatChips).join(' · ')}) и коснитесь поля — фишка ляжет на ставку; ещё касание — ещё фишка.</li>
        <li>
          «Чисел в ставке» 1 · 2 · 3 · 4 · 6: «1» — касание числа; «2» — число и соседнее; «3» — ряд из трёх; «4» — число и
          число наискосок; «6» — число и число соседнего ряда. В ставке из двух касаний снова то же число — отмена.
        </li>
        <li>Под полем — колонки «2:1», дюжины, 1–18 и 19–36, чёт и нечет, красное и чёрное.</li>
        <li>«Убрать» — снять все ставки, «Повторить» — ставки прошлого вращения, «Удвоить» — всё на поле вдвое.</li>
        <li>
          «Крутить» — окно «Ваши ставки» для проверки, затем ставки сняты с кошелька и колесо крутится; касание колеса —
          сразу итог.
        </li>
      </ul>

      <h3>Выплаты</h3>
      <table className="help-table pay">
        <tbody>
          {rows.map(([what, n]) => (
            <tr key={what}>
              <td>{what}</td>
              <td>{pay(n)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        Выигрыш — ставка назад и ещё ставка × выплата: {formatChips(chip)} на число — {formatChips(chip * (PAYOUTS.straight + 1))}.
      </p>

      <h3>Зеро</h3>
      <ul>
        <li>
          Выпало 0 — проигрывают все ставки, кроме накрывших 0: само зеро, «0 и 1», «0, 1, 2», «0, 1, 2, 3» и такие же с 2 и 3.
          Красное, чёт, дюжины и другие ставки под полем проигрывают.
        </li>
        <li>
          Зеро празднуется фейерверком: накрыли 0 — «{zeroText({ '0': 1 })}», нет — «{zeroText({})}». Касание — фейерверк
          уходит.
        </li>
      </ul>

      <h3>Ещё</h3>
      <ul>
        <li>Над полем — последние {ROULETTE_HISTORY} выпавших чисел.</li>
        <li>«Настройки стола» — убрать окно «Ваши ставки» или включить долгое вращение, как в казино.</li>
      </ul>
    </>
  )
}
