// «Настройки»: общее для всего приложения — «Оформление» (гамма, Р-13). Настройки отдельной игры — на её экране
import { ThemeCard } from './ThemeCard'

export function Settings({ onLeave }: { onLeave: () => void }) {
  return (
    <main className="screen">
      <header className="game-bar">
        <button type="button" onClick={onLeave}>
          ← Главная
        </button>
      </header>
      <h1>Настройки</h1>
      <ThemeCard />
      <p className="muted">Настройки игр — внутри каждой игры.</p>
    </main>
  )
}
