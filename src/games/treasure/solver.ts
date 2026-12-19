// «Кладоискатель» (Р-21, Р-23): решатель «по исключению» — видит только то, что видит игрок (суша, причалы,
// подсказки раскопок, первая раскопка), раскладок кладов и мин не перебирает и узора нераскопанных клеток не знает. Его
// счёт — «норма» карты; им же генератор проверяет карту (src/games/treasure/island.ts): пройти, ни разу не
// копнув клетку, где мина возможна.
import { around, blasts, defused, detectedMines, dig, distance, found, hintsOf, scanned, status, type Board, type Round } from './rules'

// Что известно по раскопкам: где клад ещё возможен, где точно, где мина возможна
export type Knowledge = {
  treasure: boolean[] // клад возможен
  sure: number[] // клад точно тут (по порядку клеток)
  mine: boolean[] // мина возможна
}

// Первая раскопка и восемь соседей — без мин (правило карты, игрок его знает)
export function firstZone(cell: number, cols: number, rows: number): number[] {
  return [...around(cell, cols, rows), cell].sort((a, b) => a - b)
}

// Клетки без мин по правилу карты (игрок его знает): первая раскопка и причалы (Р-23 п. 2) — каждая с восемью
// соседями. first null — до первой раскопки, только причалы
export function safeZone(board: Pick<Board, 'cols' | 'rows' | 'piers'>, first: number | null): number[] {
  const { cols, rows, piers } = board
  const zone = new Set<number>(first === null ? [] : firstZone(first, cols, rows))
  for (const p of piers) for (const c of firstZone(p, cols, rows)) zone.add(c)
  return [...zone].sort((a, b) => a - b)
}

// Знание по раскопкам партии:
// - клада нет ближе показанного «до клада» (числа — по ненайденным кладам);
// - клад точно там, где из клеток на показанном расстоянии осталась одна возможная;
// - мины точно нет: в зоне первой раскопки и у причалов (safeZone), где клад точно, среди соседей золотой клетки (у мины золота не
//   бывает); у «мин рядом: K» (и у сундука: без числа — K = 0) — если K мин среди соседей уже известны
//   (подорваны или выведены), остальные соседи чисты; если неизвестных соседей ровно K минус известные — все
//   они мины. Правила — до неподвижной точки. Пустая клетка о минах не говорит ничего (может быть немой у мины).
// Бонусы (Р-23 п. 3): обезвреженная «Лопатой» мина — известная мина, как подорванная; «Миноискатель» — мины в
// выбранной клетке и восьми соседних известны, остальные эти клетки чисты. Клетка бонуса — обычная суша
export function knowledge(round: Round): Knowledge {
  const { board, digs } = round
  const { cols, rows, land } = board
  const exploded = new Set([...blasts(round), ...defused(round)])
  const dug = new Set(digs)
  const open = (c: number) => land[c] && !dug.has(c)
  const shown = hintsOf(round).filter((p) => p.hint.kind !== 'mine' && p.hint.kind !== 'defused')
  const golds = shown.flatMap((p) => (p.hint.kind === 'gold' ? [{ cell: p.cell, n: p.hint.n }] : []))

  // Все клады найдены — искать нечего (числа тогда не пересчитываются и о кладах не говорят)
  const done = found(round).length === board.treasures.length
  const treasure = land.map((_, c) => !done && open(c) && golds.every((p) => distance(p.cell, c, cols) >= p.n))
  const sure = new Set<number>()
  for (const p of golds) {
    if (!p.n) continue
    const at = treasure.flatMap((ok, c) => (ok && distance(p.cell, c, cols) === p.n ? [c] : []))
    if (at.length === 1) sure.add(at[0])
  }

  // Чистые (мины нет) и известные мины; раскопанные клетки — не мины, кроме подорванных
  const clean = new Set<number>(safeZone(board, digs.length ? digs[0] : null))
  for (const c of sure) clean.add(c)
  for (const c of dug) if (!exploded.has(c)) clean.add(c)
  for (const p of golds) for (const c of around(p.cell, cols, rows)) clean.add(c)
  const mines = new Set(exploded)
  const detected = new Set(detectedMines(round))
  for (const c of scanned(round)) {
    if (detected.has(c)) mines.add(c)
    else clean.add(c)
  }
  const counts = shown.flatMap((p) =>
    p.hint.kind === 'near' || p.hint.kind === 'chest' ? [{ near: p.hint.near, cells: around(p.cell, cols, rows).filter((c) => land[c]) }] : [],
  )
  for (let moved = true; moved; ) {
    moved = false
    for (const { near, cells } of counts) {
      const known = cells.filter((c) => mines.has(c)).length
      const unknown = cells.filter((c) => !mines.has(c) && !clean.has(c))
      if (!unknown.length) continue
      if (known === near) for (const c of unknown) clean.add(c)
      else if (unknown.length === near - known) for (const c of unknown) mines.add(c)
      else continue
      moved = true
    }
  }
  const mine = land.map((_, c) => open(c) && !clean.has(c))
  return { treasure, sure: [...sure].sort((a, b) => a - b), mine }
}

