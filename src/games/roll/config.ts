// «Катись, фишка» (Р-09, Р-28): числа игры в одном месте — правка здесь, а не по коду.
// Подбираются после проб человека (docs/03-План.md, «Открыто»). Награда фишками — src/games/rewards.ts.
// Единица длины — диаметр фишки; время — секунды; высота — от уровня стола (0), вверх — плюс.
// Размеры трассы — в десятых долях диаметра целыми (генератор решает только целыми числами): 15 — полтора диаметра

// Версия правил в записи забега и в строке «Поделиться»: 1 — до бонусов, 2 — бонусы (Р-29), 3 — вторая редакция,
// новый темп (Р-31), 4 — туман «Инфляция» (Р-32), 5 — «Полка» (Р-33), 6 — «Подвал» (Р-34), 7 — «Лопатка крупье» и
// «Кость-попрыгун» (Р-35), 8 — «Сейф» и «Фальшивка» (Р-36). Меняется трасса или шаг — +1. Доигрывается только запись
// нынешней версии: запись — нажатия, по другой трассе они дали бы другой забег; меньше или без версии — забег сбрасывается
export const ROLL_RULES = 8
// Вариант рекорда — по настройке забега «Бонусы: вкл / выкл» (Р-29): рекорды раздельно
export const ROLL_VARIANT_BONUSES = 'с бонусами'
export const ROLL_VARIANT_PLAIN = 'без бонусов'
// Версия правил рекордов — метка в конце ключа, « #2» (records.ts, Р-31): одна на всю вторую редакцию, с ROLL_RULES
// не растёт. Рекорды прежних правил остались под ключами без метки
export const ROLL_RECORD_RULES = 2

// ─── Номинал фишки-героя ─────────────────────────────────────────────────────────────────────────

export type Nominal = 5 | 25 | 100 | 500
export const ROLL_NOMINALS: readonly Nominal[] = [5, 25, 100, 500]
// Номинал от несданного: с какого числа несданных фишек — такой номинал (< 20 → 5; 20–59 → 25; 60–149 → 100; ≥ 150 → 500)
export const ROLL_NOMINAL_FROM: Record<Nominal, number> = { 5: 0, 25: 20, 100: 60, 500: 150 }
// Высота прыжка от полной (ROLL_JUMP_HEIGHT): тяжелее — ниже
export const ROLL_JUMP_SHARE: Record<Nominal, number> = { 5: 1, 25: 0.85, 100: 0.7, 500: 0.55 }
// Сколько этажей стопки карт сносит: «100» — низкую (1 этаж), «500» — и двойную (2 этажа). Кубик и стакан не сносит никто
export const ROLL_SMASH_FLOORS: Record<Nominal, number> = { 5: 0, 25: 0, 100: 1, 500: 2 }
// Множитель размена дробью «числитель / знаменатель» (×1; ×1,5; ×2; ×3), округление вниз до целого
export const ROLL_CASH_RATE: Record<Nominal, readonly [number, number]> = { 5: [1, 1], 25: [3, 2], 100: [2, 1], 500: [3, 1] }

// ─── Время и скорость ────────────────────────────────────────────────────────────────────────────

// Шаг времени — 1/60 с: экран зовёт шаг столько раз, сколько их уместилось в прошедшее время
export const ROLL_STEPS_PER_SECOND = 60
export const ROLL_DT = 1 / ROLL_STEPS_PER_SECOND
// Предел шагов в записи забега — час игры: запись длиннее считается испорченной
export const ROLL_MAX_STEPS = 60 * 60 * ROLL_STEPS_PER_SECOND
// Скорость (диаметров в секунду): на старте; рост за секунду; предел — дойдёт за (12 − 8) / 0,03 ≈ 133 с (Р-31)
export const ROLL_SPEED_START = 8
export const ROLL_SPEED_GROWTH = 0.03
export const ROLL_SPEED_MAX = 12
// Разгон под горку и потеря в горку (диаметров в секунду за секунду на единицу уклона) — тяжёлая сильнее;
// добавка к скорости гаснет за ROLL_BOOST_DECAY в секунду и не больше ROLL_BOOST_MAX по модулю.
// Скорость с добавкой — не ниже ROLL_SPEED_START и не выше ROLL_SPEED_MAX
export const ROLL_DOWNHILL: Record<Nominal, number> = { 5: 5, 25: 7, 100: 9, 500: 12 }
export const ROLL_UPHILL: Record<Nominal, number> = { 5: 3, 25: 4, 100: 5, 500: 6 }
export const ROLL_BOOST_DECAY = 0.6
export const ROLL_BOOST_MAX = 4

