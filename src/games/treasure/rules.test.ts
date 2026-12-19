import { describe, expect, it } from 'vitest'
import {
  TREASURE_BLAST_PENALTY,
  TREASURE_BLAST_SECONDS,
  TREASURE_HINT_MOVES,
  TREASURE_HINT_SECONDS,
  TREASURE_LIVES,
  TREASURE_MINES,
  TREASURE_RECORD_RULES,
  TREASURE_RULES,
  TREASURE_SIZES,
} from './config'
import {
  around,
  blasts,
  canDig,
  changed,
  defaultTreasures,
  dig,
  distance,
  formatClock,
  found,
  goldAt,
  hintAt,
  hintsOf,
  lives,
  marksLeft,
  maxTreasures,
  mineShareOf,
  minesNear,
  moves,
  movesTotal,
  nearest,
  numberAt,
  plural,
  score,
  secondsTotal,
  setMark,
  status,
  tapDig,
  TIME_VARIANT,
  TREASURE_COUNT,
  treasureCounts,
  variant,
  variantLabel,
  type Board,
  type Round,
  type Setup,
} from './rules'

// Карта 5×5 из строк: '.' — суша, '~' — море, 'T' — клад, 'M' — мина; узор — все золотые, немых нет,
// кроме клеток в списках empty (без мин рядом — пусто) и silent (у мины — пусто)
function board(rows: string[], pattern: { empty?: number[]; silent?: number[] } = {}): Board {
  const cols = rows[0].length
  const cells = rows.join('').split('')
  return {
    cols,
    rows: rows.length,
    land: cells.map((ch) => ch !== '~'),
    treasures: cells.flatMap((ch, i) => (ch === 'T' ? [i] : [])),
    piers: [],
    gold: cells.map((_, i) => !pattern.empty?.includes(i)),
    silent: cells.map((_, i) => !!pattern.silent?.includes(i)),
    mines: cells.flatMap((ch, i) => (ch === 'M' ? [i] : [])),
  }
}

const at = (x: number, y: number, cols = 5) => y * cols + x

// Копнуть по очереди; ход должен состояться
function digAll(b: Board, cells: number[]): Round {
  let round: Round = { board: b, digs: [] }
  for (const c of cells) {
    const next = dig(round, c)
    if (!next) throw new Error(`не копается ${c}`)
    round = next
  }
  return round
}

describe('расстояние', () => {
  it('шаги по горизонтали и вертикали; море не мешает', () => {
    const b = board(['.~~~T', '.~~~.', '.....', '.....', '.....'])
    expect(distance(at(0, 0), at(4, 0), 5)).toBe(4)
    const r = digAll(b, [at(0, 0)])
    expect(numberAt(r, at(0, 0))).toBe(4) // через море напрямик
  })

  it('до ближайшего из нескольких кладов', () => {
    const b = board(['T....', '.....', '.....', '.....', '....T'])
    expect(nearest(at(3, 3), b.treasures, 5)).toBe(2)
    expect(numberAt(digAll(b, [at(1, 1)]), at(1, 1))).toBe(2)
    expect(numberAt(digAll(b, [at(3, 4)]), at(3, 4))).toBe(1)
    expect(nearest(0, [], 5)).toBeNull()
  })

  it('0 — клад найден', () => {
    const b = board(['T....', '.....', '.....', '.....', '....T'])
    const r = digAll(b, [at(0, 0)])
    expect(numberAt(r, at(0, 0))).toBe(0)
    expect(found(r)).toEqual([at(0, 0)])
  })
})

describe('пересчёт после находки', () => {
  it('числа прежних раскопок — по оставшимся кладам; изменившиеся — списком до следующего хода', () => {
    const b = board(['T....', '.....', '.....', '.....', '....T'])
    const r1 = digAll(b, [at(1, 0), at(4, 3)])
    expect(numberAt(r1, at(1, 0))).toBe(1)
    expect(numberAt(r1, at(4, 3))).toBe(1)
    const r2 = dig(r1, at(0, 0))!
    expect(numberAt(r2, at(1, 0))).toBe(7) // теперь до клада в углу (4, 4)
    expect(numberAt(r2, at(4, 3))).toBe(1)
    expect(changed(r2)).toEqual([at(1, 0)])
    const r3 = dig(r2, at(2, 2))!
    expect(changed(r3)).toEqual([]) // подсветка — до следующего хода
  })

  it('последний клад найден — числа остаются прежними', () => {
    const b = board(['T....', '.....', '.....', '.....', '.....'])
    const r = digAll(b, [at(2, 0), at(0, 0)])
    expect(numberAt(r, at(2, 0))).toBe(2)
    expect(changed(r)).toEqual([])
  })
})

