// «Кладоискатель» (Р-10, Р-21, Р-22): числа игры в одном месте — правка здесь, а не по коду.
// Подбираются после проб человека (docs/03-План.md, «Открыто»). Награды фишками — src/games/rewards.ts

// Размеры карты на выбор: «малая», «средняя» (по умолчанию), «большая»; «своя» — в пределах ниже
export const TREASURE_SIZES = {
  small: { cols: 6, rows: 6 },
  medium: { cols: 9, rows: 9 },
  large: { cols: 12, rows: 16 },
} as const

// Своя карта: ширина и высота — от и до (ширина больше 12 на телефоне не влезает)
export const TREASURE_COLS_MIN = 4
export const TREASURE_COLS_MAX = 12
export const TREASURE_ROWS_MIN = 4
export const TREASURE_ROWS_MAX = 20

// Карта «средняя» 9×9 — по умолчанию
export const TREASURE_COLS = TREASURE_SIZES.medium.cols
export const TREASURE_ROWS = TREASURE_SIZES.medium.rows

// Кладов по умолчанию — по площади карты (Р-23, человек 18.12): до 36 клеток (малая 6×6) — 2, до 100 (средняя
// 9×9) — 3, больше (большая 12×16) — 6; своя — так же по площади, но не больше предела карты (maxTreasures)
export const TREASURE_COUNT_BY_AREA: readonly { upTo: number; count: number }[] = [
  { upTo: 36, count: 2 },
  { upTo: 100, count: 3 },
  { upTo: Infinity, count: 6 },
]
// Кладов на карте: от и до; не больше суши × TREASURE_PER_LAND (суша — наименьшая возможная
// доля TREASURE_LAND_MIN от клеток карты, вниз), но хотя бы один
export const TREASURE_COUNT_MIN = 1
export const TREASURE_COUNT_MAX = 10
export const TREASURE_PER_LAND = 1 / 6

// Остров: доля суши от всех клеток — от и до (не меньше половины); суша на краю карты растёт реже —
// с этой вероятностью, чтобы вокруг острова было море
export const TREASURE_LAND_MIN = 0.55
export const TREASURE_LAND_MAX = 0.65
export const TREASURE_EDGE_LAND = 0.25

// Архипелаг (Р-23 п. 2, человек 18.12): островов по площади карты — до 36 клеток 2, до 100 — 2–3, больше — 3–4
// (число внутри диапазона — от зерна). Острова не касаются друг друга даже углом; каждый — не меньше
// TREASURE_ISLAND_MIN клеток. Не сложились за TREASURE_ISLAND_TRIES попыток — островов на один меньше, до одного
export const TREASURE_ISLANDS_BY_AREA: readonly { upTo: number; min: number; max: number }[] = [
  { upTo: 36, min: 2, max: 2 },
  { upTo: 100, min: 2, max: 3 },
  { upTo: Infinity, min: 3, max: 4 },
]
export const TREASURE_ISLAND_MIN = 4
export const TREASURE_ISLAND_TRIES = 8

// Мины: доля клеток суши (округление, не меньше одной); «нет» — без мин (Р-23, человек 18.12). «Много» на картах
// больше TREASURE_BIG_CELLS клеток — TREASURE_MINES_MANY_BIG; долю даёт mineShareOf (rules.ts)
export const TREASURE_MINES = { none: 0, few: 0.08, many: 0.15 } as const
export const TREASURE_MINES_MANY_BIG = 0.12
export const TREASURE_BIG_CELLS = 100
// Попыток разложить мины так, чтобы решатель прошёл карту; не вышло — одной миной меньше
export const TREASURE_MINE_TRIES = 30

// Подсказки клеток (Р-23, человек 18.12): клетка без мин рядом — золотая «до клада N» с долей TREASURE_GOLD
// (по выбору мин), иначе пустая; клетка у мины — «мин рядом: K», кроме доли немых TREASURE_SILENT (пустые).
// Узор, на котором решатель застрял без мин, строится заново — до TREASURE_HINT_TRIES попыток, потом запасной
export const TREASURE_GOLD = { none: 0.55, few: 0.4, many: 0.35 } as const
export const TREASURE_SILENT = 0.25
export const TREASURE_HINT_TRIES = 10

// Версия правил в записи партии: поднялась — незаконченная партия прежней версии сбрасывается.
// 2 — одна подсказка в клетке; 3 — архипелаг с причалами; 4 — бонусы в клетках
export const TREASURE_RULES = 4
// Версия правил в варианте рекорда: рекорды прежней версии — отдельно, с пометкой «(прежние правила)». Архипелаг
// и бонусы рекорды ещё раз не делят (человек 18.12) — та же 2, что у одной подсказки
export const TREASURE_RECORD_RULES = 2

// Бонусы в клетках (Р-23 п. 3, человек 18.12, по пробе решателя): сколько на карте — по площади, как кладов
// и островов: до 36 клеток (малая 6×6) — 1, до 100 (средняя 9×9) — 2, больше (большая 12×16) — 3
export const TREASURE_BONUSES_BY_AREA: readonly { upTo: number; count: number }[] = [
  { upTo: 36, count: 1 },
  { upTo: 100, count: 2 },
  { upTo: Infinity, count: 3 },
]
// Бонус у причала (решение владельца 19.12 в #29): на картах до стольких клеток бонус прячется только в причале
// или в восьми клетках вокруг — там мин не бывает, бонус не отнимает место у мины. Граница — по пробнику
// (sim.ts): наименьшая, при которой без этого правила «мин легло» с бонусами не ниже 80 % и не ниже, чем без
// бонусов, больше чем на 1 п. п., на всех картах больше неё. Проба на 50 зёрнах (своё «Много», кладов наибольшее):
// без правила разница — 4×4 3,7; 4×5 2; 5×4 5; 6×4 3; 5×6 1,3 п. п.; 6×5 0,7; готовая 6×6 0,6 — граница 30 (5×6)
export const TREASURE_BONUS_PIER_UPTO = 30
// «Лопата»: сколько раскопок после включения защищены (мина под ними обезврежена)
export const TREASURE_SHOVEL_DIGS = 3

// Жизни и штраф за подрыв: ходов сверх самой раскопки; «на время» — секунд
export const TREASURE_LIVES = 3
export const TREASURE_BLAST_PENALTY = 3
export const TREASURE_BLAST_SECONDS = 20

// «Подсказка»: цена — ходов или секунд «на время»
export const TREASURE_HINT_MOVES = 2
export const TREASURE_HINT_SECONDS = 15

// Долгий тап по клетке — меню пометок, мс
export const TREASURE_LONG_TAP = 500
