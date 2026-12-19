// Числа игр в одном месте (CLAUDE.md, «Фишки — целыми»): кошелёк, ставки и выплаты.
// Подбираются после проб человека — правка здесь, а не по коду.

// Кошелёк (Р-05): старт и «Пополнить» — до этой суммы; кнопка видна, пока баланс ниже
export const START_CHIPS = 1000

// «Монетка» (Р-14, Р-18): ставки кнопками; выплата каждого угаданного броска — кон вдвое (1:1);
// предел лесенки — угаданных подряд в серии, на нём только «Забрать»
export const COIN_BETS = [10, 50, 100]
export const COIN_PAYOUT = 2
export const COIN_MAX_STREAK = 20
// Ребро (Р-24 п. 2): монета встаёт на ребро раз на столько бросков (≈ 1 к 6000 — опыт Мюррея и Тира, 1993);
// никто не угадал — бросок не в счёт, кон и серия на месте
export const COIN_EDGE_ONE_IN = 6000

// Блэкджек (Р-08, Р-15): фишки ставки (ставка кратна меньшей), башмак, перетасовка, дилер, выплата блэкджека
export const BLACKJACK_CHIPS = [10, 50, 100, 500]
export const BLACKJACK_DECKS = 4 // колод в башмаке: 208 карт
export const BLACKJACK_RESHUFFLE = 52 // в башмаке меньше — перетасовка перед раздачей (четверть башмака)
export const BLACKJACK_DEALER_STANDS = 17 // дилер берёт, пока меньше; на любых 17 (и «мягких») стоит
export const BLACKJACK_BONUS = [3, 2] // блэкджек 3:2 — ставка + ⌊ставка · 3 / 2⌋
export const BLACKJACK_DEALER_PAUSE = 500 // мс между картами дилера на экране
export const BLACKJACK_JOURNAL = 50 // раундов в «Журнале» (Р-24 п. 4): новый первым, старше — вытесняются

// Сессия игры (Р-24 п. 3, src/games/session.ts): идёт, пока с последнего окончённого раунда прошло не больше
// этого, мс (2 ч); дольше — следующий раунд начинает новую
export const SESSION_GAP_MS = 2 * 60 * 60 * 1000

// Анимации (Р-17, src/anim/): мс. Раздача — карты вылетают через шаг; не влезает в предел — шаг короче.
// Полёт карты дилера короче паузы между его картами (BLACKJACK_DEALER_PAUSE)
export const ANIM_CARD_FLY = 360 // полёт карты из башмака
export const ANIM_CARD_STEP = 200 // между вылетами карт одной раздачи
export const ANIM_DEAL_MAX = 1200 // вся раздача — до посадки последней карты
export const ANIM_CARD_TURN = 300 // переворот карты из ребра
export const ANIM_CHIP_FLY = 320 // полёт фишки на ставку
export const ANIM_WIN_FLASH = 700 // вспышка выигрыша
export const ANIM_APPEAR = 250 // надпись итога проявляется, когда карты легли
export const ANIM_COIN_TOSS = 900 // полёт монеты «Монетки»: взлёт с переворотами и падение
export const ANIM_COIN_EDGE = 1500 // ребро «Монетки»: после полёта монета стоит на ребре и крутится на месте
// Фейерверк зеро рулетки (Р-24 п. 1; план — src/anim/fireworks.ts): весь, с зелёной вспышкой и уходом; залпы
// по очереди через шаг (не влезают — шаг короче), частиц в залпе, полёт частицы, проявление и уход слоя
export const ANIM_ZERO_MS = 2500
export const ANIM_ZERO_BURSTS = 4
export const ANIM_ZERO_SPARKS = 12
export const ANIM_ZERO_STEP = 350
export const ANIM_ZERO_SPARK_MS = 1100
export const ANIM_ZERO_FADE = 300

// Рулетка (Р-07, Р-16, Р-19): номиналы фишек — те же, что у блэкджека; вращение колеса и шарик (план —
// src/games/roulette/spinPlan.ts); крупный план колеса; сколько выпавших чисел видно.
// Выплаты — правила игры, таблицей в src/games/roulette/rules.ts
export const ROULETTE_CHIPS = BLACKJACK_CHIPS
// Вращение (Р-19, Р-20): колесо 1,5–2 оборота, шарик 4–5 навстречу; длительность подобрана замером
// из 3, 4, 5 с (тест spinPlan.test.ts): при 3 с шарик в начале — больше двух секторов за кадр (мелькает)
export const ROULETTE_SPIN_MS = 4000 // вращение колеса до остановки, мс
export const ROULETTE_TURNS = 1.75 // оборотов колеса за вращение
export const ROULETTE_BALL_TURNS = 4 // оборотов шарика по ободу навстречу колесу (на экране) до падения
// «Долгое вращение» (выключатель в «Настройках стола»): тот же план, шарик дольше бежит по ободу
export const ROULETTE_LONG_MS = 30000
export const ROULETTE_LONG_TURNS = 8
export const ROULETTE_LONG_BALL_TURNS = 40
// Шарик по ободу замедляется равномерно: к падению — эта доля от начальной скорости (ещё заметно бежит)
export const ROULETTE_BALL_SLOW = 0.3
export const ROULETTE_BALL_FALL_MS = 320 // с обода к лункам
// Отскоки у лунок, по порядку: на сколько лунок вдоль обода, мс, высота (доля пути от лунок до обода)
export const ROULETTE_BALL_HOPS: readonly (readonly [number, number, number])[] = [
  [3, 200, 0.4],
  [2, 160, 0.25],
  [1, 120, 0.15],
]
export const ROULETTE_BALL_RIDE_MS = 700 // шарик лёг в лунку — едет с колесом, пока оно не встанет
export const ROULETTE_SHOW_MS = 800 // колесо встало — столько мс число видно крупным планом, потом итог на поле
export const ROULETTE_CLOSE_FADE = 250 // крупный план появляется и уходит, мс
export const ROULETTE_HISTORY = 20 // последних выпавших чисел над полем
// Счёт для «Статистики» (Р-25 п. 2): размер ставок вращения по сумме — «малые» до этой суммы включительно,
// «средние» — до следующей включительно, «крупные» — больше
export const ROULETTE_BETS_SMALL = 50
export const ROULETTE_BETS_MEDIUM = 250

// «Статистика» (Р-25): дней в записи 'days' (старые отбрасываются), дней с записью на графике «Кошелёк по дням»;
// горячих и холодных чисел рулетки — по столько, и не раньше стольких вращений
export const STATS_DAYS_KEPT = 60
export const STATS_CHART_DAYS = 14
export const STATS_HOT_COUNT = 3
export const STATS_HOT_MIN_SPINS = 37

// Отзывы (Р-26, задача #18): форма «Сообщить об ошибке или идее» в «Настройках» шлёт отзыв общему Воркеру
// отзывов `otzyv` (Cloudflare), тот заводит issue в приватном репо владельца. Единственный запрос приложения
// в сеть — только по нажатию «Отправить». Адрес — только здесь; Воркер принимает лишь с goigolden88.github.io
export const FEEDBACK_URL = 'https://otzyv.goigolden88.workers.dev/feedback'
export const FEEDBACK_TIMEOUT_MS = 15000 // ответа нет столько — отмена, как нет сети
// Пределы — как у Воркера: текст после обрезки пробелов по краям — от 3 до 2000 знаков, подпись — 60,
// каждое сведение `meta` — 200
export const FEEDBACK_TEXT_MIN = 3
export const FEEDBACK_TEXT_MAX = 2000
export const FEEDBACK_NAME_MAX = 60
export const FEEDBACK_META_MAX = 200
