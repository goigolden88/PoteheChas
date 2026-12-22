// Строки экрана «Статистика» — чистыми функциями: карточка кошелька и график «Кошелёк по дням» (Р-25) —
// из кошелька и записи 'days'; игра — из записи 'stats:<id>' как она лежит в хранилище.
// Испорченная запись (не объект, нет полей) — «ещё не играли», испорченное поле — строки нет, без падения
import {
  ROULETTE_BETS_MEDIUM,
  ROULETTE_BETS_SMALL,
  STATS_CHART_DAYS,
  STATS_HOT_COUNT,
  STATS_HOT_MIN_SPINS,
} from '../config'
import { dayNet, firstDay, lastDays, type Days } from '../days'
import { RED_NUMBERS } from '../games/roulette/rules'
import { rollVariantLabel } from '../games/roll/records'
import { parseStats, PLAIN_VARIANT, type Stats } from '../games/stats'
import { formatClock, TIME_VARIANT, variantLabel } from '../games/treasure/rules'
import type { GameKind } from '../games/types'
import { formatChips, type Wallet } from '../wallet'

// Кусок строки; tone — цвет итога: плюс — зелёным, минус — красным; bold — число жирным (кошелёк)
export type Part = { text: string; tone?: 'gain' | 'loss'; bold?: boolean }
export type Line = Part[]

export const NOT_PLAYED = 'ещё не играли'

// Рекорд: целое — с пробелом тысяч, дробное — с запятой
function formatScore(n: number): string {
  return Number.isInteger(n) ? formatChips(n) : String(n).replace('.', ',')
}

// Итог за всё время: «+350», «−350», «0»
function totalPart(total: number): Part {
  if (total > 0) return { text: '+' + formatChips(total), tone: 'gain' }
  if (total < 0) return { text: formatChips(total), tone: 'loss' }
  return { text: '0' }
}

// Азартная: «Партий: 12 · итог: −350 · лучший выигрыш: 500»; с рекордом серии — ещё « · лучшая серия: 7».
// Приносящая: «Партий: N», ниже — рекорд по каждому варианту («на ходы · 9×9 — 11»; без варианта — «рекорд — 11»).
// «Кладоискатель» (Р-23) и «Катись, фишка» (Р-31): вариант нынешних правил — без метки правил, прежних — с пометкой
// «(прежние правила)» (VARIANT_LABEL)
// Ниже — подробные строки (Р-25), если в записи есть общий счёт counts, и последней — «Подробно — с ДД.ММ»
export function gameStatsLines(game: { kind: GameKind; id?: string }, record: unknown): Line[] {
  const stats = parseStats(record)
  if (stats.played === 0) return [[{ text: NOT_PLAYED }]]
  return [...baseLines(game, stats), ...detailLines(game.id, stats)]
}

// Игры с меткой правил в ключе рекорда: ключ → подпись; у прочих ключ показывается как есть
const VARIANT_LABEL: Record<string, (key: string) => string> = { treasure: variantLabel, roll: rollVariantLabel }

// Прежние строки игры: партии, итог, лучший выигрыш, рекорды
function baseLines(game: { kind: GameKind; id?: string }, stats: Stats): Line[] {
  const played = `Партий: ${formatChips(stats.played)}`
  if (game.kind === 'casino') {
    return [
      [
        { text: `${played} · итог: ` },
        totalPart(stats.total ?? 0),
        { text: ` · лучший выигрыш: ${formatChips(stats.bestWin ?? 0)}` },
        ...(stats.bestStreak !== undefined ? [{ text: ` · лучшая серия: ${formatChips(stats.bestStreak)}` }] : []),
      ],
    ]
  }
  // «Кладоискатель» «на время» (Р-22): рекорд — секунды, на экране часами «2:15»
  const records = Object.entries(stats.best ?? {})
    .sort(([a], [b]) => a.localeCompare(b, 'ru'))
    .map(([variant, score]): Line => {
      const shown = variant.startsWith(TIME_VARIANT) ? formatClock(score) : formatScore(score)
      const name = variant === PLAIN_VARIANT ? 'рекорд' : (VARIANT_LABEL[game.id ?? '']?.(variant) ?? variant)
      return [{ text: `${name} — ${shown}` }]
    })
  return [[{ text: played }], ...records]
}

