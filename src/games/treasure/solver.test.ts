import { describe, expect, it } from 'vitest'
import { dig, scan, useShovel, type BonusKind, type Board, type Round } from './rules'
import { firstZone, helperView, knowledge, pickMove, safeZone, takeHint } from './solver'

// Карта из строк: '.' — суша, '~' — море, 'T' — клад, 'M' — мина, 'P' — причал; бонусы — 'S' «Лопата»,
// 'D' «Миноискатель», 'C' «Компас», 'H' «Сердце»; узор — все золотые, немых нет, кроме клеток в списках empty
// (без мин рядом — пусто) и silent (у мины — пусто)
const BONUS: Record<string, BonusKind> = { S: 'shovel', D: 'detector', C: 'compass', H: 'heart' }

function board(rows: string[], pattern: { empty?: number[]; silent?: number[] } = {}): Board {
  const cols = rows[0].length
  const cells = rows.join('').split('')
  return {
    cols,
    rows: rows.length,
    land: cells.map((ch) => ch !== '~'),
    treasures: cells.flatMap((ch, i) => (ch === 'T' ? [i] : [])),
    piers: cells.flatMap((ch, i) => (ch === 'P' ? [i] : [])),
    bonuses: cells.flatMap((ch, i) => (BONUS[ch] ? [{ cell: i, kind: BONUS[ch] }] : [])),
    gold: cells.map((_, i) => !pattern.empty?.includes(i)),
    silent: cells.map((_, i) => !!pattern.silent?.includes(i)),
    mines: cells.flatMap((ch, i) => (ch === 'M' ? [i] : [])),
  }
}

const at = (x: number, y: number, cols = 5) => y * cols + x

function digAll(b: Board | Round, cells: number[]): Round {
  let round: Round = 'board' in b ? b : { board: b, digs: [] }
  for (const c of cells) {
    const next = dig(round, c)
    if (!next) throw new Error(`не копается ${c}`)
    round = next
  }
  return round
}

const cellsOf = (flags: boolean[]) => flags.flatMap((ok, c) => (ok ? [c] : []))
const sorted = (cells: number[]) => [...cells].sort((a, b) => a - b)

// Клады в углах (0, 0) и (4, 4), мина в середине. Раскопки: угол (4, 0) — золотое «4» (мин рядом нет);
// (2, 1) — «мин рядом: 1» (мина под ней)
const MAP = board(['T....', '.....', '..M..', '.....', '....T'])
const ROUND = digAll(MAP, [at(4, 0), at(2, 1)])

describe('знание решателя (Р-23)', () => {
  // Мина (2, 2) под перешейком; клад (4, 2). Первая раскопка (2, 0)
  const NECK = ['.....', '.....', '~~M~T']

  it('«мин рядом: K», неизвестных соседей ровно K — все они мины; K мин известны — остальные соседи чисты', () => {
    const b = board(NECK)
    // (2, 1): «мин рядом: 1», из соседей-суши не чиста только (2, 2) — она мина
    const one = knowledge(digAll(b, [at(2, 0), at(2, 1)]))
    expect(one.mine[at(2, 2)]).toBe(true)
    expect(one.mine[at(0, 0)]).toBe(true) // пока ничего не известно
    // (1, 1): «мин рядом: 1», и это (2, 2) — (0, 0) и (0, 1) чисты
    const two = knowledge(digAll(b, [at(2, 0), at(2, 1), at(1, 1)]))
    expect(two.mine[at(0, 0)]).toBe(false)
    expect(two.mine[at(0, 1)]).toBe(false)
    expect(two.mine[at(2, 2)]).toBe(true)
    expect(two.mine[at(4, 0)]).toBe(true)
  })

  it('соседи золотой клетки чисты; соседи пустой — нет (она может быть немой у мины)', () => {
    const gold = knowledge(digAll(board(['....T']), [0, 1]))
    expect(gold.mine[2]).toBe(false)
    const empty = knowledge(digAll(board(['....T'], { empty: [1] }), [0, 1]))
    expect(empty.mine[2]).toBe(true)
    // Немая у мины — тоже пусто и тоже ничего не говорит
    const silent = board(['.....', '.....', '...M.', '....T'], { silent: [at(2, 1)] })
    expect(knowledge(digAll(silent, [at(0, 0), at(2, 1)])).mine[at(3, 2)]).toBe(true)
    expect(knowledge(digAll(silent, [at(0, 0), at(2, 1)])).mine[at(2, 2)]).toBe(true)
  })

  it('сундук без числа — мин рядом нет: соседи чисты; с числом — как «мин рядом»', () => {
    const b = board(['.....', '.....', 'T...T'])
    const k = knowledge(digAll(b, [at(4, 0), at(0, 2)]))
    expect(k.mine[at(1, 1)]).toBe(false)
    expect(k.mine[at(0, 1)]).toBe(false)
    expect(k.mine[at(2, 1)]).toBe(true)
    const m = board(['.....', '.M...', 'T...T'])
    const near = knowledge(digAll(m, [at(4, 0), at(0, 2)]))
    expect(near.mine[at(1, 1)]).toBe(true)
  })

  it('причал и восемь клеток вокруг — чисты (Р-23 п. 2): о чужом острове раскопки молчат, причал — вход без риска', () => {
    // Два острова через море; первая раскопка (0, 0) на левом. Справа — причал (4, 0) или его нет
    const rows = ['..~P.', '..~..', 'T.~..', '..~.T']
    const cols = 5
    const withPier = knowledge(digAll(board(rows), [at(0, 0)]))
    const nearPier = [at(3, 0), at(4, 0), at(3, 1), at(4, 1)]
    for (const c of nearPier) expect(withPier.mine[c]).toBe(false)
    expect(withPier.mine[at(3, 2)]).toBe(true) // вне зоны причала
    const noPier = knowledge(digAll(board(rows.map((r) => r.replace('P', '.'))), [at(0, 0)]))
    for (const c of nearPier) expect(noPier.mine[c]).toBe(true)
    expect(safeZone({ cols, rows: rows.length, piers: [at(3, 0)] }, null)).toEqual(sorted([at(2, 0), at(3, 0), at(4, 0), at(2, 1), at(3, 1), at(4, 1)]))
    expect(safeZone({ cols, rows: rows.length, piers: [] }, at(0, 0))).toEqual(firstZone(at(0, 0), cols, rows.length))
  })

  it('подорванная мина считается среди соседей «мин рядом»', () => {
    const b = board(NECK)
    // (2, 2) подорвана; (1, 1) — «мин рядом: 1» — значит, (0, 0) и (0, 1) чисты
    const k = knowledge(digAll(b, [at(2, 0), at(2, 2), at(1, 1)]))
    expect(k.mine[at(0, 0)]).toBe(false)
    expect(k.mine[at(0, 1)]).toBe(false)
  })
})

