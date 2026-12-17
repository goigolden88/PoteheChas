// Фишки ставки — общие для блэкджека и рулетки (номиналы 10 · 50 · 100 · 500).
// Chips (блэкджек): касание фишки прибавляет её номинал, «Сбросить» — ноль.
// ChipSelect (рулетка): касание выбирает номинал, которым ставят на поле.
// Фишка, с которой ставка станет больше max (обычно — баланса), выключена.
// В Chips фишка летит из ряда к строке «Ставка: N» (модуль анимаций, Р-17): там кружок-фишка, пока ставка не ноль
import { useLayoutEffect, useRef } from 'react'
import { flyFrom } from '../anim/fly'
import { ANIM_CHIP_FLY } from '../config'
import { formatChips } from '../wallet'

type ChipProps = { n: number; label: string; picked?: boolean; disabled: boolean; onClick: (el: HTMLButtonElement) => void }

// Фишка — круг с прерывистым краем цветом гаммы
function Chip({ n, label, picked, disabled, onClick }: ChipProps) {
  return (
    <button
      type="button"
      className={picked ? 'chip picked' : 'chip'}
      aria-label={label}
      aria-pressed={picked}
      disabled={disabled}
      onClick={(e) => onClick(e.currentTarget)}
    >
      {formatChips(n)}
    </button>
  )
}

type Props = {
  chips: number[] // номиналы по возрастанию: 10 · 50 · 100 · 500
  amount: number // ставка сейчас
  max: number // предел ставки
  disabled?: boolean
  onChange: (amount: number) => void
}

export function Chips({ chips, amount, max, disabled = false, onChange }: Props) {
  const mark = useRef<HTMLSpanElement>(null) // кружок у «Ставка: N» — сюда летит фишка
  const from = useRef<HTMLButtonElement | null>(null) // фишка, которой коснулись
  useLayoutEffect(() => {
    if (from.current) flyFrom(mark.current, from.current, ANIM_CHIP_FLY)
    from.current = null
  }, [amount])
  return (
    <div className="chips-pick">
      <p className="lead">
        {amount > 0 && <span ref={mark} className="stake-chip" aria-hidden="true" />}
        Ставка: {formatChips(amount)}
      </p>
      <div className="chip-row" role="group" aria-label="Фишки ставки">
        {chips.map((n) => (
          <Chip
            key={n}
            n={n}
            label={`Прибавить ${formatChips(n)}`}
            disabled={disabled || amount + n > max}
            onClick={(el) => {
              from.current = el
              onChange(amount + n)
            }}
          />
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

type SelectProps = {
  chips: number[]
  value: number // выбранный номинал
  max: number // сколько ещё можно поставить
  disabled?: boolean
  onChange: (chip: number) => void
}

export function ChipSelect({ chips, value, max, disabled = false, onChange }: SelectProps) {
  return (
    <div className="chip-row" role="group" aria-label="Номинал фишки">
      {chips.map((n) => (
        <Chip
          key={n}
          n={n}
          label={`Фишка ${formatChips(n)}`}
          picked={value === n}
          disabled={disabled || n > max}
          onClick={() => onChange(n)}
        />
      ))}
    </div>
  )
}
