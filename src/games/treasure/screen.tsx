// Экран «Кладоискателя» (Р-10, Р-21, Р-22). Перед картой — панель выбора: режим «На ходы» / «На время», размер,
// кладов, мины, «Помощник»; последний выбор — в записи 'settings' (settings.ts), пишется по «Начать».
// Карта по ширине экрана; касание клетки суши — раскопка, долгий тап (или правая кнопка мыши) — меню пометок.
// Шапка: «Ходов: N · норма M» или «Время: 1:23», жизни, «Клады: k из n», «Лопата: N» во время её действия.
// Бонусы (Р-23 п. 3): «Лопата» и «Миноискатель» в запасе — кнопками рядом с «Подсказкой», включение пишется сразу;
// «Компас» — строкой под картой; «Сердце» — в жизнях. Первая раскопка раскладывает мины
// (island.ts) и даёт норму; после каждой раскопки, подсказки и при сворачивании партия пишется (save: зерно,
// раскопки, выбор, пометки, подсказки, секундомер) — закрыли и открыли, та же карта. Секундомер «на время» идёт
// с первой раскопки, пока экран открыт и приложение не свёрнуто. Последняя раскопка — сразу итог (finish): фишки
// по src/games/rewards.ts, рекорд — меньше ходов или секунд. «Новая карта» посреди партии — с подтверждением,
// партия проиграна. Не сохранилось — хода не было, можно коснуться снова.
// «Уровень дня» (Р-30): кнопка на панели — карта дня (DAILY_SETUP, зерно дня), шапка «Уровень дня · ДД.ММ»; первая
// законченная партия дня — в зачёт (итог с daily, после него «Поделиться»), повтор — без фишек, рекорда и счёта.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { cryptoRandom } from '../../random'
import { ShareButton } from '../../screens/ShareButton'
import { dayLabel } from '../../screens/statsLines'
import { formatChips } from '../../wallet'
import { shareLine } from '../daily'
import { treasureReward, treasureWin } from '../rewards'
import { localDay } from '../stats'
import type { GameResult, GameScreenProps } from '../types'
import { useToday, type Today } from '../useToday'
import {
  TREASURE_BLAST_PENALTY,
  TREASURE_BLAST_SECONDS,
  TREASURE_COLS_MAX,
  TREASURE_COLS_MIN,
  TREASURE_HINT_MOVES,
  TREASURE_HINT_SECONDS,
  TREASURE_LIVES,
  TREASURE_LONG_TAP,
  TREASURE_ROWS_MAX,
  TREASURE_ROWS_MIN,
  TREASURE_SIZES,
} from './config'
import {
  DAILY_SETUP,
  dailyResult,
  dailySeed,
  makeBoard,
  makeIsland,
  newSeed,
  parseTreasure,
  specOf,
  staleTreasure,
  toSaved,
  type DailyPlay,
  type Island,
} from './island'
import {
  blasts,
  bonusAt,
  canUseShovel,
  changed,
  compassAt,
  defaultTreasures,
  defused,
  detectedMines,
  detectorsLeft,
  formatClock,
  found,
  foundBonuses,
  heartWasted,
  hintAt,
  lives,
  marksLeft,
  maxTreasures,
  mineShareOf,
  movesTotal,
  plural,
  scan,
  score,
  secondsTotal,
  setMark,
  shovelLeft,
  status,
  tapDig,
  treasureCounts,
  useShovel,
  variant,
  type BonusKind,
  type Direction,
  type Mark,
  type Marks,
  type Mines,
  type Mode,
  type Round,
  type Setup,
} from './rules'
import {
  clampTreasures,
  loadTreasureSettings,
  saveTreasureSettings,
  setupOf,
  sizeOf,
  TREASURE_DEFAULTS,
  type Size,
  type TreasureSettings,
} from './settings'
import { helperView, takeHint, type HelperView } from './solver'

// Карта на экране: зерно, выбор, остров; партия и норма — после первой раскопки; пометки, подсказки, секундомер
type Play = {
  seed: number
  setup: Setup
  share: number // доля мин этой партии
  island: Island
  round: Round | null
  par: number | null
  marks: Marks
  hints: number
  ms: number // сколько шёл секундомер до последней записи
  daily?: DailyPlay // партия «Уровня дня» (Р-30): день начала и в зачёт ли; нет — обычная
}

// Название игры в строке «Поделиться» — как на плитке (src/games/index.ts)
const TITLE = 'Кладоискатель'

function freshPlay(setup: Setup, seed = newSeed(cryptoRandom)): Play {
  const share = mineShareOf(setup.mines, setup.cols, setup.rows)
  return { seed, setup, share, island: makeIsland(seed, specOf(setup, share)), round: null, par: null, marks: {}, hints: 0, ms: 0 }
}

// Карта «Уровня дня» (Р-30): постоянный выбор DAILY_SETUP и зерно дня; выбор игрока не трогается
function dailyPlay(day: string, counted: boolean): Play {
  return { ...freshPlay(DAILY_SETUP, dailySeed(day)), daily: { day, counted } }
}

function restore(saved: unknown): Play | null {
  const r = parseTreasure(saved)
  if (!r) return null
  const { board } = r.round
  const island: Island = { cols: board.cols, rows: board.rows, land: board.land, treasures: board.treasures, piers: board.piers, bonuses: board.bonuses }
  const daily = r.daily ? { daily: r.daily } : {}
  return { seed: r.seed, setup: r.setup, share: r.share, island, round: r.round, par: r.par, marks: r.marks, hints: r.hints, ms: r.ms, ...daily }
}

// Повтор уровня дня (запись дня уже есть): карта известна — без фишек, рекорда, счёта «Статистики» и зачёта
const isReplay = (p: Play) => !!p.daily && !p.daily.counted
const REPLAY_RESULT: GameResult = { walletDelta: 0 }

