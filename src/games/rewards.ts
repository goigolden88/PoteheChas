// Награды игр, которые приносят фишки (Р-05, Р-21, Р-22): числа — в одном месте (CLAUDE.md, «Фишки — целыми»).
// Подбираются после проб человека (docs/03-План.md, «Открыто») — правка здесь, а не по коду.

// «Кладоискатель»: победа — по размеру карты; «на ходы» и ходов не больше нормы — ещё столько же; проигрыш — 0
export const TREASURE_WIN_SMALL = 30 // «малая» 6×6
export const TREASURE_WIN = 50 // «средняя» 9×9
export const TREASURE_WIN_LARGE = 100 // «большая» 12×16
export const TREASURE_LOSS = 0
// «Своя» карта — как «средняя» по площади (её 81 клетка), кратно TREASURE_WIN_STEP, не меньше шага
export const TREASURE_WIN_AREA = 81
export const TREASURE_WIN_STEP = 10

// Размеры готовых карт — те же, что в src/games/treasure/config.ts (TREASURE_SIZES)
const PRESETS: Record<string, number> = { '6×6': TREASURE_WIN_SMALL, '9×9': TREASURE_WIN, '12×16': TREASURE_WIN_LARGE }

// Награда за победу на карте: размер готовой карты — её число (и у «своей» того же размера); иначе — по площади
export function treasureWin(cols: number, rows: number): number {
  const preset = PRESETS[`${cols}×${rows}`]
  if (preset !== undefined) return preset
  const byArea = (TREASURE_WIN * cols * rows) / TREASURE_WIN_AREA
  return Math.max(TREASURE_WIN_STEP, Math.round(byArea / TREASURE_WIN_STEP) * TREASURE_WIN_STEP)
}

// «Катись, фишка» (Р-28): банк забега — в кошелёк один к одному
export const ROLL_BANK_RATE = 1

// Фишки за забег «Катись, фишка»: банк забега × ROLL_BANK_RATE, целое ≥ 0 (испорченный банк — 0)
export function rollReward(bank: number): number {
  if (!Number.isFinite(bank) || bank <= 0) return 0
  return Math.floor(bank * ROLL_BANK_RATE)
}

// Фишки за партию «Кладоискателя»: won — все клады найдены; win — награда карты (treasureWin);
// atPar — «на ходы» и ходов (с подрывами и подсказками) не больше нормы; «на время» нормы нет — false
export function treasureReward(won: boolean, win: number, atPar: boolean): number {
  if (!won) return TREASURE_LOSS
  return win + (atPar ? win : 0)
}