// ─── Прыжок, «плашмя», касание ───────────────────────────────────────────────────────────────────

// Тяжесть (диаметров в секунду за секунду) и полная высота прыжка «5» (диаметров) — скорость прыжка из них:
// √(2 · тяжесть · высота · доля номинала)
export const ROLL_GRAVITY = 45
export const ROLL_JUMP_HEIGHT = 3.2
// «Держать — выше»: отпустил раньше ROLL_HOLD_MS — дальше вверх фишка летит с тяжестью ÷ ROLL_TAP_SHARE;
// короткое касание (отпустил сразу) — ROLL_TAP_SHARE полного прыжка, удержание ROLL_HOLD_MS и дольше — полный
export const ROLL_HOLD_MS = 180
export const ROLL_TAP_SHARE = 0.5
// «Лечь» (свайп вниз): на столе — плашмя ROLL_FLAT_SECONDS; в воздухе — вниз не медленнее ROLL_DIVE_SPEED и плашмя при касании
export const ROLL_FLAT_SECONDS = 0.6
export const ROLL_DIVE_SPEED = 12
// Высота фишки: на ребре — 1 (диаметр), плашмя — ROLL_FLAT_HEIGHT
export const ROLL_FLAT_HEIGHT = 0.25

// ─── Столкновения ────────────────────────────────────────────────────────────────────────────────

// Ступенька не выше ROLL_CLIMB фишка берёт сама (и при приземлении на край)
export const ROLL_CLIMB = 0.3
// Уклон, по которому фишка катится не отрываясь (и вверх, и вниз); круче вниз — летит
export const ROLL_FOLLOW = 1
// Ниже стола на столько — упала в провал
export const ROLL_FALL = 0.5
// Мелкая фишка собрана, если до середины фишки-героя не дальше ROLL_COIN_REACH
export const ROLL_COIN_REACH = 0.7

// ─── Бонусы (Р-29, Р-36) ─────────────────────────────────────────────────────────────────────────

// Покупные — за несданное (трата облегчает фишку: номинал — от несданного). «Щит» — ROLL_SHIELD_SECONDS
// неуязвимости: преграды разбиваются, стена ступени не останавливает, провал — мостиком на уровне стола.
// «Перо» — ROLL_FEATHER_SECONDS прыжок как у «5» (сносит и меняется по-прежнему по настоящему номиналу).
// Пока бонус действует, такой же не покупается
export type BuyKind = 'shield' | 'feather'
export const ROLL_PRICE: Record<BuyKind, number> = { shield: 20, feather: 10 }
export const ROLL_SHIELD_SECONDS = 3
export const ROLL_FEATHER_SECONDS = 5
// Находимые — на трассе, бесплатно, подбираются касанием, как мелкая фишка. «Магнит» — ROLL_MAGNET_SECONDS:
// мелкая фишка на пути собрана, если по высоте она не дальше ROLL_MAGNET_HEIGHT диаметров над серединой фишки
// или под ней. «Двойной прыжок» — ROLL_DOUBLE_CHARGES заряд второго прыжка в воздухе, не копится. Против монстров (Р-36),
// только на полке: «Сейф» — ROLL_SAFE_SECONDS никто не берёт несданное; «Фальшивка» — ROLL_DECOY_CHARGES заряд без срока, не
// копится: первый монстр, который взял бы несданное, берёт её
export type FindKind = 'magnet' | 'double' | 'safe' | 'decoy'
// Какие виды лежат на столе и какие на полке — поровну
export const ROLL_FIND_KINDS: readonly FindKind[] = ['magnet', 'double']
export const ROLL_SHELF_FIND_KINDS: readonly FindKind[] = ['magnet', 'double', 'safe', 'decoy']
export const ROLL_MAGNET_SECONDS = 6
export const ROLL_MAGNET_HEIGHT = 3
export const ROLL_DOUBLE_CHARGES = 1
// 14, а не 12 из задачи, — по прогону бота: за 12 с монстра встречали меньше половины «Сейфов» (Р-36)
export const ROLL_SAFE_SECONDS = 14
export const ROLL_DECOY_CHARGES = 1
// Как часто находимые лежат на столе: куски — группами по ROLL_FIND_EVERY, в группе — не больше одного
// находимого, с долей ROLL_FIND_SHARE из 4 групп; не раньше куска ROLL_FIND_FROM (после разгона). На полках — свои, сверх
// этих (ROLL_SHELF_FIND)
export const ROLL_FIND_EVERY = 6
export const ROLL_FIND_SHARE = 3
export const ROLL_FIND_FROM = 2

