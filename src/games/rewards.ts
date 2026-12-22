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

// «Катись, фишка» (Р-28, Р-31): банк забега — в кошелёк один к трём, дробью «числитель / знаменатель»
export const ROLL_BANK_RATE: readonly [number, number] = [1, 3]

// Фишки за забег «Катись, фишка»: банк забега × ROLL_BANK_RATE вниз до целого, ≥ 0 (испорченный банк — 0)
export function rollReward(bank: number): number {
  if (!Number.isFinite(bank) || bank <= 0) return 0
  const [num, den] = ROLL_BANK_RATE
  return Math.floor((bank * num) / den)
}

// Доля словами для экрана и правил: [1, 3] — «один к трём»; чисел словами нет — «2 к 15»
const RATE_WORDS = ['один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять']
const RATE_WORDS_TO = ['одному', 'двум', 'трём', 'четырём', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти']
export function rateWords([num, den]: readonly [number, number]): string {
  const from = RATE_WORDS[num - 1]
  const to = RATE_WORDS_TO[den - 1]
  return from && to ? `${from} к ${to}` : `${num} к ${den}`
}

// Фишки за партию «Кладоискателя»: won — все клады найдены; win — награда карты (treasureWin);
// atPar — «на ходы» и ходов (с подрывами и подсказками) не больше нормы; «на время» нормы нет — false
export function treasureReward(won: boolean, win: number, atPar: boolean): number {
  if (!won) return TREASURE_LOSS
  return win + (atPar ? win : 0)
}