// Ход решателя — только в клетку, где мины точно нет:
// 1) клад точно известен — туда (первый по порядку клеток);
// 2) иначе — клетка, которая лучше всего делит возможные клады: возможные клады разбиваются по расстоянию
//    от неё, счёт — сколько их не попало в самую большую группу (чем больше, тем больше отсечёт любое число);
//    при равенстве — клетка, где клад сам возможен, потом — ближе к возможному кладу, потом — первая по порядку.
// Безопасных клеток нет — null
export function pickMove(round: Round, known: Knowledge = knowledge(round)): number | null {
  if (known.sure.length) return known.sure[0]
  const { cols, land } = round.board
  const dug = new Set(round.digs)
  const candidates = known.treasure.flatMap((ok, c) => (ok ? [c] : []))
  let best: number | null = null
  let bestKey: number[] = []
  for (let c = 0; c < land.length; c++) {
    if (!land[c] || dug.has(c) || known.mine[c]) continue
    const groups = new Map<number, number>()
    let biggest = 0
    let near = Infinity
    for (const t of candidates) {
      const d = distance(c, t, cols)
      const size = (groups.get(d) ?? 0) + 1
      groups.set(d, size)
      if (size > biggest) biggest = size
      if (d < near) near = d
    }
    // Сравнение по порядку: больше отсечёт; клад тут возможен; ближе к возможному кладу (раскопка рядом
    // скорее снимет и подозрение на мину с него)
    const key = [candidates.length - biggest, known.treasure[c] ? 1 : 0, -near]
    if (best === null || before(key, bestKey)) {
      best = c
      bestKey = key
    }
  }
  return best
}

// Ключ a лучше b: первое несовпадение больше
function before(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

// «Помощник» (Р-22, Р-23) — то же знание, что у решателя, на карте игрока:
// - dark: нераскопанная суша, где клада быть не может по всем раскопкам;
// - frame: клетки, где мина возможна по знанию и которые соседствуют с «мин рядом: K ≥ 1» (и сундуком с K);
//   соседи пустой клетки чистыми не считаются
export type HelperView = { dark: boolean[]; frame: boolean[] }

export function helperView(round: Round, known: Knowledge = knowledge(round)): HelperView {
  const { board, digs } = round
  const { cols, rows, land } = board
  const dug = new Set(digs)
  const nearRed = new Set<number>()
  for (const { cell, hint } of hintsOf(round)) {
    if ((hint.kind === 'near' || hint.kind === 'chest') && hint.near > 0) for (const n of around(cell, cols, rows)) nearRed.add(n)
  }
  const open = (c: number) => land[c] && !dug.has(c)
  return {
    dark: land.map((_, c) => open(c) && !known.treasure[c]),
    frame: land.map((_, c) => open(c) && known.mine[c] && nearRed.has(c)),
  }
}

// «Подсказка» (Р-22): клетка, которую выбрал бы решатель из текущего положения, и подсказок с ценой.
// Безопасной клетки нет — cell null, подсказка без цены; партия окончена — тоже null без цены
export function takeHint(round: Round, hints: number): { cell: number | null; hints: number } {
  const cell = status(round) === 'play' ? pickMove(round) : null
  return { cell, hints: cell === null ? hints : hints + 1 }
}

export type Solution = {
  ok: boolean // нашёл все клады, ни разу не копнув клетку с возможной миной
  digs: number[] // раскопки решателя по порядку, первая — данная
}

// Решатель от первой раскопки до последнего клада или до тупика (безопасных клеток не осталось)
export function solve(board: Round['board'], first: number): Solution {
  let round: Round | null = dig({ board, digs: [] }, first)
  if (!round || board.mines.includes(first)) return { ok: false, digs: [] }
  while (status(round) === 'play') {
    const cell = pickMove(round)
    const next: Round | null = cell === null || board.mines.includes(cell) ? null : dig(round, cell)
    if (!next) return { ok: false, digs: round.digs }
    round = next
  }
  return { ok: status(round) === 'won', digs: round.digs }
}
