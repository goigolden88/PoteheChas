// «Статистика»: кошелёк (фишки, пополнения — Р-05) и по каждой игре в порядке GAMES — партии, итог, рекорды.
// Только чтение: записи 'stats:<id>' — через хранилище, строки — gameStatsLines (statsLines.ts)
import { useEffect, useState } from 'react'
import { GAMES } from '../games'
import { statsKey } from '../games/stats'
import { store } from '../store/db'
import { formatChips, type Wallet } from '../wallet'
import { gameStatsLines, type Line } from './statsLines'

type Props = {
  wallet: Wallet
  onLeave: () => void
}

// Записи статистики по id игры как есть (проверяет gameStatsLines); хранилище не открылось — ошибка
async function loadRecords(): Promise<Record<string, unknown>> {
  const db = await store()
  const out: Record<string, unknown> = {}
  for (const g of GAMES) out[g.id] = await db.get(statsKey(g.id))
  return out
}

export function Stats({ wallet, onLeave }: Props) {
  const [records, setRecords] = useState<Record<string, unknown> | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadRecords().then(
      (r) => alive && setRecords(r),
      () => {
        if (!alive) return
        setRecords({})
        setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [])

  return (
    <main className="screen">
      <header className="game-bar">
        <button type="button" onClick={onLeave}>
          ← Главная
        </button>
      </header>
      <h1>Статистика</h1>

      <section className="card">
        <p className="stats-line">
          Фишки: <b>{formatChips(wallet.balance)}</b>
        </p>
        <p className="stats-line">
          Пополнений: <b>{formatChips(wallet.refills)}</b>
        </p>
      </section>

      {failed && <p className="muted">Хранилище недоступно — статистика игр не сохраняется.</p>}

      {records &&
        GAMES.map((g) => (
          <section key={g.id} className="card">
            <h2 className="stats-title">{g.title}</h2>
            {gameStatsLines(g, records[g.id]).map((line, i) => (
              <StatsLine key={i} line={line} />
            ))}
          </section>
        ))}
    </main>
  )
}

function StatsLine({ line }: { line: Line }) {
  return (
    <p className="stats-line">
      {line.map((part, i) =>
        part.tone ? (
          <b key={i} className={part.tone}>
            {part.text}
          </b>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  )
}
