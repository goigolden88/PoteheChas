import { describe, expect, it } from 'vitest'
import { TREASURE_BLAST_PENALTY, TREASURE_LIVES } from './config'
import { blasts, canDig, changed, dig, distance, found, lives, moves, nearest, numberAt, plural, redAt, status, variant, type Board, type Round } from './rules'

// Карта 5×5 из строк: '.' — суша, '~' — море, 'T' — клад, 'M' — мина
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

describe('мины', () => {
  const b = board(['T....', '.....', '..M..', '.....', '....T'])

  it('красное число на 1 и 2, на 3 — молчит', () => {
    expect(redAt(b, at(2, 1))).toBe(1)
    expect(redAt(b, at(1, 1))).toBe(2)
    expect(redAt(b, at(2, 4))).toBe(2)
    expect(redAt(b, at(0, 1))).toBeNull() // 3
    expect(redAt(b, at(4, 4))).toBeNull() // 4
    expect(redAt(b, at(2, 2))).toBeNull() // сама мина
  })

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
    expect(variant(9, 9, 3)).toBe('на ходы · 9×9 · 3 клада · мины мало')
  })
})