describe('копнуть нельзя', () => {
  it('море и раскопанная клетка — без хода', () => {
    const b = board(['.~~~T', '.~~~.', '.....', '.....', '.....'])
    const r = digAll(b, [at(0, 0)])
    expect(dig(r, at(1, 0))).toBeNull() // море
    expect(dig(r, at(0, 0))).toBeNull() // уже раскопана
    expect(dig(r, -1)).toBeNull()
    expect(dig(r, 25)).toBeNull()
    expect(moves(r)).toBe(1)
  })
})

describe('подсказка клетки (Р-23)', () => {
  it('восемь соседей: в середине 8, в углу 3, на краю 5; сама клетка — не сосед', () => {
    expect(around(at(2, 2), 5, 5)).toHaveLength(8)
    expect(around(at(0, 0), 5, 5).sort((a, b) => a - b)).toEqual([at(1, 0), at(0, 1), at(1, 1)])
    expect(around(at(2, 0), 5, 5)).toHaveLength(5)
    expect(around(at(2, 2), 5, 5)).not.toContain(at(2, 2))
  })

  it('у мины — «мин рядом: K» (по восьми соседям, подорванные тоже); дальше — «до клада»', () => {
    const b = board(['T....', '.M...', '..M..', '.....', '....T'])
    const r = digAll(b, [at(2, 1), at(3, 3), at(1, 0), at(4, 1)])
    expect(minesNear(b, at(2, 1))).toBe(2)
    expect(hintAt(r, at(2, 1))).toEqual({ kind: 'near', near: 2 })
    expect(hintAt(r, at(3, 3))).toEqual({ kind: 'near', near: 1 }) // по диагонали
    expect(hintAt(r, at(1, 0))).toEqual({ kind: 'near', near: 1 })
    expect(hintAt(r, at(4, 1))).toEqual({ kind: 'gold', n: 3 }) // мин рядом нет
    const blown = dig(r, at(1, 1))!
    expect(hintAt(blown, at(1, 1))).toEqual({ kind: 'mine' })
    expect(hintAt(blown, at(2, 1))).toEqual({ kind: 'near', near: 2 })
    expect(hintAt(r, at(0, 4))).toBeNull() // не раскопана
  })

  it('немая клетка у мины — пусто; пустая клетка без мин рядом — пусто; золота у мины нет', () => {
    const b = board(['T....', '.....', '..M..', '.....', '....T'], { silent: [at(2, 1), at(0, 0)], empty: [at(2, 1), at(4, 0)] })
    const r = digAll(b, [at(2, 1), at(4, 0), at(1, 3)])
    expect(hintAt(r, at(2, 1))).toEqual({ kind: 'empty' }) // немая, хоть и «пустая» в золоте
    expect(hintAt(r, at(4, 0))).toEqual({ kind: 'empty' })
    expect(hintAt(r, at(1, 3))).toEqual({ kind: 'near', near: 1 }) // золотая по узору, но у мины — красная
    expect(goldAt(r, at(1, 3))).toBeNull()
  })

  it('сундук: у мины — с числом, без мин рядом — без; немым не бывает', () => {
    const b = board(['T....', '.....', '..M..', '...T.', '.....'], { silent: [at(3, 3)] })
    const r = digAll(b, [at(0, 0), at(3, 3)])
    expect(hintAt(r, at(0, 0))).toEqual({ kind: 'chest', near: 0 })
    expect(hintAt(r, at(3, 3))).toEqual({ kind: 'chest', near: 1 })
  })

  it('«мин рядом» не меняется от находок; «до клада» пересчитывается и только оно подсвечено', () => {
    const b = board(['T....', '.....', '...M.', '.....', '....T'])
    const r1 = digAll(b, [at(1, 0), at(4, 3)])
    expect(hintAt(r1, at(4, 3))).toEqual({ kind: 'near', near: 1 })
    expect(goldAt(r1, at(1, 0))).toBe(1)
    const r2 = dig(r1, at(0, 0))!
    expect(goldAt(r2, at(1, 0))).toBe(7)
    expect(hintAt(r2, at(4, 3))).toEqual({ kind: 'near', near: 1 })
    expect(changed(r2)).toEqual([at(1, 0)])
  })

  it('подсказки всех раскопок разом — те же, что по одной', () => {
    const b = board(['T....', '.M...', '..M..', '...T.', '.....'], { silent: [at(2, 1)], empty: [at(4, 4)] })
    const r = digAll(b, [at(4, 0), at(2, 1), at(1, 1), at(4, 4), at(3, 3), at(0, 4)])
    expect(hintsOf(r).map((p) => p.hint)).toEqual(r.digs.map((c) => hintAt(r, c)))
  })
})

