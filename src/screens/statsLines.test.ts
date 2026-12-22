import { describe, expect, it } from 'vitest'
import { withDay, type Days } from '../days'
import { rollVariant } from '../games/roll/records'
import { localDay, PLAIN_VARIANT } from '../games/stats'
import { variant } from '../games/treasure/rules'
import { average, dayLabel, gameStatsLines, lineText, NOT_PLAYED, percent, walletChart, walletLines } from './statsLines'

const casino = { kind: 'casino' as const }
const earn = { kind: 'earn' as const }
const texts = (game: typeof casino | typeof earn, record: unknown) => gameStatsLines(game, record).map(lineText)

describe('строки статистики: азартная игра', () => {
  it('нет записи — «ещё не играли»', () => {
    expect(texts(casino, undefined)).toEqual([NOT_PLAYED])
    expect(texts(casino, { played: 0 })).toEqual([NOT_PLAYED])
  })

  it('минус — знаком «−» и красным', () => {
    const [line] = gameStatsLines(casino, { played: 12, total: -350, bestWin: 500 })
    expect(lineText(line)).toBe('Партий: 12 · итог: −350 · лучший выигрыш: 500')
    expect(line.find((p) => p.text === '−350')?.tone).toBe('loss')
  })

  it('плюс — «+» и зелёным; тысячи — с неразрывным пробелом', () => {
    const [line] = gameStatsLines(casino, { played: 1200, total: 12500, bestWin: 3000 })
    expect(lineText(line)).toBe('Партий: 1 200 · итог: +12 500 · лучший выигрыш: 3 000')
    expect(line.find((p) => p.text === '+12 500')?.tone).toBe('gain')
  })

  it('ноль — без знака и цвета; выигрышей не было — лучший 0', () => {
    const [line] = gameStatsLines(casino, { played: 2, total: 0 })
    expect(lineText(line)).toBe('Партий: 2 · итог: 0 · лучший выигрыш: 0')
    expect(line.every((p) => p.tone === undefined)).toBe(true)
  })

  it('с рекордом серии — « · лучшая серия: N»; без него — строки нет', () => {
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 7 })).toEqual([
      'Партий: 3 · итог: +150 · лучший выигрыш: 350 · лучшая серия: 7',
    ])
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 0 })).toEqual(['Партий: 3 · итог: +150 · лучший выигрыш: 350'])
    expect(texts(casino, { played: 3, total: 150, bestWin: 350, bestStreak: 'x' })).toEqual(['Партий: 3 · итог: +150 · лучший выигрыш: 350'])
  })
})

