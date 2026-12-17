import { describe, expect, it } from 'vitest'
import { dig, type Board, type Round } from './rules'
import { helperView, knowledge, pickMove, takeHint } from './solver'

// Карта из строк: '.' — суша, '~' — море, 'T' — клад, 'M' — мина
function board(rows: string[]): Board {
  const cols = rows[0].length
  const cells = rows.join('').split('')
  return {
    cols,
    rows: rows.length,
    land: cells.map((ch) => ch !== '~'),
    treasures: cells.flatMap((ch, i) => (ch === 'T' ? [i] : [])),
    mines: cells.flatMap((ch, i) => (ch === 'M' ? [i] : [])),
  }
}

const at = (x: number, y: number, cols = 5) => y * cols + x

function digAll(b: Board, cells: number[]): Round {
  let round: Round = { board: b, digs: [] }
  for (const c of cells) {
    const next = dig(round, c)
    if (!next) throw new Error(`не копается ${c}`)
    round = next
  }
  return round
}

const cellsOf = (flags: boolean[]) => flags.flatMap((ok, c) => (ok ? [c] : []))

// Клады в углах (0, 0) и (4, 4), мина в середине. Раскопки: угол (4, 0) — «4», молчит про мины;
// (2, 1) — «3» и красное «1» (мина под ней)
const MAP = board(['T....', '.....', '..M..', '.....', '....T'])
const ROUND = digAll(MAP, [at(4, 0), at(2, 1)])

describe('«Помощник» (Р-22)', () => {
  it('затемнены ровно клетки, где клада быть не может по всем раскопкам', () => {
    // Клад возможен не ближе 4 от (4, 0) и не ближе 3 от (2, 1)
    const dark = [
      [1, 0], [2, 0], [3, 0],
      [0, 1], [1, 1], [3, 1], [4, 1],
      [1, 2], [2, 2], [3, 2], [4, 2],
      [2, 3], [4, 3],
    ].map(([x, y]) => at(x, y))
    expect(cellsOf(helperView(ROUND).dark)).toEqual(dark.sort((a, b) => a - b))
  })

  it('раскопанные клетки не затемнены и не обведены', () => {
    const view = helperView(ROUND)
    for (const c of ROUND.digs) {
      expect(view.dark[c]).toBe(false)
      expect(view.frame[c]).toBe(false)
    }
  })

  it('красная рамка — на расстоянии ровно красного числа и не исключённые другими раскопками', () => {
    // Соседи (2, 1): (2, 0) — в двух шагах от «молчащей» (4, 0), (3, 1) — в зоне первой раскопки: мины там нет
    expect(cellsOf(helperView(ROUND).frame)).toEqual([at(1, 1), at(2, 2)])
  })

  it('без красных чисел рамок нет', () => {
    const calm = digAll(MAP, [at(4, 0)])
    expect(cellsOf(helperView(calm).frame)).toEqual([])
  })

  it('меняется после хода: новая раскопка — новое затемнение', () => {
    const before = cellsOf(helperView(ROUND).dark)
    const after = cellsOf(helperView(dig(ROUND, at(0, 4))!).dark)
    expect(after).not.toEqual(before)
  })
})

describe('«Подсказка» (Р-22)', () => {
  it('клетка решателя, без возможной мины; цена — одна подсказка', () => {
    const { cell, hints } = takeHint(ROUND, 0)
    expect(cell).toBe(pickMove(ROUND))
    expect(cell).not.toBeNull()
    expect(knowledge(ROUND).mine[cell!]).toBe(false)
    expect(hints).toBe(1)
    expect(takeHint(ROUND, 4).hints).toBe(5)
  })

  it('безопасной клетки нет — null и без цены', () => {
    // Соседи первой раскопки — море; мины в двух шагах — красное «2», вся прочая суша под подозрением;
    // клад на расстоянии 4 — пять возможных клеток, ни одна не точна
    const tight = board(['.~M..', '~~.T.', 'M....', '.....', '.....'])
    const round = digAll(tight, [at(0, 0)])
    expect(pickMove(round)).toBeNull()
    expect(takeHint(round, 2)).toEqual({ cell: null, hints: 2 })
    // Рамка — ровно в двух шагах: обе мины
    expect(cellsOf(helperView(round).frame)).toEqual([at(2, 0), at(0, 2)])
  })

  it('все клады найдены — подсказки нет, без цены', () => {
    const won = digAll(MAP, [at(4, 0), at(0, 0), at(4, 4)])
    expect(takeHint(won, 1)).toEqual({ cell: null, hints: 1 })
  })
})
