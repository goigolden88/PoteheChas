import { describe, expect, it } from 'vitest'
import { rollReward } from '../rewards'
import type { BotRun } from './bot'
import { average, botTable, COINS_AT, runsOf } from './botTable'
import { ROLL_BOT_CASH_UP, ROLL_BOT_SECONDS, ROLL_SPEED_MAX } from './config'
import { baseSpeed, replay } from './rules'

// Бот-тест, линия «вверх» (Р-33): тот же бот на тех же 50 зёрнах меняет с ROLL_BOT_CASH_UP — всегда лёгкий — и
// запрыгивает на каждую полку, куда достаёт. Линии «стол» — bot.test.ts, «вниз» — botDown.test.ts, таблица — botTable.ts
for (const bonuses of [false, true]) {
  const runs = runsOf(bonuses, ROLL_BOT_CASH_UP, 'up')
  const avg = (f: (r: BotRun) => number) => average(runs, f)
  describe(`бот «вверх» на 50 зёрнах, ${bonuses ? 'с бонусами' : 'без бонусов'}`, () => {
    it('таблица', () => {
      console.log(botTable(bonuses ? 'Вверх, с бонусами' : 'Вверх, без бонусов', runs))
    })

    it(`живёт не меньше ${ROLL_BOT_SECONDS} с на каждом зерне, скорость доходит до предела`, () => {
      for (const { seed, run } of runs) {
        expect({ seed, status: run.state.status }).toEqual({ seed, status: 'play' })
        expect(run.seconds).toBeGreaterThanOrEqual(ROLL_BOT_SECONDS - 1e-6)
        expect(baseSpeed(run.state.steps)).toBe(ROLL_SPEED_MAX)
      }
    })

    it('лёгкая запрыгивает на каждую полку', () => {
      // Последнюю забег может оборвать раньше прыжка
      for (const { seed, run } of runs) expect({ seed, missed: run.shelfSteps.length - run.shelvesUp <= 1 }).toEqual({ seed, missed: true })
    })

    // Полок стало вдвое меньше, а через люки бывает и в подвале (Р-34) — мелочи больше, чем было с одними полками
    it('верх беднее стола: за первые 150 с — 200–255 мелких фишек', () => {
      const collected = avg((r) => r.coinsAt)
      expect(COINS_AT).toBe(150)
      expect(collected).toBeGreaterThanOrEqual(200)
      expect(collected).toBeLessThanOrEqual(255)
    })

    it('лёгкую лопатка не трогает (Р-35); кость задевает и лёгкую «25»', () => {
      for (const { seed, run } of runs) expect({ seed, shovels: run.shovels }).toEqual({ seed, shovels: 0 })
      expect(avg((r) => r.hopperHits)).toBeGreaterThan(0)
    })

    it('в кошелёк — в среднем 110–280 (Р-36)', () => {
      expect(avg((r) => rollReward(r.state.bank))).toBeGreaterThanOrEqual(110)
      expect(avg((r) => rollReward(r.state.bank))).toBeLessThanOrEqual(280)
    })

    // Верхом — над половиной туманов, лопатка к лёгкой не приходит: монстров на этой линии вдвое меньше, чем столом
    it.runIf(bonuses)('«Сейфы» и «Фальшивки» подбираются; «Сейф» закрывает хотя бы треть раз (Р-36)', () => {
      expect(avg((r) => r.safes)).toBeGreaterThan(1)
      expect(avg((r) => r.safesUsed) / avg((r) => r.safesHeld)).toBeGreaterThanOrEqual(1 / 3)
      expect(avg((r) => r.decoys)).toBeGreaterThan(1)
      expect(avg((r) => r.decoysSpent)).toBeGreaterThan(0.5)
    })

    it('переигранная запись = живое состояние', () => {
      for (const { seed, run } of runs.slice(0, 5)) expect(replay(seed, run.state.steps, run.log, bonuses)).toEqual(run.state)
    })
  })
}
