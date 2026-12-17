// Награды игр, которые приносят фишки (Р-05, Р-21): числа — в одном месте (CLAUDE.md, «Фишки — целыми»).
// Подбираются после проб человека (docs/03-План.md, «Открыто») — правка здесь, а не по коду.

// «Кладоискатель», режим «на ходы»: победа; ещё столько же — если ходов не больше нормы; проигрыш — 0
export const TREASURE_WIN = 50
export const TREASURE_PAR_BONUS = 50
export const TREASURE_LOSS = 0

// Фишки за партию «Кладоискателя»: won — все клады найдены, moves — ходов (с штрафами), par — норма карты
export function treasureReward(won: boolean, moves: number, par: number): number {
  if (!won) return TREASURE_LOSS
  return TREASURE_WIN + (moves <= par ? TREASURE_PAR_BONUS : 0)
}