describe('мины', () => {
  const b = board(['T....', '.....', '..M..', '.....', '....T'])

  it('подрыв — минус жизнь и +3 хода; мина видна в раскопках', () => {
    const r = digAll(b, [at(0, 1), at(2, 2)])
    expect(blasts(r)).toEqual([at(2, 2)])
    expect(lives(r)).toBe(TREASURE_LIVES - 1)
    expect(moves(r)).toBe(2 + TREASURE_BLAST_PENALTY)
    expect(numberAt(r, at(2, 2))).toBeNull()
    expect(status(r)).toBe('play')
  })

  it('третий подрыв — партия проиграна, дальше не копается', () => {
    const three = board(['T.M..', '.....', '..M..', '.....', 'M...T'])
    const r = digAll(three, [at(2, 0), at(2, 2), at(0, 4)])
    expect(lives(r)).toBe(0)
    expect(moves(r)).toBe(3 + 3 * TREASURE_BLAST_PENALTY)
    expect(status(r)).toBe('lost')
    expect(canDig(r, at(0, 0))).toBe(false)
  })
})

describe('победа', () => {
  it('все клады найдены — победа, ходов = раскопки + штрафы', () => {
    const b = board(['T....', '.....', '..M..', '.....', '....T'])
    const r = digAll(b, [at(0, 0), at(2, 2), at(4, 4)])
    expect(status(r)).toBe('won')
    expect(moves(r)).toBe(3 + TREASURE_BLAST_PENALTY)
    expect(dig(r, at(1, 1))).toBeNull()
  })
})

describe('слова', () => {
  it('ход, хода, ходов; вариант рекорда', () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map((n) => plural(n, 'ход', 'хода', 'ходов'))).toEqual([
      'ход',
      'хода',
      'ходов',
      'ходов',
      'ходов',
      'ход',
      'хода',
      'ходов',
      'ходов',
    ])
  })
})