describe('«Помощник» (Р-22, Р-23)', () => {
  it('затемнены ровно клетки, где клада быть не может по золотым числам', () => {
    // Клад возможен не ближе 4 от (4, 0); красная (2, 1) о кладе не говорит
    const dark = [
      [1, 0], [2, 0], [3, 0],
      [3, 1], [4, 1],
      [3, 2], [4, 2],
      [4, 3],
    ].map(([x, y]) => at(x, y))
    expect(cellsOf(helperView(ROUND).dark)).toEqual(sorted(dark))
  })

  it('раскопанные клетки не затемнены и не обведены', () => {
    const view = helperView(ROUND)
    for (const c of ROUND.digs) {
      expect(view.dark[c]).toBe(false)
      expect(view.frame[c]).toBe(false)
    }
  })

  it('красная рамка — соседи «мин рядом», где мина возможна по знанию', () => {
    // Соседи (2, 1): (3, 0) и (3, 1) — в зоне первой раскопки и у золотой (4, 0): мины там нет
    expect(cellsOf(helperView(ROUND).frame)).toEqual(sorted([at(1, 0), at(2, 0), at(1, 1), at(1, 2), at(2, 2), at(3, 2)]))
  })

  it('без красных чисел рамок нет; у пустой клетки — тоже нет', () => {
    expect(cellsOf(helperView(digAll(MAP, [at(4, 0)])).frame)).toEqual([])
    const silent = board(['T....', '.....', '..M..', '.....', '....T'], { silent: [at(2, 1)] })
    expect(cellsOf(helperView(digAll(silent, [at(4, 0), at(2, 1)])).frame)).toEqual([])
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
    // Соседи первой раскопки — море; вся прочая суша под подозрением; клад на расстоянии 4 — пять возможных
    // клеток, ни одна не точна
    const tight = board(['.~M..', '~~.T.', 'M....', '.....', '.....'])
    const round = digAll(tight, [at(0, 0)])
    expect(pickMove(round)).toBeNull()
    expect(takeHint(round, 2)).toEqual({ cell: null, hints: 2 })
    expect(cellsOf(helperView(round).frame)).toEqual([]) // красных чисел нет
  })

  it('все клады найдены — подсказки нет, без цены', () => {
    const won = digAll(MAP, [at(4, 0), at(0, 0), at(4, 4)])
    expect(takeHint(won, 1)).toEqual({ cell: null, hints: 1 })
  })
})

describe('бонусы в знании решателя (Р-23 п. 3)', () => {
  it('обезвреженная «Лопатой» мина — известная мина: у «мин рядом: 1» остальные соседи чисты', () => {
    const b = board(['S....', '.....', '~~M~T'])
    const shovel = useShovel(digAll(b, [at(0, 0)]))!
    const r = digAll(shovel, [at(2, 2), at(1, 1)])
    const k = knowledge(r)
    expect(k.mine[at(2, 0)]).toBe(false)
    expect(k.mine[at(2, 1)]).toBe(false)
    // Без лопаты (то же, но подрыв) — так же: известна и подорванная
    const blast = knowledge(digAll(board(['.....', '.....', '~~M~T']), [at(0, 0), at(2, 2), at(1, 1)]))
    expect(blast.mine[at(2, 1)]).toBe(false)
  })

  it('«Миноискатель»: найденные мины известны, остальные клетки 3×3 чисты — «Подсказка» и «Помощник» это видят', () => {
    // Как «безопасной клетки нет», но в первой раскопке — миноискатель
    const tight = board(['D~M..', '~~.T.', 'M....', '.....', '.....'])
    const round = digAll(tight, [at(0, 0)])
    expect(pickMove(round)).toBeNull()
    const r = scan(round, at(1, 1))!
    const k = knowledge(r)
    expect(k.mine[at(2, 0)]).toBe(true)
    expect(k.mine[at(0, 2)]).toBe(true)
    for (const c of [at(2, 1), at(1, 2), at(2, 2)]) expect(k.mine[c]).toBe(false)
    const cell = pickMove(r)
    expect(cell).not.toBeNull()
    expect(tight.mines).not.toContain(cell)
    expect(takeHint(r, 0).cell).toBe(cell)
  })
})