// Строка целиком — для проверок и подписи
export function lineText(line: Line): string {
  return line.map((p) => p.text).join('')
}

// ─── Числа ─────────────────────────────────────────────────────────────────────────────────

const NBSP = ' '

// «ДД.ММ» из «ГГГГММДД»
export function dayLabel(day: string): string {
  return `${day.slice(6, 8)}.${day.slice(4, 6)}`
}

// Доля целыми процентами (0,5 и выше — вверх): «48 %» (пробел неразрывный); из нуля — undefined (строки нет)
export function percent(n: number, total: number): string | undefined {
  return total > 0 ? `${Math.round((n * 100) / total)}${NBSP}%` : undefined
}

// Среднее одной цифрой после запятой: «0,8», «14» (ровное — без «,0»); из нуля — undefined
export function average(sum: number, n: number): string | undefined {
  if (n <= 0) return undefined
  const x = Math.round((sum * 10) / n) / 10
  return String(x).replace('.', ',')
}

// ─── Кошелёк (Р-25) ────────────────────────────────────────────────────────────────────────

const bold = (text: string): Part => ({ text, bold: true })

// Карточка кошелька: «Фишки: N», «Сегодня: +N» (итог дня цветом; партий не было — «0»),
// «Пополнений: N · пополнено фишек: M (с ДД.ММ)» — M считается с выкатки: с первого дня записи 'days'
export function walletLines(wallet: Wallet, days: Days, today: string): Line[] {
  const net = dayNet(days, today)
  const since = firstDay(days)
  return [
    [{ text: 'Фишки: ' }, bold(formatChips(wallet.balance))],
    [{ text: 'Сегодня: ' }, net === 0 ? bold('0') : totalPart(net)],
    [
      { text: 'Пополнений: ' },
      bold(formatChips(wallet.refills)),
      { text: ' · пополнено фишек: ' },
      bold(formatChips(wallet.refilled)),
      ...(since ? [{ text: ` (с ${dayLabel(since)})` }] : []),
    ],
  ]
}

export const CHART_TITLE = 'Кошелёк по дням'
export const CHART_SOON = 'График появится через пару дней игры'

// График «Кошелёк по дням»: последние STATS_CHART_DAYS дней с записью по порядку дат; точка — кошелёк в конце
// дня (end), x и y — доли 0…100 (y = 0 — наибольшее; все равны — посередине). Дней меньше двух — null
export type Chart = { points: { x: number; y: number }[]; from: string; to: string; max: number; min: number }

export function walletChart(days: Days): Chart | null {
  const shown = lastDays(days, STATS_CHART_DAYS)
  if (shown.length < 2) return null
  const ends = shown.map((p) => p.end)
  const max = Math.max(...ends)
  const min = Math.min(...ends)
  const last = shown.length - 1
  return {
    points: shown.map((p, i) => ({ x: (i * 100) / last, y: max > min ? ((max - p.end) * 100) / (max - min) : 50 })),
    from: dayLabel(shown[0].day),
    to: dayLabel(shown[last].day),
    max,
    min,
  }
}

// ─── Подробные строки игр (Р-25) ───────────────────────────────────────────────────────────

type Counts = Record<string, number>

// Число ≥ 0 по ключу: нет ключа — missing (у рулетки не выпавшее число — 0); минус — испорчено (undefined)
function amount(c: Counts, key: string, missing?: number): number | undefined {
  const x = c[key] ?? missing
  return x !== undefined && x >= 0 ? x : undefined
}

// Куски через « · », пустые — мимо; все пусты — строки нет
function joined(prefix: string, parts: (Line | undefined)[]): Line[] {
  const ok = parts.filter((p): p is Line => p !== undefined)
  if (!ok.length) return []
  const line: Line = prefix ? [{ text: prefix }] : []
  ok.forEach((p, i) => line.push(...(i ? [{ text: ' · ' }] : []), ...p))
  return [line]
}

