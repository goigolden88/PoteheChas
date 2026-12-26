// Правила «Катись, фишка» словами — карточка «Правила» на экране игры (Р-27). Образцы фишек и преград — тем же
// рисунком, что на холсте (draw.ts, drawSample); числа — из настроек игры (config.ts, rewards.ts): текст не врёт
// после подбора чисел. Правила — Р-09, Р-28, Р-31, бонусы — Р-29, уровень дня — Р-30, туман — Р-32, полка — Р-33,
// подвал — Р-34, монстры — Р-32 и Р-35, «Сейф» и «Фальшивка» — Р-36
import { useEffect, useRef, type ReactNode } from 'react'
import { rateWords, ROLL_BANK_RATE } from '../rewards'
import {
  ROLL_BLOCKS,
  ROLL_COUNTDOWN,
  ROLL_DOUBLE_CHARGES,
  ROLL_DPR_MAX,
  ROLL_FEATHER_SECONDS,
  ROLL_FLAT_SECONDS,
  ROLL_FOG_SHARE,
  ROLL_FOG_WARN_SECONDS,
  ROLL_HOLD_MS,
  ROLL_HOPPER_BONUS,
  ROLL_HOPPER_BREAK_FROM,
  ROLL_HOPPER_TAKE,
  ROLL_JUMP_SHARE,
  ROLL_MAGNET_HEIGHT,
  ROLL_MAGNET_SECONDS,
  ROLL_NOMINALS,
  ROLL_NOMINAL_FROM,
  ROLL_PRICE,
  ROLL_SAFE_SECONDS,
  ROLL_SHELF,
  ROLL_SHELF_FIND,
  ROLL_SHIELD_SECONDS,
  ROLL_SHOVEL_BONUS,
  ROLL_SHOVEL_FROM,
  ROLL_SHOVEL_HOLD_SECONDS,
  ROLL_SHOVEL_SHADOW_SECONDS,
  ROLL_SMASH_FLOORS,
  ROLL_TAP_SHARE,
  ROLL_VARIANT_BONUSES,
  ROLL_VARIANT_PLAIN,
  type BlockKind,
  type Nominal,
} from './config'
import { drawSample, readPalette, type Sample } from './draw'
import { canCrack, jumpHeight, rollShareLine } from './rules'
import { rateText } from './screen'

const percent = (x: number) => `${Math.round(x * 100)} %`
const floorsWord = (n: number) => (n === 1 ? 'этаж' : n < 5 ? 'этажа' : 'этажей')
const quoted = (ns: readonly Nominal[]) => ns.map((n) => `«${n}»`).join(' и ')
const seconds = (x: number) => `${String(x).replace('.', ',')} с`

// Образец на маленьком холсте: рисуется, когда карточка раскрыта (у свёрнутой размер 0), и при смене размера
function SampleCanvas({ sample, label }: { sample: Sample; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const paint = () => {
      const ctx = cv.getContext('2d')
      const w = cv.clientWidth
      const h = cv.clientHeight
      if (!ctx || !w || !h) return
      const dpr = Math.min(ROLL_DPR_MAX, Math.max(1, window.devicePixelRatio || 1))
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawSample(ctx, w, h, readPalette(), sample)
    }
    paint()
    const ro = new ResizeObserver(paint)
    ro.observe(cv)
    return () => ro.disconnect()
  }, [sample])
  return <canvas ref={ref} className="roll-sample" role="img" aria-label={label} />
}

// Строка таблицы: образец слева, пояснение справа
function Row({ sample, children }: { sample: ReactNode; children: ReactNode }) {
  return (
    <tr>
      <td className="help-sample">{sample}</td>
      <td>{children}</td>
    </tr>
  )
}

// Несданное для номинала: «0–19», «150 и больше»
function rangeOf(i: number): string {
  const from = ROLL_NOMINAL_FROM[ROLL_NOMINALS[i]]
  const next = ROLL_NOMINALS[i + 1]
  return next === undefined ? `${from} и больше` : `${from}–${ROLL_NOMINAL_FROM[next] - 1}`
}

