import { useEffect, useRef, useState } from 'react'
import { gameById, GAMES } from './games'
import { dailyKey, dailyRecord } from './games/daily'
import { localDay, parseStats, recordGame, statsKey } from './games/stats'
import { sessionKey } from './games/session'
import { journalKey, parseSaved, type GameModule, type GameResult, type SavedGame } from './games/types'
import { GameHost } from './screens/GameHost'
import { Home, SETTINGS, STATS } from './screens/Home'
import { Settings } from './screens/Settings'
import { Stats } from './screens/Stats'
import { store, type Batch } from './store/db'
import { canRefill, parseWallet, placeBet, refill, settle, startWallet, type Wallet } from './wallet'
import { DAYS_KEY, parseDays, withDay, type Days } from './days'

// Приложение: кошелёк и незаконченные партии в памяти, запись — в хранилище (Р-14).
// Экран — в адресе после #: '#coin' — игра, '#stats' — «Статистика», '#settings' — «Настройки», пусто — главная;
// «Назад» телефона и браузера с любого из них — на главную.

type Data = {
  wallet: Wallet
  days: Days // кошелёк по дням (Р-25): читается при старте, пишется вместе с 'wallet'
  games: Record<string, SavedGame> // незаконченные партии по id игры
}

const WALLET_KEY = 'wallet'
const gameKey = (id: string) => `game:${id}`

// Запись дня рядом с кошельком: net — к итогу дня, end — кошелёк после записи; день — местная дата сейчас
const dayAfter = (d: Data, net: number, wallet: Wallet): Days => withDay(d.days, localDay(new Date()), net, wallet.balance)

// Изменение: что записать одной транзакцией и что станет в памяти; null — отказ без записи
type Step = { batch: Batch; next: Data } | null

// Экран из адреса: id игры, STATS, SETTINGS; иное — главная
function routeOf(hash: string): string | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''))
  return id === STATS || id === SETTINGS || gameById(id) ? id : null
}

async function load(): Promise<Data> {
  const db = await store()
  const wallet = parseWallet(await db.get(WALLET_KEY))
  const days = parseDays(await db.get(DAYS_KEY))
  const games: Record<string, SavedGame> = {}
  for (const g of GAMES) {
    const saved = parseSaved(await db.get(gameKey(g.id)))
    if (saved) games[g.id] = saved
  }
  return { wallet, days, games }
}

