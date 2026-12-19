// Кошелёк (Р-05, Р-14, Р-25): чистые функции — старт, «Пополнить», ставка, итог партии, запись числа.
// Хранится записью 'wallet' (docs/02-Архитектура.md, «Модель»); пишет её только главная (src/app.tsx).
import { START_CHIPS } from './config'

export type Wallet = {
  balance: number // фишек сейчас, целое ≥ 0
  refills: number // сколько раз нажимали «Пополнить»
  refilled: number // сколько фишек добавило «Пополнить» (Р-25) — с выкатки, до неё не считалось
}

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0

export function startWallet(): Wallet {
  return { balance: START_CHIPS, refills: 0, refilled: 0 }
}

// Запись из хранилища; нет её или баланс и пополнения испорчены — старт.
// refilled нет (запись до Р-25) или испорчен — 0: кошелёк из-за него не сбрасывается
export function parseWallet(value: unknown): Wallet {
  if (typeof value !== 'object' || value === null) return startWallet()
  const { balance, refills, refilled } = value as Partial<Wallet>
  if (!isCount(balance) || !isCount(refills)) return startWallet()
  return { balance, refills, refilled: isCount(refilled) ? refilled : 0 }
}

// «Пополнить» видна, пока баланс ниже старта
export function canRefill(w: Wallet): boolean {
  return w.balance < START_CHIPS
}

// Сразу до старта, refills + 1, refilled — плюс добавленное (до старта — поэтому каждый раз разное);
// при старте и выше — без изменений
export function refill(w: Wallet): Wallet {
  if (!canRefill(w)) return w
  return { balance: START_CHIPS, refills: w.refills + 1, refilled: w.refilled + (START_CHIPS - w.balance) }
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

// Сумма на фишке поля рулетки — коротко, чтобы фишка не росла от суммы: до 1 000 — как есть, дальше тысячами
// с одним знаком после запятой («1к», «2,5к»), от 10 000 — целыми тысячами («10к», «125к»), от миллиона —
// миллионами так же. Округление вниз: на фишке не больше, чем на самом деле. Точная сумма — formatChips
export function shortChips(n: number): string {
  const abs = Math.abs(Math.trunc(n))
  const sign = n < 0 ? '−' : ''
  if (abs < 1000) return sign + abs
  const [unit, letter] = abs < 1_000_000 ? [1000, 'к'] : [1_000_000, 'м']
  const whole = Math.floor(abs / unit)
  const tenth = Math.floor((abs % unit) / (unit / 10))
  return sign + (whole < 10 && tenth > 0 ? `${whole},${tenth}` : String(whole)) + letter
}