// Что сносит номинал — вместе с глаголом
export function smashText(n: Nominal): string {
  const f = ROLL_SMASH_FLOORS[n]
  if (f <= 0) return 'не сносит ничего'
  return f === 1 ? 'сносит стопку карт в 1 этаж' : `сносит стопки карт до ${f} ${floorsWord(f)}`
}

// Кто сносит преграду (стопку карт по этажам); никто — null
function smashers(kind: BlockKind): Nominal[] {
  const floors = ROLL_BLOCKS[kind].floors
  return floors > 0 ? ROLL_NOMINALS.filter((n) => ROLL_SMASH_FLOORS[n] >= floors) : []
}

const BLOCK_TEXT: [BlockKind, string][] = [
  ['stack1', 'Стопка карт в 1 этаж'],
  ['stack2', 'Стопка карт в 2 этажа'],
  ['die', 'Кубик'],
  ['cup', 'Стакан'],
  ['bigDie', 'Большой кубик'],
]

// Запрыгивает ли на полку с ровного стола полным прыжком (Р-33)
const reachesShelf = (n: Nominal) => jumpHeight(n) >= ROLL_SHELF.h / 10

// На скольких полках лежит бонус (Р-36)
const SHELF_FINDS = `${ROLL_SHELF_FIND} полках из 4`