// Партия дня в зачёт — день и строка «Поделиться» в итог (главная пишет 'daily:treasure:<день>'); иначе — ничего
function dailyOf(play: Play, round: Round, par: number | null): Pick<GameResult, 'daily'> {
  const d = play.daily
  return d?.counted ? { daily: { day: d.day, line: shareLine(TITLE, d.day, dailyResult(round, play.hints, par)) } } : {}
}

// Итог партии для finish: фишки, рекорд (только у победы), вариант рекорда, общий счёт (treasureCounts) и зачёт дня;
// у партии дня в зачёт — как у обычной той же карты, без надбавки
function resultOf(play: Play, round: Round, par: number, ms: number): GameResult {
  if (isReplay(play)) return REPLAY_RESULT
  const won = status(round) === 'won'
  const { setup, hints } = play
  const atPar = setup.mode === 'moves' && movesTotal(round, hints) <= par
  return {
    walletDelta: treasureReward(won, treasureWin(setup.cols, setup.rows), atPar),
    ...(won ? { score: score(setup.mode, round, hints, ms) } : {}),
    variant: variant(setup),
    counts: treasureCounts(setup, round, hints, par, ms),
    ...dailyOf(play, round, par),
  }
}

// Секундомер «на время»: base — мс до паузы, since — когда пошёл (null — стоит)
type Clock = { base: number; since: number | null }
const clockNow = (c: Clock) => c.base + (c.since === null ? 0 : performance.now() - c.since)

const isRunning = (p: Play | null) => !!p && p.setup.mode === 'time' && !!p.round && status(p.round) === 'play'

// Меню пометок открыто — шаг в истории браузера (поле trMenu): «Назад» телефона закрывает его, а не экран
const menuInHistory = () => !!(history.state as { trMenu?: boolean } | null)?.trMenu

