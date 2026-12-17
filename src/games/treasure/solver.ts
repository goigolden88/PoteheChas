// «Кладоискатель» (Р-21): решатель «по исключению» — видит только то, что видит игрок (суша, раскопки с числами
// и красными числами, первая раскопка), раскладок кладов не перебирает. Его счёт — «норма» карты; им же
// генератор проверяет карту (src/games/treasure/island.ts): пройти, ни разу не копнув клетку, где мина возможна.
import { TREASURE_MINE_NEAR } from './config'
import { blasts, dig, distance, found, numberAt, redAt, status, type Round } from './rules'

// Что известно по раскопкам: где клад ещё возможен, где точно, где мина возможна
export type Knowledge = {
  treasure: boolean[] // клад возможен
  sure: number[] // клад точно тут (по порядку клеток)
  mine: boolean[] // мина возможна
}

// Первая раскопка и восемь соседей — без мин (правило карты, игрок его знает)
export function firstZone(cell: number, cols: number, rows: number): number[] {
  const x = cell % cols
  const y = Math.floor(cell / cols)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx
      const ny = y + dy
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) out.push(ny * cols + nx)
    }
  }
  return out
}

// Знание по раскопкам партии:
// - клада нет ближе показанного числа (числа — по ненайденным кладам);
// - клад точно там, где из клеток на показанном расстоянии осталась одна возможная;
// - мины нет ближе красного числа, в пределах TREASURE_MINE_NEAR от «молчащей» раскопки, в зоне первой
//   раскопки и там, где клад точно (клад и мина в одной клетке не лежат)
export function knowledge(round: Round): Knowledge {
  const { board, digs } = round
  const { cols, rows, land } = board
  const exploded = blasts(round)
  const dug = new Set(digs)
  const open = (c: number) => land[c] && !dug.has(c)
  // Раскопки с числами (подорванная мина числа не показывает)
  const shown = digs.filter((c) => !exploded.includes(c)).map((c) => ({ cell: c, n: numberAt(round, c), red: redAt(board, c) }))

  // Все клады найдены — искать нечего (числа тогда не пересчитываются и о кладах не говорят)
  const done = found(round).length === board.treasures.length
  const treasure = land.map((_, c) => !done && open(c) && shown.every((p) => p.n === null || distance(p.cell, c, cols) >= p.n))
  const sure = new Set<number>()
  for (const p of shown) {
    if (!p.n) continue
    const at = treasure.flatMap((ok, c) => (ok && distance(p.cell, c, cols) === p.n ? [c] : []))
    if (at.length === 1) sure.add(at[0])
  }

  const safeZone = new Set(digs.length ? firstZone(digs[0], cols, rows) : [])
  const mine = land.map(
    (_, c) =>
      open(c) &&
      !safeZone.has(c) &&
      !sure.has(c) &&
      shown.every((p) => distance(p.cell, c, cols) >= (p.red ?? TREASURE_MINE_NEAR + 1)),
  )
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

// «Помощник» (Р-22) — то же знание, что у решателя, на карте игрока:
// - dark: нераскопанная суша, где клада быть не может по всем раскопкам;
// - frame: клетки, где мина возможна по красному числу — на расстоянии ровно красного числа от раскопки
//   и не исключённые другими раскопками
export type HelperView = { dark: boolean[]; frame: boolean[] }

export function helperView(round: Round, known: Knowledge = knowledge(round)): HelperView {
  const { board, digs } = round
  const { cols, land } = board
  const dug = new Set(digs)
  const exploded = blasts(round)
  const reds = digs.filter((c) => !exploded.includes(c)).flatMap((c) => {
    const red = redAt(board, c)
    return red === null ? [] : [{ cell: c, red }]
  })
  const open = (c: number) => land[c] && !dug.has(c)
  return {
    dark: land.map((_, c) => open(c) && !known.treasure[c]),
    frame: land.map((_, c) => open(c) && known.mine[c] && reds.some((p) => distance(p.cell, c, cols) === p.red)),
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