// ─── Туман «Инфляция» (Р-32) ─────────────────────────────────────────────────────────────────────

// Доля несданного на входе, которую съедает полный проход, — дробью, вниз до целого: ⌊20 %⌋. Фишку «5» не трогает
export const ROLL_FOG_SHARE: readonly [number, number] = [1, 5]
// Где: первый — всегда в куске ROLL_FOG_FIRST (он — полка, туман под ней; ROLL_SHELF_FOG_EVERY), дальше на столах — через
// ROLL_FOG_EVERY кусков от него (с нечётным номером: двух столов с туманом подряд не бывает), с долей ROLL_FOG_TABLES из 4
export const ROLL_FOG_FIRST = 9
export const ROLL_FOG_EVERY = 2
export const ROLL_FOG_TABLES = 2
// Длина от и до и пусто до краёв куска (под полкой — до её конца) — в десятых долях диаметра. Полтора диаметра до края:
// самый короткий кусок между туманами — 14,5 диаметра, вместе с краями — 17,5, ширина кадра на пределе скорости (два
// тумана в кадр не войдут)
export const ROLL_FOG = { lenMin: 120, lenMax: 200, edge: 15 } as const
// Предупреждение — знак «%» у правого края холста: до тумана осталось столько секунд пути на нынешней скорости
export const ROLL_FOG_WARN_SECONDS = 2
// Число потери у «Несданного» видно, пока туман идёт, и ещё столько секунд после (у лопатки и кости — столько же)
export const ROLL_LOST_NOTE_SECONDS = 1

// ─── «Лопатка крупье» (Р-35) ─────────────────────────────────────────────────────────────────────

// Приходит за фишкой этого номинала и тяжелее, если он держится столько секунд подряд, — в миг, когда до входа в
// подвал осталось столько секунд пути. Туман по дороге к входу или кость в пути — не приходит (один монстр сразу)
export const ROLL_SHOVEL_FROM: Nominal = 100
export const ROLL_SHOVEL_HOLD_SECONDS = 10
export const ROLL_SHOVEL_LEAD_SECONDS = 2.5
// Сначала столько секунд — тень у левого края, потом едет следом: от середины фишки до кромки лопатки ROLL_SHOVEL_GAP
// диаметров; разрыв сокращается ровно по пути до ROLL_SHOVEL_TOUCH у начала пандуса — там догнала
export const ROLL_SHOVEL_SHADOW_SECONDS = 2
export const ROLL_SHOVEL_GAP = 3
export const ROLL_SHOVEL_TOUCH = 0.5
// Догнала — забирает долю несданного дробью, вниз до целого
export const ROLL_SHOVEL_SHARE: readonly [number, number] = [1, 2]
// Разбилась — столько к несданному. Фишка провалилась — лопатка мчится прямо, быстрее фишки во столько раз: преграда, о
// которую она разбивается, — ещё в кадре
export const ROLL_SHOVEL_BONUS = 10
export const ROLL_SHOVEL_RUSH = 1.5
// Обломки лопатки и кости видно столько секунд
export const ROLL_WRECK_SECONDS = 1

// ─── «Кость-попрыгун» (Р-35) ─────────────────────────────────────────────────────────────────────

// Скачет навстречу: диаметров в секунду; дуга — длина и высота; сторона кубика (диаметров)
export const ROLL_HOPPER_SPEED = 4
export const ROLL_HOPPER_ARC = 4
export const ROLL_HOPPER_HEIGHT = 2
export const ROLL_HOPPER_SIZE = 0.8
// Двинулась, когда до неё осталось столько секунд пути; пока не въехала в кадр — знак у правого края
export const ROLL_HOPPER_LEAD_SECONDS = 2
// Задела «25» — столько из несданного; сносят её с этого номинала и «Щит» — столько к несданному
export const ROLL_HOPPER_TAKE = 10
export const ROLL_HOPPER_BREAK_FROM: Nominal = 100
export const ROLL_HOPPER_BONUS = 5
// Осталась позади фишки на столько — ушла (за левым краем кадра)
export const ROLL_HOPPER_GONE = 4
// Где: столы с нечётным номером без тумана — с куска tables, подвалы — с куска cellars, с долей share из 4
export const ROLL_HOPPER_WHERE = { tables: 11, cellars: 14, share: 2 } as const
// Пустой участок без преград clear и место, с которого она двинется, — start от его начала (в десятых): встреча — у
// середины участка, весь путь кости — внутри него. В подвале участок начинается не раньше under до конца входа
// (упавшая сверху успевает встать на пол) и кончается до пандуса
export const ROLL_HOPPER = { clear: 200, start: 160, under: 26 } as const

