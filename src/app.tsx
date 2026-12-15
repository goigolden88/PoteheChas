import { useState } from 'react'
import { CardRow } from './cards/PlayingCard'
import { buildDeck } from './cards/cards'
import { shuffle } from './random'
import { loadThemeChoice, saveTheme } from './screens/theme'
import { THEME_ACCENT, THEME_COLOR, THEME_LABELS, themeOf } from './theme'

// Каркас (этап 0): главная с названием, будущими играми, колодой и выбором гаммы.
// Плитки игр, кошелёк и «Пополнить» — этап 1 (docs/03-План.md); тогда этот экран переедет в src/screens/
const GAMES: { icon: string; title: string; stage: string }[] = [
  { icon: '♠', title: 'Блэкджек', stage: 'этап 2' },
  { icon: '◎', title: 'Рулетка', stage: 'этап 2' },
  { icon: '⛏', title: 'Кладоискатель', stage: 'этап 3' },
  { icon: '●', title: 'Катись, фишка', stage: 'этап 4' },
]

const HAND = 5

export function App() {
  return (
    <main className="screen">
      <h1>Потехе час</h1>
      <p className="muted">Короткие игры на условные фишки — без сети и без денег.</p>

      <section className="tiles" aria-label="Игры">
        {GAMES.map((g) => (
          <div key={g.title} className="tile">
            <span className="tile-icon" aria-hidden="true">
              {g.icon}
            </span>
            <span className="tile-title">{g.title}</span>
            <span className="tile-note">скоро · {g.stage}</span>
          </div>
        ))}
      </section>

      <DeckCard />
      <ThemeCard />

      <p className="version-line muted">
        Версия {__APP_VERSION__} · сборка {__BUILD_DATE__} · {__BUILD_COMMIT__}
      </p>
    </main>
  )
}

// Проба колоды: пять карт из перетасованной колоды
function DeckCard() {
  const [hand, setHand] = useState(() => shuffle(buildDeck()).slice(0, HAND))
  return (
    <section className="card">
      <h2>Колода</h2>
      <CardRow cards={hand} size="mid" />
      <div className="choices">
        <button type="button" className="big" onClick={() => setHand(shuffle(buildDeck()).slice(0, HAND))}>
          Перетасовать
        </button>
      </div>
    </section>
  )
}

function ThemeCard() {
  const [theme, setTheme] = useState(() => themeOf(loadThemeChoice()))
  return (
    <section className="card">
      <h2>Оформление</h2>
      <div className="choices">
        {THEME_LABELS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={theme === id ? 'big primary' : 'big'}
            aria-pressed={theme === id}
            onClick={() => {
              setTheme(id)
              saveTheme(id)
            }}
          >
            <span
              className="theme-swatch"
              aria-hidden="true"
              style={{ background: `linear-gradient(90deg, ${THEME_COLOR[id]} 50%, ${THEME_ACCENT[id]} 50%)` }}
            />
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}
