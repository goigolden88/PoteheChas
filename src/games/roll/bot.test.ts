import { describe, expect, it } from 'vitest'
import { ROLL_BOT_SECONDS, ROLL_DT, ROLL_NOMINAL_FROM, ROLL_SPEED_MAX } from './config'
import { runBot, type BotRun } from './bot'
import { baseSpeed, replay, speedOf } from './rules'
import { makeTrack } from './track'

// Бот-тест (Р-12, Р-28, Р-29): 50 зёрен, бот играет ROLL_BOT_SECONDS игрового времени — без бонусов и с бонусами
// (находимые на трассе, бот их подбирает, если по пути, но ничего не покупает). Таблица — в выводе теста
// (npm test -- bot): секунд прожито, фишек собрано (всего и за первые 150 с), на какой секунде собраны первые 20, 60 и
// 150 (номинал «25», «100», «500», если не менять, — Р-31), находимых подобрано, разменов, банк, скорость в конце
const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 1, 0x2545f491) ^ 0x5eed) >>> 0)
const COINS_AT = 150
const MARKS = [ROLL_NOMINAL_FROM[25], ROLL_NOMINAL_FROM[100], ROLL_NOMINAL_FROM[500]]
const MODES = [false, true]

const runsOf = (bonuses: boolean): { seed: number; run: BotRun }[] =>
  SEEDS.map((seed) => ({ seed, run: runBot(seed, makeTrack(seed, bonuses), ROLL_BOT_SECONDS, COINS_AT, bonuses) }))
const RUNS = new Map(MODES.map((bonuses) => [bonuses, runsOf(bonuses)]))

const fixed = (x: number, d = 1) => x.toFixed(d).replace('.', ',')
// На какой секунде собрана n-я мелкая фишка (не собрана — NaN: среднее не сойдётся, проверка упадёт)
const secondOf = (run: BotRun, n: number) => (run.coinSteps[n - 1] ?? NaN) * ROLL_DT

for (const bonuses of MODES) {
  const runs = RUNS.get(bonuses) ?? []
  const avg = (f: (r: BotRun) => number) => runs.reduce((sum, { run }) => sum + f(run), 0) / runs.length
  describe(`бот «Катись, фишка» на 50 зёрнах, ${bonuses ? 'с бонусами' : 'без бонусов'}`, () => {
    it('таблица', () => {
      const rows = runs.map(({ seed, run }) => {
        const s = run.state
        const marks = MARKS.map((n) => fixed(secondOf(run, n))).join(' | ')
        return `| ${seed} | ${fixed(run.seconds)} | ${s.coins} | ${run.coinsAt} | ${marks} | ${s.finds} | ${s.cashOuts} | ${s.bank} | ${fixed(speedOf(s))} | ${s.status === 'play' ? 'жив' : s.cause} |`
      })
      rows.push(
        `| среднее | ${fixed(avg((r) => r.seconds))} | ${fixed(avg((r) => r.state.coins))} | ${fixed(avg((r) => r.coinsAt))} | ${MARKS.map((n) => fixed(avg((r) => secondOf(r, n)))).join(' | ')} | ${fixed(avg((r) => r.state.finds))} | ${fixed(avg((r) => r.state.cashOuts))} | ${fixed(avg((r) => r.state.bank))} | ${fixed(avg((r) => speedOf(r.state)))} | |`,
      )
      console.log(
        [
          bonuses ? 'С бонусами' : 'Без бонусов',
          `| зерно | секунд | фишек | за 150 с | ${MARKS.map((n) => `${n} — на с`).join(' | ')} | находимых | разменов | банк | скорость | итог |`,
          '|---|---|---|---|---|---|---|---|---|---|---|---|',
          ...rows,
        ].join('\n'),
      )
    })

    it(`живёт не меньше ${ROLL_BOT_SECONDS} с на каждом зерне, скорость доходит до предела`, () => {
      for (const { seed, run } of runs) {
        expect({ seed, seconds: run.seconds, status: run.state.status }).toEqual({ seed, seconds: expect.any(Number), status: 'play' })
        expect(run.seconds).toBeGreaterThanOrEqual(ROLL_BOT_SECONDS - 1e-6)
        expect(baseSpeed(run.state.steps)).toBe(ROLL_SPEED_MAX)
      }
    })

    it(`за первые ${COINS_AT} с собирает в среднем 230–310 мелких фишек`, () => {
      const average = avg((r) => r.coinsAt)
      expect(average).toBeGreaterThanOrEqual(230)
      expect(average).toBeLessThanOrEqual(310)
    })

    it('в среднем первые 20 — на 10–15-й секунде, первые 60 — на 32–42-й', () => {
      const [at20, at60] = [20, 60].map((n) => avg((r) => secondOf(r, n)))
      expect(at20).toBeGreaterThanOrEqual(10)
      expect(at20).toBeLessThanOrEqual(15)
      expect(at60).toBeGreaterThanOrEqual(32)
      expect(at60).toBeLessThanOrEqual(42)
    })

    it(bonuses ? 'находимые попадаются и подбираются' : 'находимых нет', () => {
      const finds = runs.reduce((sum, { run }) => sum + run.state.finds, 0)
      if (bonuses) expect(finds).toBeGreaterThan(0)
      else expect(finds).toBe(0)
    })

    it('то же зерно и тот же журнал — тот же итог; переигранная запись = живое состояние', () => {
      for (const { seed, run } of runs.slice(0, 5)) {
        const again = replay(seed, run.state.steps, run.log, bonuses)
        expect(again).toEqual(run.state)
        const fresh = runBot(seed, makeTrack(seed, bonuses), ROLL_BOT_SECONDS, COINS_AT, bonuses)
        expect(fresh.state).toEqual(run.state)
        expect(fresh.log).toEqual(run.log)
      }
    })
  })
}