// ─── Трасса (в десятых долях диаметра) ───────────────────────────────────────────────────────────

// Расстояние реакции: преграда не по силам тяжёлой стоит не ближе этого от предыдущей преграды — успеть разменять
// (на пределе скорости — ≈ 1,3 с); столько же — пусто за выходом из петли
export const ROLL_REACT = 160
// Пусто перед обычной преградой (от предыдущей) и после последней преграды куска
export const ROLL_GAP = 100
export const ROLL_TAIL = 40
// Разгон: первых кусков без преград и длина каждого (24 диаметра — 3 с на скорости старта)
export const ROLL_WARMUP_PIECES = 1
export const ROLL_WARMUP_LEN = 240

// Преграды на столе: ширина и высота; стопки карт — в 1 и 2 этажа, кубик, стакан, большой кубик (не по силам «500»)
export const ROLL_BLOCKS = {
  stack1: { w: 14, h: 8, floors: 1 },
  stack2: { w: 14, h: 16, floors: 2 },
  die: { w: 10, h: 10, floors: 0 },
  cup: { w: 10, h: 14, floors: 0 },
  bigDie: { w: 14, h: 22, floors: 0 },
} as const
// Арка из карт: просвет снизу (плашмя проходит, на ребре — нет), верх (не перепрыгнуть), ширина от и до
export const ROLL_ARCH = { gap: 6, top: 60, wMin: 15, wMax: 30 } as const
// Горка: высота от и до; длина склона — высота × (от и до); плоская вершина от и до
export const ROLL_HILL = { hMin: 10, hMax: 25, slopeMin: 2, slopeMax: 3, topMin: 0, topMax: 30 } as const
// Трамплин: длина подъёма и высота от и до; провал сразу за ним — через раз, ширина от и до (перелетается без
// прыжка); стол приземления
export const ROLL_RAMP = { lMin: 20, lMax: 30, hMin: 8, hMax: 12, pitMin: 8, pitMax: 12, land: 60 } as const
// Провал между столами: обычный — по силам всем на скорости старта; широкий помечен «не для «100» и «500»» и стоит
// не ближе ROLL_REACT от предыдущей преграды. На скорости старта (8) полный прыжок «500» — ≈ 4,5 диаметра: широкий
// он перелетает, только прыгнув в последнем диаметре перед краем
export const ROLL_PIT = { wMin: 15, wMax: 25, wideMin: 30, wideMax: 34 } as const
// Ступени из стопок карт: вверх 2–3 ступени высотой и шириной от и до (шире полного прыжка «5» на пределе скорости —
// ≈ 9,1: с любой ступени прыжок с полным удержанием ложится на следующую), площадка наверху, вниз — столько же;
// высокая ступень (одна) — не по силам «500»
export const ROLL_STAIRS = { nMin: 2, nMax: 3, hMin: 6, hMax: 12, wMin: 115, wMax: 135, topMin: 30, topMax: 50, downMin: 30, downMax: 50, high: 22 } as const
// Петля: длина по трассе (рисуется кругом), мелких фишек на ней
export const ROLL_LOOP = { len: 120, coins: 3 } as const