const text = (s: string): Line => [{ text: s }]

// «итог +200» — цветом; числа нет — без итога
function netParts(net: number | undefined): Line {
  return net === undefined ? [] : [{ text: ' · итог ' }, totalPart(net)]
}

function detailLines(id: string | undefined, stats: Stats): Line[] {
  const c = stats.counts
  if (!c) return []
  const lines =
    id === 'roulette'
      ? rouletteLines(c)
      : id === 'blackjack'
        ? blackjackLines(c)
        : id === 'treasure'
          ? treasureLines(c, stats)
          : id === 'coin'
            ? coinLines(c, stats)
            : []
  return stats.since ? [...lines, text(`Подробно — с ${dayLabel(stats.since)}`)] : lines
}

// Рулетка: горячие и холодные (по STATS_HOT_COUNT; при равенстве — меньшее число первым; меньше
// STATS_HOT_MIN_SPINS вращений — «мало вращений»), доли красного, чёрного и зеро, итог по размеру ставок
function rouletteLines(c: Counts): Line[] {
  const out: Line[] = []
  const hits: number[] = []
  for (let n = 0; n <= 36; n++) {
    const x = amount(c, `n${n}`, 0)
    if (x === undefined) break
    hits.push(x)
  }
  if (hits.length === 37) {
    const spins = hits.reduce((a, b) => a + b, 0)
    if (spins < STATS_HOT_MIN_SPINS) {
      out.push(text(`Горячие и холодные: мало вращений (${spins} из ${STATS_HOT_MIN_SPINS})`))
    } else {
      const numbers = hits.map((_, n) => n)
      const hot = [...numbers].sort((a, b) => hits[b] - hits[a] || a - b).slice(0, STATS_HOT_COUNT)
      const cold = [...numbers].sort((a, b) => hits[a] - hits[b] || a - b).slice(0, STATS_HOT_COUNT)
      out.push(text(`Горячие: ${hot.join(', ')} · холодные: ${cold.join(', ')}`))
    }
    const red = RED_NUMBERS.reduce((sum, n) => sum + hits[n], 0)
    const zero = hits[0]
    const black = spins - red - zero
    const [r, b, z] = [percent(red, spins), percent(black, spins), percent(zero, spins)]
    if (r && b && z) out.push(text(`Красное ${r} · чёрное ${b} · зеро ${z}`))
  }
  const sizes: [string, string][] = [
    ['small', `Малые ставки (до ${ROULETTE_BETS_SMALL})`],
    ['medium', `Средние (${ROULETTE_BETS_SMALL + 1}–${ROULETTE_BETS_MEDIUM})`],
    ['large', `Крупные (от ${ROULETTE_BETS_MEDIUM + 1})`],
  ]
  for (const [key, label] of sizes) {
    const spins = amount(c, key, 0)
    if (spins === undefined) continue
    out.push([{ text: `${label}: ${formatChips(spins)}` }, ...(spins > 0 ? netParts(c[`${key}Net`]) : [])])
  }
  return out
}

// «у вас 4 (5 %)»; ноль — без доли
function countShare(label: string, n: number, total: number): Line {
  return text(`${label} ${formatChips(n)}${n > 0 ? ` (${percent(n, total)})` : ''}`)
}

