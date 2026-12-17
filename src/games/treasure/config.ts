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

// Кладов на карте: по умолчанию, от и до; не больше суши × TREASURE_PER_LAND (суша — наименьшая возможная
// доля TREASURE_LAND_MIN от клеток карты, вниз), но хотя бы один
export const TREASURE_COUNT = 3
export const TREASURE_COUNT_MIN = 1
export const TREASURE_COUNT_MAX = 10
export const TREASURE_PER_LAND = 1 / 6

// Остров: доля суши от всех клеток — от и до (не меньше половины); суша на краю карты растёт реже —
// с этой вероятностью, чтобы вокруг острова было море
export const TREASURE_LAND_MIN = 0.55
export const TREASURE_LAND_MAX = 0.65
export const TREASURE_EDGE_LAND = 0.25

// Мины: доля клеток суши (округление, не меньше одной); «нет» — без мин
export const TREASURE_MINES = { none: 0, few: 0.05, many: 0.1 } as const
// Мины «мало» до Р-22 — для партий, записанных до выбора мин (в записи нет доли)
export const TREASURE_MINES_FEW_V1 = 0.06
// Красное число «до мины» — на расстоянии 1…TREASURE_MINE_NEAR; дальше про мины молчит
export const TREASURE_MINE_NEAR = 2
// Попыток разложить мины так, чтобы решатель прошёл карту; не вышло — одной миной меньше
export const TREASURE_MINE_TRIES = 30

// Жизни и штраф за подрыв: ходов сверх самой раскопки; «на время» — секунд
export const TREASURE_LIVES = 3
export const TREASURE_BLAST_PENALTY = 3
export const TREASURE_BLAST_SECONDS = 20

// «Подсказка»: цена — ходов или секунд «на время»
export const TREASURE_HINT_MOVES = 2
export const TREASURE_HINT_SECONDS = 15

// Долгий тап по клетке — меню пометок, мс
export const TREASURE_LONG_TAP = 500