describe('строки статистики: приносящая игра', () => {
  it('несколько вариантов рекорда — по строке на вариант', () => {
    expect(
      texts(earn, {
        played: 5,
        best: { 'на ходы · 9×9 · 3 клада · мины мало': 11, 'на время · 7×7 · 1 клад · без мин': 42 },
      }),
    ).toEqual(['Партий: 5', 'на время · 7×7 · 1 клад · без мин — 0:42', 'на ходы · 9×9 · 3 клада · мины мало — 11'])
  })

  it('«на время» — секунды часами «2:15»; «на ходы» — числом', () => {
    expect(
      texts(earn, {
        played: 2,
        best: { 'на время · 12×16 · 5 кладов · мины много · с помощником': 135, 'на ходы · 12×16 · 5 кладов · мины много · с помощником': 40 },
      }),
    ).toEqual(['Партий: 2', 'на время · 12×16 · 5 кладов · мины много · с помощником — 2:15', 'на ходы · 12×16 · 5 кладов · мины много · с помощником — 40'])
  })

  it('«Кладоискатель» (Р-23): прежний и новый ключ одного варианта — две строки, прежний с пометкой', () => {
    const treasure = { kind: 'earn' as const, id: 'treasure' }
    const old = 'на ходы · 9×9 · 3 клада · мины мало'
    const now = variant({ mode: 'moves', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
    const time = variant({ mode: 'time', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
    expect(gameStatsLines(treasure, { played: 4, best: { [old]: 11, [now]: 14, [time]: 135 } }).map(lineText)).toEqual([
      'Партий: 4',
      'на время · 9×9 · 3 клада · мины мало — 2:15',
      'на ходы · 9×9 · 3 клада · мины мало (прежние правила) — 11',
      'на ходы · 9×9 · 3 клада · мины мало — 14',
    ])
    // Другой игре метки не касаются
    expect(texts(earn, { played: 1, best: { [old]: 11 } })).toEqual(['Партий: 1', `${old} — 11`])
  })

  it('«Катись, фишка» (Р-31): прежний и новый рекорд — рядом, прежний с пометкой; метки «#2» на экране нет', () => {
    const roll = { kind: 'earn' as const, id: 'roll' }
    const best = { 'с бонусами': 340, 'без бонусов': 229, [rollVariant(true)]: 640, [rollVariant(false)]: 720 }
    expect(gameStatsLines(roll, { played: 9, best }).map(lineText)).toEqual([
      'Партий: 9',
      'без бонусов (прежние правила) — 229',
      'без бонусов — 720',
      'с бонусами (прежние правила) — 340',
      'с бонусами — 640',
    ])
  })

  it('вариант без названия — «рекорд»; рекордов нет — только партии', () => {
    expect(texts(earn, { played: 3, best: { [PLAIN_VARIANT]: 1500 } })).toEqual(['Партий: 3', 'рекорд — 1 500'])
    expect(texts(earn, { played: 1 })).toEqual(['Партий: 1'])
  })
})

describe('строки статистики: испорченная запись', () => {
  it('не объект или нет полей — «ещё не играли», без падения', () => {
    for (const record of [null, 'мусор', 42, [], {}, { total: -50 }, { played: 'x' }, { played: -3 }]) {
      expect(texts(casino, record)).toEqual([NOT_PLAYED])
      expect(texts(earn, record)).toEqual([NOT_PLAYED])
    }
  })

  it('испорченные поля отброшены, годные — показаны', () => {
    expect(texts(casino, { played: 4, total: 'много', bestWin: -1 })).toEqual(['Партий: 4 · итог: 0 · лучший выигрыш: 0'])
    expect(texts(earn, { played: 2, best: { малая: 'x', большая: 7 } })).toEqual(['Партий: 2', 'большая — 7'])
  })
})

// ─── Р-25: кошелёк, график, подробные строки ────────────────────────────────────────────────

const S = ' ' // неразрывный пробел: тысячи и « %»
const roulette = { kind: 'casino' as const, id: 'roulette' }
const blackjack = { kind: 'casino' as const, id: 'blackjack' }
const treasure = { kind: 'earn' as const, id: 'treasure' }
const coin = { kind: 'casino' as const, id: 'coin' }
const lines = (game: { kind: 'casino' | 'earn'; id: string }, record: unknown) => gameStatsLines(game, record).map(lineText)

describe('числа: доли, среднее, дата', () => {
  it('доли — целыми процентами, 0,5 и выше — вверх; из нуля — нет', () => {
    expect(percent(43, 100)).toBe(`43${S}%`)
    expect(percent(1, 8)).toBe(`13${S}%`) // 12,5
    expect(percent(1, 200)).toBe(`1${S}%`) // 0,5
    expect(percent(1, 3)).toBe(`33${S}%`)
    expect(percent(0, 5)).toBe(`0${S}%`)
    expect(percent(0, 0)).toBeUndefined()
  })

  it('среднее — одной цифрой после запятой, ровное — без «,0»; из нуля — нет', () => {
    expect(average(8, 10)).toBe('0,8')
    expect(average(5, 4)).toBe('1,3') // 1,25
    expect(average(42, 3)).toBe('14')
    expect(average(0, 7)).toBe('0')
    expect(average(3, 0)).toBeUndefined()
  })

  it('дата «ДД.ММ»', () => {
    expect(dayLabel('20261218')).toBe('18.12')
    expect(dayLabel('20270105')).toBe('05.01')
  })
})

describe('карточка кошелька', () => {
  const wallet = { balance: 1450, refills: 3, refilled: 2200 }

  it('«Фишки», «Сегодня» плюсом зелёным, «Пополнений · пополнено фишек (с ДД.ММ)»', () => {
    let days: Days = withDay({}, '20261218', -300, 700)
    days = withDay(days, '20261219', 120, 1450)
    const got = walletLines(wallet, days, '20261219')
    expect(got.map(lineText)).toEqual([`Фишки: 1${S}450`, 'Сегодня: +120', `Пополнений: 3 · пополнено фишек: 2${S}200 (с 18.12)`])
    expect(got[1].find((p) => p.text === '+120')?.tone).toBe('gain')
  })

  it('«Сегодня» минусом — красным; партий сегодня не было — «0» без цвета', () => {
    const days = withDay({}, '20261218', -300, 700)
    const minus = walletLines(wallet, days, '20261218')[1]
    expect(lineText(minus)).toBe('Сегодня: −300')
    expect(minus.find((p) => p.text === '−300')?.tone).toBe('loss')
    const zero = walletLines(wallet, days, '20261219')[1]
    expect(lineText(zero)).toBe('Сегодня: 0')
    expect(zero.every((p) => p.tone === undefined)).toBe(true)
  })

  it('дней ещё нет (до выкатки) — без «с …»', () => {
    expect(walletLines({ balance: 1000, refills: 2, refilled: 0 }, {}, '20261219').map(lineText)).toEqual([
      `Фишки: 1${S}000`,
      'Сегодня: 0',
      'Пополнений: 2 · пополнено фишек: 0',
    ])
  })
})

describe('график «Кошелёк по дням»', () => {
  const dayAfter = (n: number) => localDay(new Date(2026, 11, 1 + n))

  it('дней меньше двух — графика нет', () => {
    expect(walletChart({})).toBeNull()
    expect(walletChart(withDay({}, '20261218', 0, 950))).toBeNull()
  })

  it('точки по порядку дат: x — от 0 до 100, y — 0 у наибольшего, 100 у наименьшего; подписи', () => {
    let days: Days = {}
    days = withDay(days, '20261203', 0, 1500)
    days = withDay(days, '20261201', 0, 1000)
    days = withDay(days, '20261202', 0, 500)
    const chart = walletChart(days)
    expect(chart).toEqual({
      points: [
        { x: 0, y: 50 },
        { x: 50, y: 100 },
        { x: 100, y: 0 },
      ],
      from: '01.12',
      to: '03.12',
      max: 1500,
      min: 500,
    })
  })

  it('последние 14 дней с записью; все равны — линия посередине', () => {
    let days: Days = {}
    for (let n = 0; n < 20; n++) days = withDay(days, dayAfter(n), 0, 1000)
    const chart = walletChart(days)
    expect(chart?.points).toHaveLength(14)
    expect(chart?.points.every((p) => p.y === 50)).toBe(true)
    expect(chart?.from).toBe('07.12')
    expect(chart?.to).toBe('20.12')
  })
})

// Рулетка: каждое число по разу (37), 17 и 32 — ещё по 4, 5 и 7 — ещё по 3: 51 вращение
const ROULETTE_HITS: Record<string, number> = {}
for (let n = 0; n <= 36; n++) ROULETTE_HITS[`n${n}`] = 1
Object.assign(ROULETTE_HITS, { n17: 5, n32: 5, n5: 4, n7: 4 })
const ROULETTE_RECORD = {
  played: 51,
  total: 330,
  bestWin: 900,
  counts: { ...ROULETTE_HITS, small: 30, smallNet: -120, medium: 21, mediumNet: 450 },
  counted: 51,
  since: '20261218',
}

describe('подробно: рулетка', () => {
  it('образцовая запись — горячие, холодные, доли цветов, размер ставок, «с ДД.ММ»', () => {
    expect(lines(roulette, ROULETTE_RECORD)).toEqual([
      'Партий: 51 · итог: +330 · лучший выигрыш: 900',
      'Горячие: 17, 32, 5 · холодные: 0, 1, 2',
      `Красное 55${S}% · чёрное 43${S}% · зеро 2${S}%`,
      'Малые ставки (до 50): 30 · итог −120',
      'Средние (51–250): 21 · итог +450',
      'Крупные (от 251): 0',
      'Подробно — с 18.12',
    ])
    const small = gameStatsLines(roulette, ROULETTE_RECORD)[3]
    expect(small.find((p) => p.text === '−120')?.tone).toBe('loss')
  })

  it('горячие и холодные при равенстве — меньшее число первым', () => {
    const hits: Record<string, number> = {}
    for (let n = 0; n <= 36; n++) hits[`n${n}`] = 2
    hits.n36 = 3
    hits.n20 = 3
    hits.n9 = 1
    const got = lines(roulette, { played: 75, total: 0, counts: hits, counted: 75, since: '20261218' })
    expect(got[1]).toBe('Горячие: 20, 36, 0 · холодные: 9, 0, 1')
  })

  it('не выпавшее число — 0 (ключа нет): попадает в холодные', () => {
    const hits = { ...ROULETTE_HITS }
    delete hits.n13
    delete hits.n26
    const got = lines(roulette, { played: 49, total: 0, counts: hits, counted: 49 })
    expect(got[1]).toBe('Горячие: 17, 32, 5 · холодные: 13, 26, 0')
  })

  it(`меньше 37 вращений — «мало вращений» вместо горячих и холодных`, () => {
    const got = lines(roulette, { played: 3, total: -30, counts: { n3: 2, n0: 1, small: 3, smallNet: -30 }, counted: 3, since: '20261219' })
    expect(got).toEqual([
      'Партий: 3 · итог: −30 · лучший выигрыш: 0',
      'Горячие и холодные: мало вращений (3 из 37)',
      `Красное 67${S}% · чёрное 0${S}% · зеро 33${S}%`,
      'Малые ставки (до 50): 3 · итог −30',
      'Средние (51–250): 0',
      'Крупные (от 251): 0',
      'Подробно — с 19.12',
    ])
  })
})

const BLACKJACK_RECORD = {
  played: 100,
  total: -250,
  bestWin: 750,
  counts: {
    win: 43,
    loss: 47,
    push: 10,
    hands: 110,
    bust: 20,
    bjPlayer: 5,
    bjDealer: 4,
    bjBoth: 0,
    doubles: 6,
    doublesNet: 200,
    splits: 2,
    splitsNet: -100,
  },
  counted: 100,
  since: '20261218',
}

describe('подробно: блэкджек', () => {
  it('образцовая запись — победы и переборы, блэкджек сразу, удвоения и разделения', () => {
    const got = gameStatsLines(blackjack, BLACKJACK_RECORD)
    expect(got.map(lineText)).toEqual([
      'Партий: 100 · итог: −250 · лучший выигрыш: 750',
      `Победы 43${S}% · переборы 18${S}% рук`,
      `Блэкджек сразу: у вас 5 (5${S}%) · у дилера 4 (4${S}%) · у обоих 0`,
      'Удвоений: 6 · итог +200 · разделений: 2 · итог −100',
      'Подробно — с 18.12',
    ])
    expect(got[3].find((p) => p.text === '+200')?.tone).toBe('gain')
    expect(got[3].find((p) => p.text === '−100')?.tone).toBe('loss')
  })

  it('удвоений и разделений не было — без итога', () => {
    const counts = { ...BLACKJACK_RECORD.counts, doubles: 0, doublesNet: 0, splits: 0, splitsNet: 0 }
    expect(lines(blackjack, { ...BLACKJACK_RECORD, counts })[3]).toBe('Удвоений: 0 · разделений: 0')
  })
})

const vMoves = variant({ mode: 'moves', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
const vTime = variant({ mode: 'time', cols: 9, rows: 9, treasures: 3, mines: 'few', helper: false })
const TREASURE_RECORD = {
  played: 10,
  best: { [vMoves]: 11, [vTime]: 120 },
  counts: {
    won: 7,
    wonMoves: 5,
    atPar: 2,
    blasts: 8,
    hints: 12,
    bonuses: 5,
    'bonus:shovel': 2,
    'bonus:detector': 1,
    'bonus:compass': 1,
    'bonus:heart': 1,
    [`wins:${vMoves}`]: 3,
    [`score:${vMoves}`]: 42,
    [`wins:${vTime}`]: 2,
    [`score:${vTime}`]: 271,
  },
  counted: 10,
  since: '20261201',
}

describe('подробно: «Кладоискатель»', () => {
  it('образцовая запись — доли, на партию, бонусы, рекорд и среднее по варианту («на время» — часами)', () => {
    expect(lines(treasure, TREASURE_RECORD)).toEqual([
      'Партий: 10',
      'на время · 9×9 · 3 клада · мины мало — 2:00',
      'на ходы · 9×9 · 3 клада · мины мало — 11',
      `Победы 70${S}% · не хуже нормы 40${S}%`,
      'На партию: подрывов 0,8 · подсказок 1,2',
      'Бонусов найдено: 5',
      'на время · 9×9 · 3 клада · мины мало — рекорд 2:00 · в среднем 2:16',
      'на ходы · 9×9 · 3 клада · мины мало — рекорд 11 · в среднем 14',
      'Подробно — с 01.12',
    ])
  })

  it('побед «на ходы» не было — без «не хуже нормы»; побед нет — без строк вариантов', () => {
    const counts = { won: 0, wonMoves: 0, atPar: 0, blasts: 3, hints: 0, bonuses: 0 }
    expect(lines(treasure, { played: 2, counts, counted: 2, since: '20261201' })).toEqual([
      'Партий: 2',
      `Победы 0${S}%`,
      'На партию: подрывов 1,5 · подсказок 0',
      'Бонусов найдено: 0',
      'Подробно — с 01.12',
    ])
  })
})

describe('подробно: «Монетка»', () => {
  it('образцовая запись — орлы, решки, рёбра, рекорд лесенки', () => {
    const record = { played: 30, total: -50, bestWin: 400, bestStreak: 7, counts: { heads: 120, tails: 118, edges: 0, throws: 238 }, counted: 30, since: '20261218' }
    expect(lines(coin, record)).toEqual([
      'Партий: 30 · итог: −50 · лучший выигрыш: 400 · лучшая серия: 7',
      'Орлов: 120 · решек: 118 · рёбер: 0',
      'Рекорд лесенки: 7',
      'Подробно — с 18.12',
    ])
  })
})

describe('подробно: без counts и испорченные', () => {
  it('запись без counts — только прежние строки, как раньше', () => {
    expect(lines(roulette, { played: 5, total: 100, bestWin: 200 })).toEqual(['Партий: 5 · итог: +100 · лучший выигрыш: 200'])
    expect(lines(blackjack, { played: 5, total: 0 })).toEqual(['Партий: 5 · итог: 0 · лучший выигрыш: 0'])
    expect(lines(coin, { played: 2, total: 50, bestWin: 50, bestStreak: 1 })).toEqual(['Партий: 2 · итог: +50 · лучший выигрыш: 50 · лучшая серия: 1'])
    expect(lines(treasure, { played: 1, best: { [vMoves]: 11 } })).toEqual(['Партий: 1', 'на ходы · 9×9 · 3 клада · мины мало — 11'])
  })

  it('counts не объект — только прежние строки; since не дата — без «Подробно»', () => {
    expect(lines(roulette, { played: 5, total: 100, bestWin: 200, counts: 'мусор', since: '20261218' })).toEqual([
      'Партий: 5 · итог: +100 · лучший выигрыш: 200',
    ])
    const got = lines(coin, { played: 1, total: 0, counts: { heads: 1, tails: 0, edges: 0, throws: 1 }, counted: 1, since: '20261340' })
    expect(got).toEqual(['Партий: 1 · итог: 0 · лучший выигрыш: 0', 'Орлов: 1 · решек: 0 · рёбер: 0', 'Рекорд лесенки: 0'])
  })

  it('испорченные поля — их строки нет, остальные на месте, без падения', () => {
    // Рулетка: число минусом — ни горячих, ни долей; размер ставок дробью — мимо (как нет ключа)
    const hits = { ...ROULETTE_HITS, n5: -3 }
    expect(lines(roulette, { played: 3, total: 0, counts: { ...hits, small: 2.5, medium: 'x', large: -1 }, counted: 3 })).toEqual([
      'Партий: 3 · итог: 0 · лучший выигрыш: 0',
      'Малые ставки (до 50): 0',
      'Средние (51–250): 0',
    ])
    // Блэкджек: нет рук и побед — без первой строки и без «блэкджек сразу»; удвоения на месте
    expect(lines(blackjack, { played: 1, total: 0, counts: { win: 'x', hands: -2, bjPlayer: 1, doubles: 1, doublesNet: 100, splits: 0 }, counted: 1 })).toEqual([
      'Партий: 1 · итог: 0 · лучший выигрыш: 0',
      'Удвоений: 1 · итог +100 · разделений: 0',
    ])
    // «Кладоискатель»: партий в счёте нет (деление на ноль) — без долей и средних
    expect(lines(treasure, { played: 1, counts: { won: 1, blasts: 2, bonuses: 1 } })).toEqual(['Партий: 1', 'Бонусов найдено: 1'])
    // «Монетка»: орлы минусом — без строки бросков
    expect(lines(coin, { played: 1, total: 0, counts: { heads: -1, tails: 0, edges: 0 } })).toEqual(['Партий: 1 · итог: 0 · лучший выигрыш: 0', 'Рекорд лесенки: 0'])
  })
})