// «Полка» (Р-33) — верхний этаж над столом: опора только сверху. Высота h; длина от и до; перед ней — пустой стол lead,
// после края — пустой стол tail; под ней преград нет ближе clear до края. Прыжок с ровного стола: «5» — 3,2 и «25» —
// 2,72 достают, «100» — 2,24 и «500» — 1,76 — нет. Горка-подставка под началом (вход для всех): высота hill, склоны
// длиной hill × (от и до), ровная вершина top — от самого начала полки
export const ROLL_SHELF = { h: 25, lenMin: 300, lenMax: 420, lead: 100, tail: 180, clear: 40, hill: 10, slopeMin: 2, slopeMax: 3, top: 50 } as const
// Развилки — полка или подвал (Р-34): первая — кусок ROLL_FORK_FIRST, до куска ROLL_FORK_OFTEN — каждый третий (6, 9,
// 12, 15), с него — каждый второй. Первые ROLL_FORK_SHELVES — полки, следующая (12) — подвал, дальше поровну по зерну
export const ROLL_FORK_FIRST = 6
export const ROLL_FORK_EVERY = 3
export const ROLL_FORK_OFTEN = 18
export const ROLL_FORK_OFTEN_EVERY = 2
export const ROLL_FORK_SHELVES = 2
// Полки по порядку: у каждой ROLL_SHELF_HILL_EVERY-й под началом горка (третья, шестая…), у каждой ROLL_SHELF_FOG_EVERY-й
// под ней туман (вторая — кусок 9, четвёртая…). Туман начинается не раньше ROLL_SHELF_FOG_FROM от начала полки — успеть
// запрыгнуть
export const ROLL_SHELF_HILL_EVERY = 3
export const ROLL_SHELF_FOG_EVERY = 2
export const ROLL_SHELF_FOG_FROM = 100
// Мелкие фишки у полки: дорожка вверх перед ней — от начала полки (десятые, назад) и высоты; на самой полке — столько
// в начале. Находимый на полке — с долей ROLL_SHELF_FIND из 4, не ближе ROLL_SHELF_FIND_EDGE к её краям
export const ROLL_SHELF_TRAIL: readonly (readonly [number, number])[] = [
  [80, 5],
  [67, 8],
  [54, 16],
  [42, 25],
]
export const ROLL_SHELF_COINS = 3
// …и на столе под самым краем полки, где преград уже нет, — тому, кто ехал низом: верх беднее примерно на 40 %
export const ROLL_SHELF_UNDER = 2
export const ROLL_SHELF_FIND = 3
export const ROLL_SHELF_FIND_EDGE = 80

// «Подвал» (Р-34) — нижний этаж под столом, для тяжёлой. Пол — на h ниже стола: столько же, сколько полка выше («одна
// высота этажа»). Перед входом — пустой стол lead. Вход — трещина (тонкий пол, проламывают «100» и «500» ударом
// сверху) длиной от и до или люк (дыра для всех) шириной от и до. От входа до пандуса — body от и до; внизу после входа
// пусто clear и ещё обычное расстояние до первой преграды (после удара фишка лежит до 7 диаметров); пандус ramp — до
// уровня стола; за ним пусто tail. wall — подвал начинается раньше входа (только вид)
export const ROLL_CELLAR = {
  h: ROLL_SHELF.h,
  lead: 100,
  crackMin: 80,
  crackMax: 120,
  hatchMin: 20,
  hatchMax: 25,
  bodyMin: 174,
  bodyMax: 270,
  clear: 60,
  ramp: 80,
  tail: 160,
  wall: 10,
} as const
// Проламывают трещину с этого номинала (настоящего: «Перо» не мешает и не помогает)
export const ROLL_CRACK_FROM: Nominal = 100
// Подвалы по порядку — четвёрками: у ROLL_HATCH-го в четвёрке (счёт с нуля: второй, шестой…) вместо трещины люк
export const ROLL_HATCH_EVERY = 4
export const ROLL_HATCH = 1
// Мелочь в подвале — вдвое богаче стола: дорожка с этим шагом во всё расстояние между преградами, над каждой — дуга
export const ROLL_CELLAR_COIN_STEP = 7

// Мелкие фишки (плотность): дорожка перед преградой — с долей ROLL_COIN_LINE из 4, фишек в ней от и до, шаг между
// ними; дуга над преградой и провалом — с долей ROLL_COIN_ARC_SHARE из 4 (над трамплином — всегда), по высотам
// ROLL_COIN_ARC над столом (в десятых), шаг между ними; под аркой — до ROLL_COIN_ARCH; по спуску горки — через
// ROLL_COIN_HILL; на ступенях — дорожка на верхней площадке
export const ROLL_COIN_LINE = 3
export const ROLL_COIN_LINE_MIN = 3
export const ROLL_COIN_LINE_MAX = 5
export const ROLL_COIN_STEP = 10
export const ROLL_COIN_ARC_SHARE = 1
export const ROLL_COIN_ARC: readonly number[] = [16, 22, 16]
export const ROLL_COIN_ARC_STEP = 10
export const ROLL_COIN_ARCH = 3
export const ROLL_COIN_HILL = 40
// Высота мелкой фишки на столе — у середины катящейся фишки-героя
export const ROLL_COIN_LIFT = 5

