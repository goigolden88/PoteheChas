import { GAMES, SOON } from '../games'
import { canRefill, formatChips, type Wallet } from '../wallet'

type Props = {
  wallet: Wallet
  unfinished: (id: string) => boolean // есть 'game:<id>' — партия не закончена
  failed: boolean // последняя запись не прошла
  noStore: boolean // хранилище не открылось
  onRefill: () => void
  onOpen: (route: string) => void // id игры, STATS или SETTINGS
}

export const SAVE_FAILED = 'Не сохранилось — попробуйте ещё раз'

// Экраны с главной — в адресе после #; с id игр не совпадают
export const STATS = 'stats'
export const SETTINGS = 'settings'

// Главная: кошелёк и «Пополнить», плитки игр, «Статистика» и «Настройки», версия
export function Home({ wallet, unfinished, failed, noStore, onRefill, onOpen }: Props) {
  return (
    <main className="screen">
      <h1>Потехе час</h1>
      <p className="muted">Короткие игры на условные фишки — без сети и без денег.</p>

      <section className="card wallet">
        <p className="wallet-line">
          Фишки: <b>{formatChips(wallet.balance)}</b>
        </p>
        {canRefill(wallet) && (
          <button type="button" className="big primary" onClick={onRefill}>
            Пополнить
          </button>
        )}
        {failed && (
          <p className="error" role="alert">
            {SAVE_FAILED}
          </p>
        )}
        {noStore && <p className="muted">Хранилище недоступно — фишки не сохранятся.</p>}
      </section>

      {/* Пока не все игры сделаны, «скоро» — первыми, проба «Монетка» — последней */}
      <section className="tiles" aria-label="Игры">
        {SOON.map((g) => (
          <div key={g.title} className="tile">
            <span className="tile-icon" aria-hidden="true">
              {g.icon}
            </span>
            <span className="tile-title">{g.title}</span>
            <span className="tile-note">скоро · {g.stage}</span>
          </div>
        ))}
        {GAMES.map((g) => (
          <button key={g.id} type="button" className="tile" onClick={() => onOpen(g.id)}>
            <span className="tile-icon" aria-hidden="true">
              {g.icon()}
            </span>
            <span className="tile-title">{g.title}</span>
            {g.note && <span className="tile-note">{g.note}</span>}
            {unfinished(g.id) && <span className="tile-mark">партия не закончена</span>}
          </button>
        ))}
      </section>

      <nav className="choices" aria-label="Разделы">
        <button type="button" className="big" onClick={() => onOpen(STATS)}>
          Статистика
        </button>
        <button type="button" className="big" onClick={() => onOpen(SETTINGS)}>
          Настройки
        </button>
      </nav>

      <p className="version-line muted">
        Версия {__APP_VERSION__} · сборка {__BUILD_DATE__} · {__BUILD_COMMIT__}
      </p>
    </main>
  )
}
