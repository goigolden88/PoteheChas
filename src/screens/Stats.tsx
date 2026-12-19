// «Статистика»: кошелёк (фишки, «Сегодня», пополнения — Р-05, Р-25), график «Кошелёк по дням» и по каждой игре
// в порядке GAMES — партии, итог, рекорды и подробные строки (Р-25).
// Только чтение: кошелёк и дни — из памяти главной, записи 'stats:<id>' — через хранилище; строки — statsLines.ts
import { useEffect, useState } from 'react'
import type { Days } from '../days'
import { GAMES } from '../games'
import { localDay, statsKey } from '../games/stats'
import { store } from '../store/db'
import { formatChips, type Wallet } from '../wallet'
import { CHART_SOON, CHART_TITLE, gameStatsLines, walletChart, walletLines, type Chart, type Line } from './statsLines'

type Props = {
  wallet: Wallet
  days: Days
  onLeave: () => void
}

// Записи статистики по id игры как есть (проверяет gameStatsLines); хранилище не открылось — ошибка
async function loadRecords(): Promise<Record<string, unknown>> {
  const db = await store()
  const out: Record<string, unknown> = {}
  for (const g of GAMES) out[g.id] = await db.get(statsKey(g.id))
  return out
}

export function Stats({ wallet, days, onLeave }: Props) {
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
        {walletLines(wallet, days, localDay(new Date())).map((line, i) => (
          <StatsLine key={i} line={line} />
        ))}
        <WalletChart chart={walletChart(days)} />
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
        part.tone || part.bold ? (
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

// «Кошелёк по дням» (Р-25): линия по концу дня, заливка под ней — SVG во всю ширину карточки (растягивается,
// толщина линии от растяжения не меняется); подписи — первая и последняя дата, наибольшее и наименьшее.
// Дней меньше двух — строка вместо графика
function WalletChart({ chart }: { chart: Chart | null }) {
  if (!chart) {
    return (
      <figure className="stats-chart">
        <figcaption className="stats-chart-title">{CHART_TITLE}</figcaption>
        <p className="stats-line muted">{CHART_SOON}</p>
      </figure>
    )
  }
  const line = chart.points.map((p) => `${p.x},${p.y}`).join(' ')
  const label = `${CHART_TITLE}: с ${chart.from} по ${chart.to}, наибольшее ${formatChips(chart.max)}, наименьшее ${formatChips(chart.min)}`
  return (
    <figure className="stats-chart">
      <figcaption className="stats-chart-title">{CHART_TITLE}</figcaption>
      <svg className="stats-chart-plot" viewBox="-2 -4 104 108" preserveAspectRatio="none" role="img" aria-label={label}>
        <line className="stats-chart-grid" x1="0" y1="0" x2="100" y2="0" vectorEffect="non-scaling-stroke" />
        <line className="stats-chart-grid" x1="0" y1="100" x2="100" y2="100" vectorEffect="non-scaling-stroke" />
        <polygon className="stats-chart-fill" points={`0,100 ${line} 100,100`} />
        <polyline className="stats-chart-line" points={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="stats-chart-dates">
        <span>{chart.from}</span>
        <span>{chart.to}</span>
      </div>
      <p className="stats-line">
        Наибольшее: <b>{formatChips(chart.max)}</b> · наименьшее: <b>{formatChips(chart.min)}</b>
      </p>
    </figure>
  )
}
