import { useState } from 'react'
import { THEME_ACCENT, THEME_COLOR, THEME_LABELS, themeOf } from '../theme'
import { loadThemeChoice, saveTheme } from './theme'

// «Оформление»: выбор гаммы на экране «Настройки»; действует сразу и сохраняется
export function ThemeCard() {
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