// Блэкджек: доли побед (от раундов) и переборов (от рук); блэкджек сразу; удвоения и разделения с итогом
function blackjackLines(c: Counts): Line[] {
  const [win, loss, push, hands, bust] = ['win', 'loss', 'push', 'hands', 'bust'].map((k) => amount(c, k))
  const rounds = win !== undefined && loss !== undefined && push !== undefined ? win + loss + push : undefined
  const winShare = rounds !== undefined && win !== undefined ? percent(win, rounds) : undefined
  const bustShare = hands !== undefined && bust !== undefined ? percent(bust, hands) : undefined
  const out = joined('', [winShare ? text(`победы ${winShare}`) : undefined, bustShare ? text(`переборы ${bustShare} рук`) : undefined]).map(capitalized)
  const [you, dealer, both] = ['bjPlayer', 'bjDealer', 'bjBoth'].map((k) => amount(c, k))
  if (rounds && you !== undefined && dealer !== undefined && both !== undefined) {
    out.push(...joined('Блэкджек сразу: ', [countShare('у вас', you, rounds), countShare('у дилера', dealer, rounds), countShare('у обоих', both, rounds)]))
  }
  const doubles = amount(c, 'doubles')
  const splits = amount(c, 'splits')
  out.push(
    ...joined('', [
      doubles === undefined ? undefined : [{ text: `удвоений: ${formatChips(doubles)}` }, ...(doubles > 0 ? netParts(c.doublesNet) : [])],
      splits === undefined ? undefined : [{ text: `разделений: ${formatChips(splits)}` }, ...(splits > 0 ? netParts(c.splitsNet) : [])],
    ]).map(capitalized),
  )
  return out
}

// Первая буква строки — заглавной
function capitalized(line: Line): Line {
  const i = line.findIndex((p) => p.text !== '')
  if (i < 0) return line
  const copy = [...line]
  copy[i] = { ...copy[i], text: copy[i].text[0].toUpperCase() + copy[i].text.slice(1) }
  return copy
}

// «Кладоискатель»: доли побед (от партий в счёте) и «не хуже нормы» (от побед «на ходы»), подрывов и подсказок
// на партию, бонусов найдено; по варианту рекорда — «<вариант> — рекорд 11 · в среднем 14» («на время» — часами)
function treasureLines(c: Counts, stats: Stats): Line[] {
  const out: Line[] = []
  const counted = stats.counted ?? 0
  const won = amount(c, 'won')
  const wonMoves = amount(c, 'wonMoves')
  const atPar = amount(c, 'atPar')
  const winShare = won !== undefined ? percent(won, counted) : undefined
  const parShare = wonMoves !== undefined && atPar !== undefined ? percent(atPar, wonMoves) : undefined
  out.push(...joined('', [winShare ? text(`победы ${winShare}`) : undefined, parShare ? text(`не хуже нормы ${parShare}`) : undefined]).map(capitalized))
  const blasts = amount(c, 'blasts')
  const hints = amount(c, 'hints')
  const perBlasts = blasts !== undefined ? average(blasts, counted) : undefined
  const perHints = hints !== undefined ? average(hints, counted) : undefined
  out.push(...joined('На партию: ', [perBlasts ? text(`подрывов ${perBlasts}`) : undefined, perHints ? text(`подсказок ${perHints}`) : undefined]))
  const bonuses = amount(c, 'bonuses')
  if (bonuses !== undefined) out.push(text(`Бонусов найдено: ${formatChips(bonuses)}`))
  const variants = Object.keys(c)
    .filter((k) => k.startsWith('wins:'))
    .map((k) => k.slice('wins:'.length))
    .sort((a, b) => a.localeCompare(b, 'ru'))
  for (const v of variants) {
    const wins = amount(c, `wins:${v}`)
    const sum = amount(c, `score:${v}`)
    if (!wins || sum === undefined) continue
    const time = v.startsWith(TIME_VARIANT)
    const mean = time ? formatClock(Math.round(sum / wins)) : average(sum, wins)
    const best = stats.best?.[v]
    const record = best === undefined ? '' : `рекорд ${time ? formatClock(best) : formatScore(best)} · `
    out.push(text(`${variantLabel(v)} — ${record}в среднем ${mean}`))
  }
  return out
}

// «Монетка»: орлы, решки и рёбра за всё время (с выкатки), рекорд лесенки
function coinLines(c: Counts, stats: Stats): Line[] {
  const [heads, tails, edges] = ['heads', 'tails', 'edges'].map((k) => amount(c, k))
  const out: Line[] = []
  if (heads !== undefined && tails !== undefined && edges !== undefined) {
    out.push(text(`Орлов: ${formatChips(heads)} · решек: ${formatChips(tails)} · рёбер: ${formatChips(edges)}`))
  }
  out.push(text(`Рекорд лесенки: ${formatChips(stats.bestStreak ?? 0)}`))
  return out
}
