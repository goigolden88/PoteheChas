import { describe, expect, it } from 'vitest'
import { canRefill, formatChips, isValidBet, parseWallet, placeBet, refill, settle, shortChips, startWallet } from './wallet'

describe('кошелёк', () => {
  it('старт — 1 000 фишек, пополнений не было', () => {
    expect(startWallet()).toEqual({ balance: 1000, refills: 0, refilled: 0 })
  })

  it('запись из хранилища: нет или испорчена — старт', () => {
    expect(parseWallet(undefined)).toEqual(startWallet())
    expect(parseWallet({ balance: 12.5, refills: 0 })).toEqual(startWallet())
    expect(parseWallet({ balance: -1, refills: 0 })).toEqual(startWallet())
    expect(parseWallet({ balance: 300, refills: 2, refilled: 1500 })).toEqual({ balance: 300, refills: 2, refilled: 1500 })
  })

  it('запись до «Пополнено всего» (Р-25): без refilled — тот же кошелёк и 0, а не старт', () => {
    expect(parseWallet({ balance: 300, refills: 2 })).toEqual({ balance: 300, refills: 2, refilled: 0 })
    // Испорченный refilled кошелёк не сбрасывает
    for (const refilled of [-5, 2.5, 'много', null]) {
      expect(parseWallet({ balance: 300, refills: 2, refilled })).toEqual({ balance: 300, refills: 2, refilled: 0 })
    }
  })

  it('«Пополнить» ниже 1 000 — сразу до 1 000, refills + 1, refilled — плюс добавленное', () => {
    const w = { balance: 40, refills: 3, refilled: 200 }
    expect(canRefill(w)).toBe(true)
    expect(refill(w)).toEqual({ balance: 1000, refills: 4, refilled: 1160 })
    expect(refill({ balance: 0, refills: 0, refilled: 0 })).toEqual({ balance: 1000, refills: 1, refilled: 1000 })
    expect(refill({ balance: 999, refills: 1, refilled: 1000 })).toEqual({ balance: 1000, refills: 2, refilled: 1001 })
  })

  it('«Пополнить» при ровно 1 000 и выше — нет кнопки и без изменений', () => {
    for (const balance of [1000, 12500]) {
      const w = { balance, refills: 1, refilled: 300 }
      expect(canRefill(w)).toBe(false)
      expect(refill(w)).toEqual(w)
    }
  })

  it('ставка — целое от 1 до баланса: баланс уменьшается', () => {
    const w = { balance: 100, refills: 0, refilled: 0 }
    expect(placeBet(w, 1)).toEqual({ balance: 99, refills: 0, refilled: 0 })
    expect(placeBet(w, 100)).toEqual({ balance: 0, refills: 0, refilled: 0 })
  })

  it('ставка 0, дробная, отрицательная или больше баланса — отказ без изменений', () => {
    const w = { balance: 100, refills: 0, refilled: 0 }
    for (const amount of [0, -5, 10.5, 101, Number.NaN]) {
      expect(isValidBet(w, amount)).toBe(false)
      expect(placeBet(w, amount)).toBeNull()
    }
    expect(w).toEqual({ balance: 100, refills: 0, refilled: 0 })
  })

  it('итог партии: выплата прибавляется; проигрыш — 0; дробное и минус — отказ', () => {
    const w = { balance: 950, refills: 1, refilled: 50 }
    expect(settle(w, 100)).toEqual({ balance: 1050, refills: 1, refilled: 50 })
    expect(settle(w, 0)).toEqual(w)
    expect(settle(w, -50)).toBeNull()
    expect(settle(w, 2.5)).toBeNull()
  })

  it('число — с пробелом тысяч', () => {
    expect(formatChips(0)).toBe('0')
    expect(formatChips(950)).toBe('950')
    expect(formatChips(1000)).toBe('1 000')
    expect(formatChips(12500)).toBe('12 500')
    expect(formatChips(1234567)).toBe('1 234 567')
    expect(formatChips(-300)).toBe('−300')
  })

  it('коротко на фишке поля: до 1 000 как есть, дальше «1к», «2,5к», «10к»; вниз, без лишнего «,0»', () => {
    expect(shortChips(0)).toBe('0')
    expect(shortChips(100)).toBe('100')
    expect(shortChips(999)).toBe('999')
    expect(shortChips(1000)).toBe('1к')
    expect(shortChips(1050)).toBe('1к')
    expect(shortChips(1100)).toBe('1,1к')
    expect(shortChips(2500)).toBe('2,5к')
    expect(shortChips(9990)).toBe('9,9к')
    expect(shortChips(10000)).toBe('10к')
    expect(shortChips(12500)).toBe('12к')
    expect(shortChips(125000)).toBe('125к')
    expect(shortChips(1_000_000)).toBe('1м')
    expect(shortChips(2_500_000)).toBe('2,5м')
    expect(shortChips(-1500)).toBe('−1,5к')
  })

  it('коротко на фишке — не длиннее четырёх знаков: фишка от суммы не растёт', () => {
    for (let n = 0; n < 1_000_000; n += 10) expect(shortChips(n).length).toBeLessThanOrEqual(4)
  })
})
