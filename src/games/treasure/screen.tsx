// Экран «Кладоискателя» (Р-10, Р-21), режим «на ходы»: шапка «Ходов: N · норма M», жизни, «Клады: k из n»;
// карта по ширине экрана; касание клетки суши — раскопка. Первая раскопка раскладывает мины (island.ts) и даёт
// норму; после каждой раскопки партия пишется (save: зерно, первая клетка, раскопки, жизни) — закрыли и
// открыли, та же карта. Последняя раскопка (все клады или третий подрыв) — сразу итог (finish): фишки
// по src/games/rewards.ts, рекорд — меньше ходов. Не сохранилось — раскопки не было, можно коснуться снова.
import { useRef, useState, type CSSProperties } from 'react'
import { cryptoRandom } from '../../random'
import { formatChips } from '../../wallet'
import { treasureReward } from '../rewards'
import type { GameResult, GameScreenProps } from '../types'
import { TREASURE_BLAST_PENALTY, TREASURE_LIVES } from './config'
import { makeBoard, makeIsland, newSeed, parseTreasure, toSaved, type Island } from './island'
import { blasts, changed, dig, found, lives, moves, numberAt, plural, redAt, status, variant, type Round } from './rules'

// Карта на экране: зерно, остров; партия и норма — после первой раскопки
type Play = { seed: number; island: Island; round: Round | null; par: number | null }

function freshPlay(): Play {
  const seed = newSeed(cryptoRandom)
  return { seed, island: makeIsland(seed), round: null, par: null }
}

function restore(saved: unknown): Play {
  const restored = parseTreasure(saved)
  if (!restored) return freshPlay()
  const { board, digs } = restored.round
  const island: Island = { cols: board.cols, rows: board.rows, land: board.land, treasures: board.treasures }
  return { seed: restored.seed, island, round: { board, digs }, par: restored.par }
}

// Итог партии для finish: фишки, рекорд (ходов — только у победы) и вариант рекорда
function resultOf(round: Round, par: number): GameResult {
  const won = status(round) === 'won'
  const { cols, rows, treasures } = round.board
  return {
    walletDelta: treasureReward(won, moves(round), par),
    ...(won ? { score: moves(round) } : {}),
    variant: variant(cols, rows, treasures.length),
  }
}

export function TreasureScreen({ saved, save, finish }: GameScreenProps) {
  const [play, setPlay] = useState<Play>(() => restore(saved))
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const { island, round, par } = play
  const state = round ? status(round) : 'play'
  const over = state !== 'play'

  // Касание клетки: первая раскопка раскладывает мины; ход пишется (save), последний — итог (finish)
  async function tap(cell: number) {
    if (lock.current || over) return
    const ready = round && par !== null ? { board: round.board, par } : island.land[cell] ? makeBoard(play.seed, cell) : null
    const next = ready && dig(round ?? { board: ready.board, digs: [] }, cell)
    if (!ready || !next) return
    lock.current = true
    setBusy(true)
    const ok = status(next) === 'play' ? await save(toSaved(play.seed, next)) : await finish(resultOf(next, ready.par))
    if (ok) setPlay({ ...play, round: next, par: ready.par })
    lock.current = false
    setBusy(false)
  }

  function again() {
    if (lock.current) return
    setPlay(freshPlay())
  }

  const total = island.treasures.length
  const got = round ? found(round).length : 0
  const lifeCount = round ? lives(round) : TREASURE_LIVES
  const moveCount = round ? moves(round) : 0
  const lit = new Set(round ? changed(round) : [])

  return (
    <section className="tr-game">
      <div className="tr-bar">
        <span>
          Ходов: <b>{formatChips(moveCount)}</b> · норма {par === null ? '—' : formatChips(par)}
        </span>
        <span className="tr-lives" role="img" aria-label={`Жизни: ${lifeCount} из ${TREASURE_LIVES}`}>
          {Array.from({ length: TREASURE_LIVES }, (_, i) => (
            <Heart key={i} full={i < lifeCount} />
          ))}
        </span>
        <span>
          Клады: <b>{got}</b> из {total}
        </span>
      </div>

      <div className="tr-map" style={{ '--cols': island.cols } as CSSProperties} aria-label="Карта острова">
        {island.land.map((isLand, cell) =>
          isLand ? (
            <Cell key={cell} cell={cell} round={round} over={over} lit={lit.has(cell)} busy={busy} onTap={tap} island={island} />
          ) : (
            <span key={cell} className="tr-cell sea" />
          ),
        )}
      </div>

      <Message round={round} par={par} />

      {over && (
        <div className="choices">
          <button type="button" className="big primary" disabled={busy} onClick={again}>
            Ещё карта
          </button>
        </div>
      )}
    </section>
  )
}

