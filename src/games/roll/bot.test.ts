import { describe, expect, it } from 'vitest'
import { ROLL_BOT_SECONDS, ROLL_SPEED_MAX } from './config'
import { runBot, type BotRun } from './bot'
import { baseSpeed, replay, speedOf } from './rules'
import { makeTrack } from './track'

// Бот-тест (Р-12, Р-28): 50 зёрен, бот играет ROLL_BOT_SECONDS игрового времени. Таблица — в выводе теста
// (npm test -- bot): секунд прожито, фишек собрано (всего и за первые 150 с), разменов, банк, скорость в конце
const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 1, 0x2545f491) ^ 0x5eed) >>> 0)
const COINS_AT = 150

const runs: { seed: number; run: BotRun }[] = SEEDS.map((seed) => ({ seed, run: runBot(seed, makeTrack(seed), ROLL_BOT_SECONDS, COINS_AT) }))

const fixed = (x: number, d = 1) => x.toFixed(d).replace('.', ',')

describe('бот «Катись, фишка» на 50 зёрнах', () => {
  it('таблица', () => {
    const rows = runs.map(({ seed, run }) => {
      const s = run.state
      return `| ${seed} | ${fixed(run.seconds)} | ${s.coins} | ${run.coinsAt} | ${s.cashOuts} | ${s.bank} | ${fixed(speedOf(s))} | ${s.status === 'play' ? 'жив' : s.cause} |`
    })
    const avg = (f: (r: BotRun) => number) => runs.reduce((sum, { run }) => sum + f(run), 0) / runs.length
    rows.push(
      `| среднее | ${fixed(avg((r) => r.seconds))} | ${fixed(avg((r) => r.state.coins))} | ${fixed(avg((r) => r.coinsAt))} | ${fixed(avg((r) => r.state.cashOuts))} | ${fixed(avg((r) => r.state.bank))} | ${fixed(avg((r) => speedOf(r.state)))} | |`,
    )
    console.log(['| зерно | секунд | фишек | за 150 с | разменов | банк | скорость | итог |', '|---|---|---|---|---|---|---|---|', ...rows].join('\n'))
  })

  it(`живёт не меньше ${ROLL_BOT_SECONDS} с на каждом зерне, скорость доходит до предела`, () => {
    for (const { seed, run } of runs) {
      expect({ seed, seconds: run.seconds, status: run.state.status }).toEqual({ seed, seconds: expect.any(Number), status: 'play' })
      expect(run.seconds).toBeGreaterThanOrEqual(ROLL_BOT_SECONDS - 1e-6)
      expect(baseSpeed(run.state.steps)).toBe(ROLL_SPEED_MAX)
    }
  })

  it(`за первые ${COINS_AT} с собирает в среднем 50–150 мелких фишек`, () => {
    const average = runs.reduce((sum, { run }) => sum + run.coinsAt, 0) / runs.length
    expect(average).toBeGreaterThanOrEqual(50)
    expect(average).toBeLessThanOrEqual(150)
  })

  it('то же зерно и тот же журнал — тот же итог; переигранная запись = живое состояние', () => {
    for (const { seed, run } of runs.slice(0, 5)) {
      const again = replay(seed, run.state.steps, run.log)
      expect(again).toEqual(run.state)
      const fresh = runBot(seed, makeTrack(seed), ROLL_BOT_SECONDS, COINS_AT)
      expect(fresh.state).toEqual(run.state)
      expect(fresh.log).toEqual(run.log)
    }
  })
})
