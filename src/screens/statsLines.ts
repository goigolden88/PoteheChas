// Строки экрана «Статистика» для одной игры — из записи 'stats:<id>' как она лежит в хранилище.
// Чистая функция: испорченная запись (не объект, нет полей) — «ещё не играли», без падения
import { parseStats, PLAIN_VARIANT } from '../games/stats'
import { formatClock, TIME_VARIANT, variantLabel } from '../games/treasure/rules'
import type { GameKind } from '../games/types'
import { formatChips } from '../wallet'

// Кусок строки; tone — цвет итога: плюс — зелёным, минус — красным
export type Part = { text: string; tone?: 'gain' | 'loss' }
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
// «Кладоискатель» (Р-23): вариант нынешних правил — без метки правил, прежних — с пометкой «(прежние правила)»
export function gameStatsLines(game: { kind: GameKind; id?: string }, record: unknown): Line[] {
  const stats = parseStats(record)
  if (stats.played === 0) return [[{ text: NOT_PLAYED }]]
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
      const name = variant === PLAIN_VARIANT ? 'рекорд' : game.id === 'treasure' ? variantLabel(variant) : variant
      return [{ text: `${name} — ${shown}` }]
    })
  return [[{ text: played }], ...records]
}

// Строка целиком — для проверок и подписи
export function lineText(line: Line): string {
  return line.map((p) => p.text).join('')
}