type CellProps = {
  cell: number
  island: Island
  round: Round | null
  over: boolean
  lit: boolean
  busy: boolean
  onTap: (cell: number) => void
}

// Клетка суши: не раскопана — кнопка; раскопана — число, красное число в углу, клад или мина значком.
// Партия проиграна — видны все клады и мины
function Cell({ cell, island, round, over, lit, busy, onTap }: CellProps) {
  const x = (cell % island.cols) + 1
  const y = Math.floor(cell / island.cols) + 1
  const dug = !!round?.digs.includes(cell)
  const board = round?.board
  const isMine = !!board?.mines.includes(cell)
  const isTreasure = island.treasures.includes(cell)
  const lost = !!round && status(round) === 'lost'

  if (!dug || !board) {
    const showTreasure = lost && isTreasure
    const showMine = lost && isMine
    const what = showTreasure ? ', клад' : showMine ? ', мина' : ''
    return (
      <button
        type="button"
        className={'tr-cell land' + (showTreasure || showMine ? ' shown' : '')}
        aria-label={`Клетка ${x}, ${y}${what}`}
        aria-disabled={over || busy}
        onClick={() => onTap(cell)}
      >
        {showTreasure && <TreasureMark />}
        {showMine && <MineMark />}
      </button>
    )
  }

  if (isMine) {
    return (
      <span className="tr-cell dug blast" role="img" aria-label={`Клетка ${x}, ${y}: мина`}>
        <MineMark />
      </span>
    )
  }

  const n = numberAt(round, cell)
  const red = redAt(board, cell)
  const label = isTreasure ? 'клад найден' : `до клада ${n}`
  return (
    <span
      className={'tr-cell dug' + (lit ? ' changed' : '') + (isTreasure ? ' found' : '')}
      role="img"
      aria-label={`Клетка ${x}, ${y}: ${label}${red !== null ? `, до мины ${red}` : ''}`}
    >
      {isTreasure ? <TreasureMark /> : <span className="tr-num">{n}</span>}
      {red !== null && <span className="tr-red">{red}</span>}
    </span>
  )
}

// Строка под картой: до первой раскопки — подсказка; после — что принесла раскопка; в конце — итог и фишки
function Message({ round, par }: { round: Round | null; par: number | null }) {
  if (!round || par === null) return <p className="muted tr-note">Копните любую клетку суши — первая раскопка безопасна.</p>
  const state = status(round)
  const count = moves(round)
  if (state === 'won') {
    const chips = treasureReward(true, count, par)
    return (
      <>
        <p className="lead win tr-note">
          Все клады найдены за {formatChips(count)} {plural(count, 'ход', 'хода', 'ходов')} (норма {formatChips(par)})
        </p>
        <p className="tr-note">Фишки: +{formatChips(chips)}</p>
      </>
    )
  }
  if (state === 'lost') return <p className="lead loss tr-note">Три подрыва — партия проиграна</p>
  const last = round.digs[round.digs.length - 1]
  if (blasts(round).includes(last)) {
    return (
      <p className="lead loss tr-note">
        Подрыв! Минус жизнь и +{TREASURE_BLAST_PENALTY} {plural(TREASURE_BLAST_PENALTY, 'ход', 'хода', 'ходов')}
      </p>
    )
  }
  if (round.board.treasures.includes(last)) {
    return <p className="lead win tr-note">Клад найден! Подсвеченные числа — до оставшихся кладов</p>
  }
  return <p className="muted tr-note">Число — шагов до ближайшего клада; красное — до мины (1–2 шага).</p>
}

// Значки рисуются кодом (Р-13): сундук, мина, сердце
function TreasureMark() {
  return (
    <svg className="tr-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path className="tr-chest" d="M3 11h18v9H3z" />
      <path className="tr-chest-lid" d="M3 11c0-4 3-6 9-6s9 2 9 6z" />
      <path className="tr-chest-band" d="M3 11h18M10 11v3h4v-3" />
    </svg>
  )
}

function MineMark() {
  return (
    <svg className="tr-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path className="tr-mine-spikes" d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
      <circle className="tr-mine" cx="12" cy="12" r="6" />
      <circle className="tr-mine-hi" cx="10" cy="10" r="1.6" />
    </svg>
  )
}

function Heart({ full }: { full: boolean }) {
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