describe('вариант рекорда (Р-22)', () => {
  const base: Setup = { mode: 'moves', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false }

  it('«режим · размер · кладов · мины · помощник» и метка правил в конце (Р-23)', () => {
    const tag = ` #${TREASURE_RECORD_RULES}`
    expect(variant(base)).toBe('на ходы · 9×9 · 3 клада · мины мало' + tag)
    expect(variant({ ...base, helper: true })).toBe('на ходы · 9×9 · 3 клада · мины мало · с помощником' + tag)
    expect(variant({ mode: 'time', cols: 12, rows: 16, treasures: 10, mines: 'many', helper: true })).toBe(
      'на время · 12×16 · 10 кладов · мины много · с помощником' + tag,
    )
    expect(variant({ ...base, cols: 6, rows: 6, treasures: 1, mines: 'none' })).toBe('на ходы · 6×6 · 1 клад · без мин' + tag)
    expect(variant({ ...base, mode: 'time' }).startsWith(TIME_VARIANT)).toBe(true)
  })

  it('рекорд новых правил — ключ, которого не было до обновления; в «Статистике» — без метки, прежние — с пометкой', () => {
    const old = 'на ходы · 9×9 · 3 клада · мины мало'
    expect(variant(base)).not.toBe(old)
    expect(variantLabel(variant(base))).toBe(old)
    expect(variantLabel(old)).toBe(old + ' (прежние правила)')
    expect(variantLabel(old + ` #${TREASURE_RECORD_RULES - 1}`)).toBe(old + ' (прежние правила)')
    expect(variantLabel(old + ' · с помощником')).toBe(old + ' · с помощником (прежние правила)')
  })

  it('архипелаг (версия правил 3) рекорды ещё раз не делит: ключ — метка #2, как у одной подсказки', () => {
    expect(TREASURE_RULES).toBe(3)
    expect(TREASURE_RECORD_RULES).toBe(2)
    expect(variant(base)).toBe('на ходы · 9×9 · 3 клада · мины мало #2')
    expect(variantLabel('на ходы · 9×9 · 3 клада · мины мало #2')).toBe('на ходы · 9×9 · 3 клада · мины мало')
  })

  it('варианты раздельны: режим, размер, клады, мины, помощник дают разные строки', () => {
    const all = [
      base,
      { ...base, mode: 'time' as const },
      { ...base, cols: 12, rows: 16 },
      { ...base, treasures: 4 },
      { ...base, mines: 'many' as const },
      { ...base, mines: 'none' as const },
      { ...base, helper: true },
    ].map(variant)
    expect(new Set(all).size).toBe(all.length)
  })

  it('кладов не больше суши / 6: суша — не меньше 55 % карты; от 1 до 10', () => {
    expect(maxTreasures(9, 9)).toBe(7) // суша ≥ 45 клеток
    expect(maxTreasures(6, 6)).toBe(3) // ≥ 20
    expect(maxTreasures(12, 16)).toBe(10) // 17 — больше 10
    expect(maxTreasures(4, 4)).toBe(1) // ≥ 9
  })

  it('кладов по умолчанию — по размеру: малая 2, средняя 3, большая 6; своя — по площади, не больше предела', () => {
    // Выбор размера на панели ставит defaultTreasures его размера
    expect([TREASURE_SIZES.small, TREASURE_SIZES.medium, TREASURE_SIZES.large].map(({ cols, rows }) => defaultTreasures(cols, rows))).toEqual([2, 3, 6])
    expect(defaultTreasures(4, 9)).toBe(2) // 36 клеток
    expect(defaultTreasures(10, 10)).toBe(3) // 100
    expect(defaultTreasures(12, 20)).toBe(6)
    expect(defaultTreasures(4, 4)).toBe(1) // предел карты 4×4 — один клад
  })

  it('доля мин — по выбору и размеру: «мало» 0,08, «много» 0,15, на картах больше 100 клеток — 0,12', () => {
    expect(TREASURE_MINES).toEqual({ none: 0, few: 0.08, many: 0.15 })
    expect(mineShareOf('none', 12, 16)).toBe(0)
    expect(mineShareOf('few', 6, 6)).toBe(0.08)
    expect(mineShareOf('few', 12, 16)).toBe(0.08)
    expect(mineShareOf('many', 6, 6)).toBe(0.15)
    expect(mineShareOf('many', 9, 9)).toBe(0.15)
    expect(mineShareOf('many', 10, 10)).toBe(0.15) // ровно 100 — ещё не «больше»
    expect(mineShareOf('many', 12, 16)).toBe(0.12)
    expect(mineShareOf('many', 12, 20)).toBe(0.12)
  })
})

describe('счёт «на ходы» и «на время», цена подсказки (Р-22)', () => {
  const b = board(['T....', '.....', '..M..', '.....', '....T'])

  it('«на ходы»: подсказка +2 хода сверх раскопок и подрывов', () => {
    const r = digAll(b, [at(0, 1), at(2, 2)])
    expect(movesTotal(r, 0)).toBe(2 + TREASURE_BLAST_PENALTY)
    expect(movesTotal(r, 1)).toBe(2 + TREASURE_BLAST_PENALTY + TREASURE_HINT_MOVES)
    expect(TREASURE_HINT_MOVES).toBe(2)
    expect(score('moves', r, 2, 99_000)).toBe(movesTotal(r, 2))
  })

  it('«на время»: секунды секундомера, подрыв +20 с, подсказка +15 с; меньше секунды — вниз', () => {
    expect([TREASURE_BLAST_SECONDS, TREASURE_HINT_SECONDS]).toEqual([20, 15])
    const calm = digAll(b, [at(0, 1)])
    expect(secondsTotal(calm, 0, 61_999)).toBe(61)
    const blast = digAll(b, [at(0, 1), at(2, 2)])
    expect(secondsTotal(blast, 0, 10_000)).toBe(10 + 20)
    expect(secondsTotal(blast, 2, 10_000)).toBe(10 + 20 + 30)
    expect(score('time', blast, 1, 10_000)).toBe(10 + 20 + 15)
  })

  it('часы: «2:15», «0:05», «66:40»', () => {
    expect(formatClock(135)).toBe('2:15')
    expect(formatClock(5)).toBe('0:05')
    expect(formatClock(4000)).toBe('66:40')
  })
})

