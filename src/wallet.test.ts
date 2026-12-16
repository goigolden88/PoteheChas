import { describe, expect, it } from 'vitest'
import { canRefill, formatChips, isValidBet, parseWallet, placeBet, refill, settle, startWallet } from './wallet'

describe('кошелёк', () => {
  it('старт — 1 000 фишек, пополнений не было', () => {
    expect(startWallet()).toEqual({ balance: 1000, refills: 0 })
  })

  it('запись из хранилища: нет или испорчена — старт', () => {
    expect(parseWallet(undefined)).toEqual(startWallet())
    expect(parseWallet({ balance: 12.5, refills: 0 })).toEqual(startWallet())
    expect(parseWallet({ balance: -1, refills: 0 })).toEqual(startWallet())
    expect(parseWallet({ balance: 300, refills: 2 })).toEqual({ balance: 300, refills: 2 })
  })

  it('«Пополнить» ниже 1 000 — сразу до 1 000, refills + 1', () => {
    const w = { balance: 40, refills: 3 }
    expect(canRefill(w)).toBe(true)
    expect(refill(w)).toEqual({ balance: 1000, refills: 4 })
    expect(refill({ balance: 0, refills: 0 })).toEqual({ balance: 1000, refills: 1 })
  })

  it('«Пополнить» при ровно 1 000 и выше — нет кнопки и без изменений', () => {
    for (const balance of [1000, 12500]) {
      const w = { balance, refills: 1 }
      expect(canRefill(w)).toBe(false)
      expect(refill(w)).toEqual(w)
    }
  })

  it('ставка — целое от 1 до баланса: баланс уменьшается', () => {
    const w = { balance: 100, refills: 0 }
    expect(placeBet(w, 1)).toEqual({ balance: 99, refills: 0 })
    expect(placeBet(w, 100)).toEqual({ balance: 0, refills: 0 })
  })

  it('ставка 0, дробная, отрицательная или больше баланса — отказ без изменений', () => {
    const w = { balance: 100, refills: 0 }
    for (const amount of [0, -5, 10.5, 101, Number.NaN]) {
      expect(isValidBet(w, amount)).toBe(false)
      expect(placeBet(w, amount)).toBeNull()
    }
    expect(w).toEqual({ balance: 100, refills: 0 })
  })

  it('итог партии: выплата прибавляется; проигрыш — 0; дробное и минус — отказ', () => {
    const w = { balance: 950, refills: 1 }
    expect(settle(w, 100)).toEqual({ balance: 1050, refills: 1 })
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
})
