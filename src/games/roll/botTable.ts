// Бот-тест «Катись, фишка» (Р-12, Р-28, Р-29, Р-33, Р-34): 50 зёрен и таблица прогона — общее для линий «стол»
// (bot.test.ts), «вверх» (botUp.test.ts) и «вниз» (botDown.test.ts); линии — в разных файлах, Vitest гонит файлы
// параллельно. В приложение не входит.
// Столбцы: секунд прожито, фишек собрано (всего и за первые 150 с), на какой секунде собраны первые 20, 60 и 150
// (номинал «25», «100», «500», если не менять, — Р-31), находимых подобрано, туманов на пути (Р-32), сколько раз пришла
// лопатка, догнала и разбилась, сколько раз задела кость и сколько их снесено, сколько забрали все монстры (Р-35),
// «Сейфов» подобрано, из них при несданном от «25» весь срок или до первого закрытия, из этих закрыли хоть раз (bot.ts,
// safesHeld), «Фальшивок» подобрано и сработало (Р-36), полок
// на пути, на какой секунде первая и на скольких побывал (Р-33), подвалов на пути, на какой секунде первый, сколько раз
// попал в них ударом и через люк (Р-34), разменов, банк, сколько из него в кошелёк, скорость в конце
import { rollReward } from '../rewards'
import { runBot, type BotLine, type BotRun } from './bot'
import { ROLL_BOT_SECONDS, ROLL_DT, ROLL_NOMINAL_FROM } from './config'
import { speedOf } from './rules'
import { makeTrack } from './track'

const SEEDS = Array.from({ length: 50 }, (_, k) => (Math.imul(k + 1, 0x2545f491) ^ 0x5eed) >>> 0)
export const COINS_AT = 150
const MARKS = [ROLL_NOMINAL_FROM[25], ROLL_NOMINAL_FROM[100], ROLL_NOMINAL_FROM[500]]

export type SeedRun = { seed: number; run: BotRun }

export const playSeed = (seed: number, bonuses: boolean, cashFrom: number, line: BotLine): BotRun =>
  runBot(seed, makeTrack(seed, bonuses), ROLL_BOT_SECONDS, COINS_AT, bonuses, cashFrom, line)
export const runsOf = (bonuses: boolean, cashFrom: number, line: BotLine = 'table'): SeedRun[] =>
  SEEDS.map((seed) => ({ seed, run: playSeed(seed, bonuses, cashFrom, line) }))

const fixed = (x: number, d = 1) => x.toFixed(d).replace('.', ',')
// На какой секунде собрана n-я мелкая фишка (не собрана — NaN: среднее не сойдётся, проверка упадёт)
export const secondOf = (run: BotRun, n: number) => (run.coinSteps[n - 1] ?? NaN) * ROLL_DT
export const average = (runs: SeedRun[], f: (r: BotRun) => number) => runs.reduce((sum, { run }) => sum + f(run), 0) / runs.length

const COLUMNS: [string, (r: BotRun) => number][] = [
  ['секунд', (r) => r.seconds],
  ['фишек', (r) => r.state.coins],
  [`за ${COINS_AT} с`, (r) => r.coinsAt],
  ...MARKS.map((n): [string, (r: BotRun) => number] => [`${n} — на с`, (r) => secondOf(r, n)]),
  ['находимых', (r) => r.state.finds],
  ['туманов', (r) => r.fogSteps.length],
  ['лопаток', (r) => r.shovels],
  ['догнала', (r) => r.caught],
  ['разбилась', (r) => r.crashed],
  ['кость задела', (r) => r.hopperHits],
  ['снесено костей', (r) => r.hoppersBroken],
  ['забрано', (r) => r.state.eaten],
  ['сейфов', (r) => r.safes],
  ['с «25» весь срок', (r) => r.safesHeld],
  ['закрыли', (r) => r.safesUsed],
  ['фальшивок', (r) => r.decoys],
  ['сработало', (r) => r.decoysSpent],
  ['полок', (r) => r.shelfSteps.length],
  ['первая — на с', (r) => r.shelfSteps[0] * ROLL_DT],
  ['на полках', (r) => r.shelvesUp],
  ['подвалов', (r) => r.cellarSteps.length],
  ['первый — на с', (r) => r.cellarSteps[0] * ROLL_DT],
  ['ударом', (r) => r.strikes],
  ['люком', (r) => r.drops],
  ['разменов', (r) => r.state.cashOuts],
  ['банк', (r) => r.state.bank],
  ['в кошелёк', (r) => rollReward(r.state.bank)],
  ['скорость', (r) => speedOf(r.state)],
]

const row = (cells: string[]) => `| ${cells.join(' | ')} |`
const span = (runs: SeedRun[], f: (r: BotRun) => number) => {
  const all = runs.map(({ run }) => f(run))
  return `${fixed(Math.min(...all))}–${fixed(Math.max(...all))}`
}

// Таблица: строка на зерно, под ней — средние; more — ещё прогоны, только средними
export function botTable(title: string, runs: SeedRun[], more: [string, SeedRun[]][] = []): string {
  const averages = (name: string, of: SeedRun[]) => row([name, ...COLUMNS.map(([, f]) => fixed(average(of, f))), ''])
  return [
    title,
    row(['зерно', ...COLUMNS.map(([name]) => name), 'итог']),
    row(Array.from({ length: COLUMNS.length + 2 }, () => '---')),
    ...runs.map(({ seed, run }) => row([String(seed), ...COLUMNS.map(([, f]) => fixed(f(run)).replace(/,0$/, '')), run.state.status === 'play' ? 'жив' : String(run.state.cause)])),
    averages('среднее', runs),
    ...more.map(([name, of]) => averages(name, of)),
    `Первый туман — на ${span(runs, (r) => r.fogSteps[0] * ROLL_DT)}-й секунде, первая полка — на ${span(runs, (r) => r.shelfSteps[0] * ROLL_DT)}-й; полок за забег — ${span(runs, (r) => r.shelfSteps.length)}; первый подвал — на ${span(runs, (r) => r.cellarSteps[0] * ROLL_DT)}-й, за забег — ${span(runs, (r) => r.cellarSteps.length)}, туманов — ${span(runs, (r) => r.fogSteps.length)}`,
  ].join('\n')
}
