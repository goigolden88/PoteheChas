import { describe, expect, it } from 'vitest'
import { average, botTable, COINS_AT, playSeed, runsOf, secondOf } from './botTable'
import { ROLL_BOT_CASH, ROLL_BOT_CASH_EARLY, ROLL_BOT_SECONDS, ROLL_DT, ROLL_SPEED_MAX } from './config'
import type { BotRun } from './bot'
import { baseSpeed, replay } from './rules'

// Бот-тест, линия «стол» (Р-12, Р-28, Р-29): 50 зёрен, бот играет ROLL_BOT_SECONDS игрового времени — без бонусов и с
// бонусами (находимые на трассе, бот их подбирает, если по пути, но ничего не покупает); на полки и в подвал сам не
// стремится. Таблица (botTable.ts) — в выводе теста: npm test -- roll/bot --reporter=default; под средним — средние
// осторожного бота (меняет с ROLL_BOT_CASH_EARLY). Линии «вверх» — botUp.test.ts, «вниз» — botDown.test.ts
const MODES = [false, true]
const RUNS = new Map(MODES.map((bonuses) => [bonuses, runsOf(bonuses, ROLL_BOT_CASH)]))
// Осторожный — только с бонусами (как по умолчанию у человека): прогон дорогой
const EARLY = runsOf(true, ROLL_BOT_CASH_EARLY)

for (const bonuses of MODES) {
  const runs = RUNS.get(bonuses) ?? []
  const early = bonuses ? EARLY : []
  const avg = (f: (r: BotRun) => number) => average(runs, f)
  describe(`бот «Катись, фишка» на 50 зёрнах, ${bonuses ? 'с бонусами' : 'без бонусов'}`, () => {
    it('таблица', () => {
      console.log(botTable(bonuses ? 'Стол, с бонусами' : 'Стол, без бонусов', runs, early.length ? [[`среднее, меняет с ${ROLL_BOT_CASH_EARLY}`, early]] : []))
    })

    it(`живёт не меньше ${ROLL_BOT_SECONDS} с на каждом зерне, скорость доходит до предела`, () => {
      for (const { seed, run } of [...runs, ...early]) {
        expect({ seed, seconds: run.seconds, status: run.state.status }).toEqual({ seed, seconds: expect.any(Number), status: 'play' })
        expect(run.seconds).toBeGreaterThanOrEqual(ROLL_BOT_SECONDS - 1e-6)
        expect(baseSpeed(run.state.steps)).toBe(ROLL_SPEED_MAX)
      }
    })

    it(`за первые ${COINS_AT} с собирает в среднем 230–310 мелких фишек`, () => {
      const collected = avg((r) => r.coinsAt)
      expect(collected).toBeGreaterThanOrEqual(230)
      expect(collected).toBeLessThanOrEqual(310)
    })

    it('в среднем первые 20 — на 10–15-й секунде, первые 60 — на 32–42-й', () => {
      const [at20, at60] = [20, 60].map((n) => avg((r) => secondOf(r, n)))
      expect(at20).toBeGreaterThanOrEqual(10)
      expect(at20).toBeLessThanOrEqual(15)
      expect(at60).toBeGreaterThanOrEqual(32)
      expect(at60).toBeLessThanOrEqual(42)
    })

    it('развилки: первая полка — на 12–20-й секунде (Р-33), полок и подвалов за забег — 17–20, в среднем тех и других — по 8–11 (Р-34)', () => {
      for (const { run } of runs) {
        expect(run.shelfSteps[0] * ROLL_DT).toBeGreaterThanOrEqual(12)
        expect(run.shelfSteps[0] * ROLL_DT).toBeLessThanOrEqual(20)
        expect(run.shelfSteps.length + run.cellarSteps.length).toBeGreaterThanOrEqual(17)
        expect(run.shelfSteps.length + run.cellarSteps.length).toBeLessThanOrEqual(20)
      }
      for (const f of [(r: BotRun) => r.shelfSteps.length, (r: BotRun) => r.cellarSteps.length]) {
        expect(avg(f)).toBeGreaterThanOrEqual(8)
        expect(avg(f)).toBeLessThanOrEqual(11)
      }
    })

    it('туманов за забег — в среднем 6–9 (Р-32, Р-34); в подвал — только через люк', () => {
      expect(avg((r) => r.fogSteps.length)).toBeGreaterThanOrEqual(6)
      expect(avg((r) => r.fogSteps.length)).toBeLessThanOrEqual(9)
      expect(avg((r) => r.drops)).toBeGreaterThan(1)
      expect(avg((r) => r.strikes)).toBeLessThan(0.5)
    })

    it('туманы попадаются на каждом зерне и съедают; кто меняет раньше — теряет меньше (Р-32)', () => {
      for (const { run } of runs) expect(run.fogSteps.length).toBeGreaterThan(0)
      const eaten = avg((r) => r.state.eaten)
      expect(eaten).toBeGreaterThan(0)
      if (early.length) {
        expect(average(early, (r) => r.state.eaten)).toBeGreaterThan(0)
        expect(average(early, (r) => r.state.eaten)).toBeLessThan(eaten)
      }
    })

    it('лопатка (Р-35): копящего столом догоняет, осторожного не видит — его банк втрое больше', () => {
      expect(avg((r) => r.shovels)).toBeGreaterThanOrEqual(2)
      expect(avg((r) => r.shovels)).toBeLessThanOrEqual(4)
      expect(avg((r) => r.caught)).toBeGreaterThan(1)
      for (const { seed, run } of early) expect({ seed, shovels: run.shovels }).toEqual({ seed, shovels: 0 })
      if (early.length) expect(average(early, (r) => r.state.bank)).toBeGreaterThan(3 * avg((r) => r.state.bank))
    })

    it(bonuses ? 'находимые попадаются и подбираются' : 'находимых нет', () => {
      const finds = runs.reduce((sum, { run }) => sum + run.state.finds, 0)
      if (bonuses) expect(finds).toBeGreaterThan(0)
      else expect(finds).toBe(0)
    })

    it('то же зерно и тот же журнал — тот же итог; переигранная запись = живое состояние', () => {
      for (const { seed, run } of runs.slice(0, 5)) {
        expect(replay(seed, run.state.steps, run.log, bonuses)).toEqual(run.state)
        const fresh = playSeed(seed, bonuses, ROLL_BOT_CASH, 'table')
        expect(fresh.state).toEqual(run.state)
        expect(fresh.log).toEqual(run.log)
      }
    })
  })
}