export function App() {
  const [data, setData] = useState<Data | null>(null)
  const [noStore, setNoStore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [route, setRoute] = useState(() => routeOf(location.hash))
  const routeNow = useRef(route)
  routeNow.current = route
  const current = useRef<Data | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const show = (d: Data) => {
    current.current = d
    setData(d)
  }

  useEffect(() => {
    let alive = true
    load().then(
      (d) => alive && show(d),
      () => {
        if (!alive) return
        show({ wallet: startWallet(), days: {}, games: {} })
        setNoStore(true)
      },
    )
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    // Шаг внутри экрана (закрылось окно или меню) сообщение «Не сохранилось» не снимает
    const onPop = () => {
      const next = routeOf(location.hash)
      if (next !== routeNow.current) setFailed(false)
      setRoute(next)
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  // Записи — по очереди: следующая считается от итога предыдущей. Память меняется только после записи
  function commit(make: (d: Data) => Promise<Step> | Step): Promise<boolean> {
    const run = queue.current.then(async () => {
      const d = current.current
      if (!d) return false
      try {
        const step = await make(d)
        if (!step) return false
        await (await store()).batch(step.batch)
        show(step.next)
        setFailed(false)
        return true
      } catch {
        setFailed(true)
        return false
      }
    })
    queue.current = run
    return run
  }

  // «Пополнить» в итог дня не входит (Р-25): день пишется только кошельком после
  const onRefill = () =>
    void commit((d) => {
      if (!canRefill(d.wallet)) return null
      const wallet = refill(d.wallet)
      const days = dayAfter(d, 0, wallet)
      return { batch: { put: { [WALLET_KEY]: wallet, [DAYS_KEY]: days } }, next: { ...d, wallet, days } }
    })

  // Ставка и запись партии — одной транзакцией: закрытие между ними не теряет и не дарит ставку.
  // Итог дня ставка не меняет — он считается по окончённым партиям (finish); день — кошельком после
  const bet = (id: string) => (amount: number, state: unknown) =>
    commit((d) => {
      const wallet = placeBet(d.wallet, amount)
      if (!wallet) return null
      const saved: SavedGame = { stake: (d.games[id]?.stake ?? 0) + amount, state }
      const days = dayAfter(d, 0, wallet)
      return {
        batch: { put: { [WALLET_KEY]: wallet, [DAYS_KEY]: days, [gameKey(id)]: saved } },
        next: { wallet, days, games: { ...d.games, [id]: saved } },
      }
    })

  const save = (id: string) => (state: unknown) =>
    commit((d) => {
      const saved: SavedGame = { stake: d.games[id]?.stake ?? 0, state }
      return { batch: { put: { [gameKey(id)]: saved } }, next: { ...d, games: { ...d.games, [id]: saved } } }
    })

  // Итог: кошелёк, день (Р-25), статистика, записи игры (сессия, журнал — Р-24), зачёт уровня дня (Р-30) и удаление
  // партии — одной транзакцией. Итог дня — выплата минус ставки партии (у приносящей — принесённое), как итог в
  // статистике. Зачёт дня — только если записи этого дня ещё нет (две вкладки — первая остаётся)
  const finish = (game: GameModule) => (result: GameResult) =>
    commit(async (d) => {
      const wallet = settle(d.wallet, result.walletDelta)
      if (!wallet) return null
      const stake = d.games[game.id]?.stake ?? 0
      const db = await store()
      const prev = parseStats(await db.get(statsKey(game.id)))
      const stats = recordGame(prev, game, stake, result, localDay(new Date()))
      const days = dayAfter(d, result.walletDelta - stake, wallet)
      const games = { ...d.games }
      delete games[game.id]
      const put: Record<string, unknown> = { [WALLET_KEY]: wallet, [DAYS_KEY]: days, [statsKey(game.id)]: stats }
      if (result.records?.session !== undefined) put[sessionKey(game.id)] = result.records.session
      if (result.records?.journal !== undefined) put[journalKey(game.id)] = result.records.journal
      if (result.daily) {
        const key = dailyKey(game.id, result.daily.day)
        const daily = dailyRecord(await db.get(key), result.daily, Date.now())
        if (daily) put[key] = daily
      }
      return { batch: { put, delete: [gameKey(game.id)] }, next: { wallet, days, games } }
    })

  function open(id: string) {
    history.pushState({ screen: id }, '', '#' + id)
    setRoute(id)
    setFailed(false)
  }

  // Пришли с главной — шаг назад по истории (как «Назад» телефона); открыли по адресу — главная на месте экрана
  function leave() {
    if ((history.state as { screen?: string } | null)?.screen) {
      history.back()
      return
    }
    history.replaceState(null, '', location.pathname + location.search)
    setRoute(null)
    setFailed(false)
  }

  if (!data) return <main className="screen" />

  if (route === STATS) return <Stats wallet={data.wallet} days={data.days} onLeave={leave} />
  if (route === SETTINGS) return <Settings onLeave={leave} />

  const game = route ? gameById(route) : undefined
  if (game) {
    const saved = data.games[game.id]
    return (
      <GameHost
        key={game.id}
        game={game}
        wallet={data.wallet}
        stake={saved?.stake ?? 0}
        saved={saved?.state ?? null}
        failed={failed}
        onRefill={onRefill}
        onLeave={leave}
        bet={bet(game.id)}
        save={save(game.id)}
        finish={finish(game)}
      />
    )
  }

  return (
    <Home
      wallet={data.wallet}
      unfinished={(id) => id in data.games}
      failed={failed}
      noStore={noStore}
      onRefill={onRefill}
      onOpen={open}
    />
  )
}