describe('общий счёт для «Статистики» (Р-25)', () => {
  const b = board(['T....', '.....', '..M..', '.....', '....T'])
  const setup: Setup = { mode: 'moves', cols: 5, rows: 5, treasures: 2, mines: 'few', helper: false }
  const won = digAll(b, [at(0, 0), at(2, 2), at(4, 4)]) // 3 раскопки, 1 подрыв

  it('победа «на ходы» не хуже нормы: победа, норма, подрывы, подсказки; по варианту — победа и счёт', () => {
    const total = movesTotal(won, 1) // 3 + штраф + подсказка
    const v = variant(setup)
    expect(treasureCounts(setup, won, 1, total, 0)).toEqual({
      [TREASURE_COUNT.won]: 1,
      [TREASURE_COUNT.wonMoves]: 1,
      [TREASURE_COUNT.atPar]: 1,
      [TREASURE_COUNT.blasts]: 1,
      [TREASURE_COUNT.hints]: 1,
      [TREASURE_COUNT.wins(v)]: 1,
      [TREASURE_COUNT.score(v)]: total,
    })
    expect(TREASURE_COUNT.wins(v)).toBe(`wins:${v}`)
    expect(TREASURE_COUNT.score(v)).toBe(`score:${v}`)
    // Хуже нормы — atPar 0, прочее то же
    expect(treasureCounts(setup, won, 1, total - 1, 0)[TREASURE_COUNT.atPar]).toBe(0)
  })

  it('победа «на время»: нормы нет, счёт — секунды', () => {
    const time: Setup = { ...setup, mode: 'time' }
    const v = variant(time)
    expect(treasureCounts(time, won, 0, 99, 42_500)).toEqual({
      won: 1,
      wonMoves: 0,
      atPar: 0,
      blasts: 1,
      hints: 0,
      [`wins:${v}`]: 1,
      [`score:${v}`]: 42 + TREASURE_BLAST_SECONDS,
    })
  })

  it('проигрыш и брошенная карта: победа 0, ключей варианта нет; подрывы и подсказки считаются', () => {
    const three = board(['T.M..', '.....', '..M..', '.....', 'M...T'])
    const lost = digAll(three, [at(2, 0), at(2, 2), at(0, 4)])
    expect(treasureCounts(setup, lost, 2, 10, 0)).toEqual({ won: 0, wonMoves: 0, atPar: 0, blasts: 3, hints: 2 })
    const left = digAll(b, [at(1, 1)]) // партия идёт — «Новая карта»
    expect(treasureCounts(setup, left, 0, null, 0)).toEqual({ won: 0, wonMoves: 0, atPar: 0, blasts: 0, hints: 0 })
  })
})

describe('пометки (Р-22)', () => {
  const b = board(['T....', '.....', '..M..', '.....', '....T'])

  it('пометка «Мина» защищает клетку от касания; «Снять» — копается', () => {
    const r = digAll(b, [at(0, 1)])
    const marks = setMark({}, at(2, 2), 'mine')
    expect(tapDig(r, marks, at(2, 2))).toBeNull()
    const off = setMark(marks, at(2, 2), null)
    expect(off).toEqual({})
    expect(tapDig(r, off, at(2, 2))?.digs).toEqual([at(0, 1), at(2, 2)])
  })

  it('«Тут нет» и «Возможно тут» не мешают копать', () => {
    const r = digAll(b, [at(0, 1)])
    const marks = setMark(setMark({}, at(1, 1), 'no'), at(3, 3), 'maybe')
    expect(tapDig(r, marks, at(1, 1))).not.toBeNull()
    expect(tapDig(r, marks, at(3, 3))).not.toBeNull()
  })

  it('пометки бесплатны: ходы и секунды не меняются; у раскопанной клетки пометки нет', () => {
    const r = digAll(b, [at(0, 1)])
    const marks = setMark(setMark(setMark({}, at(1, 1), 'no'), at(3, 3), 'maybe'), at(2, 2), 'mine')
    expect(movesTotal(r, 0)).toBe(1)
    expect(secondsTotal(r, 0, 5000)).toBe(5)
    const next = tapDig(r, marks, at(1, 1))!
    expect(marksLeft(marks, next)).toEqual({ [at(3, 3)]: 'maybe', [at(2, 2)]: 'mine' })
    expect(movesTotal(next, 0)).toBe(2)
  })
})
