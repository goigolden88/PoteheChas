// «Кладоискатель» (Р-10, Р-21): числа игры в одном месте — правка здесь, а не по коду.
// Подбираются после проб человека (docs/03-План.md, «Открыто»). Награды фишками — src/games/rewards.ts

// Карта «средняя» 9×9 (размер, клады и мины на выбор — следующая задача)
export const TREASURE_COLS = 9
export const TREASURE_ROWS = 9
export const TREASURE_COUNT = 3 // кладов на карте

// Остров: доля суши от всех клеток — от и до (не меньше половины); суша на краю карты растёт реже —
// с этой вероятностью, чтобы вокруг острова было море
export const TREASURE_LAND_MIN = 0.55
export const TREASURE_LAND_MAX = 0.65
export const TREASURE_EDGE_LAND = 0.25

// Мины «мало»: доля клеток суши (округление, не меньше одной)
export const TREASURE_MINES_FEW = 0.06
// Красное число «до мины» — на расстоянии 1…TREASURE_MINE_NEAR; дальше про мины молчит
export const TREASURE_MINE_NEAR = 2
// Попыток разложить мины так, чтобы решатель прошёл карту; не вышло — одной миной меньше
export const TREASURE_MINE_TRIES = 30

// Жизни и штраф за подрыв: ходов сверх самой раскопки
export const TREASURE_LIVES = 3
export const TREASURE_BLAST_PENALTY = 3
