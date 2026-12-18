// «Настройки»: общее для всего приложения — «Оформление» (гамма, Р-13) и галочка «Анимации» (Р-17).
// Настройки отдельной игры — на её экране. Внизу — «Сообщить об ошибке или идее» (Р-23)
import { useState } from 'react'
import { motionEnabled, saveMotion } from '../anim/motion'
import { FeedbackCard } from './FeedbackCard'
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
      <MotionCard />
      <p className="muted">Настройки игр — внутри каждой игры.</p>
      <FeedbackCard />
    </main>
  )
}

// «Анимации»: полёт карт и фишек, переворот, вспышка. Действует сразу и переживает перезапуск; не выбирали —
// как в телефоне («Уменьшить движение» — выключены)
function MotionCard() {
  const [on, setOn] = useState(motionEnabled)
  return (
    <section className="card">
      <label className="check-line">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked)
            saveMotion(e.target.checked ? 'on' : 'off')
          }}
        />
        Анимации
      </label>
      <p className="muted">Карты и фишки летят, выигрыш вспыхивает. Без них — всё сразу на местах.</p>
    </section>
  )
}