export function RollRules() {
  const heaviest = ROLL_NOMINALS[ROLL_NOMINALS.length - 1]
  return (
    <>
      <p>
        Фишка катится сама и всё быстрее. Собирайте мелкие фишки — каждая +1 к несданному — и вовремя меняйте их в банк. Итог
        забега — банк: он идёт в кошелёк {rateWords(ROLL_BANK_RATE)} (вниз до целого), а в рекорд — целиком.
      </p>

      <h3>Управление</h3>
      <ul>
        <li>
          Касание холста — прыжок. Держать — выше: полный прыжок — удержание от {ROLL_HOLD_MS} мс, короткое касание — {percent(ROLL_TAP_SHARE)}.
        </li>
        <li>
          Свайп вниз — лечь плашмя на {String(ROLL_FLAT_SECONDS).replace('.', ',')} с; в воздухе — быстрее вниз и плашмя при касании стола; на
          полке — спрыгнуть на стол; на треснувшем полу у {quoted(ROLL_NOMINALS.filter(canCrack))} — проломить его.
        </li>
        <li>«Разменять» под холстом — несданное в банк. На кнопке — множитель нынешнего номинала.</li>
        <li>
          «Пауза» — забег стоит; свернули приложение или обновили страницу — тоже. «Продолжить» — отсчёт {ROLL_COUNTDOWN} с.
        </li>
        <li>Компьютер: пробел или ↑ — прыжок (держать — выше), ↓ — лечь (на полке — спрыгнуть), C — разменять, мышь — как палец. Проломить пол: пробел и сразу ↓ в прыжке.</li>
      </ul>

      <h3>Номинал</h3>
      <p>Чем больше несданного, тем тяжелее фишка: прыгает ниже, зато сносит стопки карт и меняется дороже.</p>
      <table className="help-table">
        <tbody>
          {ROLL_NOMINALS.map((n, i) => (
            <Row key={n} sample={<SampleCanvas sample={{ kind: 'chip', nominal: n }} label={`фишка ${n}`} />}>
              <b>«{n}»</b> — несданное {rangeOf(i)} · прыжок {percent(ROLL_JUMP_SHARE[n])} · {smashText(n)} · размен{' '}
              {rateText(n)}
            </Row>
          ))}
        </tbody>
      </table>

      <h3>Размен и что сгорает</h3>
      <ul>
        <li>«Разменять»: банк + несданное × множитель (вниз до целого), несданное — 0, фишка снова «{ROLL_NOMINALS[0]}».</li>
        <li>Врезались или упали в провал — забег окончен: несданное сгорает, банк — в кошелёк {rateWords(ROLL_BANK_RATE)}.</li>
        <li>«Закончить забег» с паузы — тот же итог.</li>
      </ul>

      <h3>Что на трассе</h3>
      <table className="help-table">
        <tbody>
          <Row sample={<SampleCanvas sample={{ kind: 'coin' }} label="мелкая фишка" />}>Мелкая фишка — +1 к несданному.</Row>
          {BLOCK_TEXT.map(([kind, name]) => {
            const who = smashers(kind)
            return (
              <Row key={kind} sample={<SampleCanvas sample={{ kind }} label={name.toLowerCase()} />}>
                <b>{name}</b> —{' '}
                {who.length
                  ? `сносит ${quoted(who)}, остальным — перепрыгнуть`
                  : kind === 'bigDie'
                    ? `не сносит никто, а «${heaviest}» его не перепрыгнуть — разменяйте заранее`
                    : 'не сносит никто — перепрыгнуть'}
                .
              </Row>
            )
          })}
          <Row sample={<SampleCanvas sample={{ kind: 'arch' }} label="арка из карт" />}>
            <b>Арка из карт</b> — проходится только плашмя: свайп вниз перед ней.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'pit' }} label="провал" />}>
            <b>Провал</b> — пустота без пола внизу: перепрыгнуть; широкий не по силам тяжёлым {quoted(ROLL_NOMINALS.slice(2))}.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'shelf' }} label="полка над столом" />}>
            <b>Полка</b> — второй этаж над столом: едет без преград и над туманом. Запрыгивает {quoted(ROLL_NOMINALS.filter(reachesShelf))} — нажать и
            держать.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'crack' }} label="треснувший пол над подвалом" />}>
            <b>Треснувший пол</b> — тонкие доски, под ними подвал. {quoted(ROLL_NOMINALS.filter(canCrack))} проламывают его ударом сверху,{' '}
            {quoted(ROLL_NOMINALS.filter((n) => !canCrack(n)))} отскакивают. Просто катиться по нему можно любой.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'hatch' }} label="открытый люк в подвал" />}>
            <b>Люк</b> — дыра в столе, под которой видно пол подвала: не прыгнули — упали вниз, жизнь цела.
          </Row>
        </tbody>
      </table>

      <h3>Этажи</h3>
      <table className="help-table">
        <tbody>
          <tr>
            <td className="help-sample">
              <b>Полка</b>
            </td>
            <td>
              Попадают {quoted(ROLL_NOMINALS.filter(reachesShelf))} — полным прыжком; с горки — любая. Преград и тумана нет, мелочи мало, на {SHELF_FINDS} —
              бонус, и защита от монстров — только здесь.
            </td>
          </tr>
          <tr>
            <td className="help-sample">
              <b>Стол</b>
            </td>
            <td>Обычная дорога для всех: преграды, мелочь, туман.</td>
          </tr>
          <tr>
            <td className="help-sample">
              <b>Подвал</b>
            </td>
            <td>
              Попадают {quoted(ROLL_NOMINALS.filter(canCrack))} — проломив треснувший пол; через люк — любая. Мелочи вдвое больше, чем на столе; внизу стопки, кубики
              и стаканы.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        <b>Как попасть в подвал.</b> На треснувшем полу — короткий свайп вниз: фишка подпрыгнет и ударит в пол. Решает настоящий номинал: «Перо» не помогает и не
        мешает. «Щит» накрывает люк мостиком.
      </p>
      <p>
        <b>Как выйти.</b> В конце подвала — пандус обратно на стол. Лёгкая может и раньше: разменяйте внизу и прыгайте с полным удержанием — стол над головой
        пропускает снизу. Если наверху в этом месте преграда, фишка упадёт обратно, жизнь цела.
      </p>
      <p>
        <b>Как попасть на полку.</b> Прыгайте с полным удержанием: снизу фишка пролетает сквозь доску и встаёт сверху. Тяжёлым{' '}
        {quoted(ROLL_NOMINALS.filter((n) => !reachesShelf(n)))} с ровного стола не достать — разменяйте, купите «Перо» или поймайте «Двойной прыжок»; а у каждой
        третьей полки под началом горка — с неё достаёт любая.
      </p>
      <p>
        <b>Как спрыгнуть.</b> Свайп вниз — и фишка на столе. В конце полки она спрыгивает сама, жизнь цела. Мелочи наверху
        меньше, чем внизу, зато на {SHELF_FINDS} лежит бонус (если они включены): «Магнит», «Двойной прыжок», «Сейф» или «Фальшивка».
      </p>

      <h3>Монстры</h3>
      <p>
        Берут только несданное, жизнь не отнимают. Приходят по одному, а «{ROLL_NOMINALS[0]}» не трогает никто. Потеря видна числом у «Несданного» и строкой
        «Забрали монстры» в итоге забега. От всех троих закрывают «Щит», «Сейф» и «Фальшивка» — они ниже, в «Бонусах».
      </p>
      <table className="help-table">
        <tbody>
          <Row sample={<SampleCanvas sample={{ kind: 'fog' }} label="туман «Инфляция»" />}>
            <b>Туман «Инфляция»</b> лежит на столе. Берёт по одной, пока фишка над ним: за весь путь — {percent(ROLL_FOG_SHARE[0] / ROLL_FOG_SHARE[1])} того, что
            было на входе. <b>Предупреждает:</b> знак «%» у правого края за {seconds(ROLL_FOG_WARN_SECONDS)}. <b>Как уйти:</b> разменять заранее, проехать полкой
            над ним, купить «Щит» — можно и посреди тумана. Прыжок и «лечь» не спасают.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'shovel' }} label="лопатка крупье" />}>
            <b>Лопатка крупье</b> приходит сзади, если держать «{ROLL_SHOVEL_FROM}» или тяжелее {seconds(ROLL_SHOVEL_HOLD_SECONDS)} подряд, — и только перед
            подвалом. Догнала — забирает половину несданного. <b>Предупреждает:</b> {seconds(ROLL_SHOVEL_SHADOW_SECONDS)} тень у левого края, потом едет следом.{' '}
            <b>Как уйти:</b> провалиться в подвал — она разобьётся о преграду наверху, и вам +{ROLL_SHOVEL_BONUS}; встретить её под «Щитом» — тоже +
            {ROLL_SHOVEL_BONUS}; разменять или потратить столько, чтобы стать легче «{ROLL_SHOVEL_FROM}», — отстанет без награды.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'hopper' }} label="кость-попрыгун" />}>
            <b>Кость-попрыгун</b> скачет навстречу по столу или подвалу. Задела «{ROLL_NOMINALS[1]}» — минус {ROLL_HOPPER_TAKE}.{' '}
            <b>Предупреждает:</b> малиновый кубик со стрелкой у правого края. <b>Как уйти:</b> лечь — почти всегда проскочит над фишкой; не прыгать ей навстречу.{' '}
            {quoted(ROLL_NOMINALS.filter((n) => n >= ROLL_HOPPER_BREAK_FROM))} и «Щит» сносят её: +{ROLL_HOPPER_BONUS}.
          </Row>
        </tbody>
      </table>

      <h3>Рельеф</h3>
      <ul>
        <li>Горки: под горку тяжёлая разгоняется сильнее, в горку теряет больше. Трамплин подбрасывает сам.</li>
        <li>Ступени из стопок карт — запрыгивать; высокая ступень «{heaviest}» не по силам.</li>
        <li>Петля проходится сама: прыжок и «лечь» в ней не действуют, «Разменять» — действует.</li>
        <li>Что не по силам тяжёлой, стоит далеко от предыдущей преграды — успеть разменять.</li>
      </ul>

      <h3>Бонусы</h3>
      <p>
        Галочка «Бонусы» перед забегом, по умолчанию включена. Покупка — за несданное: трата делает фишку легче (номинал считается
        от остатка). Пока бонус действует, такой же не купить; кнопка неактивна, если несданного меньше цены.
      </p>
      <table className="help-table">
        <tbody>
          <Row sample={<SampleCanvas sample={{ kind: 'shield' }} label="щит" />}>
            <b>Щит · {ROLL_PRICE.shield}</b> — {seconds(ROLL_SHIELD_SECONDS)} неуязвимости: любая преграда разбивается, на ступень
            вскакивает, провал перелетает мостиком (кончился посреди провала — мостик дотянется до края), туман ничего не съедает, лопатка и кость разбиваются.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'chip', nominal: ROLL_NOMINALS[0] }} label={`фишка ${ROLL_NOMINALS[0]}`} />}>
            <b>Перо · {ROLL_PRICE.feather}</b> — {seconds(ROLL_FEATHER_SECONDS)} прыгает как «{ROLL_NOMINALS[0]}». Сносит и меняется
            по-прежнему по настоящему номиналу.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'find', find: 'magnet' }} label="магнит" />}>
            <b>Магнит</b> — лежит на трассе, берётся касанием: {seconds(ROLL_MAGNET_SECONDS)} собирает мелкие фишки над и под фишкой
            до {ROLL_MAGNET_HEIGHT} диаметров по высоте.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'find', find: 'double' }} label="двойной прыжок" />}>
            <b>Двойной прыжок</b> — лежит на трассе: {ROLL_DOUBLE_CHARGES} заряд второго прыжка в воздухе (касание ещё раз), не
            копится.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'find', find: 'safe' }} label="сейф" />}>
            <b>Сейф</b> — лежит только на полке: {seconds(ROLL_SAFE_SECONDS)} монстры не берут несданное, вокруг его числа — рамка. Подобрали ещё один —
            время заново. От аварии не спасает: врезались — сгорит всё.
          </Row>
          <Row sample={<SampleCanvas sample={{ kind: 'find', find: 'decoy' }} label="фальшивка" />}>
            <b>Фальшивка</b> — лежит только на полке, ждёт сколько угодно, не копится. Первый монстр, который взял бы несданное, хватает её и уходит ни с
            чем; туман, взявший фальшивку, до своего конца ничего не съест.
          </Row>
        </tbody>
      </table>
      <ul>
        <li>
          «Сейф» и «Фальшивка» срабатывают сами. Порядок: «Щит», потом «Сейф», потом «Фальшивка» — она не тратится, пока несданное уже закрыто, у «
          {ROLL_NOMINALS[0]}» и когда тяжёлая сама сносит кость. Награды за отогнанного монстра они не дают.
        </li>
        <li>
          Рекорды — отдельно: «{ROLL_VARIANT_BONUSES}» и «{ROLL_VARIANT_PLAIN}». Без бонусов на трассе их нет и кнопок покупки
          нет. Рекорды прежних правил — в «Статистике» с пометкой «(прежние правила)».
        </li>
        <li>
          Действующий бонус — значком над холстом с остатком секунд; заряды — «Прыжок ×2» и «Фальшивка» — без секунд; щит — ещё и сиянием
          вокруг фишки.
        </li>
      </ul>

      <h3>Уровень дня</h3>
      <ul>
        <li>
          Кнопка «Уровень дня» перед забегом — одна трасса на всех в этот день: горки и преграды у друзей те же, по порядку.
        </li>
        <li>
          Бонусы — по галочке «Бонусы»: выключены — на трассе нет находимых бонусов и кнопок покупки, а в строке результата
          пометка «без бонусов».
        </li>
        <li>В зачёт — первый законченный забег дня: банк в кошелёк и рекорд — как за обычный забег.</li>
        <li>Сыграли — кнопка «Уровень дня ✓». Повтор можно, но без фишек и рекорда: трасса уже известна.</li>
        <li>
          «Поделиться» — строка с банком и адресом приложения в чат: «{rollShareLine('20261223', 340, true)}». На
          компьютере строка копируется — вставьте её в чат. Число после слова «правила» у друга другое — и трасса у него
          другая: сравнивать нечего.
        </li>
      </ul>
    </>
  )
}