export type PieceKind = 'table' | 'hill' | 'ramp' | 'pit' | 'stairs' | 'loop' | 'shelf' | 'cellar'
export const PIECE_KINDS: readonly PieceKind[] = ['table', 'hill', 'ramp', 'pit', 'stairs', 'loop', 'shelf', 'cellar']
// Развилки (полка и подвал) ставятся по номеру куска (ROLL_FORK_FIRST…), остальные виды — жребием по весам ступени
export type ForkKind = 'shelf' | 'cellar'
export type DrawnKind = Exclude<PieceKind, ForkKind>
export type BlockKind = keyof typeof ROLL_BLOCKS
// Преграды стола по весам ступени; большой кубик — только «трудным» вариантом стола
export type ItemKind = Exclude<BlockKind, 'bigDie'> | 'arch'

// Ступени сложности по номеру куска: какие куски и преграды выпадают (веса целыми), преград на столе, доля
// «трудных» вариантов из ROLL_HARD_OF (большой кубик, широкий провал, высокая ступень — их ставят не ближе
// ROLL_REACT от предыдущей преграды), пусто перед обычной преградой
export type RollLevel = {
  from: number
  kinds: Record<DrawnKind, number>
  items: Record<ItemKind, number>
  perTable: number
  hard: number
  gap: number
}
export const ROLL_HARD_OF = 4
export const ROLL_LEVELS: readonly RollLevel[] = [
  {
    from: 1,
    kinds: { table: 5, hill: 2, ramp: 2, pit: 2, stairs: 0, loop: 0 },
    items: { stack1: 3, stack2: 0, die: 3, cup: 1, arch: 0 },
    perTable: 1,
    hard: 0,
    gap: ROLL_GAP,
  },
  {
    from: 5,
    kinds: { table: 5, hill: 2, ramp: 2, pit: 2, stairs: 2, loop: 1 },
    items: { stack1: 3, stack2: 1, die: 2, cup: 2, arch: 2 },
    perTable: 1,
    hard: 0,
    gap: ROLL_GAP,
  },
  {
    from: 8,
    kinds: { table: 5, hill: 2, ramp: 2, pit: 2, stairs: 2, loop: 1 },
    items: { stack1: 2, stack2: 2, die: 2, cup: 2, arch: 2 },
    perTable: 2,
    hard: 1,
    gap: ROLL_GAP,
  },
  {
    from: 20,
    kinds: { table: 5, hill: 2, ramp: 2, pit: 3, stairs: 3, loop: 1 },
    items: { stack1: 2, stack2: 2, die: 2, cup: 2, arch: 2 },
    perTable: 2,
    hard: 2,
    gap: 90,
  },
]

// ─── Экран: камера, цикл, ввод ───────────────────────────────────────────────────────────────────

