import { describe, expect, it } from 'vitest'
import type { BotRun } from './bot'
import { average, botTable, COINS_AT, runsOf } from './botTable'
import { ROLL_BOT_CASH_UP, ROLL_BOT_SECONDS, ROLL_SPEED_MAX } from './config'
import { baseSpeed, replay } from './rules'

// Бот-тест, линия «вверх» (Р-33): тот же бот на тех же 50 зёрнах меняет с ROLL_BOT_CASH_UP — всегда лёгкий — и
// запрыгивает на каждую полку, куда достаёт. Линия «стол» — bot.test.ts, таблица — botTable.ts
for (const bonuses of [false, true]) {
  const runs = runsOf(bonuses, ROLL_BOT_CASH_UP, true)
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

    it('верх беднее стола: за первые 150 с — 170–230 мелких фишек', () => {
      const collected = avg((r) => r.coinsAt)
      expect(COINS_AT).toBe(150)
      expect(collected).toBeGreaterThanOrEqual(170)
      expect(collected).toBeLessThanOrEqual(230)
    })

    it('переигранная запись = живое состояние', () => {
      for (const { seed, run } of runs.slice(0, 5)) expect(replay(seed, run.state.steps, run.log, bonuses)).toEqual(run.state)
    })
  })
}
