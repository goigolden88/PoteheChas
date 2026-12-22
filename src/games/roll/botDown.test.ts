import { describe, expect, it } from 'vitest'
import { rollReward } from '../rewards'
import type { BotRun } from './bot'
import { average, botTable, COINS_AT, runsOf } from './botTable'
import { ROLL_BOT_CASH, ROLL_BOT_SECONDS, ROLL_DT, ROLL_SPEED_MAX } from './config'
import { baseSpeed, replay } from './rules'

// Бот-тест, линия «вниз» (Р-34): тот же бот на тех же 50 зёрнах меняет с ROLL_BOT_CASH и, когда катится по трещине «100» или
// «500», проламывает её. Линия «стол» — bot.test.ts, «вверх» — botUp.test.ts, таблица — botTable.ts
for (const bonuses of [false, true]) {
  const runs = runsOf(bonuses, ROLL_BOT_CASH, 'down')
  const avg = (f: (r: BotRun) => number) => average(runs, f)
  describe(`бот «вниз» на 50 зёрнах, ${bonuses ? 'с бонусами' : 'без бонусов'}`, () => {
    it('таблица', () => {
      console.log(botTable(bonuses ? 'Вниз, с бонусами' : 'Вниз, без бонусов', runs))
    })

    it(`живёт не меньше ${ROLL_BOT_SECONDS} с на каждом зерне, скорость доходит до предела`, () => {
      for (const { seed, run } of runs) {
        expect({ seed, status: run.state.status }).toEqual({ seed, status: 'play' })
        expect(run.seconds).toBeGreaterThanOrEqual(ROLL_BOT_SECONDS - 1e-6)
        expect(baseSpeed(run.state.steps)).toBe(ROLL_SPEED_MAX)
      }
    })

    it('тяжёлая проламывает каждую трещину, по которой катится; за забег в среднем 4–8 спусков, больше ударом, чем люком', () => {
      for (const { seed, run } of runs) expect({ seed, missed: run.missed }).toEqual({ seed, missed: 0 })
      const [strikes, drops] = [avg((r) => r.strikes), avg((r) => r.drops)]
      expect(strikes + drops).toBeGreaterThanOrEqual(4)
      expect(strikes + drops).toBeLessThanOrEqual(8)
      expect(strikes).toBeGreaterThan(drops)
    })

    it('первый подвал — на 33–50-й секунде', () => {
      for (const { run } of runs) {
        expect(run.cellarSteps[0] * ROLL_DT).toBeGreaterThanOrEqual(33)
        expect(run.cellarSteps[0] * ROLL_DT).toBeLessThanOrEqual(50)
      }
    })

    it(`низ богаче стола: за первые ${COINS_AT} с — 260–330 мелких фишек`, () => {
      const collected = avg((r) => r.coinsAt)
      expect(collected).toBeGreaterThanOrEqual(260)
      expect(collected).toBeLessThanOrEqual(330)
    })

    it('лопатка (Р-35): за забег приходит в среднем 2–3,5 раза, разбивается и не догоняет ни разу; кости жизни не отнимают', () => {
      for (const { seed, run } of runs) expect({ seed, caught: run.caught }).toEqual({ seed, caught: 0 })
      expect(avg((r) => r.shovels)).toBeGreaterThanOrEqual(2)
      expect(avg((r) => r.shovels)).toBeLessThanOrEqual(3.5)
      expect(avg((r) => r.crashed)).toBeGreaterThanOrEqual(2)
      expect(avg((r) => r.hoppersBroken)).toBeGreaterThan(0)
      expect(avg((r) => r.hopperHits)).toBeGreaterThan(0)
    })

    it('банк — в среднем 550–850, в кошелёк — 110–280 (Р-36)', () => {
      expect(avg((r) => r.state.bank)).toBeGreaterThanOrEqual(550)
      expect(avg((r) => r.state.bank)).toBeLessThanOrEqual(850)
      expect(avg((r) => rollReward(r.state.bank))).toBeGreaterThanOrEqual(110)
      expect(avg((r) => rollReward(r.state.bank))).toBeLessThanOrEqual(280)
    })

    it.runIf(bonuses)('«Сейф» хоть раз закрыл не меньше половины тех, под которыми несданное было от «25» (Р-36)', () => {
      expect(avg((r) => r.safesUsed) / avg((r) => r.safesHeld)).toBeGreaterThanOrEqual(0.5)
    })

    it('переигранная запись = живое состояние', () => {
      for (const { seed, run } of runs.slice(0, 5)) expect(replay(seed, run.state.steps, run.log, bonuses)).toEqual(run.state)
    })
  })
}
