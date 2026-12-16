// Выбор ставки фишками (блэкджек, следом — рулетка): касание фишки прибавляет её номинал, «Сбросить» — ноль.
// Фишка, с которой ставка станет больше max (обычно — баланса), выключена
import { formatChips } from '../wallet'

type Props = {
  chips: number[] // номиналы по возрастанию: 10 · 50 · 100 · 500
  amount: number // ставка сейчас
  max: number // предел ставки
  disabled?: boolean
  onChange: (amount: number) => void
}

export function Chips({ chips, amount, max, disabled = false, onChange }: Props) {
  return (
    <div className="chips-pick">
      <p className="lead">Ставка: {formatChips(amount)}</p>
      <div className="chip-row" role="group" aria-label="Фишки ставки">
        {chips.map((n) => (
          <button
            key={n}
            type="button"
            className="chip"
            aria-label={`Прибавить ${formatChips(n)}`}
            disabled={disabled || amount + n > max}
            onClick={() => onChange(amount + n)}
          >
            {formatChips(n)}
          </button>
        ))}
      </div>
      <div className="choices">
        <button type="button" disabled={disabled || amount === 0} onClick={() => onChange(0)}>
          Сбросить
        </button>
      </div>
    </div>
  )
}