// Время реакции, секунд: впереди фишки на холсте видно не меньше пути за это время на нынешней скорости
// (на пределе — 12 диаметров; «трудное» стоит не ближе ROLL_REACT от предыдущей преграды) — плюс ROLL_VIEW_AHEAD
// (самая широкая преграда целиком и край фишки)
export const ROLL_REACT_SECONDS = 1
export const ROLL_VIEW_AHEAD = 2
// Середина фишки — на этой доле ширины кадра слева (в левой трети)
export const ROLL_VIEW_HERO = 0.2
// Кадр в ширину — не меньше ROLL_VIEW_MIN диаметров; на широком холсте диаметр не крупнее ROLL_VIEW_PX_MAX px
export const ROLL_VIEW_MIN = 12
export const ROLL_VIEW_PX_MAX = 56
// По высоте: стол (или фишка, если ниже) — на доле ROLL_VIEW_FLOOR высоты кадра от низа; над фишкой — не меньше
// ROLL_VIEW_TOP диаметров. Камера догоняет цель на долю ROLL_VIEW_FOLLOW расстояния в секунду (по высоте) и
// ROLL_VIEW_ZOOM (ширину кадра; меньше нужной на скорости — не бывает)
export const ROLL_VIEW_FLOOR = 0.25
export const ROLL_VIEW_TOP = 1
export const ROLL_VIEW_FOLLOW = 5
export const ROLL_VIEW_ZOOM = 1.5
// Холст: высота — доля ширины (в кадре не меньше 11 диаметров по высоте, Р-32); счётчики и кнопки в окно не влезают —
// уступает высота, до ROLL_CANVAS_ASPECT_MIN (screen.tsx, .roll-stage); чёткость — до плотности ROLL_DPR_MAX
export const ROLL_CANVAS_ASPECT = 0.9
export const ROLL_CANVAS_ASPECT_MIN = 0.6
export const ROLL_DPR_MAX = 3
// Кадр зовёт step не больше стольких раз: после долгого кадра (свернули, тормоз) — без «телепорта»
export const ROLL_FRAME_STEPS_MAX = 5
// Свайп вниз — «лечь»: не меньше ROLL_SWIPE_PX за ROLL_SWIPE_MS от касания
export const ROLL_SWIPE_PX = 30
export const ROLL_SWIPE_MS = 300
// Карточка итога не слушает касаний столько мс после конца забега: второе касание двойного — не выбор на ней
export const ROLL_OVER_DEAF_MS = 500
// Отсчёт перед «Продолжить», секунд
export const ROLL_COUNTDOWN = 3
// Вид фишки-героя: доля диаметра по номиналу (тяжелее — крупнее; касается стола низом)
export const ROLL_HERO_SIZE: Record<Nominal, number> = { 5: 0.82, 25: 0.88, 100: 0.94, 500: 1 }
// Мелкая фишка на холсте: диаметр в диаметрах фишки-героя (только вид, касание — ROLL_COIN_REACH); значок
// находимого бонуса — тоже
export const ROLL_COIN_SIZE = 0.6
export const ROLL_FIND_SIZE = 0.7
// Туман на холсте: высота над столом в диаметрах (выше полного прыжка — видно, что прыжок не спасает); знак «%» —
// радиус в диаметрах и не мельче стольких px
export const ROLL_FOG_HEIGHT = 5
export const ROLL_FOG_SIGN = 0.6
export const ROLL_FOG_SIGN_PX = 12
// Полка на холсте: доска толщиной ROLL_SHELF_BOARD, кронштейны под ней — через ROLL_SHELF_BRACKET (диаметров)
export const ROLL_SHELF_BOARD = 0.28
export const ROLL_SHELF_BRACKET = 5
// Подвал на холсте (Р-34): толщина стола над ним и тонких досок трещины
export const ROLL_CELLAR_ROOF = 0.5
export const ROLL_CRACK_BOARD = 0.22
// Лопатка на холсте (Р-35): длина полотна и его толщина; за сколько диаметров до преграды и после неё она приподнимается
export const ROLL_SHOVEL_BLADE = 1.3
export const ROLL_SHOVEL_THICK = 0.28
export const ROLL_SHOVEL_HOP = 1.5
// Сияние «Щита» вокруг фишки: радиус в диаметрах фишки-героя
export const ROLL_SHIELD_GLOW = 0.85

// ─── Бот-тест ────────────────────────────────────────────────────────────────────────────────────

// Бот живёт не меньше стольких секунд игрового времени на каждом зерне (скорость успевает дойти до предела)
export const ROLL_BOT_SECONDS = 180
// Бот меняет, когда несданного столько или больше, — если и «пятёркой» проживёт ещё ROLL_BOT_CASH_STEPS шагов без
// нажатий: вплотную к стопке, которую собирался снести, не меняет
export const ROLL_BOT_CASH = 150
// Осторожный бот — для строки в таблице: меняет со стольких («100»)
export const ROLL_BOT_CASH_EARLY = 60
export const ROLL_BOT_CASH_STEPS = 45
// Линия «вверх» (Р-33): бот запрыгивает на каждую полку, куда может, и меняет со стольких — всегда лёгкий
export const ROLL_BOT_CASH_UP = 55
// Линия «вниз» (Р-34) меняет с ROLL_BOT_CASH и проламывает каждую трещину, где может
// Насколько шагов бот смотрит вперёд; сколько шагов разбега после приземления он ищет (больше — лучше, до этого):
// из годных мигов прыжка бот берёт тот, после которого до следующей преграды катиться дольше
export const ROLL_BOT_LOOK = 90
export const ROLL_BOT_SETTLE = 30
