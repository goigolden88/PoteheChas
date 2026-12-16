// Кошелёк (Р-05, Р-14): чистые функции — старт, «Пополнить», ставка, итог партии, запись числа.
// Хранится записью 'wallet' (docs/02-Архитектура.md, «Модель»); пишет её только главная (src/app.tsx).
import { START_CHIPS } from './config'

export type Wallet = {
  balance: number // фишек сейчас, целое ≥ 0
  refills: number // сколько раз нажимали «Пополнить»
}

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0

export function startWallet(): Wallet {
  return { balance: START_CHIPS, refills: 0 }
}

// Запись из хранилища; нет её или она испорчена — старт
export function parseWallet(value: unknown): Wallet {
  if (typeof value !== 'object' || value === null) return startWallet()
  const { balance, refills } = value as Partial<Wallet>
  return isCount(balance) && isCount(refills) ? { balance, refills } : startWallet()
}

// «Пополнить» видна, пока баланс ниже старта
export function canRefill(w: Wallet): boolean {
  return w.balance < START_CHIPS
}

// Сразу до старта, refills + 1; при старте и выше — без изменений
export function refill(w: Wallet): Wallet {
  return canRefill(w) ? { balance: START_CHIPS, refills: w.refills + 1 } : w
}

// Ставка — целое ≥ 1 и не больше баланса
export function isValidBet(w: Wallet, amount: number): boolean {
  return Number.isInteger(amount) && amount >= 1 && amount <= w.balance
}

// Снять ставку; недопустимая — отказ (null), кошелёк прежний
export function placeBet(w: Wallet, amount: number): Wallet | null {
  return isValidBet(w, amount) ? { ...w, balance: w.balance - amount } : null
}

// Итог партии: выплата (ставки сняты раньше) или принесённое — целое ≥ 0; иначе отказ (null)
export function settle(w: Wallet, walletDelta: number): Wallet | null {
  return isCount(walletDelta) ? { ...w, balance: w.balance + walletDelta } : null
}

// Число фишек с пробелом тысяч: «12 500», «−300». Пробел неразрывный — число не рвётся на две строки
export function formatChips(n: number): string {
  const digits = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return n < 0 ? '−' + digits : digits
}