export function TreasureScreen({ saved, save, finish }: GameScreenProps) {
  const [play, setPlay] = useState<Play | null>(() => restore(saved))
  // Незаконченная партия прежних правил (Р-23) — сброшена; строка над панелью, пока её запись не перезаписана
  const [stale, setStale] = useState(() => staleTreasure(saved))
  const [choice, setChoice] = useState<TreasureSettings>(TREASURE_DEFAULTS)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<number | null>(null) // клетка, для которой открыто меню пометок
  const [hint, setHint] = useState<number | null>(null) // клетка «Подсказки» до следующей раскопки
  const [noHint, setNoHint] = useState(false) // «Безопасной клетки нет»
  const [confirming, setConfirming] = useState(false) // «Новая карта» посреди партии — подтверждение
  const [scanning, setScanning] = useState(false) // «Миноискатель» включён — ждёт касания клетки (Р-23 п. 3)
  // «Уровень дня» (Р-30): сегодня и его зачёт — читаются, пока видна панель (null — ещё читается);
  // shared — строка «Поделиться» партии дня в зачёт после итога
  const today = useToday('treasure', !play)
  const [shared, setShared] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const lock = useRef(false)
  const clock = useRef<Clock>({ base: play?.ms ?? 0, since: isRunning(play) && !document.hidden ? performance.now() : null })
  const latest = useRef(play)
  latest.current = play

  // Выбор перед картой — из записи 'settings'; не прочиталось — по умолчанию
  useEffect(() => {
    let alive = true
    loadTreasureSettings().then(
      (s) => alive && setChoice(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  // Меню пометок — шаг истории: «Назад» телефона закрывает. Перезагрузили с открытым — шаг без меню
  useEffect(() => {
    if (menuInHistory()) history.replaceState({ ...(history.state as object), trMenu: false }, '')
    const onPop = () => {
      if (!menuInHistory()) setMenu(null)
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  function openMenu(cell: number) {
    if (!menuInHistory()) history.pushState({ ...(history.state as object | null), trMenu: true }, '')
    setMenu(cell)
  }

  // Меню уходит сразу, шаг истории — следом
  function closeMenu() {
    setMenu(null)
    if (menuInHistory()) history.back()
  }

  // Записать партию с секундомером «сейчас» (свернули, ушли с экрана); идёт запись хода — не мешать ей
  function saveNow() {
    const p = latest.current
    if (!p?.round || status(p.round) !== 'play' || lock.current) return
    void save(toSaved(p.seed, p.round, { ...p, ms: clockNow(clock.current) }))
  }

  // Свернули — секундомер стоит и партия пишется; вернулись — идёт дальше. Ушли с экрана — то же
  useEffect(() => {
    const onVisibility = () => {
      const c = clock.current
      if (document.hidden) {
        if (c.since !== null) {
          clock.current = { base: clockNow(c), since: null }
          saveNow()
        }
      } else if (isRunning(latest.current) && c.since === null) {
        clock.current = { base: c.base, since: performance.now() }
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      if (clock.current.since !== null) saveNow()
    }
    // save — от главной, один на экран; слушатель — на всё время экрана
  }, [])

  // Секундомер на экране — раз в полсекунды, пока идёт
  const running = isRunning(play)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setTick((t) => t + 1), 500)
    return () => clearInterval(id)
  }, [running])

  if (!play) {
    const begin = (next: Play) => {
      clock.current = { base: 0, since: null }
      setPlay(next)
      setHint(null)
      setNoHint(false)
      setConfirming(false)
      setScanning(false)
      setShared(null)
    }
    return (
      <SetupPanel
        stale={stale}
        value={choice}
        today={today}
        onChange={(s) => setChoice(clampTreasures(s))}
        onStart={() => {
          void saveTreasureSettings(choice).catch(() => undefined)
          begin(freshPlay(setupOf(choice)))
        }}
        onDaily={() => {
          // День — местная дата начала; зачёт этого дня уже есть — повтор без зачёта. Выбор игрока не пишется
          if (!today) return
          const day = localDay(new Date())
          begin(dailyPlay(day, !(today.day === day && today.done)))
        }}
      />
    )
  }

  const { island, round, par, setup, marks, hints } = play
  const state = round ? status(round) : 'play'
  const over = state !== 'play'
  const ms = clockNow(clock.current)

  async function withLock(run: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await run()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  // Касание клетки: первая раскопка раскладывает мины и пускает секундомер; ход пишется (save), последний — итог.
  // Включён «Миноискатель» — касание выбирает клетку для него, не копает
  function tap(cell: number) {
    if (lock.current || over || !play) return
    if (scanning) {
      detect(cell)
      return
    }
    const p = play
    void withLock(async () => {
      const ready = p.round && p.par !== null ? { board: p.round.board, par: p.par } : p.island.land[cell] && p.marks[cell] !== 'mine' ? makeBoard(p.seed, cell, specOf(p.setup, p.share)) : null
      const next = ready && tapDig(p.round ?? { board: ready.board, digs: [] }, p.marks, cell)
      if (!ready || !next) return
      const first = !p.round
      const at = first ? 0 : clockNow(clock.current)
      const nextPlay: Play = { ...p, round: next, par: ready.par, marks: marksLeft(p.marks, next), ms: at }
      const result = status(next) === 'play' ? null : resultOf(p, next, ready.par, at)
      const ok = result ? await finish(result) : await save(toSaved(p.seed, next, nextPlay))
      if (!ok) return
      if (result?.daily) setShared(result.daily.line)
      setStale(false) // запись прежних правил перезаписана (или удалена итогом)
      if (status(next) !== 'play') clock.current = { base: at, since: null }
      else if (first && p.setup.mode === 'time') clock.current = { base: 0, since: document.hidden ? null : performance.now() }
      setPlay(nextPlay)
      setHint(null)
      setNoHint(false)
    })
  }

  // Пометка из меню; до первой раскопки — только в памяти, дальше — с партией
  function mark(cell: number, m: Mark | null) {
    closeMenu()
    if (!play) return
    const p = play
    const nextPlay = { ...p, marks: setMark(p.marks, cell, m) }
    if (!p.round) {
      setPlay(nextPlay)
      return
    }
    const round = p.round
    void withLock(async () => {
      if (await save(toSaved(p.seed, round, { ...nextPlay, ms: clockNow(clock.current) }))) setPlay(nextPlay)
    })
  }

  // «Подсказка»: клетка решателя, цена — в момент показа (записью); безопасной нет — без цены
  function askHint() {
    if (!play?.round) return
    const p = play
    const round = p.round!
    const h = takeHint(round, p.hints)
    if (h.cell === null) {
      setNoHint(true)
      setHint(null)
      return
    }
    const nextPlay = { ...p, hints: h.hints }
    void withLock(async () => {
      if (!(await save(toSaved(p.seed, round, { ...nextPlay, ms: clockNow(clock.current) })))) return
      setPlay(nextPlay)
      setHint(h.cell)
      setNoHint(false)
    })
  }

  // Бонус в запасе (Р-23 п. 3) — включение пишется сразу (save), как пометка; не сохранилось — бонус остался
  function spend(next: Round | null, after: () => void) {
    if (!play?.round || !next) return
    const nextPlay: Play = { ...play, round: next }
    void withLock(async () => {
      if (!(await save(toSaved(nextPlay.seed, next, { ...nextPlay, ms: clockNow(clock.current) })))) return
      setPlay(nextPlay)
      after()
    })
  }

  // «Лопата»: следующие три раскопки защищены
  function shovelOn() {
    if (play?.round) spend(useShovel(play.round), () => setNoHint(false))
  }

  // «Миноискатель» на клетку: мины в ней и восьми соседних обведены; ход не тратится
  function detect(cell: number) {
    if (play?.round) spend(scan(play.round, cell), () => setScanning(false))
  }

  // К панели выбора: после итога — сразу; посреди партии — партия проиграна (finish без награды; партия дня в
  // зачёт — зачтена строкой «клады k из n», повтор — без счёта)
  function toPanel() {
    if (!play) return
    const p = play
    const left = p.round
    setScanning(false)
    if (!left || over) {
      setPlay(null)
      setConfirming(false)
      return
    }
    void withLock(async () => {
      const counts = treasureCounts(p.setup, left, p.hints, p.par, clockNow(clock.current))
      const lost: GameResult = isReplay(p) ? REPLAY_RESULT : { walletDelta: 0, variant: variant(p.setup), counts, ...dailyOf(p, left, p.par) }
      if (!(await finish(lost))) return
      clock.current = { base: 0, since: null }
      setPlay(null)
      setConfirming(false)
    })
  }

  const total = island.treasures.length
  const got = round ? found(round).length : 0
  const lifeCount = round ? lives(round) : TREASURE_LIVES
  const lit = new Set(round ? changed(round) : [])
  const helped: HelperView | null = setup.helper && round && !over ? helperView(round) : null
  const timeMode = setup.mode === 'time'
  // Бонусы (Р-23 п. 3): «Лопата» действует — остаток в шапке; в запасе — кнопками под картой
  const shovelOnLeft = round && !over ? shovelLeft(round) : 0
  const shovelReady = !!round && canUseShovel(round)
  const detectorReady = !!round && detectorsLeft(round) > 0
  const detected = new Set(round ? detectedMines(round) : [])

  return (
    <section className="tr-game">
      {play.daily && (
        <>
          <p className="lead tr-note">Уровень дня · {dayLabel(play.daily.day)}</p>
          {!play.daily.counted && <p className="muted tr-note tr-small">Повтор — без фишек и рекорда</p>}
        </>
      )}
      <div className="tr-bar">
        {timeMode ? (
          <span>
            Время: <b>{formatClock(round ? secondsTotal(round, hints, ms) : 0)}</b>
          </span>
        ) : (
          <span>
            Ходов: <b>{formatChips(round ? movesTotal(round, hints) : 0)}</b> · норма {par === null ? '—' : formatChips(par)}
          </span>
        )}
        <span className="tr-lives" role="img" aria-label={`Жизни: ${lifeCount} из ${TREASURE_LIVES}`}>
          {Array.from({ length: TREASURE_LIVES }, (_, i) => (
            <Heart key={i} full={i < lifeCount} />
          ))}
        </span>
        <span>
          Клады: <b>{got}</b> из {total}
        </span>
        {shovelOnLeft > 0 && (
          <span className="tr-shovel-left">
            Лопата: <b>{shovelOnLeft}</b>
          </span>
        )}
      </div>

      <Board
        island={island}
        round={round}
        over={over}
        busy={busy}
        lit={lit}
        marks={marks}
        helped={helped}
        hint={hint}
        detected={detected}
        scanning={scanning}
        onTap={tap}
        onMenu={(cell) => !over && !scanning && openMenu(cell)}
      />

      <Message play={play} ms={ms} noHint={noHint} />
      {round && !over && <CompassNote round={round} />}

      {helped && <p className="muted tr-note">«Помощник»: тёмные клетки — клада нет; красная пунктирная рамка — рядом с красным числом, тут может быть мина.</p>}

      {scanning && !over ? (
        <div className="card tr-confirm">
          <p className="lead tr-note">Коснитесь клетки — миноискатель обведёт мины в ней и в восьми соседних</p>
          <div className="choices">
            <button type="button" className="big" disabled={busy} onClick={() => setScanning(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : over && shared ? (
        <ShareButton line={shared}>
          <button type="button" className="big primary" disabled={busy} onClick={toPanel}>
            Ещё карта
          </button>
        </ShareButton>
      ) : over ? (
        <div className="choices">
          <button type="button" className="big primary" disabled={busy} onClick={toPanel}>
            Ещё карта
          </button>
        </div>
      ) : confirming ? (
        <div className="card tr-confirm" role="alertdialog" aria-labelledby="tr-confirm-title">
          <p id="tr-confirm-title" className="tr-note">
            Бросить карту? Партия будет засчитана проигранной.
          </p>
          <div className="choices">
            <button type="button" className="big" disabled={busy} onClick={toPanel}>
              Бросить
            </button>
            <button type="button" className="big primary" onClick={() => setConfirming(false)}>
              Играть дальше
            </button>
          </div>
        </div>
      ) : (
        <div className="choices">
          <button type="button" className="big" disabled={busy || !round || got === total} onClick={askHint}>
            Подсказка ({timeMode ? `+${TREASURE_HINT_SECONDS} с` : `+${TREASURE_HINT_MOVES}`})
          </button>
          {shovelReady && (
            <button type="button" className="big tr-bonus-btn" disabled={busy} onClick={shovelOn}>
              Лопата
            </button>
          )}
          {detectorReady && (
            <button type="button" className="big tr-bonus-btn" disabled={busy} onClick={() => setScanning(true)}>
              Миноискатель
            </button>
          )}
          <button type="button" className="big" disabled={busy} onClick={() => (round ? setConfirming(true) : toPanel())}>
            Новая карта
          </button>
        </div>
      )}

      {menu !== null && <MarkMenu cell={menu} cols={island.cols} mark={marks[menu]} onPick={(m) => mark(menu, m)} onClose={closeMenu} />}
    </section>
  )
}

// ─── Панель выбора перед картой ──────────────────────────────────────────────────────────────────

const SIZE_LABELS: [Size, string][] = [
  ['small', `Малая ${TREASURE_SIZES.small.cols}×${TREASURE_SIZES.small.rows}`],
  ['medium', `Средняя ${TREASURE_SIZES.medium.cols}×${TREASURE_SIZES.medium.rows}`],
  ['large', `Большая ${TREASURE_SIZES.large.cols}×${TREASURE_SIZES.large.rows}`],
  ['custom', 'Своя'],
]
const MODE_LABELS: [Mode, string][] = [
  ['moves', 'На ходы'],
  ['time', 'На время'],
]
const MINES_LABELS: [Mines, string][] = [
  ['none', 'Нет'],
  ['few', 'Мало'],
  ['many', 'Много'],
]

type SetupProps = {
  stale: boolean
  value: TreasureSettings
  today: Today | null
  onChange: (s: TreasureSettings) => void
  onStart: () => void
  onDaily: () => void
}

// Панель выбора; stale — незаконченная партия прежних правил сброшена (Р-23): строка над панелью.
// Выбор размера ставит кладов по умолчанию для него (defaultTreasures: 2 / 3 / 6, своя — по площади).
// Над «Начать» — «Уровень дня» (Р-30): сегодня сыгран — «Уровень дня ✓» (повтор) и «Поделиться» строкой зачёта;
// пока зачёт читается — кнопка выключена
function SetupPanel({ stale, value, today, onChange, onStart, onDaily }: SetupProps) {
  const { cols, rows } = sizeOf(value)
  const most = maxTreasures(cols, rows)
  const set = (part: Partial<TreasureSettings>) => onChange({ ...value, ...part })
  const setSize = (size: Size) => {
    const next = sizeOf({ ...value, size })
    set({ size, treasures: defaultTreasures(next.cols, next.rows) })
  }
  return (
    <section className="tr-setup" aria-label="Настройки карты">
      {stale && <p className="lead tr-note tr-stale">Незаконченная карта была по прежним правилам — начните новую</p>}
      <Group title="Режим">
        {MODE_LABELS.map(([id, label]) => (
          <Pick key={id} on={value.mode === id} onClick={() => set({ mode: id })}>
            {label}
          </Pick>
        ))}
      </Group>
      <Group title="Размер">
        {SIZE_LABELS.map(([id, label]) => (
          <Pick key={id} on={value.size === id} onClick={() => setSize(id)}>
            {label}
          </Pick>
        ))}
      </Group>
      {value.size === 'custom' && (
        <div className="tr-steps">
          <Step label="Ширина" value={value.cols} min={TREASURE_COLS_MIN} max={TREASURE_COLS_MAX} onSet={(n) => set({ cols: n })} />
          <Step label="Высота" value={value.rows} min={TREASURE_ROWS_MIN} max={TREASURE_ROWS_MAX} onSet={(n) => set({ rows: n })} />
        </div>
      )}
      <div className="tr-steps">
        <Step label="Кладов" value={value.treasures} min={1} max={most} onSet={(n) => set({ treasures: n })} />
      </div>
      <p className="muted tr-small">
        На карте {cols}×{rows} — не больше {most} {plural(most, 'клада', 'кладов', 'кладов')}.
      </p>
      <Group title="Мины">
        {MINES_LABELS.map(([id, label]) => (
          <Pick key={id} on={value.mines === id} onClick={() => set({ mines: id })}>
            {label}
          </Pick>
        ))}
      </Group>
      <label className="check-line">
        <input type="checkbox" checked={value.helper} onChange={(e) => set({ helper: e.target.checked })} />
        Помощник
      </label>
      <p className="muted tr-small">Затемняет клетки, где клада нет, и обводит, где может быть мина. Рекорды с ним — отдельно.</p>
      <p className="muted tr-small">
        Уровень дня — одна карта на всех в этот день: {DAILY_SETUP.cols}×{DAILY_SETUP.rows}, {DAILY_SETUP.treasures}{' '}
        {plural(DAILY_SETUP.treasures, 'клад', 'клада', 'кладов')}, мины «мало», на ходы. В зачёт — первая законченная партия,
        повтор — без фишек и рекорда.
      </p>
      {today?.done ? (
        <ShareButton line={today.done.line}>
          <button type="button" className="big" onClick={onDaily}>
            Уровень дня ✓
          </button>
        </ShareButton>
      ) : (
        <div className="choices">
          <button type="button" className="big" disabled={!today} onClick={onDaily}>
            Уровень дня
          </button>
        </div>
      )}
      <div className="choices">
        <button type="button" className="big primary" onClick={onStart}>
          Начать
        </button>
      </div>
    </section>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="tr-group" role="group" aria-label={title}>
      <h2>{title}</h2>
      <div className="choices">{children}</div>
    </div>
  )
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={on ? 'picked' : undefined} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
}

// Число кнопками «−» / «+» в пределах
function Step({ label, value, min, max, onSet }: { label: string; value: number; min: number; max: number; onSet: (n: number) => void }) {
  return (
    <div className="tr-step" role="group" aria-label={label}>
      <span className="tr-step-label">{label}</span>
      <button type="button" aria-label={`${label}: меньше`} disabled={value <= min} onClick={() => onSet(Math.max(min, value - 1))}>
        −
      </button>
      <b className="tr-step-value" aria-live="polite">
        {value}
      </b>
      <button type="button" aria-label={`${label}: больше`} disabled={value >= max} onClick={() => onSet(Math.min(max, value + 1))}>
        +
      </button>
    </div>
  )
}

// ─── Карта ───────────────────────────────────────────────────────────────────────────────────────

type BoardProps = {
  island: Island
  round: Round | null
  over: boolean
  busy: boolean
  lit: Set<number>
  marks: Marks
  helped: HelperView | null
  hint: number | null
  detected: Set<number> // мины, обведённые «Миноискателем»
  scanning: boolean // «Миноискатель» ждёт касания: любая клетка карты — кнопка
  onTap: (cell: number) => void
  onMenu: (cell: number) => void
}

// Обработчики касания клетки суши
type CellHandlers = {
  onPointerDown: (e: PointerEvent) => void
  onPointerUp: () => void
  onPointerLeave: () => void
  onPointerCancel: () => void
  onContextMenu: (e: MouseEvent) => void
  onClick: () => void
}

// Карта: касание — раскопка; долгий тап (≈ 0,5 с) или правая кнопка — меню пометок, без раскопки.
// «Миноискатель» ждёт касания — любая клетка (и море, и раскопанная) выбирается для него
function Board({ island, round, over, busy, lit, marks, helped, hint, detected, scanning, onTap, onMenu }: BoardProps) {
  const press = useRef<{ timer: number; fired: boolean } | null>(null)

  const stop = () => {
    if (press.current) clearTimeout(press.current.timer)
  }
  const handlers = (cell: number): CellHandlers => ({
    onPointerDown: (e) => {
      if (e.button !== 0) return
      stop()
      const p = { timer: 0, fired: false }
      p.timer = window.setTimeout(() => {
        p.fired = true
        onMenu(cell)
      }, TREASURE_LONG_TAP)
      press.current = p
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => {
      e.preventDefault()
      stop()
      if (press.current) press.current.fired = true
      onMenu(cell)
    },
    onClick: () => {
      const p = press.current
      press.current = null
      if (p?.fired) return // долгий тап не копает
      onTap(cell)
    },
  })

  return (
    <div
      className={'tr-map' + (island.cols > 9 ? ' wide' : '') + (scanning ? ' scanning' : '')}
      style={{ '--cols': island.cols } as CSSProperties}
      aria-label="Карта острова"
    >
      {island.land.map((isLand, cell) =>
        isLand ? (
          <Cell
            key={cell}
            cell={cell}
            island={island}
            round={round}
            over={over}
            busy={busy}
            lit={lit.has(cell)}
            mark={marks[cell]}
            dark={!!helped?.dark[cell]}
            frame={!!helped?.frame[cell]}
            hinted={hint === cell}
            detected={detected.has(cell)}
            scanning={scanning}
            handlers={handlers(cell)}
          />
        ) : scanning ? (
          <button
            key={cell}
            type="button"
            className="tr-cell sea"
            aria-label={`Клетка ${(cell % island.cols) + 1}, ${Math.floor(cell / island.cols) + 1}, море`}
            onClick={() => onTap(cell)}
          />
        ) : (
          <span key={cell} className="tr-cell sea" />
        ),
      )}
    </div>
  )
}

type CellProps = {
  cell: number
  island: Island
  round: Round | null
  over: boolean
  busy: boolean
  lit: boolean
  mark: Mark | undefined
  dark: boolean
  frame: boolean
  hinted: boolean
  detected: boolean
  scanning: boolean
  handlers: CellHandlers
}

const MARK_WORD: Record<Mark, string> = { no: 'тут нет', maybe: 'возможно тут', mine: 'мина' }

// Бонусы (Р-23 п. 3): название в кавычках и род — для строк под картой
const BONUS_NAME: Record<BonusKind, string> = { shovel: 'Лопата', detector: 'Миноискатель', compass: 'Компас', heart: 'Сердце' }
const BONUS_FOUND: Record<BonusKind, string> = { shovel: 'Найдена', detector: 'Найден', compass: 'Найден', heart: 'Найдено' }

// Сторона «Компаса» словами: «клад на северо-востоке»
const DIRECTION_WORD: Record<Direction, string> = {
  n: 'на севере',
  ne: 'на северо-востоке',
  e: 'на востоке',
  se: 'на юго-востоке',
  s: 'на юге',
  sw: 'на юго-западе',
  w: 'на западе',
  nw: 'на северо-западе',
}
// Поворот стрелки компаса от «на север», градусов
const DIRECTION_TURN: Record<Direction, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }

// Клетка суши: не раскопана — кнопка (пометка значком, «Помощник» — затемнение и рамка, «Подсказка» — свечение);
// раскопана — одна подсказка (Р-23): золотое «до клада», красное «мин рядом» со значком мины или пусто; клад —
// сундук (у мины — красное число в углу), мина — значком. Партия проиграна — видны все клады и мины.
// Бонусы (Р-23 п. 3): раскопанная клетка бонуса — своя подсказка и маленький значок бонуса в правом нижнем углу;
// мина под «Лопатой» — значком «обезврежена»; мины «Миноискателя» на нераскопанной суше — обведены, со значком
function Cell({ cell, island, round, over, busy, lit, mark, dark, frame, hinted, detected, scanning, handlers }: CellProps) {
  const x = (cell % island.cols) + 1
  const y = Math.floor(cell / island.cols) + 1
  const dug = !!round?.digs.includes(cell)
  const isMine = !!round?.board.mines.includes(cell)
  const isTreasure = island.treasures.includes(cell)
  const isPier = island.piers.includes(cell)
  const lost = !!round && status(round) === 'lost'
  // Причал (Р-23 п. 2) — в подписи клетки и до, и после раскопки
  const pier = isPier ? ', причал' : ''

  if (!dug || !round) {
    const showTreasure = lost && isTreasure
    const showMine = (lost || detected) && isMine
    const what = (showTreasure ? ', клад' : showMine ? ', мина' : '') + pier
    const notes = [
      detected ? 'обведена миноискателем' : '',
      mark ? `пометка «${MARK_WORD[mark]}»` : '',
      dark ? 'клада нет' : '',
      frame ? 'может быть мина' : '',
      hinted ? 'подсказка' : '',
    ].filter(Boolean)
    const cls = [
      'tr-cell',
      'land',
      showTreasure || showMine ? 'shown' : '',
      isPier ? 'pier' : '',
      dark ? 'dark' : '',
      frame ? 'frame' : '',
      hinted ? 'hinted' : '',
      mark ? 'marked' : '',
      detected ? 'detected' : '',
    ]
    return (
      <button
        type="button"
        className={cls.filter(Boolean).join(' ')}
        aria-label={`Клетка ${x}, ${y}${what}${notes.length ? ': ' + notes.join(', ') : ''}`}
        aria-disabled={over || busy || (mark === 'mine' && !scanning)}
        data-mark={mark}
        {...handlers}
      >
        {showTreasure && <TreasureMark />}
        {showMine && <MineMark />}
        {!showTreasure && !showMine && mark && <MarkIcon mark={mark} />}
        {!showTreasure && !showMine && !mark && isPier && <PierMark />}
      </button>
    )
  }

  // Раскопанная клетка: при выборе клетки «Миноискателем» — кнопка, иначе — картинка с подписью
  const shell = (className: string, label: string, inner: ReactNode) =>
    scanning ? (
      <button type="button" className={className} aria-label={label} onClick={handlers.onClick}>
        {inner}
      </button>
    ) : (
      <span className={className} role="img" aria-label={label}>
        {inner}
      </span>
    )

  const hint = hintAt(round, cell)
  if (!hint || hint.kind === 'mine' || hint.kind === 'defused' || isMine) {
    const safe = hint?.kind === 'defused'
    return shell(
      `tr-cell dug ${safe ? 'defused' : 'blast'}`,
      `Клетка ${x}, ${y}: ${safe ? 'мина обезврежена лопатой' : 'мина'}`,
      <>
        <MineMark />
        {safe && <DefusedMark />}
      </>,
    )
  }

  const bonus = bonusAt(round.board, cell)
  const arrow = bonus?.kind === 'compass' ? compassAt(round, cell) : null
  // Немая и пустая без мин рядом — одинаково: игрок их не различает
  const label =
    hint.kind === 'chest'
      ? `клад найден${hint.near ? `, мин рядом: ${hint.near}` : ''}`
      : hint.kind === 'near'
        ? `мин рядом: ${hint.near}`
        : hint.kind === 'gold'
          ? `до клада ${hint.n}`
          : 'пусто — подсказки нет'
  const bonusLabel = bonus ? `, «${BONUS_NAME[bonus.kind]}»${arrow ? ` — клад ${DIRECTION_WORD[arrow]}` : ''}` : ''
  return shell(
    `tr-cell dug ${hint.kind}` + (lit ? ' changed' : '') + (isTreasure ? ' found' : '') + (bonus ? ' bonus' : ''),
    `Клетка ${x}, ${y}${pier}: ${label}${bonusLabel}`,
    <>
      {hint.kind === 'chest' && <TreasureMark />}
      {hint.kind === 'chest' && hint.near > 0 && <span className="tr-red">{hint.near}</span>}
      {hint.kind === 'gold' && <span className="tr-num tr-gold-num">{hint.n}</span>}
      {hint.kind === 'near' && (
        <>
          <MineDot />
          <span className="tr-num tr-near-num">{hint.near}</span>
        </>
      )}
      {bonus && <BonusMark kind={bonus.kind} arrow={arrow} />}
    </>,
  )
}

// Меню пометок поверх экрана: «Тут нет» · «Возможно тут» · «Мина» · «Снять»; касание мимо или «Отмена» — закрыть
function MarkMenu({ cell, cols, mark, onPick, onClose }: { cell: number; cols: number; mark: Mark | undefined; onPick: (m: Mark | null) => void; onClose: () => void }) {
  const x = (cell % cols) + 1
  const y = Math.floor(cell / cols) + 1
  const items: [Mark, string][] = [
    ['no', 'Тут нет'],
    ['maybe', 'Возможно тут'],
    ['mine', 'Мина'],
  ]
  return (
    <div className="tr-modal" role="dialog" aria-modal="true" aria-labelledby="tr-menu-title" onClick={onClose}>
      <section className="card tr-menu" onClick={(e) => e.stopPropagation()}>
        <h2 id="tr-menu-title">
          Пометка · клетка {x}, {y}
        </h2>
        <div className="choices">
          {items.map(([id, label]) => (
            <button key={id} type="button" className={mark === id ? 'picked' : undefined} aria-pressed={mark === id} onClick={() => onPick(id)}>
              <MarkIcon mark={id} /> {label}
            </button>
          ))}
          <button type="button" onClick={() => onPick(null)}>
            Снять
          </button>
        </div>
        <div className="choices">
          <button type="button" className="tr-menu-cancel" onClick={onClose}>
            Отмена
          </button>
        </div>
      </section>
    </div>
  )
}

// Строка под картой: до первой раскопки — подсказка; после — что принесла раскопка; в конце — итог и фишки
function Message({ play, ms, noHint }: { play: Play; ms: number; noHint: boolean }) {
  const { round, par, setup, hints } = play
  const timeMode = setup.mode === 'time'
  if (!round || par === null) {
    return (
      <p className="muted tr-note">
        Копните любую клетку суши — первая раскопка безопасна, у причалов мин нет.{timeMode ? ' Секундомер пойдёт с неё.' : ''} Долгое касание — пометка.
      </p>
    )
  }
  const state = status(round)
  if (state === 'won') {
    const count = movesTotal(round, hints)
    const atPar = !timeMode && count <= par
    const chips = treasureReward(true, treasureWin(setup.cols, setup.rows), atPar)
    return (
      <>
        <p className="lead win tr-note">
          {timeMode
            ? `Все клады за ${formatClock(secondsTotal(round, hints, ms))}`
            : `Все клады найдены за ${formatChips(count)} ${plural(count, 'ход', 'хода', 'ходов')} (норма ${formatChips(par)})`}
        </p>
        <p className="tr-note">{isReplay(play) ? 'Повтор — без фишек и рекорда' : `Фишки: +${formatChips(chips)}`}</p>
      </>
    )
  }
  if (state === 'lost') return <p className="lead loss tr-note">Жизни кончились — партия проиграна</p>
  if (noHint) return <p className="lead loss tr-note">Безопасной клетки нет</p>
  const last = round.digs[round.digs.length - 1]
  if (defused(round).includes(last)) {
    return <p className="lead win tr-note">Лопата: мина обезврежена — жизнь цела, штрафа нет</p>
  }
  const bonus = bonusAt(round.board, last)
  if (bonus) return <BonusNote round={round} kind={bonus.kind} cell={last} />
  if (blasts(round).includes(last)) {
    return (
      <p className="lead loss tr-note">
        Подрыв! Минус жизнь и{' '}
        {timeMode ? `+${TREASURE_BLAST_SECONDS} с` : `+${TREASURE_BLAST_PENALTY} ${plural(TREASURE_BLAST_PENALTY, 'ход', 'хода', 'ходов')}`}
      </p>
    )
  }
  if (round.board.treasures.includes(last)) {
    return <p className="lead win tr-note">Клад найден! Подсвеченные числа — до оставшихся кладов</p>
  }
  return <HintsNote mines={setup.mines} />
}

// Найден бонус последней раскопкой (Р-23 п. 3): что он даёт
function BonusNote({ round, kind, cell }: { round: Round; kind: BonusKind; cell: number }) {
  const head = `${BONUS_FOUND[kind]} «${BONUS_NAME[kind]}»`
  if (kind === 'heart') {
    return heartWasted(round, cell) ? (
      <p className="lead tr-note">{head}. Жизни полные — сердце не пригодилось</p>
    ) : (
      <p className="lead win tr-note">{head} — плюс жизнь</p>
    )
  }
  const text: Record<Exclude<BonusKind, 'heart'>, string> = {
    shovel: ' — включите, когда нужно: три раскопки без риска',
    detector: ' — включите и коснитесь клетки: мины вокруг неё будут обведены',
    compass: ' — стрелка показывает на ближайший клад',
  }
  return <p className="lead win tr-note">{head + text[kind]}</p>
}

// Направление «Компасов» строкой (стрелку в углу клетки на телефоне не разобрать): «Компас: клад на северо-востоке»;
// компасов несколько (мины «Нет») — у каждого своя строка с клеткой. Все клады найдены — строки нет
function CompassNote({ round }: { round: Round }) {
  const compasses = foundBonuses(round).filter((b) => b.kind === 'compass')
  const { cols } = round.board
  const lines = compasses.flatMap((b) => {
    const arrow = compassAt(round, b.cell)
    if (!arrow) return []
    const where = compasses.length > 1 ? ` (клетка ${(b.cell % cols) + 1}, ${Math.floor(b.cell / cols) + 1})` : ''
    return [`Компас${where}: клад ${DIRECTION_WORD[arrow]}`]
  })
  return lines.length ? (
    <p className="tr-note tr-compass-note">
      {lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </p>
  ) : null
}

// Подпись под картой (Р-23): что значат числа; пустой клетке безопасности не обещает
function HintsNote({ mines }: { mines: Mines }) {
  return mines === 'none' ? (
    <p className="muted tr-note">Золотое число — шагов до ближайшего клада. Пусто — подсказки нет.</p>
  ) : (
    <p className="muted tr-note">
      Золотое число — шагов до ближайшего клада, рядом мин нет. Красное — сколько мин в восьми клетках вокруг. Пусто — подсказки нет: рядом может быть мина.
    </p>
  )
}

// Значки рисуются кодом (Р-13): сундук, мина, сердце, пометки, бонусы. Экспорт — для карточки «Правила»
// (help.tsx, Р-27): значки там те же, что на карте
export function TreasureMark() {
  return (
    <svg className="tr-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path className="tr-chest" d="M3 11h18v9H3z" />
      <path className="tr-chest-lid" d="M3 11c0-4 3-6 9-6s9 2 9 6z" />
      <path className="tr-chest-band" d="M3 11h18M10 11v3h4v-3" />
    </svg>
  )
}

// Причал (Р-23 п. 2) — мостки из досок на сваях: на нераскопанной клетке суши
export function PierMark() {
  return (
    <svg className="tr-pier" viewBox="0 0 24 24" aria-hidden="true">
      <path className="tr-pier-post" d="M7 12v9M17 12v9" />
      <path className="tr-pier-deck" d="M3 5h18v3.5H3zM3 10h18v3.5H3z" />
    </svg>
  )
}

// Маленькая мина в углу клетки «мин рядом» — отличие от золотого числа не только цветом
export function MineDot() {
  return (
    <svg className="tr-mine-dot" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19" />
      <circle cx="12" cy="12" r="6.5" />
    </svg>
  )
}

export function MineMark() {
  return (
    <svg className="tr-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path className="tr-mine-spikes" d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
      <circle className="tr-mine" cx="12" cy="12" r="6" />
      <circle className="tr-mine-hi" cx="10" cy="10" r="1.6" />
    </svg>
  )
}

// Значок бонуса (Р-23 п. 3, кодом — Р-13) — маленький, в правом нижнем углу раскопки: «Лопата» — лопата,
// «Миноискатель» — кольцо на ручке, «Компас» — круг со стрелкой (arrow — сторона ближайшего клада; нет — без
// стрелки), «Сердце» — сердце
export function BonusMark({ kind, arrow }: { kind: BonusKind; arrow: Direction | null }) {
  return (
    <svg className={`tr-bonus tr-bonus-${kind}`} viewBox="0 0 24 24" aria-hidden="true">
      {kind === 'shovel' && (
        <>
          <path className="tr-bonus-line" d="M4 4l9 9M2.5 6.5l4-4" />
          <path className="tr-bonus-fill" d="M11.5 12.5l2.5-2.5 6.5 6.5c1 1 1 3-.5 4.5s-3.5 1.5-4.5.5z" />
        </>
      )}
      {kind === 'detector' && (
        <>
          <path className="tr-bonus-line" d="M3 3l7.5 7.5" />
          <circle className="tr-bonus-ring" cx="15" cy="15" r="6" />
          <circle className="tr-bonus-dot" cx="15" cy="15" r="2" />
        </>
      )}
      {kind === 'compass' && (
        <>
          <circle className="tr-bonus-fill" cx="12" cy="12" r="10" />
          {arrow && (
            <g transform={`rotate(${DIRECTION_TURN[arrow]} 12 12)`}>
              <path className="tr-bonus-needle" d="M12 3.5l3.5 8.5h-7z" />
              <path className="tr-bonus-tail" d="M12 20.5l3.5-8.5h-7z" />
            </g>
          )}
        </>
      )}
      {kind === 'heart' && <path className="tr-bonus-heart" d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.8 4.5 7 4.5c2.1 0 3.9 1.2 5 3 1.1-1.8 2.9-3 5-3 3.2 0 5.6 3.1 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z" />}
    </svg>
  )
}

// «Обезврежена» — галочка в круге в правом верхнем углу мины под «Лопатой»
export function DefusedMark() {
  return (
    <svg className="tr-defused-mark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M7 12.5l3.5 3.5 6.5-7" />
    </svg>
  )
}

// Пометки: «Тут нет» — крестик, «Возможно тут» — вопрос, «Мина» — флажок
function MarkIcon({ mark }: { mark: Mark }) {
  return (
    <svg className={`tr-flag tr-flag-${mark}`} viewBox="0 0 24 24" aria-hidden="true">
      {mark === 'no' && <path d="M7 7l10 10M17 7 7 17" />}
      {mark === 'maybe' && (
        <>
          <path d="M8.5 9a3.5 3.5 0 1 1 5.2 3c-1.2.7-1.7 1.4-1.7 2.6" />
          <circle cx="12" cy="18.5" r="1.2" />
        </>
      )}
      {mark === 'mine' && (
        <>
          <path className="tr-flag-pole" d="M8 4v16M5 20h8" />
          <path className="tr-flag-cloth" d="M8 4l9 3.5L8 11z" />
        </>
      )}
    </svg>
  )
}

export function Heart({ full }: { full: boolean }) {
  return (
    <svg className={full ? 'tr-heart' : 'tr-heart lost'} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.8 4.5 7 4.5c2.1 0 3.9 1.2 5 3 1.1-1.8 2.9-3 5-3 3.2 0 5.6 3.1 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z" />
    </svg>
  )
}

// Значок плитки — сундук
export function TreasureIcon() {
  return (
    <span className="tr-icon">
      <TreasureMark />
    </span>
  )
}
