// Снимки экранов для отчёта PR: npm run shots.
// Собирает сайт (vite build), поднимает vite preview (порт 4173) и ведёт Chrome без окна по сценариям ниже:
// у каждого размера своё хранилище (отдельный контекст браузера). Chrome — по DevTools-протоколу (обычный
// --screenshot не умеет нажимать кнопки), без сторонних библиотек.
// Размеры: 390 × 844 (телефон) и 1366 × 768 (ноутбук); на телефоне — ещё проверка ширины 320 px: страница
// не шире окна (иначе сбой). Гамма выбирается касанием в «Настройках», как у человека: «Ночь», «Клуб», «День».
// PNG — в shots/ (не в репо), имя — «ширина-гамма-номер-экран.png»; туда же — иконки приложения.
// Сбой — код выхода 1 и строка, какой экран.
// npm run shots — все сценарии; npm run shots -- <имя> … — только названные (список — SCENARIOS в конце файла).
// Новый экран — новый сценарий в SCENARIOS с проверкой текста на экране (waitText).
// Chrome — google-chrome, google-chrome-stable или chromium; свой путь — переменная CHROME.
//
// Источник: Magic_Fishki, main b54cce7 — scripts/shots.ts (Cdp, launchChrome, Device, main); сценарии — свои.
// Копия, Ш-219 Штаба.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, preview } from 'vite'
import { ANIM_COIN_TOSS, ANIM_ZERO_BURSTS, ANIM_ZERO_SPARKS, FEEDBACK_URL } from '../src/config.ts'
import { rateWords, ROLL_BANK_RATE, rollReward } from '../src/games/rewards.ts'
import { ROLL_BOT_CASH, ROLL_BOT_CASH_UP, ROLL_CANVAS_ASPECT, ROLL_CASH_RATE, ROLL_PRICE, ROLL_RULES, ROLL_SAFE_SECONDS, ROLL_SPEED_MAX, ROLL_STEPS_PER_SECOND } from '../src/games/roll/config.ts'
import { daySeed } from '../src/random.ts'
import { hourglassIcon } from './icons.ts'

const OUT = 'shots'
const PORT = 4173
const SITE = `http://localhost:${PORT}/PoteheChas/`
type Size = { name: string; width: number; height: number }
const SIZES: Size[] = [
  { name: '390', width: 390, height: 844 },
  { name: '1366', width: 1366, height: 768 },
]
const NARROW = 320 // самый узкий телефон: страница не шире окна
const CHIPS_1000 = '1 000' // число фишек на экране — с неразрывным пробелом тысяч (src/wallet.ts)
const TIMEOUT = 20_000
type Theme = 'night' | 'club' | 'day'
const THEMES: [Theme, string][] = [
  ['night', 'Ночь'],
  ['club', 'Клуб'],
  ['day', 'День'],
]

// ─── DevTools-протокол ───────────────────────────────────────────────────────

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

class Cdp {
  private next = 0
  private pending = new Map<number, Pending>()
  private ws: WebSocket

  private constructor(ws: WebSocket) {
    this.ws = ws
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } }
      if (message.id === undefined) return
      const p = this.pending.get(message.id)
      if (!p) return
      this.pending.delete(message.id)
      if (message.error) p.reject(new Error(message.error.message))
      else p.resolve(message.result)
    })
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      ws.addEventListener('open', () => resolve(new Cdp(ws)))
      ws.addEventListener('error', () => reject(new Error('Нет связи с Chrome: ' + url)))
    })
  }

  send<T = Record<string, unknown>>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    const id = ++this.next
    this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise<T>((resolve, reject) => this.pending.set(id, { resolve: (v) => resolve(v as T), reject }))
  }

  close(): void {
    this.ws.close()
  }
}

// Найти Chrome и поднять без окна; адрес DevTools — из его вывода
async function launchChrome(profile: string): Promise<{ process: ChildProcess; url: string }> {
  const candidates = process.env.CHROME ? [process.env.CHROME] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  for (const binary of candidates) {
    const chrome = spawn(
      binary,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        '--no-first-run',
        '--lang=ru-RU',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    const url = await new Promise<string | null>((resolve) => {
      let log = ''
      chrome.on('error', () => resolve(null))
      chrome.on('exit', () => resolve(null))
      chrome.stderr?.on('data', (chunk: Buffer) => {
        log += chunk.toString()
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(log)
        if (match) resolve(match[1])
      })
      setTimeout(() => resolve(null), 15_000)
    })
    if (url) return { process: chrome, url }
    chrome.kill('SIGKILL')
  }
  throw new Error(`нет Chrome: не запустился ни один из ${candidates.join(', ')} (свой путь — переменная CHROME)`)
}

// ─── Устройство: своё хранилище, своя страница ───────────────────────────────

class Device {
  private cdp: Cdp
  private session: string
  readonly size: Size

  private constructor(cdp: Cdp, session: string, size: Size) {
    this.cdp = cdp
    this.session = session
    this.size = size
  }

  static async open(cdp: Cdp, size: Size): Promise<Device> {
    const { browserContextId } = await cdp.send<{ browserContextId: string }>('Target.createBrowserContext')
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    await cdp.send('Page.enable', {}, sessionId)
    const device = new Device(cdp, sessionId, size)
    await device.metrics(size.height)
    return device
  }

  async goto(hash = ''): Promise<void> {
    await this.cdp.send('Page.navigate', { url: SITE + hash }, this.session)
  }

  // Скрипт до загрузки страницы — при каждом открытии и перезагрузке, раньше кода приложения
  // (подмена fetch к Воркеру отзывов: сеть снимкам не нужна)
  async beforeLoad(source: string): Promise<void> {
    await this.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source }, this.session)
  }

  async eval<T>(expression: string): Promise<T> {
    const r = await this.cdp.send<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string }; text: string } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      this.session,
    )
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }

  // Ждать, пока на экране появится текст
  async waitText(text: string, timeout = TIMEOUT): Promise<void> {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const found = await this.eval<boolean>(`!!document.body && document.body.innerText.includes(${JSON.stringify(text)})`).catch(() => false)
      if (found) return
      await sleep(200)
    }
    const screen = await this.eval<string>('document.body ? document.body.innerText : ""').catch(() => '')
    throw new Error(`не дождался «${text}». На экране:\n${screen.slice(0, 1500)}`)
  }

  // Ждать, пока на экране появится элемент selector
  async waitFor(selector: string, timeout = TIMEOUT): Promise<void> {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const found = await this.eval<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`).catch(() => false)
      if (found) return
      await sleep(200)
    }
    throw new Error(`не дождался ${selector} на экране`)
  }

  // Нажать видимую кнопку или ссылку по тексту: сначала точное совпадение, потом начало
  async click(text: string): Promise<void> {
    const done = await this.eval<boolean>(`(() => {
      const text = ${JSON.stringify(text)}
      const all = [...document.querySelectorAll('button, a, label')].filter((el) => el.offsetParent !== null && !el.disabled)
      const el = all.find((e) => e.innerText.trim() === text) || all.find((e) => e.innerText.trim().startsWith(text))
      if (!el) return false
      el.click()
      return true
    })()`)
    if (!done) throw new Error(`нет кнопки «${text}»`)
  }

  // Свайп вниз от середины видимого элемента selector на dy px — настоящими событиями мыши (на экране она — как палец)
  async swipeDown(selector: string, dy: number): Promise<void> {
    const [x, y] = await this.eval<[number, number]>(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      return [r.left + r.width / 2, r.top + r.height / 3]
    })()`)
    const send = (type: string, at: number, buttons: number) =>
      this.cdp.send('Input.dispatchMouseEvent', { type, x, y: at, button: 'left', buttons, clickCount: 1 }, this.session)
    await send('mousePressed', y, 1)
    await sleep(50)
    await send('mouseMoved', y + dy, 1)
    await sleep(50)
    await send('mouseReleased', y + dy, 0)
  }

  private width = 0 // ширина окна сейчас (0 — своя)

  private metrics(height: number, width = this.width || this.size.width): Promise<unknown> {
    return this.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }, this.session)
  }

  // Окно другой ширины — на время замера и снимка; без числа — снова своя
  async setWidth(width = this.size.width): Promise<void> {
    this.width = width
    await this.metrics(this.size.height, width)
    await sleep(300)
  }

  // Окно другого размера целиком — для замера «видно без прокрутки»; снова своё — setWidth()
  async setWindow(width: number, height: number): Promise<void> {
    this.width = width
    await this.metrics(height, width)
    await sleep(300)
  }

  // Системное «Уменьшить движение» телефона: включить или снова как обычно
  async reducedMotion(on: boolean): Promise<void> {
    const value = on ? 'reduce' : 'no-preference'
    await this.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] }, this.session)
  }

  // Перезагрузить страницу, как при новом открытии приложения
  async reload(): Promise<void> {
    await this.cdp.send('Page.reload', {}, this.session)
    await sleep(500)
  }

  // Страница не шире окна: на узком телефоне нет прокрутки вбок
  async fitsWidth(): Promise<void> {
    const [page, view] = await this.eval<[number, number]>('[document.documentElement.scrollWidth, innerWidth]')
    if (page > view) throw new Error(`страница шире окна: ${page} px при окне ${view} px`)
  }

  // Замер вёрстки (правила вёрстки Штаба, п. 11): видимые кнопки и плитки — надпись не вылезла, в окне,
  // кнопки не ниже 44 px. Сбой — текст элемента и ширина окна
  async layoutOk(): Promise<void> {
    await this.eval('document.fonts.ready')
    const problems = await this.eval<string[]>(`(() => {
      const out = []
      for (const el of document.querySelectorAll('button, .tile')) {
        // Клетки карты «Кладоискателя» — исключение из 44 px (ТЗ, Р-21): их меряет treasureMapOk
        if (el.offsetParent === null || el.classList.contains('tr-cell')) continue
        const r = el.getBoundingClientRect()
        const name = '«' + el.innerText.trim().replace(/\\s+/g, ' ') + '»'
        if (el.scrollWidth > el.clientWidth + 1) out.push(name + ': надпись шире блока (' + el.scrollWidth + ' > ' + el.clientWidth + ')')
        if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(name + ': за краем окна')
        if (el.tagName === 'BUTTON' && r.height < 44) out.push(name + ': высота ' + Math.round(r.height) + ' px')
      }
      // Кнопки одного ряда — одной высоты: ряд — кнопки .choices на одной высоте экрана
      for (const row of document.querySelectorAll('.choices')) {
        const byTop = new Map()
        for (const b of row.querySelectorAll(':scope > button')) {
          if (b.offsetParent === null) continue
          const r = b.getBoundingClientRect()
          const top = Math.round(r.top)
          if (!byTop.has(top)) byTop.set(top, [])
          byTop.get(top).push(b)
        }
        for (const line of byTop.values()) {
          const hs = line.map((b) => Math.round(b.getBoundingClientRect().height))
          if (Math.max(...hs) - Math.min(...hs) > 1) {
            out.push('ряд ' + line.map((b) => '«' + b.innerText.trim() + '»').join(', ') + ': разная высота ' + hs.join(' / ') + ' px')
          }
        }
      }
      return out
    })()`)
    if (problems.length) throw new Error(`вёрстка при окне ${await this.eval<number>('innerWidth')} px:\n  ${problems.join('\n  ')}`)
  }

  // Замер на всех ширинах телефона (320, 360, своя) или на своей — для широкого окна
  async measure(): Promise<void> {
    if (this.size.width < 600) {
      for (const width of [NARROW, 360]) {
        await this.setWidth(width)
        await this.fitsWidth()
        await this.layoutOk()
      }
      await this.setWidth()
    }
    await this.fitsWidth()
    await this.layoutOk()
  }

  // Снимок страницы целиком: длинная вытягивается на время снимка во всю высоту.
  // whole = false — только окно (крупный план поверх экрана, пока идёт анимация)
  async shot(file: string, whole = true): Promise<void> {
    await sleep(whole ? 400 : 100) // перерисовка
    const height = whole ? await this.eval<number>('Math.max(document.documentElement.scrollHeight, innerHeight)') : 0
    if (height > this.size.height) {
      await this.metrics(height)
      await sleep(300)
    }
    const { data } = await this.cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png' }, this.session)
    if (height > this.size.height) await this.metrics(this.size.height)
    const path = join(OUT, `${this.size.name}-${file}.png`)
    await writeFile(path, Buffer.from(data, 'base64'))
    console.log('  снимок', path)
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Шаг сценария: сбой — с названием экрана и размером
async function screen(name: string, size: Size, run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    throw new Error(`Экран «${name}», ${size.width} × ${size.height}: ${why}`)
  }
}

// ─── Сценарии ────────────────────────────────────────────────────────────────

// Гамма — с главной: «Настройки» → кнопка гаммы → «← Главная», как у человека
async function pickTheme(d: Device, id: Theme, label: string): Promise<void> {
  await d.click('Настройки')
  await d.waitText('Оформление')
  await d.click(label)
  await d.waitFor(`html[data-theme="${id}"]`)
  await d.click('← Главная')
  await d.waitText('Кладоискатель')
}

// Главная в каждой гамме; «Оформления» на ней нет — оно в «Настройках»
async function home(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Главная', size, async () => {
    await d.goto()
    await d.waitText('Потехе час')
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.waitText('Кладоискатель')
    await d.waitText('Статистика')
    await d.waitText('Настройки')
    if (await d.eval<boolean>(`[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пополнить')`)) {
      throw new Error('при 1 000 фишек видна «Пополнить»')
    }
    if (await d.eval<boolean>('document.body.innerText.includes("Оформление")')) throw new Error('«Оформление» осталось на главной')
    await d.measure()
    for (const [id, label] of THEMES) {
      if (id !== 'night') await pickTheme(d, id, label)
      await d.shot(`${id}-01-glavnaya`)
    }
  })
}

// «Статистика»: пустая → «Назад» телефона → партии «Монетки» до угаданного и «Забрать» → карточка «Монетки»
// (партии, итог цветом, «лучшая серия: 1») в трёх гаммах
async function stats(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Статистика — пустая', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Статистика')
    await d.waitText('Пополнений: 0 · пополнено фишек: 0')
    await d.waitText('ещё не играли')
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    // Р-25: партий сегодня не было — «Сегодня: 0»; дней записи нет — вместо графика строка
    await d.waitText('Сегодня: 0')
    await d.waitText('График появится через пару дней игры')
    if (await d.eval<boolean>('document.body.innerText.includes("Подробно")')) throw new Error('на пустой «Статистике» — «Подробно»')
    await d.measure()
    await d.shot('night-06-statistika-pustaya')
  })
  await screen('Статистика — «Назад» телефона', size, async () => {
    await d.eval('history.back()')
    await d.waitText('Кладоискатель')
  })
  // Партии «Монетки» новым путём (Р-18): ставка 50, «Орёл» одним касанием; промах — партия окончена, бросаем
  // снова; угадал — «Забрать 100». Итог: партий — промахов + 1, итог — 50 − 50 × промахов, лучшая серия — 1
  let losses = 0
  await screen('Статистика — партии «Монетки»', size, async () => {
    await d.click('Монетка')
    await d.waitText('Серия: 0')
    await d.click('50')
    while (!(await coinToss(d, 'Орёл'))) {
      losses++
      if (losses > 30) throw new Error('30 промахов подряд у «Монетки»')
    }
    await d.click('Забрать 100')
    await d.waitText('Забрали 100')
    await d.waitText('рекорд: 1')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  const played = losses + 1
  const net = 50 - 50 * losses
  for (const [id, label] of THEMES) {
    await screen(`Статистика — после партий, гамма ${label}`, size, async () => {
      if (id !== 'night') await pickTheme(d, id, label)
      await d.click('Статистика')
      await d.waitText(`Партий: ${played}`)
      // Карточка «Монетки» (блэкджек в этом сценарии не играли — у него «ещё не играли» на месте)
      const coinCard = await d.eval<string>(
        `([...document.querySelectorAll('section.card')].find((s) => s.querySelector('h2')?.innerText.trim() === 'Монетка') || {}).innerText || ''`,
      )
      if (!coinCard.includes(`Партий: ${played}`) || !coinCard.includes('лучшая серия: 1')) throw new Error(`после партий у «Монетки»: ${coinCard}`)
      // Итог: плюс — зелёным, минус — красным, ноль — без цвета (в карточке «Монетки»: у кошелька свой «Сегодня»)
      const total = await d.eval<string>(`(() => {
        const card = [...document.querySelectorAll('section.card')].find((s) => s.querySelector('h2')?.innerText.trim() === 'Монетка')
        const el = card && card.querySelector('.gain, .loss')
        return el ? el.className + ' ' + el.innerText : 'undefined undefined'
      })()`)
      const want = net > 0 ? `gain +${chips(net)}` : net < 0 ? `loss −${chips(-net)}` : 'undefined undefined'
      if (total !== want) throw new Error(`итог «Монетки» ${total}, а должно ${want}`)
      // «Сегодня» (Р-25) — итог партий этого дня, тот же, что у «Монетки»
      await d.waitText(`Сегодня: ${net > 0 ? '+' + chips(net) : net < 0 ? '−' + chips(-net) : '0'}`)
      if (id === 'night') await d.measure()
      await d.shot(`${id}-07-statistika`)
      await d.click('← Главная')
      await d.waitText('Кладоискатель')
    })
  }
  await statsDetailed(d, size)
}

// Дата «ГГГГММДД» по местным часам — как localDay приложения (src/games/stats.ts); back — дней назад
function dayKey(back: number): string {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`
}

const dayShown = (day: string) => `${day.slice(6, 8)}.${day.slice(4, 6)}`
const PCT = ' %' // доля на экране: «48 %» с неразрывным пробелом (statsLines.ts, percent)

// Записи для «Статистики» подробно (Р-25): кошелёк с refilled, дни за 10 дней, stats:<id> с counts четырёх игр;
// «Катись, фишка» — рекорды прежних правил и нынешних рядом (Р-31)
function detailedRecords(): Record<string, unknown> {
  const first = dayKey(9)
  const days: Record<string, { net: number; end: number }> = {}
  const ends = [1000, 820, 1240, 960, 400, 1000, 1310, 1180, 1330, 1450]
  ends.forEach((end, i) => (days[dayKey(9 - i)] = { net: i === 9 ? 120 : end - 1000, end }))
  const hits: Record<string, number> = {}
  for (let n = 0; n <= 36; n++) hits[`n${n}`] = 1
  Object.assign(hits, { n17: 5, n32: 5, n5: 4, n7: 4 })
  const vMoves = 'на ходы · 9×9 · 3 клада · мины мало #2'
  const vTime = 'на время · 9×9 · 3 клада · мины мало #2'
  return {
    wallet: { balance: 1450, refills: 3, refilled: 2200 },
    days,
    'stats:roulette': {
      played: 51,
      total: 330,
      bestWin: 900,
      counts: { ...hits, small: 30, smallNet: -120, medium: 21, mediumNet: 450 },
      counted: 51,
      since: first,
    },
    'stats:blackjack': {
      played: 100,
      total: -250,
      bestWin: 750,
      counts: { win: 43, loss: 47, push: 10, hands: 110, bust: 20, bjPlayer: 5, bjDealer: 4, bjBoth: 0, doubles: 6, doublesNet: 200, splits: 2, splitsNet: -100 },
      counted: 100,
      since: dayKey(5),
    },
    'stats:treasure': {
      played: 10,
      best: { [vMoves]: 11, [vTime]: 120 },
      counts: {
        won: 7,
        wonMoves: 5,
        atPar: 2,
        blasts: 8,
        hints: 12,
        bonuses: 5,
        'bonus:shovel': 2,
        'bonus:detector': 1,
        'bonus:compass': 1,
        'bonus:heart': 1,
        [`wins:${vMoves}`]: 3,
        [`score:${vMoves}`]: 42,
        [`wins:${vTime}`]: 2,
        [`score:${vTime}`]: 271,
      },
      counted: 10,
      since: dayKey(3),
    },
    'stats:roll': { played: 12, best: { 'с бонусами': 340, 'без бонусов': 229, 'с бонусами #2': 640 } },
    'stats:coin': {
      played: 30,
      total: -50,
      bestWin: 400,
      bestStreak: 7,
      counts: { heads: 120, tails: 118, edges: 0, throws: 238 },
      counted: 30,
      since: dayKey(1),
    },
  }
}

// Строки «Статистики» подробно — по карточкам (заголовок карточки, текст строки); функцией — chips ниже по файлу
const detailedLines = (): [string, string][] => [
  ['', 'Сегодня: +120'],
  ['', `Пополнений: 3 · пополнено фишек: ${chips(2200)} (с ${dayShown(dayKey(9))})`],
  ['', 'Кошелёк по дням'],
  ['', `Наибольшее: ${chips(1450)} · наименьшее: 400`],
  ['Рулетка', 'Горячие: 17, 32, 5 · холодные: 0, 1, 2'],
  ['Рулетка', `Красное 55${PCT} · чёрное 43${PCT} · зеро 2${PCT}`],
  ['Рулетка', 'Малые ставки (до 50): 30 · итог −120'],
  ['Рулетка', 'Средние (51–250): 21 · итог +450'],
  ['Рулетка', 'Крупные (от 251): 0'],
  ['Рулетка', `Подробно — с ${dayShown(dayKey(9))}`],
  ['Блэкджек', `Победы 43${PCT} · переборы 18${PCT} рук`],
  ['Блэкджек', `Блэкджек сразу: у вас 5 (5${PCT}) · у дилера 4 (4${PCT}) · у обоих 0`],
  ['Блэкджек', 'Удвоений: 6 · итог +200 · разделений: 2 · итог −100'],
  ['Блэкджек', `Подробно — с ${dayShown(dayKey(5))}`],
  ['Кладоискатель', `Победы 70${PCT} · не хуже нормы 40${PCT}`],
  ['Кладоискатель', 'На партию: подрывов 0,8 · подсказок 1,2'],
  ['Кладоискатель', 'Бонусов найдено: 5'],
  ['Кладоискатель', 'на время · 9×9 · 3 клада · мины мало — рекорд 2:00 · в среднем 2:16'],
  ['Кладоискатель', 'на ходы · 9×9 · 3 клада · мины мало — рекорд 11 · в среднем 14'],
  ['Кладоискатель', `Подробно — с ${dayShown(dayKey(3))}`],
  ['Катись, фишка', 'без бонусов (прежние правила) — 229'],
  ['Катись, фишка', 'с бонусами (прежние правила) — 340'],
  ['Катись, фишка', 'с бонусами — 640'],
  ['Монетка', 'Орлов: 120 · решек: 118 · рёбер: 0'],
  ['Монетка', 'Рекорд лесенки: 7'],
  ['Монетка', `Подробно — с ${dayShown(dayKey(1))}`],
]

// Все строки на месте, каждая — в своей карточке; график нарисован (10 точек, первая и последняя дата)
async function detailedShown(d: Device): Promise<void> {
  const missing = await d.eval<string[]>(`(() => {
    const want = ${JSON.stringify(detailedLines())}
    const cards = [...document.querySelectorAll('section.card')]
    const lines = (title) => {
      const card = cards.find((s) => (s.querySelector('h2')?.innerText.trim() ?? '') === title)
      return card ? [...card.querySelectorAll('.stats-line, figcaption')].map((p) => p.innerText.trim()) : []
    }
    return want.filter(([title, text]) => !lines(title).includes(text)).map(([title, text]) => (title || 'кошелёк') + ': ' + text)
  })()`)
  if (missing.length) {
    const screen = await d.eval<string>('document.body.innerText')
    throw new Error(`нет строк:\n  ${missing.join('\n  ')}\nНа экране:\n${screen.slice(0, 2500)}`)
  }
  const chart = await d.eval<{ points: number; dates: string } | null>(`(() => {
    const line = document.querySelector('.stats-chart-line')
    const dates = document.querySelector('.stats-chart-dates')
    return line && dates ? { points: line.getAttribute('points').trim().split(/\\s+/).length, dates: dates.innerText.replace(/\\s+/g, ' ').trim() } : null
  })()`)
  const dates = `${dayShown(dayKey(9))} ${dayShown(dayKey(0))}`
  if (chart?.points !== 10 || chart.dates !== dates) throw new Error(`график: ${JSON.stringify(chart)}, а должно 10 точек и «${dates}»`)
}

// Замер «Статистики» (правила вёрстки, п. 11): строки и график внутри своей карточки, надписи не вылезают,
// график — во всю ширину карточки (без полей карточки)
async function statsFits(d: Device): Promise<void> {
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    for (const card of document.querySelectorAll('section.card')) {
      const c = card.getBoundingClientRect()
      for (const el of card.querySelectorAll('.stats-line, .stats-chart-plot, .stats-chart-dates span, figcaption')) {
        if (el.offsetParent === null && el.tagName !== 'svg') continue
        const r = el.getBoundingClientRect()
        const name = '«' + (el.textContent || el.getAttribute('class')).trim().slice(0, 60) + '»'
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push(name + ': вышло из карточки')
        if (el.scrollWidth > el.clientWidth + 1) out.push(name + ': надпись шире блока')
      }
    }
    const plot = document.querySelector('.stats-chart-plot')
    if (plot) {
      const p = plot.getBoundingClientRect()
      const box = plot.closest('section.card')
      const inner = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) - parseFloat(getComputedStyle(box).paddingRight)
      if (Math.abs(p.width - inner) > 1) out.push('график ' + Math.round(p.width) + ' px, а карточка внутри ' + Math.round(inner) + ' px')
    }
    return out
  })()`)
  if (problems.length) throw new Error(`«Статистика» при окне ${await d.eval<number>('innerWidth')} px:\n  ${problems.join('\n  ')}`)
}

// «Статистика» подробно (Р-25): записи в хранилище → строки всех четырёх игр, «Сегодня», «пополнено», график;
// замер на 320, 360 и своей ширине; снимки в трёх гаммах
async function statsDetailed(d: Device, size: Size): Promise<void> {
  await screen('Статистика — подробно', size, async () => {
    for (const [key, value] of Object.entries(detailedRecords())) await putRecord(d, key, value)
    await d.reload()
    await d.waitText('Кладоискатель')
  })
  for (const [id, label] of THEMES) {
    await screen(`Статистика — подробно, гамма ${label}`, size, async () => {
      // «Ночь» — без атрибута на <html> (src/screens/theme.ts), остальные — через pickTheme
      if (id !== 'night') await pickTheme(d, id, label)
      else {
        await d.click('Настройки')
        await d.waitText('Оформление')
        await d.click(label)
        await d.waitFor('html:not([data-theme])')
        await d.click('← Главная')
        await d.waitText('Кладоискатель')
      }
      await d.click('Статистика')
      await d.waitText('Подробно — с')
      await d.waitText(`Фишки: ${chips(1450)}`)
      await detailedShown(d)
      if (id === 'night') {
        if (size.width < 600) {
          for (const width of [NARROW, 360]) {
            await d.setWidth(width)
            await statsFits(d)
          }
          await d.setWidth()
        }
        await statsFits(d)
        await d.measure()
      }
      await d.shot(`${id}-08-statistika-podrobno`)
      await d.click('← Главная')
      await d.waitText('Кладоискатель')
    })
  }
}

// Галочка «Анимации» в «Настройках» стоит
const MOTION_BOX = `[...document.querySelectorAll('label')].find((l) => l.innerText.trim() === 'Анимации').querySelector('input').checked`

// «Настройки»: гамма действует сразу, остаётся после перезапуска; галочка «Анимации» снимается и остаётся
// снятой после перезапуска; «Назад» телефона — на главную
async function settings(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Настройки', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Настройки')
    await d.waitText('Оформление')
    await d.waitText('Настройки игр — внутри каждой игры')
    // «Анимации»: не выбирали — по системе (у Chrome без окна движение не уменьшено) — включены; касание снимает
    await d.waitText('Анимации')
    if (!(await d.eval<boolean>(MOTION_BOX))) throw new Error('галочка «Анимации» снята до касания')
    await d.click('Анимации')
    await waitTrue(d, `!${MOTION_BOX}`, 'галочка «Анимации» снята')
    await d.measure()
    for (const [id, label] of THEMES) {
      // «Ночь» — гамма без отметки на странице (src/screens/theme.ts): уже стоит, касаться нечего
      if (id !== 'night') {
        await d.click(label)
        await d.waitFor(`html[data-theme="${id}"]`)
      }
      await d.shot(`${id}-08-nastroyki`)
    }
  })
  await screen('Настройки — после перезапуска', size, async () => {
    await d.reload()
    await d.waitText('Оформление')
    await d.waitFor('html[data-theme="day"]')
    await d.waitFor('button[aria-pressed="true"]')
    const pressed = await d.eval<string>(`document.querySelector('button[aria-pressed="true"]').innerText.trim()`)
    if (pressed !== 'День') throw new Error(`после перезапуска выбрана «${pressed}», а не «День»`)
    await d.waitText('Анимации')
    if (await d.eval<boolean>(MOTION_BOX)) throw new Error('после перезапуска галочка «Анимации» снова стоит')
  })
  await screen('Настройки — «Назад» телефона', size, async () => {
    await d.eval('history.back()')
    await d.waitText('Кладоискатель')
    await d.waitText(`Фишки: ${CHIPS_1000}`)
  })
}

// Подмена fetch к Воркеру отзывов до загрузки страницы: отвечает кодом из window.__feedback.status (через 0,4 с,
// как сеть), считает вызовы и хранит последнее тело. Прочие запросы — как обычно
const FEEDBACK_MOCK = `(() => {
  const url = ${JSON.stringify(FEEDBACK_URL)}
  const real = window.fetch.bind(window)
  window.__feedback = { status: 201, calls: 0, body: null }
  window.fetch = (input, init) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (target !== url) return real(input, init)
    const f = window.__feedback
    f.calls++
    f.body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    const status = f.status
    const body = status === 201 ? { ok: true } : { error: 'Отзывы пока не настроены' }
    const headers = { 'Content-Type': 'application/json' }
    return new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(body), { status, headers })), 400))
  }
})()`

const FB_TEXT = 'Рулетка на старом телефоне крутится рывками'
const FB_TEXT_VALUE = `document.querySelector('.feedback textarea').value`
const FB_NAME_VALUE = `document.querySelector('.feedback input.field').value`
const FB_DETAILS_OPEN = `document.querySelector('.feedback details').open`
const FB_CALLS = 'window.__feedback.calls'
const FB_SEND_DISABLED = `[...document.querySelectorAll('.feedback button')].find((b) => b.innerText.trim() === 'Отправить').disabled`

// Набрать текст в поле, как с клавиатуры: React слушает событие input
async function typeInto(d: Device, selector: string, text: string): Promise<void> {
  const ok = await d.eval<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return false
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(text)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error(`нет поля ${selector}`)
}

// Форма отзыва вписана: поля, «Что приложится» и его строки — внутри карточки; поля и строка «Что приложится» —
// не ниже 44 px; на 320, 360 и своей ширине телефона
async function feedbackFits(d: Device): Promise<void> {
  for (const width of fieldWidths(d)) {
    await d.setWidth(width)
    const problems = await d.eval<string[]>(`(() => {
      const out = []
      const card = document.querySelector('.feedback').getBoundingClientRect()
      for (const el of document.querySelectorAll('.feedback .field, .feedback summary, .feedback dd, .feedback p, .feedback label')) {
        if (el.offsetParent === null) continue
        const r = el.getBoundingClientRect()
        const name = el.tagName.toLowerCase() + ' «' + (el.value ?? el.innerText).trim().slice(0, 40) + '»'
        if (r.left < card.left - 0.5 || r.right > card.right + 0.5) out.push(name + ': вне карточки')
        if (el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'TEXTAREA') out.push(name + ': надпись шире блока')
        if ((el.matches('.field') || el.tagName === 'SUMMARY') && r.height < 44) out.push(name + ': высота ' + Math.round(r.height) + ' px')
      }
      return out
    })()`)
    if (problems.length) throw new Error(`форма отзыва при окне ${width} px:\n  ${problems.join('\n  ')}`)
  }
  await d.setWidth()
}

// «Сообщить об ошибке или идее» в «Настройках» (Р-26): форма (вид, счётчик, заметка, «Что приложится» свёрнуто
// и раскрыто) в трёх гаммах; ответ 503 — «попробуйте позже», текст остаётся и после «Свернуть» и перезагрузки;
// ответ 201 при двойном касании — один отзыв, поля пустые. fetch к Воркеру подменён (FEEDBACK_MOCK)
async function feedback(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await d.beforeLoad(FEEDBACK_MOCK)
  await screen('Отзыв — форма', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Настройки')
    await d.waitText('Настройки игр — внутри каждой игры')
    if (await d.eval<boolean>('!!document.querySelector(".feedback")')) throw new Error('форма раскрыта до касания')
    await d.click('Сообщить об ошибке или идее')
    await d.waitFor('.feedback textarea')
    const kinds = await d.eval<string>(
      `[...document.querySelectorAll('.feedback [aria-label="Вид отзыва"] > button')].map((b) => b.innerText.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' ')`,
    )
    if (kinds !== 'Ошибка Пожелание* Идея') throw new Error(`кнопки вида: ${kinds}, а должно «Ошибка Пожелание* Идея» (* — выбрано)`)
    await d.waitText('0 / 2000')
    await d.waitText('Как вас подписать (по желанию)')
    await d.waitText('Отзыв увидит только разработчик. Не пишите паролей и личного')
    await d.waitText('Что приложится')
    if (!(await d.eval<boolean>(FB_SEND_DISABLED))) throw new Error('«Отправить» доступна при пустом тексте')
    await typeInto(d, '.feedback textarea', '  ок ')
    if (!(await d.eval<boolean>(FB_SEND_DISABLED))) throw new Error('«Отправить» доступна при двух знаках')
    await typeInto(d, '.feedback textarea', '')
    if (await d.eval<boolean>(FB_DETAILS_OPEN)) throw new Error('«Что приложится» раскрыто до касания')
    if (await d.eval<boolean>(`document.querySelector('.feedback-trap input').offsetParent !== null && document.querySelector('.feedback-trap input').getBoundingClientRect().right > 0`)) {
      throw new Error('поле-ловушка видно на экране')
    }
    await d.measure()
    await feedbackFits(d)
    for (const [id, label] of THEMES) {
      if (id !== 'night') {
        await d.click(label)
        await d.waitFor(`html[data-theme="${id}"]`)
      }
      // «Что приложится» — раскрыть заново: сведения берутся в миг раскрытия (гамма — новая)
      if (await d.eval<boolean>(FB_DETAILS_OPEN)) await tap(d, '.feedback details > summary')
      await tap(d, '.feedback details > summary')
      await waitTrue(d, FB_DETAILS_OPEN, '«Что приложится» раскрыто')
      const meta = await d.eval<string>(`document.querySelector('.feedback details').innerText`)
      for (const want of ['Версия', '0.1.0', 'Сборка', 'Экран', 'settings', 'Ширина окна', String(size.width), 'Гамма', id, 'Браузер']) {
        if (!meta.includes(want)) throw new Error(`в «Что приложится» нет «${want}»:\n${meta}`)
      }
      if (!/\d{4}-\d{2}-\d{2} · \S+/.test(meta)) throw new Error(`сборка не как на главной («ГГГГ-ММ-ДД · коммит»):\n${meta}`)
      if (/Фишки|Ставк|Партий|рекорд/i.test(meta)) throw new Error(`в «Что приложится» — данные игр:\n${meta}`)
      if (id === 'night') await feedbackFits(d)
      await d.shot(`${id}-28-otzyv-forma`)
    }
    if ((await d.eval<number>(FB_CALLS)) !== 0) throw new Error('запрос к Воркеру без нажатия «Отправить»')
  })
  await screen('Отзыв — нет связи (503)', size, async () => {
    await d.click('Ночь')
    await d.waitFor('html:not([data-theme])')
    await d.eval('window.__feedback.status = 503')
    await typeInto(d, '.feedback textarea', FB_TEXT)
    await d.waitText(`${FB_TEXT.length} / 2000`)
    await d.click('Отправить')
    await d.waitText('Не получилось — попробуйте позже')
    if ((await d.eval<string>(FB_TEXT_VALUE)) !== FB_TEXT) throw new Error('после 503 текст стёрт')
    if ((await d.eval<number>(FB_CALLS)) !== 1) throw new Error(`вызовов fetch ${await d.eval<number>(FB_CALLS)}, а должен один`)
    await d.click('Свернуть')
    await waitTrue(d, '!document.querySelector(".feedback")', 'карточка свёрнута')
    await d.click('Сообщить об ошибке или идее')
    await d.waitFor('.feedback textarea')
    if ((await d.eval<string>(FB_TEXT_VALUE)) !== FB_TEXT) throw new Error('после «Свернуть» текст пропал')
    await d.waitText('Не получилось — попробуйте позже')
    await d.measure()
    await d.shot('night-29-otzyv-ne-poluchilos')
  })
  await screen('Отзыв — черновик после перезагрузки', size, async () => {
    await d.reload()
    await d.waitText('Настройки игр — внутри каждой игры')
    await d.click('Сообщить об ошибке или идее')
    await d.waitFor('.feedback textarea')
    if ((await d.eval<string>(FB_TEXT_VALUE)) !== FB_TEXT) throw new Error('после перезагрузки черновика нет')
  })
  await screen('Отзыв — отправлено (201), двойное касание', size, async () => {
    await d.eval('window.__feedback.status = 201')
    await d.click('Идея')
    await waitTrue(d, `document.querySelector('.feedback [aria-pressed="true"]').innerText.trim() === 'Идея'`, 'выбрана «Идея»')
    await typeInto(d, '.feedback input.field', 'Друг')
    const tapped = await d.eval<boolean>(`(() => {
      const b = [...document.querySelectorAll('.feedback button')].find((e) => e.innerText.trim() === 'Отправить')
      if (!b || b.disabled) return false
      b.click()
      b.click()
      return true
    })()`)
    if (!tapped) throw new Error('«Отправить» закрыта при набранном тексте')
    await d.waitText('Отправляю…', 300).catch(() => undefined) // ответ через 0,4 с — подпись видна не всегда успеть
    await d.waitText('Спасибо, отправлено')
    const calls = await d.eval<number>(FB_CALLS)
    if (calls !== 1) throw new Error(`двойное касание: вызовов fetch ${calls}, а должен один`)
    if ((await d.eval<string>(FB_TEXT_VALUE)) !== '') throw new Error('после 201 текст не очищен')
    if ((await d.eval<string>(FB_NAME_VALUE)) !== '') throw new Error('после 201 подпись не очищена')
    await d.waitText('0 / 2000')
    const pressed = await d.eval<string>(`document.querySelector('.feedback [aria-pressed="true"]').innerText.trim()`)
    if (pressed !== 'Идея') throw new Error(`после 201 выбрано «${pressed}», а вид должен остаться «Идея»`)
    const body = await d.eval<{ app: string; kind: string; text: string; name?: string; trap: string; meta?: Record<string, string> }>('window.__feedback.body')
    if (body.app !== 'potehe' || body.kind !== 'idea' || body.trap !== '' || body.text !== FB_TEXT || body.name !== 'Друг') {
      throw new Error(`тело отзыва: ${JSON.stringify(body)}`)
    }
    const keys = Object.keys(body.meta ?? {}).sort().join(' ')
    if (keys !== 'browser build screen theme version width' || body.meta?.screen !== 'settings') throw new Error(`meta отзыва: ${JSON.stringify(body.meta)}`)
    if (await d.eval<boolean>('localStorage.getItem("potehe.feedbackDraft") !== null')) throw new Error('после 201 черновик остался')
    await d.shot('night-30-otzyv-otpravleno')
  })
  await screen('Отзыв — «Назад» телефона', size, async () => {
    await d.eval('history.back()')
    await d.waitText('Кладоискатель')
  })
}

// Партия «Монетки» в хранилище: серия, брошена ли монета; окончено партий; кошелёк
type CoinRecord = { stake: number; state: { bet: number; pot?: number; streak?: number; log?: ('heads' | 'tails' | 'edge')[]; toss?: unknown } } | null

async function coinNow(d: Device): Promise<{ game: CoinRecord; streak: number; toss: boolean; played: number; balance: number }> {
  const game = await getRecord<CoinRecord>(d, 'game:coin')
  const stats = await getRecord<{ played: number } | null>(d, 'stats:coin')
  const wallet = await getRecord<{ balance: number } | null>(d, 'wallet')
  return { game, streak: game?.state.streak ?? 0, toss: !!game?.state.toss, played: stats?.played ?? 0, balance: wallet?.balance ?? 1000 }
}

// Касание стороны в «Монетке» и показ броска: угадал — серия в записи партии выросла (монеты в записи уже нет),
// нет — партия окончена (партий +1). Ответ — угадал ли; ждём и надписи итога, и конца анимаций
async function coinToss(d: Device, label: string): Promise<boolean> {
  const before = await coinNow(d)
  await d.click(label)
  const started = Date.now()
  while (Date.now() - started < TIMEOUT) {
    const now = await coinNow(d)
    const won = now.streak > before.streak && !now.toss
    if (won || now.played > before.played) {
      await d.waitText(won ? '— +' : 'ставка проиграна')
      await landed(d)
      return won
    }
    await sleep(200)
  }
  throw new Error(`после касания «${label}» бросок не показан`)
}

// «Монетка» — в один экран без прокрутки на 390 × 740 (задача #14): низ карточки игры не ниже 740 px
async function coinOneScreen(d: Device): Promise<void> {
  if (d.size.width !== 390) return
  const bottom = await d.eval<number>(`Math.round(document.querySelector('.coin-table').getBoundingClientRect().bottom + scrollY)`)
  if (bottom > 740) throw new Error(`«Монетка» не в один экран 390 × 740: низ карточки — ${bottom} px`)
}

// «Монетка» (Р-18): выбор 50 → «Орёл» одним касанием (ставка снята один раз, бросок показан) → брошенная монета
// в записи (угадана) и перезагрузка — тот же итог без нового броска, «На кону» → «Назад» (пометка на плитке) →
// «Рискнуть ещё» → «Забрать» (кошелёк сходится, рекорд серии) → старая запись { bet } до Р-18 открывается →
// ребро записью партии (Р-24 п. 2) в трёх гаммах с карточкой «Сессия» → «Забрать» (сессия = счёт «Статистики»)
// → «Начать заново»; затем ребро на глазах своим устройством (coinEdge)
async function coin(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Монетка — ставка', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Монетка')
    await d.waitText('Серия: 0 · рекорд: 0')
    await d.click('50')
    await waitTrue(d, `document.querySelector('button[aria-pressed="true"]')?.innerText.trim() === '50'`, 'выбрана ставка 50')
    await d.measure()
    await coinOneScreen(d)
    await d.shot('night-02-monetka-stavka')
  })
  await screen('Монетка — одно касание «Орёл»', size, async () => {
    const won = await coinToss(d, 'Орёл')
    const now = await coinNow(d)
    if (now.balance !== 950) throw new Error(`фишек ${now.balance}, а должно 950: ставка снята не один раз`)
    if (won) {
      if (now.game?.stake !== 50 || now.game.state.pot !== 100) throw new Error(`партия после угаданного: ${JSON.stringify(now.game)}`)
      await d.waitText('Выпал орёл — +100')
      await d.waitText('На кону: 100')
      await d.waitText('Серия: 1')
    } else {
      if (now.game) throw new Error(`после промаха партия осталась: ${JSON.stringify(now.game)}`)
      await d.waitText('Выпала решка — ставка проиграна')
      await d.waitText('Серия: 0')
    }
    await d.waitText('Фишки: 950')
    await d.measure()
    await d.shot('night-03-monetka-brosok')
  })
  await screen('Монетка — перезагрузка с брошенной монетой', size, async () => {
    // Угаданный бросок второй ступени лесенки — записью партии: монета брошена, ещё не показана
    await putRecord(d, 'game:coin', { stake: 50, state: { bet: 50, pot: 100, streak: 1, toss: { pick: 'tails', landed: 'tails' } } })
    await d.reload()
    await d.waitText('Выпала решка — +200')
    await d.waitText('На кону: 200')
    await d.waitText('Серия: 2')
    await d.waitText('Фишки: 950')
    const now = await coinNow(d)
    if (JSON.stringify(now.game?.state) !== JSON.stringify({ bet: 50, pot: 200, streak: 2, log: ['tails'] })) {
      throw new Error(`после показа брошенной монеты в записи: ${JSON.stringify(now.game)}`)
    }
    await landed(d)
    await d.measure()
    await coinOneScreen(d)
    await d.shot('night-04-monetka-kon')
  })
  await screen('Главная — партия не закончена', size, async () => {
    await d.eval('history.back()')
    await d.waitText('партия не закончена')
    await d.waitText('Фишки: 950')
    await d.shot('night-05-glavnaya-partiya')
    await d.click('Монетка')
    await d.waitText('На кону: 200')
  })
  await screen('Монетка — «Рискнуть ещё»', size, async () => {
    const won = await coinToss(d, 'Рискнуть ещё: Орёл')
    const now = await coinNow(d)
    if (now.balance !== 950) throw new Error(`фишек ${now.balance}, а должно 950: «Рискнуть» трогает кошелёк`)
    if (won) {
      await d.waitText('Выпал орёл — +400')
      await d.waitText('На кону: 400')
      await d.waitText('Серия: 3')
    } else {
      await d.waitText('Выпала решка — ставка проиграна')
      await d.waitText('Серия: 0 · рекорд: 2')
    }
    await d.measure()
    await d.shot('night-06-monetka-risk')
  })
  await screen('Монетка — «Забрать»', size, async () => {
    const before = await coinNow(d)
    await putRecord(d, 'game:coin', { stake: 50, state: { bet: 50, pot: 400, streak: 3 } })
    await d.reload()
    await d.waitText('На кону: 400')
    await d.click('Забрать 400')
    await d.waitText('Забрали 400')
    // Число фишек на экране — с неразрывным пробелом тысяч (chips), как «Фишки: 1 050»
    await d.waitText(`Фишки: ${chips(before.balance + 400)}`)
    await d.waitText('Серия: 0 · рекорд: 3')
    const now = await coinNow(d)
    const stats = await getRecord<{ bestStreak?: number } | null>(d, 'stats:coin')
    if (now.balance !== before.balance + 400) throw new Error(`фишек ${now.balance}, а должно ${before.balance + 400}`)
    if (now.game) throw new Error(`после «Забрать» партия осталась: ${JSON.stringify(now.game)}`)
    if (stats?.bestStreak !== 3) throw new Error(`рекорд серии в статистике ${stats?.bestStreak}, а не 3`)
    await landed(d)
    await d.measure()
    await d.shot('night-07-monetka-zabrali')
  })
  await screen('Монетка — старая запись { bet }', size, async () => {
    const before = await coinNow(d)
    await putRecord(d, 'game:coin', { stake: 50, state: { bet: 50 } })
    await d.reload()
    await d.waitText('Ставка 50 · выберите сторону')
    await d.measure()
    await d.shot('night-08-monetka-staraya')
    const won = await coinToss(d, 'Орёл')
    const now = await coinNow(d)
    if (now.balance !== before.balance) throw new Error(`фишек ${now.balance}, а должно ${before.balance}: ставка старой записи снята ещё раз`)
    if (won && JSON.stringify(now.game?.state) !== JSON.stringify({ bet: 50, pot: 100, streak: 1, log: ['heads'] })) {
      throw new Error(`после угаданного по старой записи: ${JSON.stringify(now.game)}`)
    }
  })
  // Ребро (Р-24 п. 2) записью партии: монета брошена на второй ступени и встала на ребро — при открытии итог
  // без нового броска: надпись, кон и серия прежние, кошелёк не тронут; карточка «Сессия» — в трёх гаммах
  for (const [id, label] of THEMES) {
    await screen(`Монетка — ребро из записи, гамма ${label}`, size, async () => {
      if (id !== 'night') {
        await d.eval('history.back()')
        await d.waitText('Кладоискатель')
        await pickTheme(d, id, label)
      }
      const before = await coinNow(d)
      await putRecord(d, 'game:coin', { stake: 50, state: { bet: 50, pot: 200, streak: 2, toss: { pick: 'heads', landed: 'edge' } } })
      await d.reload()
      if (id !== 'night') {
        await d.waitText('партия не закончена')
        await d.click('Монетка')
      }
      await d.waitText('Ребро! Один бросок на тысячи')
      await d.waitText('На кону: 200 — на месте')
      await d.waitText('Серия: 2')
      await d.waitText('Забрать 200')
      const now = await coinNow(d)
      if (now.balance !== before.balance) throw new Error(`фишек ${now.balance}, а должно ${before.balance}: ребро тронуло кошелёк`)
      if (now.played !== before.played) throw new Error('ребро окончило партию')
      if (JSON.stringify(now.game?.state) !== JSON.stringify({ bet: 50, pot: 200, streak: 2, log: ['edge'] })) {
        throw new Error(`после ребра в записи: ${JSON.stringify(now.game)}`)
      }
      await d.waitText(`Фишки: ${chips(before.balance)}`)
      await coinSessionMatches(d)
      await landed(d)
      await d.measure()
      await coinOneScreen(d)
      await d.shot(`${id}-09-monetka-rebro`)
    })
  }
  await screen('Монетка — «Забрать» после ребра: «Сессия» и счёт «Статистики»', size, async () => {
    const before = await coinNow(d)
    await d.click('Забрать 200')
    await d.waitText('Забрали 200')
    const now = await coinNow(d)
    if (now.balance !== before.balance + 200) throw new Error(`фишек ${now.balance}, а должно ${before.balance + 200}`)
    // Все партии этого устройства — в одной сессии: её числа сходятся со счётом «Статистики» за всё время
    const session = await coinSessionMatches(d)
    const stats = await getRecord<{ counts?: Record<string, number>; counted?: number } | null>(d, 'stats:coin')
    const counts = { heads: session.heads, tails: session.tails, edges: session.edges, throws: session.throws }
    if (JSON.stringify(stats?.counts) !== JSON.stringify(counts) || stats?.counted !== now.played) {
      throw new Error(`stats:coin ${JSON.stringify(stats)}, а сессия ${JSON.stringify(session)}, партий ${now.played}`)
    }
    if (session.edges < 1) throw new Error('ребро не вошло в сессию')
    await landed(d)
    await d.measure()
    await d.shot('day-10-monetka-sessiya')
  })
  await screen('Монетка — «Начать заново»', size, async () => {
    const at = Date.now()
    await d.click('Начать заново')
    await d.waitText('Сессия только началась')
    const record = await getRecord<{ start: number; last: number; data: CoinSessionData } | null>(d, 'session:coin')
    if (!record || record.start < at || record.last !== record.start || record.data.throws !== 0) {
      throw new Error(`после «Начать заново» session:coin ${JSON.stringify(record)}`)
    }
  })
  await coinEdge(cdp, size)
}

// Числа сессии «Монетки» (data записи 'session:coin', src/games/coin/rules.ts — CoinSession)
type CoinSessionData = { throws: number; heads: number; tails: number; edges: number; run: number; side: 'heads' | 'tails' | null; bestRun: number }

// Карточка «Сессия» под монетой сходится с записью 'session:coin' плюс журналом идущей серии из 'game:coin'
// (серия сторон — по выпавшему, ребро её не обрывает). Ответ — числа, что должны быть на экране
async function coinSessionMatches(d: Device): Promise<CoinSessionData> {
  const record = await getRecord<{ data: CoinSessionData } | null>(d, 'session:coin')
  const game = await getRecord<CoinRecord>(d, 'game:coin')
  const s: CoinSessionData = { throws: 0, heads: 0, tails: 0, edges: 0, run: 0, side: null, bestRun: 0, ...record?.data }
  for (const x of game?.state.log ?? []) {
    s.throws++
    if (x === 'edge') {
      s.edges++
      continue
    }
    s[x]++
    s.run = x === s.side ? s.run + 1 : 1
    s.side = x
    s.bestRun = Math.max(s.bestRun, s.run)
  }
  if (s.heads + s.tails + s.edges !== s.throws) throw new Error(`в сессии не сходятся части: ${JSON.stringify(s)}`)
  const card = await d.eval<string>(`(document.querySelector('.coin-session') || {}).innerText || ''`)
  const pct = (n: number) => `${chips(n)} (${Math.round((n * 100) / s.throws)} %)`
  const run = s.side === null ? '0' : `${s.run} ${s.side === 'heads' ? (s.run % 10 === 1 && s.run % 100 !== 11 ? 'орёл' : 'орл') : 'реш'}`
  const want =
    s.throws === 0
      ? ['Сессия только началась']
      : [
          `Бросков: ${chips(s.throws)} · орлов ${pct(s.heads)} · решек ${pct(s.tails)}`,
          `Подряд: ${run}`,
          `рекорд: ${chips(s.bestRun)} · рёбер: ${chips(s.edges)}`,
        ]
  for (const w of want) if (!card.includes(w)) throw new Error(`в карточке «Сессия» нет «${w}»: ${card}`)
  return s
}

// Ребро «на глазах»: crypto.getRandomValues подменён до загрузки нулями (ZERO_RANDOM) — у flip первая выборка 0,
// это ребро. Ставка 50 → «Орёл»: монета летит и крутится на ребре (снимок посреди), затем надпись, ставка на месте
// (кошелёк — один раз), в записи журнал серии; касание монеты — сразу итог; «Уменьшить движение» — сразу надпись
async function coinEdge(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await d.beforeLoad(ZERO_RANDOM)
  const spinning = `document.getAnimations().some((a) => a.animationName === 'anim-edge' && a.playState === 'running' && a.currentTime > ${ANIM_COIN_TOSS + 300})`
  await screen('Монетка — ребро на глазах', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Монетка')
    await d.waitText('Сессия только началась')
    await d.click('50')
    await d.click('Орёл')
    await waitTrue(d, spinning, 'монета крутится на ребре')
    await d.shot('night-11-monetka-rebro-anim', false)
    await d.waitText('Ребро! Один бросок на тысячи')
    await d.waitText('Ставка 50 на месте · выберите сторону')
    await d.waitText('Серия: 0')
    await d.waitText('Фишки: 950')
    const now = await coinNow(d)
    if (JSON.stringify(now.game) !== JSON.stringify({ stake: 50, state: { bet: 50, pot: 50, streak: 0, log: ['edge'] } })) {
      throw new Error(`после ребра в записи: ${JSON.stringify(now.game)}`)
    }
    await coinSessionMatches(d)
    await landed(d)
    await d.measure()
    await coinOneScreen(d)
    await d.shot('night-12-monetka-rebro-itog')
  })
  await screen('Монетка — ребро: касание монеты — сразу итог', size, async () => {
    await d.click('Решка')
    await d.waitText('Монета в воздухе…')
    const started = Date.now()
    await tap(d, '.coin')
    await d.waitText('Ребро! Один бросок на тысячи')
    if (Date.now() - started > 1000) throw new Error('после касания монеты итог ребра не сразу')
    await landed(d)
    const now = await coinNow(d)
    if (now.balance !== 950 || JSON.stringify(now.game?.state.log) !== JSON.stringify(['edge', 'edge'])) {
      throw new Error(`после второго ребра: фишек ${now.balance}, запись ${JSON.stringify(now.game)}`)
    }
  })
  await screen('Монетка — ребро при «Уменьшить движение»: сразу надпись', size, async () => {
    await d.reducedMotion(true)
    await d.click('Орёл')
    await d.waitText('Ребро! Один бросок на тысячи')
    if (await d.eval<boolean>(`document.getAnimations().some((a) => a.animationName === 'anim-edge' || a.animationName === 'anim-toss')`)) {
      throw new Error('при «Уменьшить движение» монета летит')
    }
    const now = await coinNow(d)
    if (JSON.stringify(now.game?.state.log) !== JSON.stringify(['edge', 'edge', 'edge'])) throw new Error(`запись ${JSON.stringify(now.game)}`)
    await d.reducedMotion(false)
  })
}

// Карты на столе блэкджека по порядку: лицом — «10♥», рубашкой — «рубашка»
const TABLE_CARDS = `[...document.querySelectorAll('.bj-table .playing-card')].map((e) => e.innerText.trim() || 'рубашка').join(' ')`

// У карт стола идёт анимация
const CARDS_MOVE = `[...document.querySelectorAll('.bj-table .playing-card')].some((c) => c.getAnimations().some((a) => a.playState === 'running'))`

// Ждать, что на экране видна одна из кнопок; какая — ответ
async function waitButton(d: Device, labels: string[]): Promise<string> {
  const started = Date.now()
  while (Date.now() - started < TIMEOUT) {
    const found = await d.eval<string>(`(() => {
      const labels = ${JSON.stringify(labels)}
      const all = [...document.querySelectorAll('button')].filter((b) => b.offsetParent !== null)
      return labels.find((l) => all.some((b) => b.innerText.trim().startsWith(l))) || ''
    })()`)
    if (found) return found
    await sleep(200)
  }
  throw new Error(`не дождался кнопок ${labels.map((l) => `«${l}»`).join(', ')}`)
}

// Раздача после разделения: две руки по пять карт — так их не сдать нарочно, кладём запись партии в хранилище
// (формат — 'game:blackjack', docs/02-Архитектура.md, «Модель») и перезагружаем: экран восстанавливает раздачу
const SPLIT_ROUND = {
  stake: 200,
  state: {
    hands: [
      { cards: ['2h', '3d', '2s', '4c', 'Ah'], bet: 100, doubled: false, split: true, done: true },
      { cards: ['2d', '3h', '4s', '2c', '5d'], bet: 100, doubled: false, split: true, done: false },
    ],
    active: 1,
    dealer: ['9s', '7c'],
    phase: 'player',
  },
}

async function putRecord(d: Device, key: string, value: unknown): Promise<void> {
  await d.eval(`new Promise((resolve, reject) => {
    const open = indexedDB.open('potehe-chas', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(${JSON.stringify(value)}, ${JSON.stringify(key)})
      tx.oncomplete = () => { open.result.close(); resolve(true) }
      tx.onerror = () => reject(tx.error)
    }
  })`)
}

// Анимации модуля (кадры anim-…, src/styles.css) кончились: карты легли — можно снимать и мерить
async function landed(d: Device): Promise<void> {
  await waitTrue(
    d,
    `document.getAnimations().every((a) => !String(a.animationName || '').startsWith('anim-') || a.playState !== 'running')`,
    'карты и фишки легли (анимации кончились)',
  )
}

// Два касания кнопки подряд одним вызовом — быстрый двойной тап. Ждём новую раздачу на столе (четыре карты, другие,
// чем были) и сразу отвечаем, идёт ли у её карт анимация
async function doubleTapDeal(d: Device, label: string): Promise<boolean> {
  const animated = await d.eval<boolean | string>(`new Promise((resolve) => {
    const table = () => [...document.querySelectorAll('.bj-table .playing-card')]
    const text = () => table().map((e) => e.innerText.trim() || 'рубашка').join(' ')
    const before = text()
    const b = [...document.querySelectorAll('button')].find((e) => e.offsetParent !== null && !e.disabled && e.innerText.trim() === ${JSON.stringify(label)})
    if (!b) return resolve('нет кнопки')
    b.click()
    b.click()
    const started = performance.now()
    const look = () => {
      const cards = table()
      if (cards.length === 4 && text() !== before) {
        return resolve(cards.some((c) => c.getAnimations().some((a) => a.playState === 'running')))
      }
      if (performance.now() - started > 10000) return resolve('не дождался новой раздачи, на столе: ' + text())
      requestAnimationFrame(look)
    }
    look()
  })`)
  if (typeof animated === 'string') throw new Error(`двойное касание «${label}»: ${animated}`)
  return animated
}

// После двойного касания ушла ровно одна ставка: идёт раздача — кошелёк меньше на ставку, в записи партии ставка
// одна, на столе четыре карты; блэкджек сразу (раздача кончена) — кошелёк: минус ставка плюс выплата, партий +1.
// Ответ — идёт ли раздача (видна «Хватит»)
async function oneStake(d: Device, before: { balance: number; played: number }, stake: number): Promise<boolean> {
  const playing = (await waitButton(d, ['Хватит', 'Повторить ставку'])) === 'Хватит'
  const wallet = await getRecord<{ balance: number }>(d, 'wallet')
  const cards = (await d.eval<string>(TABLE_CARDS)).split(' ').length
  if (cards !== 4) throw new Error(`на столе ${cards} карт, а не четыре`)
  if (playing) {
    const game = await getRecord<{ stake: number } | null>(d, 'game:blackjack')
    if (wallet.balance !== before.balance - stake) throw new Error(`фишек ${wallet.balance}, а должно ${before.balance - stake}: ставка снята не один раз`)
    if (game?.stake !== stake) throw new Error(`в записи партии ставка ${game?.stake}, а не ${stake}`)
    return true
  }
  const result = await d.eval<string>(`document.querySelector('.bj-hand .lead').innerText`)
  const won = /\+([\d ]+)/.exec(result)
  const payout = won ? Number(won[1].replace(/ /g, '')) : result.includes('Ничья') ? stake : 0
  const stats = await getRecord<{ played: number } | null>(d, 'stats:blackjack')
  if (wallet.balance !== before.balance - stake + payout) throw new Error(`фишек ${wallet.balance}, а должно ${before.balance - stake + payout}`)
  if (stats?.played !== before.played + 1) throw new Error(`партий ${stats?.played}, а должно ${before.played + 1}: раздача сдана не один раз`)
  return false
}

// Кошелёк и число партий блэкджека сейчас — до двойного касания
async function walletNow(d: Device): Promise<{ balance: number; played: number }> {
  const wallet = await getRecord<{ balance: number } | null>(d, 'wallet')
  const stats = await getRecord<{ played: number } | null>(d, 'stats:blackjack')
  return { balance: wallet?.balance ?? 1000, played: stats?.played ?? 0 }
}

// Доиграть раздачу до итога: идёт — «Хватит»
async function finishRound(d: Device, playing: boolean): Promise<void> {
  if (playing) await d.click('Хватит')
  await d.waitText('Новая ставка')
  await landed(d)
}

// Блэкджек: ставка фишками (фишка летит к «Ставка: N») → «Сдать» двойным касанием (одна ставка, карты летят) →
// перезагрузка посреди раздачи (те же карты) → «Хватит» → итог; «Повторить ставку» двойным касанием при
// «Уменьшить движение» — одна ставка, карты не летят; галочка «Анимации» снята — тоже не летят; затем раздача
// после разделения — две руки по пять карт на узком экране
async function blackjack(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Блэкджек — ставка', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    // На плитке перед названием — значок-карта «A♠»: плитку ищем по названию
    const opened = await d.eval<boolean>(`(() => {
      const t = [...document.querySelectorAll('button.tile .tile-title')].find((e) => e.innerText.trim() === 'Блэкджек')
      if (!t) return false
      t.closest('button').click()
      return true
    })()`)
    if (!opened) throw new Error('нет плитки «Блэкджек»')
    await d.waitText('Сдать')
    await d.waitText('Ставка: 0')
    await d.click('50')
    await d.click('50')
    await d.waitText('Ставка: 100')
    await d.click('Сбросить')
    await d.waitText('Ставка: 0')
    // Фишка 100 летит из ряда к «Ставка: N»
    const chipFlies = await d.eval<boolean>(`new Promise((resolve) => {
      document.querySelector('button[aria-label="Прибавить 100"]').click()
      requestAnimationFrame(() => {
        const mark = document.querySelector('.stake-chip')
        resolve(!!mark && mark.getAnimations().some((a) => a.playState === 'running'))
      })
    })`)
    if (!chipFlies) throw new Error('фишка не летит к «Ставка: N»')
    await d.waitText('Ставка: 100')
    await landed(d)
    await d.measure()
    await d.shot('night-09-blackjack-stavka')
  })
  let playing = false
  await screen('Блэкджек — раздача двойным касанием', size, async () => {
    const before = await walletNow(d)
    // Сразу после «Сдать» карты летят; два касания — одна ставка
    if (!(await doubleTapDeal(d, 'Сдать'))) throw new Error('сразу после «Сдать» у карт нет анимации')
    // Блэкджек у кого-то из двоих — раздача кончена сразу, иначе ход игрока
    playing = await oneStake(d, before, 100)
    await landed(d)
    if (!playing) return
    await d.waitText('Фишки: 900')
    await d.waitText('Дилер:')
    await d.waitText('Ставка 100')
    // Сверху карты дилера: открытая и рубашка; ниже — две карты игрока
    const cards = (await d.eval<string>(TABLE_CARDS)).split(' ')
    if (cards.length !== 4 || cards[1] !== 'рубашка') throw new Error(`на столе не «карта, рубашка, две карты»: ${cards.join(' ')}`)
    await d.measure()
    await d.shot('night-10-blackjack-hod')
  })
  if (playing) {
    await screen('Блэкджек — после перезагрузки', size, async () => {
      const before = await d.eval<string>(TABLE_CARDS)
      await d.reload()
      await d.waitText('Хватит')
      await d.waitText('Фишки: 900')
      const after = await d.eval<string>(TABLE_CARDS)
      if (after !== before) throw new Error(`после перезагрузки другие карты: «${before}» → «${after}»`)
      // Восстановленная раздача: карты уже лежат, ничего не летит
      if (await d.eval<boolean>(CARDS_MOVE)) throw new Error('после перезагрузки карты летят заново')
      await d.click('Хватит')
    })
  }
  await screen('Блэкджек — итог', size, async () => {
    await d.waitText('Новая ставка')
    await d.waitText('Повторить ставку 100')
    await landed(d)
    const result = await d.eval<boolean>(`/Перебор|Ставка проиграна|Ничья — ставка вернулась|\\+\\d/.test(document.querySelector('.bj-table').innerText)`)
    if (!result) throw new Error('нет итога руки')
    await d.measure()
    await d.shot('night-11-blackjack-itog')
  })
  await screen('Блэкджек — «Повторить ставку» двойным касанием при «Уменьшить движение»', size, async () => {
    await d.reducedMotion(true)
    const before = await walletNow(d)
    if (await doubleTapDeal(d, 'Повторить ставку 100')) throw new Error('при «Уменьшить движение» карты летят')
    await finishRound(d, await oneStake(d, before, 100))
    await d.reducedMotion(false)
  })
  await screen('Блэкджек — «Сессия» после двух раундов', size, async () => {
    await bjSessionMatches(d, 2)
    await d.measure()
    await d.shot('night-13-blackjack-sessiya')
  })
  await screen('Блэкджек — «Журнал» после двух раундов, «Назад» телефона', size, async () => {
    await d.click('Журнал')
    await d.waitFor('.bj-modal')
    const rows = await d.eval<number>(`document.querySelectorAll('.bj-journal-row').length`)
    if (rows !== 2) throw new Error(`в «Журнале» ${rows} раундов, а не 2`)
    const journal = await getRecord<unknown[] | null>(d, 'journal:blackjack')
    if (journal?.length !== 2) throw new Error(`в записи журнала ${journal?.length} раундов, а не 2`)
    await d.measure()
    // «Назад» телефона закрывает журнал, а не экран
    await d.eval('history.back()')
    await waitTrue(d, `!document.querySelector('.bj-modal')`, '«Назад» закрыл «Журнал»')
    await sleep(300)
    if (!(await d.eval<boolean>(`location.hash === '#blackjack' && document.body.innerText.includes('Сессия')`))) {
      throw new Error('«Назад» из «Журнала» ушёл с экрана блэкджека')
    }
  })
  await screen('Блэкджек — галочка «Анимации» снята', size, async () => {
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
    await d.click('Настройки')
    await d.waitText('Анимации')
    await d.click('Анимации')
    await waitTrue(d, `!${MOTION_BOX}`, 'галочка «Анимации» снята')
    await d.click('← Главная')
    await d.waitText('Кладоискатель')
    await openTile(d, 'Блэкджек')
    await d.waitText('Ставка: 0')
    await d.click('100')
    await d.waitText('Ставка: 100')
    if (await d.eval<boolean>(`document.querySelector('.stake-chip').getAnimations().length > 0`)) {
      throw new Error('с выключенными анимациями фишка летит')
    }
    const before = await walletNow(d)
    if (await doubleTapDeal(d, 'Сдать')) throw new Error('с выключенными анимациями карты летят')
    await finishRound(d, await oneStake(d, before, 100))
    if (await d.eval<boolean>(`!!document.querySelector('.anim-flash, .anim-glow, .anim-appear')`)) {
      throw new Error('с выключенными анимациями итог вспыхивает')
    }
  })
  await screen('Блэкджек — две руки после разделения', size, async () => {
    await putRecord(d, 'game:blackjack', SPLIT_ROUND)
    await d.reload()
    await d.waitText('Рука 2: 16')
    await d.waitText('Рука 1: 12')
    await d.waitText('Хватит')
    await d.measure()
    // Карты рук — внутри своей рамки и окна
    const out = await d.eval<string[]>(`(() => {
      const out = []
      for (const hand of document.querySelectorAll('.bj-hand')) {
        const box = hand.getBoundingClientRect()
        for (const c of hand.querySelectorAll('.playing-card')) {
          const r = c.getBoundingClientRect()
          if (r.left < box.left || r.right > box.right || r.right > innerWidth) out.push(c.innerText + ' за краем руки')
        }
      }
      return out
    })()`)
    if (out.length) throw new Error(out.join(', '))
    await d.shot('night-12-blackjack-razdelenie')
    await d.click('Хватит')
    await d.waitText('Новая ставка')
  })
  // Четыре раунда: два, без «Анимаций», разделение (его ставки сняты записью партии, кошелёк без них — итог по
  // сессии сверяем с записью, а не с кошельком)
  await screen('Блэкджек — «Журнал»: раскрытый раунд с разделением', size, async () => {
    await d.waitText('Раундов: 4')
    for (const [id, label] of THEMES) {
      if (id !== 'night') {
        await d.click('← Игры')
        await d.waitText('Кладоискатель')
        await pickTheme(d, id, label)
        await openTile(d, 'Блэкджек')
        await d.waitText('Раундов: 4')
        await d.shot(`${id}-13-blackjack-sessiya`)
      }
      await openSplitInJournal(d)
      await d.measure()
      await d.shot(`${id}-14-blackjack-zhurnal`)
      await d.click('Назад')
      await waitTrue(d, `!document.querySelector('.bj-modal')`, 'кнопка «Назад» закрыла «Журнал»')
    }
  })
  await screen('Блэкджек — «Начать заново»', size, async () => {
    const before = await getRecord<BjSessionRecord>(d, 'session:blackjack')
    await sleep(20) // новая сессия — с нового мига
    await d.click('Начать заново')
    await d.waitText('Сессия только началась')
    const after = await getRecord<BjSessionRecord>(d, 'session:blackjack')
    if (!after || after.data.rounds !== 0 || after.start <= (before?.start ?? 0)) {
      throw new Error(`после «Начать заново» запись сессии ${JSON.stringify(after)}`)
    }
    // Журнал не стирается
    const journal = await getRecord<unknown[] | null>(d, 'journal:blackjack')
    if (journal?.length !== 4) throw new Error(`после «Начать заново» в журнале ${journal?.length} раундов, а не 4`)
    await d.measure()
    await d.shot('day-15-blackjack-zanovo') // гамма — последняя из прохода по гаммам
  })
  await screen('Блэкджек — сессия старше 2 ч при открытии пустая', size, async () => {
    const data = { rounds: 3, wins: 2, losses: 1, pushes: 0, blackjacks: 0, net: 100, streak: 0, bestStreak: 2 }
    const hour = 60 * 60 * 1000
    // Час назад — сессия идёт
    await putRecord(d, 'session:blackjack', { start: Date.now() - 2 * hour, last: Date.now() - hour, data })
    await d.reload()
    await d.waitText('Раундов: 3')
    // Больше 2 ч назад — пустая
    await putRecord(d, 'session:blackjack', { start: Date.now() - 4 * hour, last: Date.now() - 2 * hour - 60_000, data })
    await d.reload()
    await d.waitText('Сессия только началась')
    if (await d.eval<boolean>(`document.body.innerText.includes('Раундов: 3')`)) throw new Error('сессия старше 2 ч показана')
  })
}

type BjSessionRecord = {
  start: number
  last: number
  data: { rounds: number; wins: number; losses: number; pushes: number; blackjacks: number; net: number; bestStreak: number }
} | null

// Карточка «Сессия» после rounds раундов сходится с кошельком (старт 1 000, пополнений не было) и с записью сессии
async function bjSessionMatches(d: Device, rounds: number): Promise<void> {
  await d.waitText(`Раундов: ${rounds}`)
  const wallet = await getRecord<{ balance: number }>(d, 'wallet')
  const session = await getRecord<BjSessionRecord>(d, 'session:blackjack')
  if (!session) throw new Error('нет записи session:blackjack')
  const { data } = session
  const net = wallet.balance - 1000
  if (data.rounds !== rounds || data.wins + data.losses + data.pushes !== rounds || data.net !== net) {
    throw new Error(`сессия ${JSON.stringify(data)} не сходится с кошельком ${wallet.balance}`)
  }
  const signed = net > 0 ? `+${chips(net)}` : net < 0 ? `−${chips(-net)}` : '0'
  const card = await d.eval<string>(`document.querySelector('.bj-session').innerText.replace(/\\s+/g, ' ')`)
  const want = [
    `Раундов: ${rounds} · победы ${data.wins} · поражения ${data.losses} · ничьи ${data.pushes}`,
    `Блэкджеков: ${data.blackjacks} · итог: ${signed} · лучшая серия: ${data.bestStreak}`,
  ]
  for (const line of want) if (!card.includes(line.replace(/\s+/g, ' '))) throw new Error(`в карточке «Сессия» нет «${line}»: ${card}`)
}

// Открыть «Журнал» и раскрыть первый раунд — раздачу с разделением: дилер и обе руки
async function openSplitInJournal(d: Device): Promise<void> {
  await d.click('Журнал')
  await d.waitFor('.bj-modal')
  const rows = await d.eval<string[]>(`[...document.querySelectorAll('.bj-journal-row')].map((r) => r.innerText)`)
  if (rows.length !== 4) throw new Error(`в «Журнале» ${rows.length} раундов, а не 4`)
  if (!rows[0].includes('Ставка 200') || !rows[0].includes('разделение')) throw new Error(`первый раунд не разделение: ${rows[0]}`)
  await tap(d, '.bj-journal-row')
  await d.waitFor('.bj-journal-detail')
  const detail = await d.eval<string>(`document.querySelector('.bj-journal-detail').innerText`)
  for (const text of ['Дилер:', 'Рука 1: 12', 'Рука 2: 16', 'Ставка 100']) {
    if (!detail.includes(text)) throw new Error(`в раскрытом раунде нет «${text}»: ${detail}`)
  }
  const cards = await d.eval<number>(`document.querySelectorAll('.bj-journal-detail .playing-card.small').length`)
  if (cards < 12) throw new Error(`в раскрытом раунде ${cards} карт, а не 10 у рук и 2+ у дилера`)
}

// Число фишек, как на экране: «1 800» с неразрывным пробелом (src/wallet.ts, formatChips)
const chips = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

// Нажать видимый элемент по селектору (на поле рулетки надписи повторяются: «1» — и вид ставки, и число)
async function tap(d: Device, selector: string): Promise<void> {
  const ok = await d.eval<boolean>(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.offsetParent !== null && !e.disabled)
    if (!el) return false
    el.click()
    return true
  })()`)
  if (!ok) throw new Error(`нет ${selector} на экране`)
}

// Ждать, пока условие на странице станет верным
async function waitTrue(d: Device, expression: string, what: string): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < TIMEOUT) {
    if (await d.eval<boolean>(expression).catch(() => false)) return
    await sleep(200)
  }
  throw new Error(`не дождался: ${what}`)
}

// Плитка игры на главной — по названию (перед ним значок)
async function openTile(d: Device, title: string): Promise<void> {
  const opened = await d.eval<boolean>(`(() => {
    const t = [...document.querySelectorAll('button.tile .tile-title')].find((e) => e.innerText.trim() === ${JSON.stringify(title)})
    if (!t) return false
    t.closest('button').click()
    return true
  })()`)
  if (!opened) throw new Error(`нет плитки «${title}»`)
}

// Поле рулетки под палец: клетки, ставки, вид ставки и фишки — не меньше 44 × 44 px; фишки ставок — внутри поля
async function rouletteFieldOk(d: Device): Promise<void> {
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    for (const el of document.querySelectorAll('.rl-board button, .rl-outside button, .rl-modes button, .rl .chip-row button')) {
      if (el.offsetParent === null) continue
      const r = el.getBoundingClientRect()
      if (r.width < 44 || r.height < 44) out.push('«' + (el.getAttribute('aria-label') || el.innerText.trim()) + '»: ' + Math.round(r.width) + ' × ' + Math.round(r.height) + ' px')
    }
    const board = document.querySelector('.rl-board').getBoundingClientRect()
    for (const m of document.querySelectorAll('.rl-board .rl-mark')) {
      const r = m.getBoundingClientRect()
      if (r.left < board.left - 1 || r.right > board.right + 1 || r.top < board.top - 1 || r.bottom > board.bottom + 1) out.push('фишка ' + m.innerText + ' за краем поля')
    }
    return out
  })()`)
  if (problems.length) throw new Error(`поле рулетки при окне ${await d.eval<number>('innerWidth')} px:\n  ${problems.join('\n  ')}`)
}

// Замер всей страницы и поля рулетки на ширинах телефона (320, 360, своя) или на своей
async function measureRoulette(d: Device): Promise<void> {
  await d.measure()
  for (const width of d.size.width < 600 ? [NARROW, 360] : []) {
    await d.setWidth(width)
    await rouletteFieldOk(d)
  }
  await d.setWidth()
  await rouletteFieldOk(d)
}

// Ширины замера поля рулетки: телефон — 320, 360 и своя; широкое окно — своя
const fieldWidths = (d: Device) => (d.size.width < 600 ? [NARROW, 360, d.size.width] : [d.size.width])

// Наибольшее перекрытие двух фишек поля (доля площади фишки) по ширинам окна — в отчёт PR
const overlaps: string[] = []

// Поле рулетки читается при любых ставках (доработка 17.12): текст каждого из 37 чисел не пересекается ни с одной
// фишкой; фишки поля — внутри поля; все фишки одной ширины и сумма на фишке целиком; подпись внешней ставки не
// под её фишкой и фишка — в своей клетке. Сбой — что и где, с шириной окна. Две фишки перекрываются больше чем
// на четверть площади — сбой от 360 px, на 320 — строка в отчёт (задача разрешает, если не помещается)
async function fieldReadable(d: Device, what: string): Promise<void> {
  await landed(d)
  await d.eval('document.fonts.ready')
  const width = await d.eval<number>('innerWidth')
  const r = await d.eval<{ problems: string[]; overlap: number; pair: string; marks: number }>(`(() => {
    const out = []
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const box = (r) => Math.round(r.left) + '…' + Math.round(r.right) + ' × ' + Math.round(r.top) + '…' + Math.round(r.bottom)
    const textBox = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect() }
    const board = document.querySelector('.rl-board').getBoundingClientRect()
    const marks = [...document.querySelectorAll('.rl-board .rl-mark')].map((m) => ({ spot: m.dataset.mark, r: m.getBoundingClientRect() }))
    for (const cell of document.querySelectorAll('.rl-cell')) {
      const t = textBox(cell)
      for (const m of marks) if (hit(t, m.r)) out.push('число ' + cell.dataset.n + ' (' + box(t) + ') под фишкой ' + m.spot + ' (' + box(m.r) + ')')
    }
    for (const m of marks) {
      const r = m.r
      if (r.left < board.left - 0.5 || r.right > board.right + 0.5 || r.top < board.top - 0.5 || r.bottom > board.bottom + 0.5) out.push('фишка ' + m.spot + ' за краем поля (' + box(r) + ', поле ' + box(board) + ')')
    }
    const widths = new Set()
    for (const m of document.querySelectorAll('.rl .rl-mark')) {
      widths.add(Math.round(m.getBoundingClientRect().width))
      if (m.scrollWidth > m.clientWidth + 1) out.push('сумма «' + m.innerText + '» шире фишки ' + m.dataset.mark)
    }
    if (widths.size > 1) out.push('фишки разной ширины: ' + [...widths].join(', ') + ' px')
    for (const b of document.querySelectorAll('.rl-out')) {
      const m = b.querySelector('.rl-mark')
      if (!m) continue
      const label = b.querySelector('span:not(.rl-mark)')
      const l = textBox(label), mr = m.getBoundingClientRect(), br = b.getBoundingClientRect()
      if (hit(l, mr)) out.push('подпись «' + label.innerText + '» под фишкой')
      if (mr.left < br.left || mr.right > br.right || mr.top < br.top || mr.bottom > br.bottom) out.push('фишка ' + b.dataset.spot + ' за краем клетки')
    }
    let overlap = 0, pair = ''
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
      const a = marks[i].r, b = marks[j].r
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (w <= 0 || h <= 0) continue
      const f = (w * h) / Math.min(a.width * a.height, b.width * b.height)
      if (f > overlap) { overlap = f; pair = marks[i].spot + ' и ' + marks[j].spot }
    }
    return { problems: out, overlap, pair, marks: marks.length }
  })()`)
  if (r.problems.length) throw new Error(`поле рулетки (${what}) при окне ${width} px:\n  ${r.problems.join('\n  ')}`)
  const line = `${what}, ${width} px: фишек на поле ${r.marks}, наибольшее перекрытие двух фишек — ${Math.round(r.overlap * 100)} %${r.pair ? ` (${r.pair})` : ''}`
  overlaps.push(line)
  console.log('  ' + line)
  if (r.overlap > 0.25 && width > NARROW) throw new Error(`две фишки перекрываются больше чем на четверть: ${line}`)
}

// Анимации колеса (Web Animations из Wheel.tsx, id rl-spin, rl-orbit, rl-fall)
const WHEEL_ANIMS = `document.getAnimations().filter((a) => String(a.id).startsWith('rl-'))`

// Колесо крутится: идут анимации ротора, орбиты шарика и его падения
async function wheelAnimating(d: Device): Promise<void> {
  const names = await d.eval<string[]>(`${WHEEL_ANIMS}.filter((a) => a.playState === 'running').map((a) => a.id)`)
  for (const name of ['rl-spin', 'rl-orbit', 'rl-fall']) {
    if (!names.includes(name)) throw new Error(`на крупном плане нет анимации ${name}: ${names.join(', ')}`)
  }
}

const SECTOR = 360 / 37

// Шаг колеса и шарика за кадр 60 Гц по всей длине вращения — по кадрам анимаций (угол между ними — линейно).
// Колесо больше сектора за кадр — сбой; ответ — длительность и наибольшие шаги для отчёта
async function wheelSteps(d: Device): Promise<{ ms: number; wheel: number; ball: number }> {
  const r = await d.eval<{ ms: number; wheel: number; ball: number } | string>(`(() => {
    const anims = ${WHEEL_ANIMS}
    const steps = (id) => {
      const a = anims.find((x) => x.id === id)
      if (!a) return null
      const ms = a.effect.getTiming().duration
      const frames = a.effect.getKeyframes().map((k) => ({ t: k.computedOffset * ms, deg: parseFloat(/rotate\\(([-\\d.]+)deg\\)/.exec(k.transform)[1]) }))
      let j = 0
      const at = (t) => {
        while (j < frames.length - 2 && frames[j + 1].t < t) j++
        const a = frames[j], b = frames[j + 1]
        return b.t === a.t ? b.deg : a.deg + ((b.deg - a.deg) * (t - a.t)) / (b.t - a.t)
      }
      let max = 0, prev = at(0)
      for (let t = 1000 / 60; t <= ms; t += 1000 / 60) {
        const now = at(t)
        max = Math.max(max, Math.abs(now - prev))
        prev = now
      }
      return { ms, max }
    }
    const wheel = steps('rl-spin'), ball = steps('rl-orbit')
    if (!wheel || !ball) return 'нет анимаций колеса: ' + anims.map((a) => a.id).join(', ')
    return { ms: wheel.ms, wheel: wheel.max, ball: ball.max }
  })()`)
  if (typeof r === 'string') throw new Error(r)
  const line = `вращение ${Math.round(r.ms)} мс: колесо — до ${r.wheel.toFixed(1)}° за кадр (сектор ${SECTOR.toFixed(1)}°), шарик — до ${r.ball.toFixed(1)}° за кадр`
  console.log('  ' + line)
  if (r.wheel > SECTOR + 0.01) throw new Error(`колесо больше сектора за кадр: ${line}`)
  return r
}

// Остановить вращение на доле времени (0 — начало, 1 — конец): для снимков и замера конца
async function seekSpin(d: Device, share: number): Promise<void> {
  await d.eval(`${WHEEL_ANIMS}.forEach((a) => { a.pause(); a.currentTime = a.effect.getTiming().duration * ${share} })`)
  await sleep(100)
}

// Число, ближайшее к шарику на колесе (надпись на роторе в root)
async function ballOnNumber(d: Device, root: string): Promise<number> {
  return d.eval<number>(`(() => {
    const svg = document.querySelector(${JSON.stringify(root)} + ' .rl-wheel-svg')
    const ball = svg.querySelector('.rl-wheel-ball').getBoundingClientRect()
    const cx = ball.left + ball.width / 2, cy = ball.top + ball.height / 2
    let best = -1, dist = Infinity
    for (const t of svg.querySelectorAll('[data-wheel-n]')) {
      const r = t.getBoundingClientRect()
      const dd = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy)
      if (dd < dist) { dist = dd; best = Number(t.dataset.wheelN) }
    }
    return best
  })()`)
}

// Запись хранилища по ключу (как её видит приложение)
async function getRecord<T>(d: Device, key: string): Promise<T> {
  return d.eval<T>(`new Promise((resolve, reject) => {
    const open = indexedDB.open('potehe-chas', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const req = open.result.transaction('kv', 'readonly').objectStore('kv').get(${JSON.stringify(key)})
      req.onsuccess = () => { open.result.close(); resolve(req.result ?? null) }
      req.onerror = () => reject(req.error)
    }
  })`)
}

// Ставки поля для замера «число не под фишкой» (доработка 17.12): число, пара по горизонтали и по вертикали, три,
// угол, шесть; с зеро — «0 и 1», «0 и 2», «0 и 3», «0, 1, 2», «0, 2, 3», «0, 1, 2, 3»; крайние клетки 1, 3, 34, 36;
// все 12 внешних
const FIELD_SPOTS = [
  '0', '1', '3', '17', '34', '36',
  '1-2', '2-3', '17-18', '35-36',
  '4-7', '13-16', '33-36',
  '4-5-6', '34-35-36',
  '1-2-4-5', '17-18-20-21', '32-33-35-36',
  '1-2-3-4-5-6', '7-8-9-10-11-12', '25-26-27-28-29-30',
  '0-1', '0-2', '0-3', '0-1-2', '0-2-3', '0-1-2-3',
  'column1', 'column2', 'column3', 'dozen1', 'dozen2', 'dozen3', 'low', 'even', 'red', 'black', 'odd', 'high',
]

const MODAL_GONE = `!document.querySelector('.rl-modal')`
const CLOSE_UP = '.rl-close .rl-wheel3d.spinning' // крупный план, колесо крутится

const ZERO_FX = '.rl-fx' // фейерверк зеро поверх экрана (Р-24 п. 1)
const ZERO_FX_GONE = `!document.querySelector('${ZERO_FX}')`

// Итог вращения на экране: выпавшее число и выплата («+1 800» или 0 — «Ставки проиграли»). Выпало зеро — сначала
// фейерверк уходит сам (≈ 2,5 с): пока он идёт, поле и кнопки не нажимаются
async function rouletteResult(d: Device): Promise<{ number: number; payout: number }> {
  await d.waitText('Выпало')
  await waitTrue(d, ZERO_FX_GONE, 'фейерверк зеро ушёл')
  const number = Number(await d.eval<string>(`document.querySelector('.rl-wheel-result').textContent.trim()`))
  const text = await d.eval<string>(`document.querySelector('.rl-spin').innerText`)
  const won = /\+([\d ]+)/.exec(text)
  if (!won && !text.includes('Ставки проиграли')) throw new Error(`нет итога вращения: ${text}`)
  return { number, payout: won ? Number(won[1].replace(/ /g, '')) : 0 }
}

// Рулетка: ставки на число, на два числа и на красное → «Крутить» → «Изменить» и «Назад» телефона (окно
// закрыто, кошелёк цел) → «Крутить» в окне → крупный план колеса (идут анимации колеса и шарика), тап — итог;
// «Удвоить», «Убрать», «Повторить»; фишка летит на поле, число на клетке не под фишкой числа и пары по
// вертикали (320 и 390); «Настройки стола»: вопрос выключен (и после перезапуска) — «Крутить» вращает
// сразу; закрыли во время вращения — то же число; «Уменьшить движение» — без крупного плана, сразу итог;
// поле в «Клубе» и «Дне»
async function roulette(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Рулетка — ставки', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await openTile(d, 'Рулетка')
    await d.waitText('Чисел в ставке')
    await d.waitText('На поле: 0')
    await tap(d, '.chip-row button[aria-label="Фишка 50"]')
    await tap(d, '[data-n="17"]')
    await tap(d, '[data-mode="2"]')
    await tap(d, '[data-n="17"]')
    const near = await d.eval<string>(`[...document.querySelectorAll('.rl-cell.near')].map((e) => e.innerText.trim()).join(' ')`)
    if (near !== '14 16 18 20') throw new Error(`у 17 подсвечены соседи «${near}», а не «14 16 18 20»`)
    await d.waitText('Выберите соседнее число')
    await d.shot('night-13-ruletka-sosedi')
    await tap(d, '[data-n="18"]')
    await tap(d, '.chip-row button[aria-label="Фишка 100"]')
    await tap(d, '[data-spot="red"]')
    for (const line of ['17 — 50', '17 и 18 — 50', 'Красное — 100', 'На поле: 200']) await d.waitText(line)
    const marks = await d.eval<string>(`[...document.querySelectorAll('.rl .rl-mark')].map((e) => e.innerText.trim()).join(' ')`)
    if (marks !== '50 50 100') throw new Error(`фишки на поле «${marks}», а не «50 50 100»`)
    await measureRoulette(d)
    await d.shot('night-14-ruletka-stavki')
  })
  await screen('Рулетка — окно «Ваши ставки»', size, async () => {
    await d.click('Крутить')
    await d.waitText('Ваши ставки')
    await d.waitText('Всего: 200')
    await d.measure()
    await d.shot('night-15-ruletka-okno')
    await d.click('Изменить')
    await waitTrue(d, MODAL_GONE, 'окно закрылось после «Изменить»')
    await d.waitText('На поле: 200')
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    // «Назад» телефона — тоже к полю, экран рулетки на месте
    await d.click('Крутить')
    await d.waitText('Ваши ставки')
    await d.eval('history.back()')
    await waitTrue(d, MODAL_GONE, 'окно закрылось после «Назад»')
    await d.waitText('Чисел в ставке')
    await d.waitText('На поле: 200')
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await d.click('Крутить')
    await d.waitText('Ваши ставки')
    await tap(d, '.rl-modal button.primary')
    await waitTrue(d, MODAL_GONE, 'окно закрылось после «Крутить»')
  })
  await screen('Рулетка — крупный план колеса и итог', size, async () => {
    await d.waitFor(CLOSE_UP)
    await d.waitText('Тап — сразу итог')
    await d.waitText('Фишки: 800')
    await wheelAnimating(d)
    const steps = await wheelSteps(d)
    if (Math.round(steps.ms) !== 4000) throw new Error(`обычное вращение — ${steps.ms} мс, а не 4 000`)
    if (steps.ball > 2 * SECTOR) throw new Error(`шарик больше двух секторов за кадр: ${steps.ball.toFixed(1)}°`)
    await sleep(700) // колесо крупно, шарик ещё на ободе
    await d.shot('night-16-ruletka-koleso', false)
    // конец вращения: шарик — над лункой выпавшего числа
    const saved = await getRecord<{ state: { number: number } }>(d, 'game:roulette')
    await seekSpin(d, 1)
    const under = await ballOnNumber(d, '.rl-close')
    if (under !== saved.state.number) throw new Error(`в конце вращения у шарика число ${under}, а выпало ${saved.state.number}`)
    await tap(d, '.rl-close-tap')
    await waitTrue(d, `!document.querySelector('.rl-close')`, 'крупный план ушёл после тапа')
    const { payout, number } = await rouletteResult(d)
    if (number !== saved.state.number) throw new Error(`в итоге ${number}, а выпало ${saved.state.number}`)
    const still = await ballOnNumber(d, '.rl-spin')
    if (still !== number) throw new Error(`на колесе итога шарик у числа ${still}, а выпало ${number}`)
    await d.waitText(`Фишки: ${chips(800 + payout)}`)
    await d.waitText('Выпадало:')
    await measureRoulette(d)
    await d.shot('night-17-ruletka-itog')
  })
  await screen('Рулетка — «Удвоить», «Убрать», «Повторить»', size, async () => {
    await d.click('Удвоить')
    await d.waitText('На поле: 400')
    await d.click('Убрать')
    await d.waitText('На поле: 0')
    await d.click('Повторить')
    await d.waitText('На поле: 200')
    await d.waitText('17 и 18 — 50')
  })
  await screen('Рулетка — число видно рядом с фишкой', size, async () => {
    await d.click('Убрать')
    await d.waitText('На поле: 0')
    await tap(d, '.chip-row button[aria-label="Фишка 100"]')
    await tap(d, '[data-mode="1"]')
    await tap(d, '[data-n="17"]')
    await tap(d, '[data-mode="2"]')
    await tap(d, '[data-n="17"]')
    await tap(d, '[data-n="20"]')
    await tap(d, '[data-n="13"]')
    await tap(d, '[data-n="16"]')
    // фишка летит из ряда фишек на поле
    const flying = await d.eval<boolean>(`document.getAnimations().some((a) => a.animationName === 'anim-fly')`)
    if (!flying) throw new Error('фишка не летит на поле')
    for (const line of ['17 — 100', '17 и 20 — 100', '13 и 16 — 100', 'На поле: 300']) await d.waitText(line)
    for (const width of fieldWidths(d)) {
      await d.setWidth(width)
      await fieldReadable(d, 'число и пары по вертикали, 100')
    }
    await d.setWidth()
    await measureRoulette(d)
    await d.shot('night-19-ruletka-chislo')
  })
  await screen('Рулетка — «Настройки стола»', size, async () => {
    await d.click('Настройки стола')
    await d.click('Спрашивать перед вращением')
    await waitTrue(d, `document.querySelector('.rl-check input').checked === false`, 'галочка снята')
    await d.measure()
    await d.shot('night-18-ruletka-nastroyki')
    await d.reload()
    await d.waitText('Чисел в ставке')
    await d.click('Настройки стола')
    await d.waitText('Спрашивать перед вращением')
    await waitTrue(d, `document.querySelector('.rl-check input').checked === false`, 'галочка снята после перезапуска')
  })
  await screen('Рулетка — «Долгое вращение»', size, async () => {
    const long = `document.querySelectorAll('.rl-check input')[1].checked`
    await waitTrue(d, `${long} === false`, '«Долгое вращение» по умолчанию выключено')
    await d.click('Долгое вращение')
    await waitTrue(d, `${long} === true`, '«Долгое вращение» включено')
    await d.measure()
    await d.shot('night-18-ruletka-nastroyki')
    await tap(d, '[data-n="0"]')
    await d.waitText('Зеро — 10')
    await d.click('Крутить')
    await d.waitFor(CLOSE_UP)
    await wheelAnimating(d)
    const steps = await wheelSteps(d)
    if (steps.ms < 25000 || steps.ms > 35000) throw new Error(`долгое вращение — ${steps.ms} мс, а не ≈ 30 с`)
    if (steps.ball > 2 * SECTOR) throw new Error(`шарик больше двух секторов за кадр: ${steps.ball.toFixed(1)}°`)
    for (const [name, share] of [
      ['nachalo', 0.03],
      ['seredina', 0.5],
      ['konec', 0.97],
    ] as const) {
      await seekSpin(d, share)
      await d.shot(`night-21-ruletka-dolgoe-${name}`, false)
    }
    const saved = await getRecord<{ state: { number: number } }>(d, 'game:roulette')
    await seekSpin(d, 1)
    const under = await ballOnNumber(d, '.rl-close')
    if (under !== saved.state.number) throw new Error(`в конце долгого вращения у шарика число ${under}, а выпало ${saved.state.number}`)
    await tap(d, '.rl-close-tap')
    await waitTrue(d, `!document.querySelector('.rl-close')`, 'крупный план ушёл после тапа')
    const { number } = await rouletteResult(d)
    if (number !== saved.state.number) throw new Error(`в итоге ${number}, а выпало ${saved.state.number}`)
    await d.click('Долгое вращение')
    await waitTrue(d, `${long} === false`, '«Долгое вращение» выключено')
    await d.click('Убрать')
    await d.waitText('На поле: 0')
  })
  await screen('Рулетка — «Назад» телефона во время вращения: сразу итог на экране рулетки', size, async () => {
    await tap(d, '[data-n="0"]')
    await d.waitText('Зеро — 10')
    await d.click('Крутить')
    await d.waitFor(CLOSE_UP)
    const saved = await getRecord<{ state: { number: number } }>(d, 'game:roulette')
    await d.eval('history.back()')
    await waitTrue(d, `!document.querySelector('.rl-close')`, 'крупный план ушёл после «Назад»')
    const { number } = await rouletteResult(d)
    if (number !== saved.state.number) throw new Error(`в итоге ${number}, а выпало ${saved.state.number}`)
    await d.waitText('Чисел в ставке')
    await sleep(500)
    if (!(await d.eval<boolean>(`location.hash === '#roulette' && !!document.querySelector('.rl-field')`))) throw new Error('после «Назад» ушли с экрана рулетки')
    await d.click('Убрать')
    await d.waitText('На поле: 0')
  })
  await screen('Рулетка — без вопроса и закрыли во время вращения', size, async () => {
    await tap(d, '[data-n="0"]')
    await d.waitText('Зеро — 10')
    await d.click('Крутить')
    await d.waitFor(CLOSE_UP)
    if (!(await d.eval<boolean>(MODAL_GONE))) throw new Error('с выключенной галочкой открылось окно «Ваши ставки»')
    const saved = await getRecord<{ stake: number; state: { number: number } } | null>(d, 'game:roulette')
    if (!saved || saved.stake !== 10) throw new Error(`партия не записана до вращения: ${JSON.stringify(saved)}`)
    await d.reload()
    const { number } = await rouletteResult(d)
    if (number !== saved.state.number) throw new Error(`после перезагрузки выпало ${number}, а записано ${saved.state.number}`)
    if (await d.eval<boolean>(`!!document.querySelector('.rl-wheel3d.spinning')`)) throw new Error('после перезагрузки колесо крутится снова')
    await waitTrue(d, `document.body.innerText.includes('Зеро — 10')`, 'ставки партии на поле после перезагрузки')
  })
  await screen('Рулетка — «Уменьшить движение»: без крупного плана, сразу итог', size, async () => {
    await d.reducedMotion(true)
    const balls = `document.querySelectorAll('.rl-history .rl-ball').length`
    const before = await d.eval<number>(balls)
    await d.click('Крутить')
    const started = Date.now()
    while ((await d.eval<number>(balls)) === before) {
      if (await d.eval<boolean>(`!!document.querySelector('.rl-close, .rl-wheel3d.spinning')`)) throw new Error('при «Уменьшить движение» колесо крутится крупным планом')
      if (Date.now() - started > TIMEOUT) throw new Error('при «Уменьшить движение» нет итога')
      await sleep(50)
    }
    await rouletteResult(d)
    await d.reducedMotion(false)
  })
  // Все виды ставок сразу при суммах 100, 1 000 и 10 000: ставки кладём записью партии (как будто закрыли во
  // время вращения), кошелёк — записью; после итога «Убрать» и «Повторить» — те же ставки на поле
  for (const amount of [100, 1000, 10000]) {
    await screen(`Рулетка — все числа видны при ставках по ${chips(amount)}`, size, async () => {
      const bets = Object.fromEntries(FIELD_SPOTS.map((spot) => [spot, amount]))
      const total = amount * FIELD_SPOTS.length
      await putRecord(d, 'wallet', { balance: 2_000_000, refills: 0 })
      await putRecord(d, 'game:roulette', { stake: total, state: { bets, number: 5 } })
      await d.reload()
      await rouletteResult(d)
      await d.click('Убрать')
      await d.waitText('На поле: 0')
      await d.click('Повторить')
      await d.waitText(`На поле: ${chips(total)}`)
      for (const width of fieldWidths(d)) {
        await d.setWidth(width)
        await fieldReadable(d, `все ставки по ${chips(amount)}`)
        if (width === 360 && amount !== 1000) await d.shot(`night-20-ruletka-pole-360-${amount}`)
      }
      if (d.size.width >= 600 && amount === 10000) await d.shot('night-20-ruletka-pole-10000')
      await d.setWidth()
      await measureRoulette(d)
    })
  }
  for (const [id, label] of THEMES.slice(1)) {
    await screen(`Рулетка — поле, гамма ${label}`, size, async () => {
      await d.click('← Игры')
      await d.waitText('Кладоискатель')
      await pickTheme(d, id, label)
      await openTile(d, 'Рулетка')
      await d.waitText('Чисел в ставке')
      await tap(d, '[data-n="17"]')
      await tap(d, '[data-spot="black"]')
      await d.waitText('На поле: 20')
      await d.shot(`${id}-14-ruletka-stavki`)
    })
  }
  await rouletteZero(cdp, size)
}

// Выпадение подменено до загрузки страницы: crypto.getRandomValues даёт нули — randomBelow(37) выдаёт 0
const ZERO_RANDOM = `(() => {
  crypto.getRandomValues = (bytes) => { bytes.fill(0); return bytes }
})()`

// Счёт рулетки в 'stats:roulette' (Р-25 п. 2)
type RouletteStats = { played: number; counts?: Record<string, number>; counted?: number } | null

// Фейерверк идёт: все частицы плана и зелёная вспышка — анимациями, поле и «Крутить» не нажимаются
async function zeroFxRunning(d: Device, text: string): Promise<void> {
  await d.waitFor(ZERO_FX)
  const r = await d.eval<{ sparks: number; flash: number; field: boolean; spin: boolean; text: string }>(`(() => {
    const running = (name) => document.getAnimations().filter((a) => a.animationName === name && a.playState === 'running').length
    return {
      sparks: running('anim-spark'),
      flash: running('anim-zero-flash'),
      field: document.querySelector('[data-n="17"]').disabled,
      spin: [...document.querySelectorAll('.choices button.primary')].every((b) => b.disabled),
      text: document.querySelector('${ZERO_FX} .rl-fx-text').innerText.trim(),
    }
  })()`)
  const want = ANIM_ZERO_BURSTS * ANIM_ZERO_SPARKS
  if (r.sparks !== want) throw new Error(`у фейерверка идут ${r.sparks} анимаций частиц, а не ${want}`)
  if (r.flash !== 1) throw new Error('у фейерверка нет зелёной вспышки')
  if (!r.field || !r.spin) throw new Error('во время фейерверка поле или «Крутить» нажимаются')
  if (r.text !== text) throw new Error(`надпись фейерверка «${r.text}», а не «${text}»`)
}

// Фейерверк в окне: частицы в конце полёта (самом дальнем месте) и надпись — внутри окна, надпись не вылезла,
// страница не шире окна; на телефоне — 320, 360 и своя ширина. Анимации частиц после замера стоят в конце
async function zeroFxFits(d: Device): Promise<void> {
  for (const width of fieldWidths(d)) {
    await d.setWidth(width)
    await d.fitsWidth()
    const problems = await d.eval<string[]>(`(() => {
      const out = []
      for (const a of document.getAnimations()) {
        if (a.animationName !== 'anim-spark') continue
        a.pause()
        a.currentTime = a.effect.getComputedTiming().endTime - 1
      }
      const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
      const sparks = [...document.querySelectorAll('${ZERO_FX} .rl-fx-spark')].map((s) => s.getBoundingClientRect())
      const out1 = sparks.filter((r) => !inside(r))
      if (out1.length) out.push(out1.length + ' частиц за краем окна, первая ' + [out1[0].left, out1[0].top, out1[0].right, out1[0].bottom].map(Math.round).join(' '))
      const t = document.querySelector('${ZERO_FX} .rl-fx-text')
      if (!inside(t.getBoundingClientRect())) out.push('надпись за краем окна')
      if (t.scrollWidth > t.clientWidth + 1) out.push('надпись шире блока')
      return out
    })()`)
    if (problems.length) throw new Error(`фейерверк при окне ${width} px:\n  ${problems.join('\n  ')}`)
  }
  await d.setWidth()
}

// Касание — фейерверк сразу уходит (не дожидаясь своих ≈ 2,5 с)
async function zeroFxTap(d: Device): Promise<void> {
  const started = Date.now()
  await tap(d, `${ZERO_FX} .rl-fx-tap`)
  await waitTrue(d, ZERO_FX_GONE, 'фейерверк ушёл после касания')
  if (Date.now() - started > 1000) throw new Error('после касания фейерверк ушёл не сразу')
}

// Ставки с поля и одна новая; «Крутить» → «Крутить» в окне «Ваши ставки»
async function zeroSpin(d: Device, spot: string, line: string): Promise<void> {
  if (await d.eval<boolean>(`!document.body.innerText.includes('На поле: 0')`)) {
    await d.click('Убрать')
    await d.waitText('На поле: 0')
  }
  await tap(d, spot)
  await d.waitText(line)
  await d.click('Крутить')
  await d.waitText('Ваши ставки')
  await tap(d, '.rl-modal button.primary')
  await waitTrue(d, MODAL_GONE, 'окно закрылось после «Крутить»')
}

// Рулетка, зеро (Р-24 п. 1, Р-25 п. 2): выпадение подменено (ZERO_RANDOM). Ставка на «0» → колесо докрутилось →
// фейерверк (идут анимации частиц и вспышки, снимок посреди), касание — ушёл, «Невероятное чутьё! Поздравляем!»
// в карточке итога; ставка на красное, тап по колесу («сразу итог») — фейерверк после итога, «Зеро! Ты упустил
// свой шанс»; «Уменьшить движение» — без фейерверка, надпись есть. В 'stats:roulette' — counts по вращениям
async function rouletteZero(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await d.beforeLoad(ZERO_RANDOM)
  const lucky = 'Невероятное чутьё! Поздравляем!'
  const missed = 'Зеро! Ты упустил свой шанс'
  await screen('Рулетка — зеро: ставка на 0, фейерверк', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await openTile(d, 'Рулетка')
    await d.waitText('Чисел в ставке')
    await zeroSpin(d, '[data-n="0"]', 'Зеро — 10')
    await d.waitFor(CLOSE_UP)
    // колесо докрутилось само — после итога фейерверк
    await zeroFxRunning(d, lucky)
    await sleep(600) // посреди: залпы разлетаются, фон вспыхнул
    await d.shot('night-22-ruletka-zero-feyerverk', false)
    await zeroFxTap(d)
    const { number, payout } = await rouletteResult(d)
    if (number !== 0 || payout !== 360) throw new Error(`выпало ${number}, выплата ${payout}, а не зеро и 360`)
    const card = await d.eval<string>(`document.querySelector('.rl-spin').innerText`)
    if (!card.includes(lucky)) throw new Error(`в карточке итога нет «${lucky}»: ${card}`)
    await d.waitText(`Фишки: ${chips(1350)}`)
    const stats = await getRecord<RouletteStats>(d, 'stats:roulette')
    const want = { n0: 1, small: 1, smallNet: 350 }
    if (JSON.stringify(stats?.counts) !== JSON.stringify(want) || stats?.counted !== 1) {
      throw new Error(`в stats:roulette ${JSON.stringify(stats)}, а counts должен быть ${JSON.stringify(want)}`)
    }
    await measureRoulette(d)
    await d.shot('night-23-ruletka-zero-itog')
  })
  await screen('Рулетка — зеро: ставка на красное, «сразу итог»', size, async () => {
    await zeroSpin(d, '[data-spot="red"]', 'Красное — 10')
    await d.waitFor(CLOSE_UP)
    await tap(d, '.rl-close-tap') // тап по колесу — сразу итог, фейерверк — после него
    await zeroFxRunning(d, missed)
    await zeroFxFits(d)
    await zeroFxTap(d)
    const { number, payout } = await rouletteResult(d)
    if (number !== 0 || payout !== 0) throw new Error(`выпало ${number}, выплата ${payout}, а не зеро и 0`)
    const card = await d.eval<string>(`document.querySelector('.rl-spin').innerText`)
    if (!card.includes(missed) || !card.includes('Ставки проиграли')) throw new Error(`в карточке итога нет «${missed}»: ${card}`)
    const stats = await getRecord<RouletteStats>(d, 'stats:roulette')
    if (stats?.counts?.n0 !== 2 || stats.counts.small !== 2 || stats.counts.smallNet !== 340 || stats.counted !== 2) {
      throw new Error(`в stats:roulette после второго зеро ${JSON.stringify(stats)}`)
    }
    await d.shot('night-24-ruletka-zero-krasnoe')
  })
  await screen('Рулетка — зеро при «Уменьшить движение»: только надпись', size, async () => {
    await d.reducedMotion(true)
    const balls = `document.querySelectorAll('.rl-history .rl-ball').length`
    const before = await d.eval<number>(balls)
    await zeroSpin(d, '[data-n="0"]', 'Зеро — 10')
    const started = Date.now()
    while ((await d.eval<number>(balls)) === before) {
      if (await d.eval<boolean>(`!!document.querySelector('.rl-close, ${ZERO_FX}')`)) throw new Error('при «Уменьшить движение» крупный план или фейерверк')
      if (Date.now() - started > TIMEOUT) throw new Error('при «Уменьшить движение» нет итога')
      await sleep(50)
    }
    await sleep(500)
    if (!(await d.eval<boolean>(ZERO_FX_GONE))) throw new Error('при «Уменьшить движение» фейерверк')
    const card = await d.eval<string>(`document.querySelector('.rl-spin').innerText`)
    if (!card.includes(lucky)) throw new Error(`при «Уменьшить движение» в карточке нет «${lucky}»: ${card}`)
    const stats = await getRecord<RouletteStats>(d, 'stats:roulette')
    if (stats?.counts?.n0 !== 3 || stats.counted !== 3) throw new Error(`в stats:roulette после третьего зеро ${JSON.stringify(stats)}`)
    await d.reducedMotion(false)
  })
}

// ─── «Кладоискатель» ─────────────────────────────────────────────────────────

// Клетка карты не меньше 30 px при 9 клетках в ширину и 24 px при 10–12 (ТЗ, Р-21, Р-22; исключение из 44 px)
const trMinCell = (cols: number) => (cols > 9 ? 24 : 30)

// Карта вписана: не шире окна и внутри него, cols × rows клеток, клетки суши и моря — квадраты не меньше trMinCell
async function treasureMapOk(d: Device, cols = 9, rows = 9): Promise<void> {
  await d.eval('document.fonts.ready')
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    const map = document.querySelector('.tr-map')
    if (!map) return ['нет карты']
    const r = map.getBoundingClientRect()
    if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push('карта за краем окна: ' + Math.round(r.left) + '…' + Math.round(r.right))
    const cells = [...map.querySelectorAll('.tr-cell')]
    if (cells.length !== ${cols * rows}) out.push('клеток ' + cells.length + ', а не ${cols * rows}')
    const first = cells[0].getBoundingClientRect(), next = cells[${cols}] && cells[${cols}].getBoundingClientRect()
    if (!next || next.top <= first.top || cells[${cols - 1}].getBoundingClientRect().top !== first.top) out.push('в ряду не ${cols} клеток')
    const small = cells.map((c) => c.getBoundingClientRect()).filter((c) => c.width < ${trMinCell(cols)} - 0.01 || c.height < ${trMinCell(cols)} - 0.01)
    if (small.length) out.push('клетка ' + small[0].width.toFixed(1) + ' × ' + small[0].height.toFixed(1) + ' px')
    // Числа и значки — внутри своей клетки
    for (const c of map.querySelectorAll('.tr-cell.dug, .tr-cell.marked')) {
      const box = c.getBoundingClientRect()
      for (const part of c.querySelectorAll('.tr-num, .tr-red, .tr-mine-dot, .tr-mark, .tr-flag, .tr-bonus, .tr-defused-mark')) {
        const p = part.getBoundingClientRect()
        if (p.left < box.left - 0.5 || p.right > box.right + 0.5 || p.top < box.top - 0.5 || p.bottom > box.bottom + 0.5) {
          out.push('«' + c.getAttribute('aria-label') + '»: ' + (part.className.baseVal ?? part.className) + ' вылезает из клетки')
        }
      }
    }
    return out
  })()`)
  if (problems.length) throw new Error(`карта при окне ${await d.eval<number>('innerWidth')} px:\n  ${problems.join('\n  ')}`)
}

// Карта на всех ширинах телефона (320, 360, своя) или на своей; заодно общий замер вёрстки
async function measureTreasure(d: Device, cols = 9, rows = 9): Promise<void> {
  for (const width of d.size.width < 600 ? [NARROW, 360, d.size.width] : [d.size.width]) {
    await d.setWidth(width)
    await treasureMapOk(d, cols, rows)
  }
  await d.setWidth()
  await d.measure()
}

// Клетки суши без раскопки (кнопки) и подписи раскопанных
const TR_LAND = `[...document.querySelectorAll('.tr-map .tr-cell')].map((c, i) => c.matches('button') ? i : -1).filter((i) => i >= 0)`
const TR_DUG = `[...document.querySelectorAll('.tr-map .tr-cell.dug')].map((c) => c.getAttribute('aria-label')).join(' | ')`

type TreasureRecord = { stake: number; state: { seed: number; first: number; digs: number[]; lives: number } } | null

// Коснуться клетки карты по номеру и дождаться записи партии с этой раскопкой
async function digCell(d: Device, cell: number, digs: number): Promise<void> {
  await tap(d, `.tr-map .tr-cell:nth-child(${cell + 1})`)
  await waitTrue(
    d,
    `new Promise((resolve) => {
      const open = indexedDB.open('potehe-chas', 1)
      open.onsuccess = () => {
        const req = open.result.transaction('kv', 'readonly').objectStore('kv').get('game:treasure')
        req.onsuccess = () => { open.result.close(); resolve((req.result?.state?.digs?.length ?? 0) === ${digs}) }
        req.onerror = () => resolve(false)
      }
      open.onerror = () => resolve(false)
    })`,
    `раскопка ${digs} в записи партии`,
  )
}

// Панель выбора карты «Кладоискателя» (Р-22): все группы и «Начать» на экране
async function treasurePanel(d: Device): Promise<void> {
  for (const text of ['Режим', 'На ходы', 'На время', 'Размер', 'Малая 6×6', 'Средняя 9×9', 'Большая 12×16', 'Своя', 'Кладов', 'Мины', 'Помощник', 'Начать']) {
    await d.waitText(text)
  }
}

// Выбор «Кладоискателя» в записи settings
type TreasureChoice = { mode: string; size: string; cols: number; rows: number; treasures: number; mines: string; helper: boolean }

async function treasureChoice(d: Device): Promise<TreasureChoice | undefined> {
  return (await getRecord<{ treasure?: TreasureChoice } | null>(d, 'settings'))?.treasure
}

// «Кладоискатель» (Р-21, Р-22, Р-23): панель выбора (замер; «Своя» — кнопки «−» / «+») → «Начать» со «Средней» →
// карта до первой раскопки (замер клеток на 320, 360, своей) → первая раскопка в середине острова и три соседние
// (рядом с первой мин нет) → «Ходов: 4 · норма N», запись партии → перезагрузка: та же карта и те же числа →
// «← Игры» (пометка на плитке) → карта в «Клубе» и «Дне» → до конца партии → «Ещё карта» — снова панель →
// партия по подобранному зерну: в клетке одна подсказка, контраст чисел в трёх гаммах → запись без версии
// правил — панель и строка «…по прежним правилам — начните новую», первая раскопка её убирает
async function treasure(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Кладоискатель — панель выбора', size, async () => {
    await d.goto()
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await treasurePanel(d)
    await d.measure()
    await d.shot('night-21-klad-nastroyki')
    // «Своя»: ширина и высота кнопками «−» / «+»
    await d.click('Своя')
    await d.waitText('Ширина')
    await d.waitText('Высота')
    await tap(d, 'button[aria-label="Ширина: больше"]')
    await d.waitText('На карте 10×9')
    await d.measure()
    await d.shot('night-21-klad-svoya')
    await d.click('Средняя 9×9')
    await d.waitText('На карте 9×9')
  })
  await screen('Кладоискатель — до первой раскопки', size, async () => {
    await d.click('Начать')
    await d.waitText('Ходов: 0 · норма —')
    const choice = await treasureChoice(d)
    if (choice?.size !== 'medium' || choice.mode !== 'moves' || choice.cols !== 10) throw new Error(`выбор в записи settings: ${JSON.stringify(choice)}`)
    await d.waitText('Клады: 0 из 3')
    await d.waitText('первая раскопка безопасна')
    // Жизни — в шапке карты (сердца-образцы есть и в карточке «Правила», Р-27)
    if ((await d.eval<number>('document.querySelectorAll(".tr-lives .tr-heart:not(.lost)").length')) !== 3) throw new Error('жизней не три')
    await measureTreasure(d)
    await d.shot('night-22-klad-karta')
  })
  let dugBefore = ''
  let seed = 0
  await screen('Кладоискатель — четыре раскопки', size, async () => {
    // Первая — клетка суши ближе всех к середине карты, у которой не меньше трёх соседей-суши (архипелаг: середина
    // может быть морем или берегом); потом соседи по кругу, что на суше
    const land = await d.eval<number[]>(TR_LAND)
    const dist = (c: number) => Math.abs((c % 9) - 4) + Math.abs(Math.floor(c / 9) - 4)
    const nearOf = (cell: number) =>
      land.filter((c) => c !== cell && Math.abs((c % 9) - (cell % 9)) <= 1 && Math.abs(Math.floor(c / 9) - Math.floor(cell / 9)) <= 1)
    const first = [...land].filter((c) => nearOf(c).length >= 3).sort((a, b) => dist(a) - dist(b))[0] ?? land[0]
    const near = nearOf(first)
    if (near.length < 3) throw new Error(`у первой раскопки ${first} соседей-суши ${near.length}`)
    const digs = [first, ...near.slice(0, 3)]
    for (let i = 0; i < digs.length; i++) await digCell(d, digs[i], i + 1)
    const record = await getRecord<TreasureRecord>(d, 'game:treasure')
    if (!record || record.stake !== 0 || record.state.first !== first || record.state.lives !== 3 || record.state.digs.join() !== digs.join()) {
      throw new Error(`запись партии ${JSON.stringify(record)}`)
    }
    seed = record.state.seed
    await d.waitText('Ходов: 4 · норма ')
    const head = await d.eval<string>(`document.querySelector('.tr-bar').innerText`)
    if (!/Ходов: 4 · норма \d+/.test(head)) throw new Error(`шапка: ${head}`)
    dugBefore = await d.eval<string>(TR_DUG)
    if (dugBefore.split(' | ').length !== 4) throw new Error(`раскопанные: ${dugBefore}`)
    await measureTreasure(d)
    await d.shot('night-23-klad-raskopki')
  })
  await screen('Кладоискатель — перезагрузка: та же карта', size, async () => {
    await d.reload()
    await d.waitText('Ходов: 4 · норма ')
    const after = await d.eval<string>(TR_DUG)
    if (after !== dugBefore) throw new Error(`после перезагрузки другие числа:\n  было ${dugBefore}\n  стало ${after}`)
    const record = await getRecord<TreasureRecord>(d, 'game:treasure')
    if (record?.state.seed !== seed) throw new Error('после перезагрузки другое зерно')
    await d.click('← Игры')
    await d.waitText('партия не закончена')
  })
  for (const [id, label] of THEMES.slice(1)) {
    await screen(`Кладоискатель — карта, гамма ${label}`, size, async () => {
      await pickTheme(d, id, label)
      await openTile(d, 'Кладоискатель')
      await d.waitText('Ходов: 4 · норма ')
      if ((await d.eval<string>(TR_DUG)) !== dugBefore) throw new Error('другая карта в другой гамме')
      await d.shot(`${id}-23-klad-raskopki`)
      await d.click('← Игры')
      await d.waitText('Кладоискатель')
    })
  }
  // До конца партии: копать сушу по порядку — найдутся все клады или будет третий подрыв; итог — finish
  await screen('Кладоискатель — конец партии', size, async () => {
    // Снова «Ночь» (у неё на <html> нет data-theme — pickTheme её не ждёт)
    await d.click('Настройки')
    await d.waitText('Оформление')
    await d.click('Ночь')
    await waitTrue(d, `(document.documentElement.dataset.theme ?? 'night') === 'night'`, 'гамма «Ночь»')
    await d.click('← Главная')
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await d.waitText('Ходов: 4 · норма ')
    for (let i = 0; i < 81; i++) {
      if (await d.eval<boolean>(`document.body.innerText.includes('Ещё карта')`)) break
      const land = await d.eval<number[]>(TR_LAND)
      if (!land.length) break
      await tap(d, `.tr-map .tr-cell:nth-child(${land[0] + 1})`)
      await waitTrue(d, `!document.querySelector('.tr-map .tr-cell:nth-child(${land[0] + 1})').matches('button')`, `раскопка клетки ${land[0]}`)
    }
    await d.waitText('Ещё карта')
    const text = await d.eval<string>('document.body.innerText')
    const won = /Все клады найдены за \d+ ход\S* \(норма \d+\)/.test(text)
    if (!won && !text.includes('Жизни кончились — партия проиграна')) throw new Error(`нет итога партии:\n${text.slice(0, 800)}`)
    if ((await getRecord<TreasureRecord>(d, 'game:treasure')) !== null) throw new Error('после итога осталась запись партии')
    const stats = await getRecord<{ played: number; best?: Record<string, number> } | null>(d, 'stats:treasure')
    // Ключ рекорда — с меткой версии правил в конце (Р-23, TREASURE_RULES в src/games/treasure/config.ts)
    const variant = 'на ходы · 9×9 · 3 клада · мины мало #2'
    if (stats?.played !== 1 || (won && !stats.best?.[variant]) || (!won && stats.best)) throw new Error(`статистика: ${JSON.stringify(stats)}`)
    // Общий счёт (Р-25): counts партии, counted 1, since — местная дата устройства «ГГГГММДД»
    const counted = await getRecord<{ counts?: Record<string, number>; counted?: number; since?: string } | null>(d, 'stats:treasure')
    const today = await d.eval<string>(`(() => { const t = new Date(); return String(t.getFullYear()) + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0') })()`)
    const balance = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance ?? 1000
    const c = counted?.counts
    const countsOk =
      c?.won === (won ? 1 : 0) &&
      c.wonMoves === (won ? 1 : 0) &&
      c.atPar === (balance === 1100 ? 1 : 0) && // не хуже нормы — награда 50 + 50
      Number.isInteger(c.blasts) &&
      (won || c.blasts >= 3) && // «Сердце» (Р-23 п. 3) может вернуть жизнь — подрывов тогда больше трёх
      c.hints === 0 &&
      Number.isInteger(c.bonuses) &&
      c.bonuses === ['shovel', 'detector', 'compass', 'heart'].reduce((s, k) => s + (c[`bonus:${k}`] ?? NaN), 0) &&
      (won ? c[`wins:${variant}`] === 1 && c[`score:${variant}`] === stats.best?.[variant] : !(`wins:${variant}` in c))
    if (!countsOk || counted?.counted !== 1 || counted.since !== today) throw new Error(`общий счёт: ${JSON.stringify(counted)}, сегодня ${today}`)
    if (won ? balance !== 1050 && balance !== 1100 : balance !== 1000) throw new Error(`кошелёк ${balance}, победа: ${won}`)
    if (won) await d.waitText(`Фишки: +${balance - 1000}`)
    else if ((await d.eval<number>('document.querySelectorAll(".tr-map .tr-cell.blast").length')) < 3) throw new Error('подрывов на карте меньше трёх')
    await measureTreasure(d)
    await d.shot('night-24-klad-konec')
    await d.click('Ещё карта')
    await treasurePanel(d)
    await d.click('Начать')
    await d.waitText('Ходов: 0 · норма —')
  })
  await screen('Кладоискатель — одна подсказка в клетке', size, async () => {
    // Партия по зерну, где среди семи раскопок есть золотые, красная, пустые (одна — немая у мины) и сундук
    await putRecord(d, 'game:treasure', { stake: 0, state: TR_HINTS_STATE })
    await d.goto()
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await d.waitText('Ходов: 7 · норма ')
    await trHintsOk(d)
    await d.waitText('Пусто — подсказки нет: рядом может быть мина')
    await measureTreasure(d)
    await d.shot('night-28-klad-podskazki')
    for (const [id, label] of THEMES.slice(1)) {
      await d.click('← Игры')
      await pickTheme(d, id, label)
      await openTile(d, 'Кладоискатель')
      await d.waitText('Ходов: 7 · норма ')
      await trHintsOk(d)
      if (id === 'day') await d.shot('day-28-klad-podskazki')
    }
    await d.click('← Игры')
    await d.click('Настройки')
    await d.waitText('Оформление')
    await d.click('Ночь')
    await waitTrue(d, `(document.documentElement.dataset.theme ?? 'night') === 'night'`, 'гамма «Ночь»')
    await d.click('← Главная')
    await d.waitText('Кладоискатель')
  })
  await screen('Кладоискатель — партия прежних правил', size, async () => {
    // Запись без версии правил — как писал toSaved до обновления: партии нет, панель и строка о сбросе
    const { rules: _rules, ...old } = TR_HINTS_STATE
    await putRecord(d, 'game:treasure', { stake: 0, state: old })
    await d.reload()
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await d.waitText('Незаконченная карта была по прежним правилам — начните новую')
    await treasurePanel(d)
    await d.measure()
    await d.shot('night-29-klad-prezhnie')
    // Первая раскопка новой карты перезаписывает старую запись — строки больше нет
    await d.click('Начать')
    await d.waitText('Ходов: 0 · норма —')
    const land = await d.eval<number[]>(TR_LAND)
    await digCell(d, land[0], 1)
    const record = await getRecord<{ state: { rules?: number } } | null>(d, 'game:treasure')
    if (record?.state.rules !== _rules) throw new Error(`после первой раскопки запись: ${JSON.stringify(record?.state)}`)
    await d.click('Новая карта')
    await d.click('Бросить')
    await treasurePanel(d)
    if (await d.eval<boolean>(`document.body.innerText.includes('по прежним правилам')`)) throw new Error('строка о сбросе осталась после новой карты')
  })
  // Архипелаг (Р-23 п. 2): малая, средняя и большая карта до первой раскопки — острова с водой между ними,
  // причал на каждом; в «Ночи» и «Дне»
  for (const [label, cols, rows] of [
    ['Малая 6×6', 6, 6],
    ['Средняя 9×9', 9, 9],
    ['Большая 12×16', 12, 16],
  ] as const) {
    await screen(`Кладоискатель — архипелаг ${cols}×${rows}`, size, async () => {
      await d.click(label)
      await d.waitText(`На карте ${cols}×${rows}`)
      await d.click('Начать')
      await d.waitText('Ходов: 0 · норма —')
      await d.waitText('у причалов мин нет')
      await archipelagoOk(d, cols, rows)
      await measureTreasure(d, cols, rows)
      await d.shot(`night-30-klad-arhipelag-${cols}x${rows}`)
      // До первой раскопки «Новая карта» — сразу к панели
      await d.click('Новая карта')
      await treasurePanel(d)
    })
  }
  await screen('Кладоискатель — архипелаг 12×16, гамма День', size, async () => {
    await d.click('← Игры')
    await pickTheme(d, 'day', 'День')
    await openTile(d, 'Кладоискатель')
    await treasurePanel(d)
    await d.click('Большая 12×16')
    await d.click('Начать')
    await d.waitText('Ходов: 0 · норма —')
    await archipelagoOk(d, 12, 16)
    await d.shot('day-30-klad-arhipelag-12x16')
  })
}

// ─── «Уровень дня» и «Поделиться» (Р-30) ─────────────────────────────────────

const APP_URL = 'https://goigolden88.github.io/PoteheChas/' // адрес в тексте «Поделиться» (src/games/daily.ts)
const TODAY = `(() => { const t = new Date(); return String(t.getFullYear()) + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0') })()`

// Подмена «Поделиться» телефона (navigator.share): записывает, с чем вызвана; off — как на компьютере, его нет
const SHARE_STUB = `Object.defineProperty(navigator, 'share', { configurable: true, value: (data) => { window.__shared = data; return Promise.resolve() } })`
const SHARE_OFF = `Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })`
// Буфер обмена: пишет — записывает текст; недоступен — отказ
const CLIPBOARD_OK = `Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve() } } })`
const CLIPBOARD_FAIL = `Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('нет буфера')) } })`

type DailyRecord = { at: number; line: string } | null
type DailyGame = { stake: number; state: { seed: number; digs: number[]; cols: number; rows: number; treasures: number; mines: string; helper: boolean; mode: string; daily?: { day: string; counted: boolean } } } | null

// «Поделиться» с подменой navigator.share: вызван ровно с текстом «строка + адрес»
async function sharedWith(d: Device, line: string): Promise<void> {
  await d.eval(`window.__shared = null; ${SHARE_STUB}`)
  await d.click('Поделиться')
  await waitTrue(d, '!!window.__shared', 'вызов navigator.share')
  const data = await d.eval<{ text?: string }>('window.__shared')
  if (data.text !== `${line}\n${APP_URL}`) throw new Error(`navigator.share вызван с ${JSON.stringify(data)}`)
}

// Панель выбора с «Уровень дня ✓» открыта, часы страницы ушли на сутки вперёд, вернулись в приложение — панель
// показывает новый день: без ✓ и без вчерашней «Поделиться»; часы на место — снова ✓
async function midnight(d: Device): Promise<void> {
  const day = (text: string) => `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === ${JSON.stringify(text)} && !b.disabled)`
  await waitTrue(d, day('Уровень дня ✓'), 'сегодня сыгран')
  await d.eval(`(() => {
    const Real = Date
    window.__realDate = Real
    const now = () => Real.now() + 86400000
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(now()) }
      static now() { return now() }
    }
  })()`)
  await setHidden(d, true)
  await setHidden(d, false)
  await waitTrue(d, day('Уровень дня'), 'новый день — «Уровень дня» без ✓')
  if (await d.eval<boolean>(`document.body.innerText.includes('Поделиться')`)) throw new Error('после полуночи осталась вчерашняя «Поделиться»')
  await d.eval('window.Date = window.__realDate')
  await setHidden(d, true)
  await setHidden(d, false)
  await waitTrue(d, day('Уровень дня ✓'), 'часы на месте — снова ✓')
  await d.eval('delete document.hidden; delete document.visibilityState')
}

// Выбор игрока перед картой не тронут уровнем дня:«Начать» в этом сценарии не нажимали — части treasure в settings нет
async function choiceUntouched(d: Device): Promise<void> {
  const choice = await treasureChoice(d)
  if (choice) throw new Error(`уровень дня записал выбор игрока: ${JSON.stringify(choice)}`)
}

// «Уровень дня» «Кладоискателя»: панель с кнопкой → карта дня с шапкой «Уровень дня · ДД.ММ» (зерно дня, выбор
// 9×9 · 3 · мало · на ходы) → раскопка и перезагрузка — та же карта → до конца партии: зачёт в daily:treasure:<сегодня>,
// «Поделиться» рядом с «Ещё карта» (navigator.share — текст и адрес) → панель «Уровень дня ✓» и «Поделиться»
// в трёх гаммах; без navigator.share — «Скопировано»; без буфера — поле «Скопируйте строку» → повтор: подпись, без
// фишек, зачёт прежний → запись дня putRecord — её строка на панели; страница не шире окна на 320
async function daily(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  let today = ''
  const head = () => `Уровень дня · ${dayShown(today)}`
  await screen('Уровень дня — панель', size, async () => {
    await d.goto()
    await d.waitText('Кладоискатель')
    today = await d.eval<string>(TODAY)
    await openTile(d, 'Кладоискатель')
    await treasurePanel(d)
    await d.waitText('Уровень дня — одна карта на всех в этот день: 9×9, 3 клада')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Уровень дня' && !b.disabled)`, 'кнопка «Уровень дня»')
    if (await d.eval<boolean>(`document.body.innerText.includes('Поделиться')`)) throw new Error('«Поделиться» до партии дня')
    await d.measure()
    await d.shot('night-40-den-panel')
  })
  let dugBefore = ''
  await screen('Уровень дня — карта дня', size, async () => {
    await d.click('Уровень дня')
    await d.waitText(head())
    await d.waitText('Ходов: 0 · норма —')
    await d.waitText('Клады: 0 из 3')
    if (await d.eval<boolean>(`document.body.innerText.includes('Повтор — без фишек')`)) throw new Error('у партии в зачёт подпись повтора')
    await treasureMapOk(d, 9, 9)
    const land = await d.eval<number[]>(TR_LAND)
    await digCell(d, land[0], 1)
    const record = await getRecord<DailyGame>(d, 'game:treasure')
    const s = record?.state
    if (!s || s.seed !== daySeed(today, 'treasure') || s.daily?.day !== today || s.daily.counted !== true) throw new Error(`запись партии дня: ${JSON.stringify(s)}`)
    if (s.cols !== 9 || s.rows !== 9 || s.treasures !== 3 || s.mines !== 'few' || s.helper || s.mode !== 'moves') throw new Error(`выбор карты дня: ${JSON.stringify(s)}`)
    await choiceUntouched(d)
    dugBefore = await d.eval<string>(TR_DUG)
    await measureTreasure(d)
    await d.shot('night-41-den-karta')
  })
  await screen('Уровень дня — перезагрузка: та же карта', size, async () => {
    await d.reload()
    await d.waitText(head())
    await d.waitText('Ходов: 1 · норма ')
    if ((await d.eval<string>(TR_DUG)) !== dugBefore) throw new Error('после перезагрузки другая карта дня')
  })
  let line = ''
  await screen('Уровень дня — итог в зачёт и «Поделиться»', size, async () => {
    for (let i = 0; i < 81; i++) {
      if (await d.eval<boolean>(`document.body.innerText.includes('Ещё карта')`)) break
      const land = await d.eval<number[]>(TR_LAND)
      if (!land.length) break
      await tap(d, `.tr-map .tr-cell:nth-child(${land[0] + 1})`)
      await waitTrue(d, `!document.querySelector('.tr-map .tr-cell:nth-child(${land[0] + 1})').matches('button')`, `раскопка клетки ${land[0]}`)
    }
    await d.waitText('Ещё карта')
    await d.waitText('Поделиться')
    const record = await getRecord<DailyRecord>(d, `daily:treasure:${today}`)
    line = record?.line ?? ''
    const prefix = `Потехе час · Кладоискатель · ${dayShown(today)} · `
    if (!record || !Number.isInteger(record.at) || !line.startsWith(prefix) || !/(\d+ ход\S* \(норма \d+\)|клады \d+ из 3)$/.test(line)) {
      throw new Error(`зачёт дня: ${JSON.stringify(record)}`)
    }
    const text = await d.eval<string>('document.body.innerText')
    const won = text.includes('Все клады найдены')
    if (won !== /ход/.test(line.slice(prefix.length))) throw new Error(`строка «${line}» не по итогу партии`)
    if ((await getRecord<DailyGame>(d, 'game:treasure')) !== null) throw new Error('после итога осталась запись партии')
    await d.measure()
    await d.shot('night-42-den-itog')
    await sharedWith(d, line)
  })
  for (const [id, label] of THEMES) {
    await screen(`Уровень дня — сыгран, гамма ${label}`, size, async () => {
      if (id === 'night') await d.click('Ещё карта')
      else {
        await d.click('← Игры')
        await pickTheme(d, id, label)
        await openTile(d, 'Кладоискатель')
      }
      await d.waitText('Уровень дня ✓')
      await d.waitText('Поделиться')
      await d.measure()
      await d.shot(`${id}-43-den-sygran`)
    })
  }
  await screen('Уровень дня — «Поделиться» на панели и без окна телефона', size, async () => {
    await sharedWith(d, line)
    // Без navigator.share (компьютер) — копия в буфер и подтверждение
    await d.eval(`window.__copied = null; ${SHARE_OFF}; ${CLIPBOARD_OK}`)
    await d.click('Поделиться')
    await d.waitText('Скопировано — вставьте в чат')
    const copied = await d.eval<string>('window.__copied')
    if (copied !== `${line}\n${APP_URL}`) throw new Error(`в буфер ушло ${JSON.stringify(copied)}`)
    await d.measure()
    await d.shot('day-44-den-skopirovano')
    // Буфер недоступен — строка выделяемым полем
    await d.eval(CLIPBOARD_FAIL)
    await d.click('Поделиться')
    await d.waitText('Скопируйте строку')
    const field = await d.eval<string>(`document.querySelector('textarea.field')?.value ?? ''`)
    if (field !== `${line}\n${APP_URL}`) throw new Error(`в поле ${JSON.stringify(field)}`)
    await d.measure()
    await d.shot('day-45-den-pole')
  })
  await screen('Уровень дня — повтор без зачёта', size, async () => {
    const before = await getRecord<DailyRecord>(d, `daily:treasure:${today}`)
    const balance = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance
    await d.click('Уровень дня ✓')
    await d.waitText(head())
    await d.waitText('Повтор — без фишек и рекорда')
    const land = await d.eval<number[]>(TR_LAND)
    await digCell(d, land[0], 1)
    const record = await getRecord<DailyGame>(d, 'game:treasure')
    if (record?.state.daily?.counted !== false || record.state.daily.day !== today) throw new Error(`запись повтора: ${JSON.stringify(record?.state.daily)}`)
    if ((await d.eval<string>(TR_DUG)).split(' | ')[0] !== dugBefore.split(' | ')[0]) throw new Error('повтор — не та карта дня')
    await d.measure()
    await d.shot('day-46-den-povtor')
    await d.click('Новая карта')
    await d.click('Бросить')
    await d.waitText('Уровень дня ✓')
    const after = await getRecord<DailyRecord>(d, `daily:treasure:${today}`)
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`повтор переписал зачёт: ${JSON.stringify(after)}`)
    const now = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance
    if (now !== balance) throw new Error(`повтор изменил кошелёк: ${balance} → ${now}`)
    await choiceUntouched(d)
  })
  await screen('Уровень дня — полночь при открытой панели', size, async () => {
    await midnight(d)
  })
  await screen('Уровень дня — запись дня из хранилища', size, async () => {
    const put = `Потехе час · Кладоискатель · ${dayShown(today)} · 9 ходов (норма 11)`
    await putRecord(d, `daily:treasure:${today}`, { at: Date.now(), line: put })
    await d.reload()
    await d.waitText('Уровень дня ✓')
    await sharedWith(d, put)
    await d.measure()
  })
  await dailyRoll(d, size, today)
}

type DailyRoll = { stake: number; state: { seed: number; bonuses: boolean; daily?: { day: string; counted: boolean } } } | null

// Гамма с главной — и «Ночь» (у неё атрибута data-theme нет, pickTheme её не дождётся)
async function pickAnyTheme(d: Device, id: Theme, label: string): Promise<void> {
  if (id !== 'night') return pickTheme(d, id, label)
  await d.click('Настройки')
  await d.waitText('Оформление')
  await d.click(label)
  await waitTrue(d, `!document.documentElement.hasAttribute('data-theme')`, 'гамма «Ночь»')
  await d.click('← Главная')
  await d.waitText('Кладоискатель')
}

// Кнопка «Уровень дня» / «Уровень дня ✓» на экране «Катись, фишка» нажимается (зачёт прочитан)
const rollDailyReady = (d: Device, text: string) =>
  waitTrue(d, `[...document.querySelectorAll('.roll-card button')].some((b) => b.innerText.trim() === ${JSON.stringify(text)} && !b.disabled)`, `кнопка «${text}»`)

// Забег идёт: «Пауза» → «Закончить забег» → «Забег окончен» (банк — с карточки итога)
async function rollQuit(d: Device): Promise<number> {
  await d.click('Пауза')
  await d.waitText('Забег на паузе')
  await d.click('Закончить забег')
  await d.waitText('Забег окончен')
  await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Ещё забег' && !b.disabled)`, '«Ещё забег»')
  return Number(await d.eval<string>(`(/Банк: (\\d+)/.exec(document.querySelector('.roll-card').innerText) || [])[1] || 'NaN'`))
}

// «Катись, фишка» дня (#48): до забега «Уровень дня» над «Начать» → забег дня с подписью «Уровень дня · ДД.ММ»
// (запись забега: зерно дня, daily в зачёт; бонусы — по галочке) → «Закончить забег»: зачёт в daily:roll:<сегодня>
// строкой «… · банк N · правила N», «Поделиться» рядом с «Ещё забег» → «Уровень дня ✓» и «Поделиться» в трёх гаммах →
// запись дня putRecord (« · без бонусов», до Р-31 — без номера правил) — её строка как есть → повтор: подпись, запись без зачёта, кошелёк и зачёт прежние
async function dailyRoll(d: Device, size: Size, today: string): Promise<void> {
  const head = `Уровень дня · ${dayShown(today)}`
  const open = async () => {
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  }
  await screen('«Катись, фишка» дня — до забега', size, async () => {
    await open()
    await pickAnyTheme(d, 'night', 'Ночь')
    await openTile(d, 'Катись, фишка')
    await d.waitText('Уровень дня — одна трасса на всех в этот день')
    await rollDailyReady(d, 'Уровень дня')
    // «Уровень дня» — над «Начать»
    const above = await d.eval<boolean>(`(() => {
      const bs = [...document.querySelectorAll('.roll-card button')]
      const day = bs.find((b) => b.innerText.trim() === 'Уровень дня'), go = bs.find((b) => b.innerText.trim() === 'Начать')
      return !!day && !!go && day.getBoundingClientRect().bottom <= go.getBoundingClientRect().top
    })()`)
    if (!above) throw new Error('«Уровень дня» не над «Начать»')
    if (await d.eval<boolean>(`document.body.innerText.includes('Поделиться')`)) throw new Error('«Поделиться» до забега дня')
    await rollFits(d)
    await d.measure()
    await d.shot('night-47-den-katis-start')
  })
  let line = ''
  await screen('«Катись, фишка» дня — забег и итог в зачёт', size, async () => {
    const balance = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance ?? 0
    await d.click('Уровень дня')
    await d.waitText(head)
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    if (await d.eval<boolean>(`document.body.innerText.includes('Повтор — без фишек')`)) throw new Error('у забега в зачёт подпись повтора')
    await sleep(800)
    await rollFits(d)
    await d.shot('night-48-den-katis-zabeg')
    const record = await getRecord<DailyRoll>(d, 'game:roll')
    const s = record?.state
    if (!s || s.seed !== daySeed(today, 'roll') || s.daily?.day !== today || s.daily.counted !== true) throw new Error(`запись забега дня: ${JSON.stringify(s)}`)
    if (s.bonuses !== true) throw new Error('забег дня не по галочке «Бонусы» (по умолчанию включена)')
    const bank = await rollQuit(d)
    await d.waitText(head)
    await d.waitText('Поделиться')
    const daily = await getRecord<DailyRecord>(d, `daily:roll:${today}`)
    line = daily?.line ?? ''
    if (!daily || !Number.isInteger(daily.at) || line !== `Потехе час · Катись, фишка · ${dayShown(today)} · банк ${bank} · правила ${ROLL_RULES}`) throw new Error(`зачёт дня: ${JSON.stringify(daily)}, банк ${bank}`)
    // «Поделиться» — рядом с «Ещё забег», в одном ряду
    const row = await d.eval<string[]>(`(() => {
      const share = [...document.querySelectorAll('.roll-card button')].find((b) => b.innerText.trim() === 'Поделиться')
      return share ? [...share.parentElement.querySelectorAll('button')].map((b) => b.innerText.trim()) : []
    })()`)
    if (JSON.stringify(row) !== JSON.stringify(['Ещё забег', 'Поделиться'])) throw new Error(`ряд «Поделиться»: ${JSON.stringify(row)}`)
    const now = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance
    if (now !== balance + rollReward(bank)) throw new Error(`кошелёк ${balance} → ${now}, банк ${bank}`)
    if ((await getRecord<DailyRoll>(d, 'game:roll')) !== null) throw new Error('после итога осталась запись забега')
    await d.measure()
    await d.shot('night-49-den-katis-itog')
    await sharedWith(d, line)
  })
  for (const [id, label] of THEMES) {
    await screen(`«Катись, фишка» дня — сыгран, гамма ${label}`, size, async () => {
      await open()
      await pickAnyTheme(d, id, label)
      await openTile(d, 'Катись, фишка')
      await rollDailyReady(d, 'Уровень дня ✓')
      await d.waitText('Поделиться')
      await d.measure()
      await d.shot(`${id}-50-den-katis-sygran`)
    })
  }
  await screen('«Катись, фишка» дня — запись дня из хранилища', size, async () => {
    const put = `Потехе час · Катись, фишка · ${dayShown(today)} · банк 340 · без бонусов`
    await putRecord(d, `daily:roll:${today}`, { at: Date.now(), line: put })
    await d.reload() // экран игры — по адресу страницы, после перезагрузки тот же
    await d.waitText('Уровень дня — одна трасса на всех в этот день')
    await rollDailyReady(d, 'Уровень дня ✓')
    await sharedWith(d, put)
    await d.measure()
    await midnight(d)
  })
  await screen('«Катись, фишка» дня — повтор без зачёта', size, async () => {
    const before = await getRecord<DailyRecord>(d, `daily:roll:${today}`)
    const balance = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance
    await d.click('Уровень дня ✓')
    await d.waitText(head)
    await d.waitText('Повтор — без фишек и рекорда')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    const record = await getRecord<DailyRoll>(d, 'game:roll')
    if (record?.state.seed !== daySeed(today, 'roll') || record.state.daily?.counted !== false || record.state.daily.day !== today) {
      throw new Error(`запись повтора: ${JSON.stringify(record?.state)}`)
    }
    await sleep(500)
    await d.shot('day-51-den-katis-povtor')
    await rollQuit(d)
    await d.waitText('Повтор — без фишек и рекорда')
    const text = await d.eval<string>(`document.querySelector('.roll-card').innerText`)
    if (text.includes('→ в кошелёк') || /Рекорд (с|без) бонусов!/.test(text)) throw new Error(`итог повтора: ${text}`)
    const after = await getRecord<DailyRecord>(d, `daily:roll:${today}`)
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`повтор переписал зачёт: ${JSON.stringify(after)}`)
    const now = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance
    if (now !== balance) throw new Error(`повтор изменил кошелёк: ${balance} → ${now}`)
    await d.measure()
  })
}

// Архипелаг на экране: суша (клетки-кнопки до первой раскопки) — не меньше двух связных частей по восьми соседям;
// в каждой — ровно один причал со значком внутри клетки и словом «причал» в подписи
async function archipelagoOk(d: Device, cols: number, rows: number): Promise<void> {
  await d.eval('document.fonts.ready')
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    const cells = [...document.querySelectorAll('.tr-map .tr-cell')]
    const land = cells.map((c) => c.matches('button'))
    const part = new Array(land.length).fill(-1)
    let parts = 0
    for (let c = 0; c < land.length; c++) {
      if (!land[c] || part[c] >= 0) continue
      const queue = [c]
      part[c] = parts
      while (queue.length) {
        const cell = queue.pop()
        const x = cell % ${cols}, y = Math.floor(cell / ${cols})
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, n = ny * ${cols} + nx
          if (nx < 0 || nx >= ${cols} || ny < 0 || ny >= ${rows} || !land[n] || part[n] >= 0) continue
          part[n] = parts
          queue.push(n)
        }
      }
      parts++
    }
    if (parts < 2) out.push('частей суши ' + parts + ', а не две и больше')
    const piers = cells.map((c, i) => (c.classList.contains('pier') ? i : -1)).filter((i) => i >= 0)
    for (let p = 0; p < parts; p++) {
      const own = piers.filter((i) => part[i] === p)
      if (own.length !== 1) out.push('на острове ' + (p + 1) + ' причалов ' + own.length)
    }
    for (const i of piers) {
      const cell = cells[i]
      const icon = cell.querySelector('.tr-pier')
      if (!(cell.getAttribute('aria-label') || '').includes('причал')) out.push('«' + cell.getAttribute('aria-label') + '»: нет слова «причал»')
      if (!icon || icon.offsetParent === null && icon.getBoundingClientRect().width === 0) { out.push('клетка ' + i + ': нет значка причала'); continue }
      const box = cell.getBoundingClientRect(), r = icon.getBoundingClientRect()
      if (r.width < 8 || r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5) out.push('клетка ' + i + ': значок причала не в клетке')
    }
    return out
  })()`)
  if (problems.length) throw new Error(`архипелаг ${cols}×${rows} при окне ${await d.eval<number>('innerWidth')} px:\n  ${problems.join('\n  ')}`)
}

// Партия «Кладоискателя» для снимка подсказок: средняя карта, мины «мало», зерно подобрано тестом
// (src/games/treasure/island.test.ts, «партии сценария снимков»): раскопки решателя — золотые «до клада 4», пустые
// (одна у мины — немая), сундук, «мин рядом: 1». Версия правил — нынешняя (4, бонусы)
const TR_HINTS_STATE = {
  rules: 4,
  seed: 2480398522,
  first: 40,
  digs: [40, 24, 33, 36, 45, 46, 54],
  lives: 3,
  shovel: null,
  scans: [],
  mode: 'moves',
  cols: 9,
  rows: 9,
  treasures: 3,
  mines: 'few',
  helper: false,
  share: 0.08,
  marks: {},
  hints: 0,
  ms: 0,
}

// Подсказки на карте TR_HINTS_STATE: по одной в клетке — золотое, красное с миной, пусто; сундук; контраст
// чисел к своей клетке — от 3 : 1 (крупный текст, правило вёрстки 9)
async function trHintsOk(d: Device): Promise<void> {
  const labels = await d.eval<string>(TR_DUG)
  for (const want of ['до клада 4', 'мин рядом: 1', 'пусто — подсказки нет', 'клад найден']) {
    if (!labels.includes(want)) throw new Error(`на карте нет «${want}»: ${labels}`)
  }
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    // Только карта: клетки-образцы есть и в карточке «Правила» (Р-27)
    for (const c of document.querySelectorAll('.tr-map .tr-cell.dug')) {
      if (c.querySelectorAll('.tr-num, .tr-red').length > 1) out.push('«' + c.getAttribute('aria-label') + '»: два числа в клетке')
    }
    const rgb = (s) => (s.match(/[\\d.]+/g) || []).slice(0, 3).map(Number)
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    const empty = [...document.querySelectorAll('.tr-map .tr-cell.dug.empty')]
    if (empty.length < 3 || empty.some((c) => c.textContent.trim() !== '')) out.push('пустых клеток ' + empty.length + ' или в них текст')
    if (!document.querySelector('.tr-map .tr-cell.dug.near .tr-mine-dot')) out.push('у «мин рядом» нет значка мины')
    for (const n of document.querySelectorAll('.tr-map .tr-gold-num, .tr-map .tr-near-num')) {
      const cell = n.closest('.tr-cell')
      const k = ratio(rgb(getComputedStyle(n).color), rgb(getComputedStyle(cell).backgroundColor))
      if (k < 3) out.push('«' + cell.getAttribute('aria-label') + '»: контраст ' + k.toFixed(2))
    }
    return out
  })()`)
  if (problems.length) throw new Error(`подсказки: ${problems.join('; ')}`)
}

// Номер клетки карты, у которой есть класс
const trCellWith = (cls: string) => `[...document.querySelectorAll('.tr-map .tr-cell')].findIndex((c) => c.classList.contains(${JSON.stringify(cls)}))`

// Долгий тап по клетке: касание пальцем 0,7 с, отпустили — и «клик», как у телефона после касания
async function longPress(d: Device, cell: number): Promise<void> {
  await d.eval(`new Promise((resolve) => {
    const el = document.querySelector('.tr-map .tr-cell:nth-child(${cell + 1})')
    const opts = { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, pointerId: 7, button: 0 }
    el.dispatchEvent(new PointerEvent('pointerdown', opts))
    setTimeout(() => {
      el.dispatchEvent(new PointerEvent('pointerup', opts))
      el.click()
      resolve(true)
    }, 700)
  })`)
}

// Свернуть или развернуть приложение: document.hidden и событие visibilitychange, как у телефона
async function setHidden(d: Device, hidden: boolean): Promise<void> {
  await d.eval(`(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => ${JSON.stringify(hidden ? 'hidden' : 'visible')} })
    document.dispatchEvent(new Event('visibilitychange'))
  })()`)
}

// Время в шапке, секунд: «Время: 1:23» — 83
async function clockSeconds(d: Device): Promise<number> {
  const head = await d.eval<string>(`document.querySelector('.tr-bar').innerText`)
  const m = /Время: (\d+):(\d\d)/.exec(head)
  if (!m) throw new Error(`в шапке нет времени: ${head}`)
  return Number(m[1]) * 60 + Number(m[2])
}

type TreasureFull = {
  stake: number
  state: { seed: number; digs: number[]; mode: string; cols: number; rows: number; treasures: number; mines: string; helper: boolean; marks: Record<string, string>; hints: number; ms: number }
} | null

// «Кладоискатель», выбор карты (Р-22): большая 12×16, 5 кладов, мины «много», «Помощник» → замер клеток ≥ 24 px на
// 320, 360, 390 → первая раскопка и три «Подсказки» (+2 хода каждая, клетка решателя) → затемнение видно → долгий
// тап — меню пометок, не копает → «Мина» — касание не копает → перезагрузка: те же пометки и ходы → «Новая карта» —
// подтверждение, партия проиграна → «На время»: секундомер с первой раскопки, «Подсказка» +15 с, свернули — стоит →
// бонусы (Р-23 п. 3) по записи партии: значки и стрелка компаса, кнопки «Лопата» и «Миноискатель» → «Лопата: 3», мина
// под ней обезврежена (жизни целы, «Лопата: 2») → «Миноискатель»: «Отмена», касание клетки — мины вокруг обведены →
// перезагрузка — то же; «Клуб» и «День»
async function treasureChoices(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  let movesText = 'Ходов: 10 · норма' // после подсказок — «Ходов: N · норма» по их числу
  await screen('Кладоискатель — большая карта с «Помощником»', size, async () => {
    await d.goto()
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await treasurePanel(d)
    await d.click('Большая 12×16')
    await d.waitText('не больше 10 кладов')
    // Выбор размера ставит кладов по умолчанию для него (Р-23): большая — 6; на одну меньше — 5
    await waitTrue(d, `document.querySelector('[aria-label="Кладов"] .tr-step-value')?.innerText.trim() === '6'`, 'кладов по умолчанию на большой — 6')
    await d.click('Малая 6×6')
    await waitTrue(d, `document.querySelector('[aria-label="Кладов"] .tr-step-value')?.innerText.trim() === '2'`, 'кладов по умолчанию на малой — 2')
    await d.click('Большая 12×16')
    await tap(d, 'button[aria-label="Кладов: меньше"]')
    await d.click('Много')
    await d.click('Помощник')
    await waitTrue(d, `[...document.querySelectorAll('label')].find((l) => l.innerText.trim() === 'Помощник').querySelector('input').checked`, 'галочка «Помощник»')
    await d.click('Начать')
    await d.waitText('Клады: 0 из 5')
    const choice = await treasureChoice(d)
    if (JSON.stringify(choice) !== JSON.stringify({ mode: 'moves', size: 'large', cols: 9, rows: 9, treasures: 5, mines: 'many', helper: true })) {
      throw new Error(`выбор в записи settings: ${JSON.stringify(choice)}`)
    }
    await measureTreasure(d, 12, 16)
    // Первая раскопка — суша ближе всех к середине карты; дальше — клетки «Подсказки»
    const land = await d.eval<number[]>(TR_LAND)
    const dist = (c: number) => Math.abs((c % 12) - 6) + Math.abs(Math.floor(c / 12) - 8)
    await digCell(d, [...land].sort((a, b) => dist(a) - dist(b))[0], 1)
    // Не меньше трёх подсказок; «Помощник» затемняет по золотым числам (Р-23) — подсказки, пока затемнение
    // не появится (не больше 12: золотых может не выпасть в первых раскопках)
    let hints = 0
    const darkNow = () => d.eval<number>(`document.querySelectorAll('.tr-map .tr-cell.dark').length`)
    while (hints < 3 || ((await darkNow()) === 0 && hints < 12)) {
      hints++
      await d.click('Подсказка (+2)')
      await waitTrue(d, `${trCellWith('hinted')} >= 0`, `клетка подсказки ${hints}`)
      const record = await getRecord<TreasureFull>(d, 'game:treasure')
      if (record?.state.hints !== hints) throw new Error(`подсказок в записи ${record?.state.hints}, а не ${hints}`)
      const hinted = await d.eval<number>(trCellWith('hinted'))
      await digCell(d, hinted, hints + 1)
      if ((await d.eval<number>(trCellWith('hinted'))) >= 0) throw new Error('подсказка не погасла после раскопки')
    }
    // Ходов: раскопки (подсказка ведёт в клетку без мины) и подсказки × 2
    movesText = `Ходов: ${1 + hints + 2 * hints} · норма`
    const head = await d.eval<string>(`document.querySelector('.tr-bar').innerText`)
    if (!new RegExp(`${movesText} \\d+`).test(head)) throw new Error(`шапка после ${hints} подсказок: ${head}`)
    if ((await darkNow()) === 0) throw new Error('«Помощник» ничего не затемнил')
    await d.waitText('«Помощник»: тёмные клетки')
    await measureTreasure(d, 12, 16)
    await d.shot('night-25-klad-pomoshnik')
  })
  let marked = -1
  await screen('Кладоискатель — меню пометок', size, async () => {
    const before = (await getRecord<TreasureFull>(d, 'game:treasure'))?.state.digs.length
    const land = await d.eval<number[]>(TR_LAND)
    marked = land[land.length - 1]
    await longPress(d, marked)
    await d.waitText('Пометка · клетка')
    for (const text of ['Тут нет', 'Возможно тут', 'Мина', 'Снять']) await d.waitText(text)
    await sleep(300)
    const after = (await getRecord<TreasureFull>(d, 'game:treasure'))?.state.digs.length
    if (after !== before) throw new Error(`долгий тап копнул: раскопок ${before} → ${after}`)
    if (!(await d.eval<boolean>(`document.querySelector('.tr-map .tr-cell:nth-child(${marked + 1})').matches('button')`))) throw new Error('клетка долгого тапа раскопана')
    await d.measure()
    await d.shot('night-26-klad-pometki')
    // «Назад» телефона закрывает меню, а не экран; «Отмена» — тоже, и лишнего шага истории не остаётся
    for (const how of ['Назад', 'Отмена']) {
      if (how === 'Назад') await d.eval('history.back()')
      else await d.click(how)
      await waitTrue(d, `!document.querySelector('.tr-modal') && !history.state?.trMenu`, `«${how}» закрывает меню пометок`)
      await d.waitText(movesText)
      await longPress(d, marked)
      await d.waitText('Пометка · клетка')
    }
    await d.click('Мина')
    await waitTrue(d, `!document.querySelector('.tr-modal')`, 'меню закрылось')
    await waitTrue(d, `document.querySelector('.tr-map .tr-cell:nth-child(${marked + 1})').dataset.mark === 'mine'`, 'пометка «Мина» на клетке')
    const record = await getRecord<TreasureFull>(d, 'game:treasure')
    if (record?.state.marks[String(marked)] !== 'mine') throw new Error(`пометки в записи: ${JSON.stringify(record?.state.marks)}`)
    // Касание клетки с «Миной» не копает
    await tap(d, `.tr-map .tr-cell:nth-child(${marked + 1})`)
    await sleep(500)
    if ((await getRecord<TreasureFull>(d, 'game:treasure'))?.state.digs.length !== before) throw new Error('клетка с пометкой «Мина» раскопалась')
    await d.waitText(movesText)
    await treasureMapOk(d, 12, 16)
    await d.shot('night-26-klad-mina')
  })
  await screen('Кладоискатель — «Помощник» в гамме «День»', size, async () => {
    await d.click('← Игры')
    await d.waitText('партия не закончена')
    await pickTheme(d, 'day', 'День')
    await openTile(d, 'Кладоискатель')
    await d.waitText(movesText)
    await d.shot('day-25-klad-pomoshnik')
    await d.click('← Игры')
    await d.click('Настройки')
    await d.waitText('Оформление')
    await d.click('Ночь')
    await waitTrue(d, `(document.documentElement.dataset.theme ?? 'night') === 'night'`, 'гамма «Ночь»')
    await d.click('← Главная')
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
  })
  await screen('Кладоискатель — перезагрузка: пометки и ходы те же', size, async () => {
    await d.reload()
    await d.waitText(movesText)
    await waitTrue(d, `document.querySelector('.tr-map .tr-cell:nth-child(${marked + 1})')?.dataset.mark === 'mine'`, 'пометка «Мина» после перезагрузки')
    if ((await d.eval<number>(`document.querySelectorAll('.tr-map .tr-cell.dark').length`)) === 0) throw new Error('после перезагрузки «Помощник» не затемняет')
  })
  await screen('Кладоискатель — «Новая карта» посреди партии', size, async () => {
    await d.click('Новая карта')
    await d.waitText('Бросить карту?')
    await d.measure()
    await d.click('Бросить')
    await treasurePanel(d)
    if ((await getRecord<TreasureFull>(d, 'game:treasure')) !== null) throw new Error('брошенная партия осталась в записи')
    const stats = await getRecord<{ played: number; best?: Record<string, number> } | null>(d, 'stats:treasure')
    if (stats?.played !== 1 || stats.best) throw new Error(`брошенная партия — не проигрыш: ${JSON.stringify(stats)}`)
    const balance = (await getRecord<{ balance: number } | null>(d, 'wallet'))?.balance ?? 1000
    if (balance !== 1000) throw new Error(`за брошенную партию — фишки: ${balance}`)
  })
  await screen('Кладоискатель — «На время»', size, async () => {
    // Панель помнит выбор: большая, «Помощник»
    await waitTrue(d, `document.querySelector('button[aria-pressed="true"]') && [...document.querySelectorAll('button[aria-pressed="true"]')].some((b) => b.innerText.trim() === 'Большая 12×16')`, 'выбор «Большая» помнится')
    await d.click('На время')
    await d.click('Средняя 9×9')
    await d.click('Начать')
    await d.waitText('Время: 0:00')
    await d.waitText('Секундомер пойдёт с неё')
    await sleep(1500)
    if ((await clockSeconds(d)) !== 0) throw new Error('секундомер пошёл до первой раскопки')
    const land = await d.eval<number[]>(TR_LAND)
    const dist = (c: number) => Math.abs((c % 9) - 4) + Math.abs(Math.floor(c / 9) - 4)
    await digCell(d, [...land].sort((a, b) => dist(a) - dist(b))[0], 1)
    await sleep(2600)
    const running = await clockSeconds(d)
    if (running < 2 || running > 4) throw new Error(`через 2,6 с после раскопки на секундомере ${running} с`)
    await d.click('Подсказка (+15 с)')
    await waitTrue(d, `${trCellWith('hinted')} >= 0`, 'клетка подсказки')
    const withHint = await clockSeconds(d)
    if (withHint < running + 15) throw new Error(`подсказка не прибавила 15 с: ${running} → ${withHint}`)
    // Свернули — секундомер стоит, время в записи; вернулись — идёт дальше
    await setHidden(d, true)
    const paused = await clockSeconds(d)
    await waitTrue(d, `new Promise((resolve) => {
      const open = indexedDB.open('potehe-chas', 1)
      open.onsuccess = () => {
        const req = open.result.transaction('kv', 'readonly').objectStore('kv').get('game:treasure')
        req.onsuccess = () => { open.result.close(); resolve((req.result?.state?.ms ?? 0) >= 2000) }
        req.onerror = () => resolve(false)
      }
      open.onerror = () => resolve(false)
    })`, 'секундомер в записи при сворачивании')
    await sleep(2500)
    if ((await clockSeconds(d)) !== paused) throw new Error(`свёрнуто — секундомер идёт: ${paused} → ${await clockSeconds(d)}`)
    await setHidden(d, false)
    await sleep(1600)
    if ((await clockSeconds(d)) <= paused) throw new Error('развернули — секундомер стоит')
    const record = await getRecord<TreasureFull>(d, 'game:treasure')
    if (record?.state.mode !== 'time' || record.state.hints !== 1) throw new Error(`запись «на время»: ${JSON.stringify(record?.state)}`)
    await measureTreasure(d)
    await d.shot('night-27-klad-na-vremya')
    // Перезагрузка — секундомер с того же времени, а не с последней записи (подмену document.hidden — убрать)
    await d.eval('delete document.hidden; delete document.visibilityState')
    const shown = await clockSeconds(d)
    if (shown < paused + 2) throw new Error(`секундомер до перезагрузки ${shown} с, а в записи уже ${paused} с — замер ничего не покажет`)
    await d.reload()
    await d.waitText('Время: ')
    const reloaded = await clockSeconds(d)
    if (reloaded < shown || reloaded > shown + 4) throw new Error(`секундомер после перезагрузки ${reloaded} с, а был ${shown} с`)
  })
  await screen('Кладоискатель — бонусы: значки, компас, «Лопата» и «Миноискатель» в запасе', size, async () => {
    // Партия по подобранному зерну (TR_BONUS_STATE): найдены «Компас», «Миноискатель» и последней — «Лопата»
    // Запись — с главной: партия «на время», уходя с экрана, пишет себя поверх
    await d.goto()
    await d.waitText('партия не закончена')
    await putRecord(d, 'game:treasure', { stake: 0, state: TR_BONUS_STATE })
    await d.reload()
    await d.waitText('Кладоискатель')
    await openTile(d, 'Кладоискатель')
    await d.waitText('Ходов: 4 · норма ')
    await d.waitText('Найдена «Лопата» — включите, когда нужно')
    await d.waitText('Компас: клад на ')
    await trBonusesOk(d)
    for (const label of ['Лопата', 'Миноискатель']) {
      if (!(await d.eval<boolean>(`[...document.querySelectorAll('.choices button')].some((b) => b.innerText.trim() === ${JSON.stringify(label)})`))) {
        throw new Error(`нет кнопки «${label}» в запасе`)
      }
    }
    await measureTreasure(d, 12, 16)
    await d.shot('night-31-klad-bonusy')
  })
  await screen('Кладоискатель — «Лопата»: мина обезврежена', size, async () => {
    await d.click('Лопата')
    await waitTrue(d, `/Лопата: 3/.test(document.querySelector('.tr-bar').innerText)`, '«Лопата: 3» в шапке')
    if ((await getRecord<TreasureFull & { state: { shovel: number | null } }>(d, 'game:treasure'))?.state.shovel !== 4) throw new Error('включённая лопата не в записи')
    // Мина под защищённой раскопкой — обезврежена: жизни целы, штрафа нет (5 раскопок — 5 ходов)
    await digCell(d, TR_BONUS_MINE, 5)
    await d.waitText('Лопата: мина обезврежена')
    await waitTrue(d, `document.querySelector('.tr-map .tr-cell:nth-child(${TR_BONUS_MINE + 1})').classList.contains('defused')`, 'клетка «обезврежена»')
    if ((await d.eval<number>('document.querySelectorAll(".tr-lives .tr-heart:not(.lost)").length')) !== 3) throw new Error('обезвреженная мина отняла жизнь')
    await d.waitText('Ходов: 5 · норма ')
    await waitTrue(d, `/Лопата: 2/.test(document.querySelector('.tr-bar').innerText)`, '«Лопата: 2» в шапке')
  })
  await screen('Кладоискатель — «Миноискатель»: мины вокруг клетки обведены', size, async () => {
    await d.click('Миноискатель')
    await d.waitText('Коснитесь клетки')
    await d.measure()
    // «Отмена» до касания — бонус остался в запасе
    await d.click('Отмена')
    await waitTrue(d, `!document.body.innerText.includes('Коснитесь клетки')`, 'выбор клетки закрыт')
    await d.click('Миноискатель')
    await d.waitText('Коснитесь клетки')
    await tap(d, `.tr-map .tr-cell:nth-child(${TR_BONUS_SCAN + 1})`)
    await waitTrue(d, `document.querySelectorAll('.tr-map .tr-cell.detected').length === ${TR_BONUS_DETECTED.length}`, 'мины миноискателя обведены')
    const detected = await d.eval<number[]>(trCellsWith('detected'))
    if (detected.join() !== TR_BONUS_DETECTED.join()) throw new Error(`обведены ${detected.join()}, а не ${TR_BONUS_DETECTED.join()}`)
    const record = await getRecord<TreasureFull & { state: { scans: number[] } }>(d, 'game:treasure')
    if (record?.state.scans.join() !== String(TR_BONUS_SCAN) || record.state.digs.length !== 5) throw new Error(`запись после миноискателя: ${JSON.stringify(record?.state)}`)
    if (await d.eval<boolean>(`[...document.querySelectorAll('.choices button')].some((b) => b.innerText.trim() === 'Миноискатель')`)) throw new Error('миноискатель остался в запасе')
    await trBonusesOk(d)
    await measureTreasure(d, 12, 16)
    await d.shot('night-31-klad-bonusy-deystvie')
  })
  await screen('Кладоискатель — бонусы после перезагрузки и в гаммах', size, async () => {
    await d.reload()
    await d.waitText('Ходов: 5 · норма ')
    await waitTrue(d, `/Лопата: 2/.test(document.querySelector('.tr-bar').innerText)`, '«Лопата: 2» после перезагрузки')
    if ((await d.eval<number[]>(trCellsWith('detected'))).join() !== TR_BONUS_DETECTED.join()) throw new Error('после перезагрузки обводка другая')
    for (const [id, label] of THEMES.slice(1)) {
      await d.click('← Игры')
      await pickTheme(d, id, label)
      await openTile(d, 'Кладоискатель')
      await d.waitText('Ходов: 5 · норма ')
      await trBonusesOk(d)
      await d.shot(`${id}-31-klad-bonusy-deystvie`)
    }
  })
}

// Номера клеток карты с классом
const trCellsWith = (cls: string) =>
  `[...document.querySelectorAll('.tr-map .tr-cell')].map((c, i) => (c.classList.contains(${JSON.stringify(cls)}) ? i : -1)).filter((i) => i >= 0)`

// Партия «Кладоискателя» с бонусами (Р-23 п. 3): большая карта, 6 кладов, мины «мало»; зерно подобрано тестом
// (src/games/treasure/island.test.ts, «партии сценария снимков»): раскопки — первая 81, «Компас» 151,
// «Миноискатель» 19, «Лопата» 16; мина TR_BONUS_MINE — под лопату, миноискатель на TR_BONUS_SCAN обводит
// TR_BONUS_DETECTED (нераскопанные мины вокруг)
const TR_BONUS_STATE = {
  rules: 4,
  seed: 3327283414,
  first: 81,
  digs: [81, 151, 19, 16],
  lives: 3,
  shovel: null,
  scans: [],
  mode: 'moves',
  cols: 12,
  rows: 16,
  treasures: 6,
  mines: 'few',
  helper: false,
  share: 0.08,
  marks: {},
  hints: 0,
  ms: 0,
}
const TR_BONUS_MINE = 15
const TR_BONUS_SCAN = 27
const TR_BONUS_DETECTED = [14, 28]

// Значки бонусов на карте: в каждой раскопанной клетке бонуса — значок в клетке, у компаса — стрелка;
// подпись клетки называет бонус; значок виден (не нулевой) и контраст его линии к раскопке — от 3 : 1
async function trBonusesOk(d: Device): Promise<void> {
  await d.eval('document.fonts.ready')
  const problems = await d.eval<string[]>(`(() => {
    const out = []
    const cells = [...document.querySelectorAll('.tr-map .tr-cell.dug.bonus')]
    if (cells.length !== 3) out.push('клеток с бонусом ' + cells.length + ', а не 3')
    const rgb = (s) => (s.match(/[\\d.]+/g) || []).slice(0, 3).map(Number)
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    for (const c of cells) {
      const icon = c.querySelector('.tr-bonus')
      const label = c.getAttribute('aria-label') || ''
      if (!icon) { out.push('«' + label + '»: нет значка'); continue }
      const r = icon.getBoundingClientRect()
      if (r.width < 8) out.push('«' + label + '»: значок ' + r.width.toFixed(1) + ' px')
      if (!/«(Лопата|Миноискатель|Компас|Сердце)»/.test(label)) out.push('«' + label + '»: бонус не назван')
      const k = ratio(rgb(getComputedStyle(icon).stroke), rgb(getComputedStyle(c).backgroundColor))
      if (k < 3) out.push('«' + label + '»: контраст значка ' + k.toFixed(2))
    }
    if (!document.querySelector('.tr-map .tr-bonus-compass .tr-bonus-needle')) out.push('у компаса нет стрелки')
    return out
  })()`)
  if (problems.length) throw new Error(`бонусы: ${problems.join('; ')}`)
}

// ─── «Катись, фишка» (Р-09) ───────────────────────────────────────────────────

// Незаконченные забеги (запись 'game:roll', формат — 02-Архитектура, «Модель») — от бота на нынешних правилах: журналы
// нажатий здесь не зашиты, после смены трассы или шага сценарий сам находит годные (Р-31). Ожидаемые банк,
// несданное, номинал и остаток щита — из состояния правил
type RollGame = typeof import('../src/games/roll/bot.ts') &
  typeof import('../src/games/roll/records.ts') &
  typeof import('../src/games/roll/rules.ts') &
  typeof import('../src/games/roll/track.ts') &
  typeof import('../src/games/roll/view.ts')
type RollState = import('../src/games/roll/rules.ts').RollState
type RollLog = import('../src/games/roll/rules.ts').RollLog
type RollSave = { saved: import('../src/games/roll/rules.ts').SavedRoll; state: RollState }

const ROLL_SAVE_SEED = 777 // с какого зерна искать
const ROLL_SAVE_SEEDS = 60 // сколько зёрен перебрать
const ROLL_SAVE_SECONDS = 150 // сколько играет бот
// Пауза из записи: без нажатий авария — не раньше и не позже стольких шагов
const ROLL_CRASH_FROM = 1.5 * ROLL_STEPS_PER_SECOND
const ROLL_CRASH_TO = 6 * ROLL_STEPS_PER_SECOND
// Щит из записи: куплен столько шагов назад; без нажатий жива не меньше — успеть замер, снимок и «Паузу»
const ROLL_SHIELD_AGO = 20
const ROLL_SHIELD_ALIVE = 6 * ROLL_STEPS_PER_SECOND

// Правила и бот игры для Node: модули игры импортируют соседей без расширения, поэтому — сборкой Vite (SSR) во
// временную папку
async function loadRollGame(): Promise<RollGame> {
  const dir = await mkdtemp(join(tmpdir(), 'potehe-roll-'))
  const names = ['bot', 'records', 'rules', 'track', 'view']
  try {
    await build({
      configFile: false,
      publicDir: false,
      logLevel: 'warn',
      build: {
        ssr: true,
        outDir: dir,
        emptyOutDir: true,
        rollupOptions: {
          input: Object.fromEntries(names.map((name) => [name, join(process.cwd(), 'src', 'games', 'roll', `${name}.ts`)])),
          output: { entryFileNames: '[name].mjs', chunkFileNames: 'chunk-[name]-[hash].mjs' },
        },
      },
    })
    const modules = await Promise.all(names.map((name) => import(pathToFileURL(join(dir, `${name}.mjs`)).href)))
    return Object.assign({}, ...modules) as RollGame
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// Сколько шагов фишка проживёт без нажатий (не больше limit)
function rollIdle(g: RollGame, state: RollState, track: ReturnType<RollGame['makeTrack']>, limit: number): number {
  let s = state
  let k = 0
  while (k < limit && s.status === 'play') {
    s = g.step(s, [], track)
    k++
  }
  return s.status === 'play' ? limit : k
}

// Первый годный миг забега бота: зёрна по порядку, шаги по порядку; фишка катится по опоре, палец отпущен.
// pick — запись из состояния и журнала до него или null (не годится)
function findRollSave(
  g: RollGame,
  bonuses: boolean,
  what: string,
  pick: (state: RollState, log: RollLog, track: ReturnType<RollGame['makeTrack']>) => RollSave | null,
  line: import('../src/games/roll/bot.ts').BotLine = 'table', // «вверх» (Р-33) меняет с ROLL_BOT_CASH_UP, «вниз» (Р-34) — как «стол»
): RollSave {
  for (let seed = ROLL_SAVE_SEED; seed < ROLL_SAVE_SEED + ROLL_SAVE_SEEDS; seed++) {
    const track = g.makeTrack(seed, bonuses)
    const run = g.runBot(seed, track, ROLL_SAVE_SECONDS, ROLL_SAVE_SECONDS, bonuses, line === 'up' ? ROLL_BOT_CASH_UP : ROLL_BOT_CASH, line)
    let s = g.startRun(seed, bonuses)
    let k = 0
    while (s.steps < run.state.steps && s.status === 'play') {
      const from = k
      while (k < run.log.length && run.log[k][0] === s.steps) k++
      s = g.step(s, run.log.slice(from, k).map(([, e]) => e), track)
      if (s.status !== 'play' || !s.onGround || s.holding || s.flat > 0) continue
      const found = pick(s, run.log.slice(0, k), track)
      if (!found) continue
      if (JSON.stringify(g.parseRoll(found.saved)?.state) !== JSON.stringify(found.state)) throw new Error(`${what}: запись не переигрывается в то же состояние`)
      return found
    }
  }
  throw new Error(`${what}: у бота нет такого мига на ${ROLL_SAVE_SEEDS} зёрнах — поправьте условия поиска в scripts/shots.ts`)
}

// Сколько секунд пути до ближайшего тумана впереди в этом куске и следующем (нет — null)
function rollToFog(g: RollGame, s: RollState, track: ReturnType<RollGame['makeTrack']>): number | null {
  const i = track.indexAt(s.x)
  for (const k of [i, i + 1]) {
    const fog = track.piece(k).fog
    if (fog && track.start(k) + fog.x0 > s.x) return (track.start(k) + fog.x0 - s.x) / g.speedOf(s)
  }
  return null
}

// Записи: paused — без бонусов, есть банк (в кошелёк придёт хоть одна фишка), номинал не «5», без нажатий скоро
// авария; shield — с бонусами, куплен «Щит», есть заряд двойного прыжка и на «Перо» хватает. Туман (Р-32), номинал
// «100»: ahead — туман ещё не в кадре, знак «%»; enter — вот-вот въедет, без нажатий жива ещё 2,5 с; inside — в тумане,
// часть съедена, впереди в тумане стоит преграда. Полка (Р-33), всё на пределе скорости и с номиналом «25»: shelf — полка
// впереди, без горки; over — фишка на полке над туманом; hill — впереди полка с горкой; drop — на полке, спрыгнуть
// безопасно ещё полсекунды. Подвал (Р-34), фишка тяжёлая: crack и hatch — трещина и люк впереди, cellar — внизу, впереди
// преграды обоих этажей, exit — на пандусе (всё на пределе скорости); strike — у самой трещины, проломить можно ещё полсекунды.
// Монстры (Р-35): shadow — тень лопатки, chase — лопатка рядом, caught — только что догнала («−N»), crashed — разбилась
// наверху, фишка внизу; sign — кость скачет, ещё не в кадре, hopper — в кадре, bitten — только что задела («−10»).
// Против монстров (Р-36): safeAhead и decoyAhead — «Сейф» и «Фальшивка» на полке впереди, guards — действуют «Сейф» и
// «Фальшивка», guarded — «Сейф» действует, фишка в тумане
type RollSaves = {
  game: RollGame
  paused: RollSave
  shield: RollSave
  ahead: RollSave
  enter: RollSave
  inside: RollSave
  shelf: RollSave
  over: RollSave
  hill: RollSave
  drop: RollSave
  crack: RollSave
  hatch: RollSave
  cellar: RollSave
  exit: RollSave
  strike: RollSave
  shadow: RollSave
  chase: RollSave
  caught: RollSave
  crashed: RollSave
  sign: RollSave
  hopper: RollSave
  bitten: RollSave
  safeAhead: RollSave
  decoyAhead: RollSave
  guards: RollSave
  guarded: RollSave
}
let rollSavesOnce: Promise<RollSaves> | null = null
function rollSaves(): Promise<RollSaves> {
  rollSavesOnce ??= loadRollGame().then((game) => {
    const paused = findRollSave(game, false, 'забег на паузе', (state, log, track) => {
      if (rollReward(state.bank) < 1 || game.nominalOf(state.unbanked) === 5) return null
      const idle = rollIdle(game, state, track, ROLL_CRASH_TO + 1)
      return idle >= ROLL_CRASH_FROM && idle <= ROLL_CRASH_TO ? { saved: game.toSaved(state, log), state } : null
    })
    const shield = findRollSave(game, true, 'забег с щитом', (before, log, track) => {
      if (before.double < 1 || before.feather > 0 || before.magnet > 0 || !game.canBuy(before, 'shield')) return null
      if (game.nominalOf(before.unbanked - ROLL_PRICE.shield) === 5) return null
      let state = game.step(before, ['shield'], track)
      for (let k = 1; k < ROLL_SHIELD_AGO; k++) state = game.step(state, [], track)
      if (!game.canBuy(state, 'feather') || rollIdle(game, state, track, ROLL_SHIELD_ALIVE) < ROLL_SHIELD_ALIVE) return null
      return { saved: game.toSaved(state, [...log, [before.steps, 'shield']]), state }
    })
    const ahead = findRollSave(game, true, 'забег перед туманом', (state, log, track) => {
      const to = rollToFog(game, state, track)
      return state.unbanked >= 60 && to !== null && to > 1.3 && to < 1.9 ? { saved: game.toSaved(state, log), state } : null
    })
    const enter = findRollSave(game, true, 'забег у самого тумана', (state, log, track) => {
      const to = rollToFog(game, state, track)
      if (state.unbanked < 60 || to === null || to > 0.5) return null
      const alive = 2.5 * ROLL_STEPS_PER_SECOND
      return rollIdle(game, state, track, alive) >= alive ? { saved: game.toSaved(state, log), state } : null
    })
    const inside = findRollSave(game, true, 'забег в тумане', (state, log, track) => {
      const i = track.indexAt(state.x)
      const { fog, blocks } = track.piece(i)
      const lx = state.x - track.start(i)
      if (!fog || lx < fog.x0 + 2 || lx > fog.x1 - 4 || state.lost < 5 || state.unbanked < 60) return null
      return blocks.some((b) => b.x0 > lx + 2 && b.x1 < fog.x1) ? { saved: game.toSaved(state, log), state } : null
    })
    // Место у полки: кусок, где фишка, и от его начала — где она
    const near = (state: RollState, track: ReturnType<RollGame['makeTrack']>) => {
      const i = track.indexAt(state.x)
      return { ...track.piece(i), lx: state.x - track.start(i) }
    }
    const light = (state: RollState) => game.speedOf(state) > ROLL_SPEED_MAX - 0.2 && state.unbanked >= 20
    const before = (what: string, withHill: boolean) =>
      findRollSave(
        game,
        true,
        what,
        (state, log, track) => {
          const { shelf, ground, lx } = near(state, track)
          if (!shelf || !light(state) || lx < shelf.x0 - 7 || lx > shelf.x0 - 5) return null
          return ground.some((g) => g.y1 > 0) === withHill ? { saved: game.toSaved(state, log), state } : null
        },
        'up',
      )
    const shelf = before('забег перед полкой', false)
    const hill = before('забег перед полкой с горкой', true)
    const over = findRollSave(
      game,
      true,
      'забег на полке над туманом',
      (state, log, track) => {
        const { fog, lx } = near(state, track)
        return state.floor === 1 && fog && light(state) && lx > fog.x0 + 2 && lx < fog.x1 - 5 ? { saved: game.toSaved(state, log), state } : null
      },
      'up',
    )
    const drop = findRollSave(
      game,
      true,
      'забег на полке, откуда можно спрыгнуть',
      (state, log, track) => {
        const { shelf: at, lx } = near(state, track)
        if (state.floor !== 1 || !at || lx > at.x1 - 16) return null
        let s = state
        for (let k = 0; k < 40; k++) {
          // Клавишей и свайпом (прыжок, через несколько шагов — «лечь»)
          const key = game.step(s, ['lie'], track)
          let swipe = game.step(s, ['down'], track)
          for (let j = 0; j < 5; j++) swipe = game.step(swipe, [], track)
          swipe = game.step(swipe, ['lie'], track)
          for (const next of [key, swipe]) if (rollIdle(game, next, track, 90) < 90) return null
          s = game.step(s, [], track)
        }
        return { saved: game.toSaved(state, log), state }
      },
      'up',
    )
    // Подвал (Р-34): тяжёлая на пределе скорости
    const heavy = (state: RollState) => game.speedOf(state) > ROLL_SPEED_MAX - 0.2 && state.unbanked >= 60
    const entry = (what: string, hatch: boolean) =>
      findRollSave(
        game,
        true,
        what,
        (state, log, track) => {
          const { cellar, lx } = near(state, track)
          if (!cellar || cellar.entry.hatch !== hatch || !heavy(state) || state.y !== 0) return null
          return lx > cellar.entry.x0 - 4 && lx < cellar.entry.x0 - 2 ? { saved: game.toSaved(state, log), state } : null
        },
        'down',
      )
    const crack = entry('забег перед трещиной', false)
    const hatch = entry('забег перед люком', true)
    const cellar = findRollSave(
      game,
      true,
      'забег в подвале под преградой стола',
      (state, log, track) => {
        const { cellar: at, blocks, lx } = near(state, track)
        if (state.floor !== -1 || !at || at.entry.hatch || !heavy(state)) return null
        const seen = (b: { x0: number; x1: number }) => b.x0 > lx + 1.5 && b.x1 < lx + 13.5
        return at.blocks.some(seen) && blocks.some(seen) ? { saved: game.toSaved(state, log), state } : null
      },
      'down',
    )
    const exit = findRollSave(
      game,
      true,
      'забег на пандусе',
      (state, log, track) => {
        const { cellar: at, lx } = near(state, track)
        return state.floor === -1 && at && heavy(state) && lx > at.ramp + 1 && lx < at.ramp + 3 ? { saved: game.toSaved(state, log), state } : null
      },
      'down',
    )
    const strike = findRollSave(
      game,
      true,
      'забег у трещины, которую можно проломить',
      (state, log, track) => {
        const { cellar: at, lx } = near(state, track)
        if (!at || at.entry.hatch || state.floor !== 0 || state.unbanked < 60 || lx > at.entry.x0 + 1 || lx < at.entry.x0 - 3) return null
        let s = state
        for (let k = 0; k < 40; k++) {
          s = game.step(s, [], track)
          if (s.x - track.start(track.indexAt(s.x)) < at.entry.x0) continue
          // Клавишами (пробел и сразу ↓) и свайпом (прыжок, через несколько шагов — «лечь»)
          const key = game.step(s, ['down', 'lie', 'up'], track)
          let swipe = game.step(s, ['down'], track)
          for (let j = 0; j < 8; j++) swipe = game.step(swipe, [], track)
          swipe = game.step(swipe, ['lie'], track)
          for (let j = 0; j < 20; j++) swipe = game.step(swipe, [], track)
          for (const next of [key, swipe]) if (next.floor !== -1 || rollIdle(game, next, track, 60) < 60) return null
        }
        return { saved: game.toSaved(state, log), state }
      },
      'down',
    )
    // Монстры (Р-35)
    const monster = (what: string, seen: (state: RollState, track: ReturnType<RollGame['makeTrack']>) => boolean, line: 'table' | 'down' = 'table') =>
      findRollSave(game, true, what, (state, log, track) => (seen(state, track) ? { saved: game.toSaved(state, log), state } : null), line)
    const shadow = monster('забег с тенью лопатки', (state) => (game.shovelShadow(state) ?? 0) > 0.8)
    // Без нажатий доживёт до касания лопатки и ещё секунду — для забега вживую
    const chase = monster('забег с лопаткой рядом', (state, track) => {
      if (state.shovel === 0 || game.shovelShadow(state) !== null || state.x - state.shovelX > 1.8) return false
      let s = state
      while (s.status === 'play' && s.shovel > 0) s = game.step(s, [], track)
      return s.eaten > state.eaten && rollIdle(game, s, track, ROLL_STEPS_PER_SECOND) >= ROLL_STEPS_PER_SECOND
    })
    const caught = monster('забег, где лопатка догнала', (state) => state.lost >= 30 && state.lostNote > 40 && state.fogTake === 0 && state.heavy < 20)
    const crashed = monster('забег, где лопатка разбилась', (state) => state.floor === -1 && state.wreck?.kind === 'shovel' && state.wreck.left > 50 && Math.abs(state.wreck.x - state.x) < 8, 'down')
    const hopping = (state: RollState, track: ReturnType<RollGame['makeTrack']>) => {
      const at = game.hopperAt(track, state)
      return at && state.floor === 0 && at.y >= 0 && state.unbanked >= 20 && state.unbanked < 60 ? at.x - state.x : null
    }
    const sign = monster('забег перед костью', (state, track) => (hopping(state, track) ?? 0) > 15)
    const hopper = monster('забег с костью в кадре', (state, track) => {
      const away = hopping(state, track)
      return away !== null && away > 3 && away < 6
    })
    const bitten = monster('забег, где кость задела', (state) => state.hopper > 0 && state.lost === 10 && state.lostNote > 40)
    // Против монстров (Р-36): фишка на полке, значок — в 4–7 диаметрах впереди
    const lying = (what: string, kind: 'safe' | 'decoy') =>
      findRollSave(
        game,
        true,
        what,
        (state, log, track) => {
          const { shelfFound, lx } = near(state, track)
          if (state.floor !== 1 || shelfFound?.kind !== kind || state.taken.includes(shelfFound.id)) return null
          return shelfFound.x - lx > 4 && shelfFound.x - lx < 7 ? { saved: game.toSaved(state, log), state } : null
        },
        'up',
      )
    const safeAhead = lying('забег с «Сейфом» на полке впереди', 'safe')
    const decoyAhead = lying('забег с «Фальшивкой» на полке впереди', 'decoy')
    // Без нажатий жива ещё 2,5 с — для забега вживую
    const guards = findRollSave(
      game,
      true,
      'забег с «Сейфом» и «Фальшивкой»',
      (state, log, track) => {
        if (state.safe < 6 * ROLL_STEPS_PER_SECOND || state.decoy < 1 || state.unbanked < 20) return null
        const alive = 2.5 * ROLL_STEPS_PER_SECOND
        return rollIdle(game, state, track, alive) >= alive ? { saved: game.toSaved(state, log), state } : null
      },
      'up',
    )
    const guarded = findRollSave(
      game,
      true,
      'забег в тумане под «Сейфом»',
      (state, log, track) => {
        const { fog, lx } = near(state, track)
        return state.safe > 0 && state.floor === 0 && fog && lx > fog.x0 + 4 && lx < fog.x1 - 2 && state.unbanked >= 20 ? { saved: game.toSaved(state, log), state } : null
      },
      'down',
    )
    const saves = {
      ...{ paused, shield, ahead, enter, inside, shelf, over, hill, drop, crack, hatch, cellar, exit, strike },
      ...{ shadow, chase, caught, crashed, sign, hopper, bitten, safeAhead, decoyAhead, guards, guarded },
    }
    for (const [name, { state }] of Object.entries(saves)) {
      console.log(`«Катись, фишка», запись ${name}: зерно ${state.seed}, шагов ${state.steps}, банк ${state.bank}, несданное ${state.unbanked}, съедено ${state.eaten}`)
    }
    return { game, ...saves }
  })
  return rollSavesOnce
}

// Строка паузы и счётчики над холстом для состояния (счётчики — как их отдаёт rollBar, с простыми пробелами)
const rollPauseText = (s: RollState) => `Забег на паузе · банк ${chips(s.bank)} · несданное ${chips(s.unbanked)}`
const rollCounters = (g: RollGame, s: RollState) => {
  const [num, den] = ROLL_CASH_RATE[g.nominalOf(s.unbanked)]
  const lost = s.lost > 0 ? ` −${s.lost}` : ''
  return `Несданное: ${s.unbanked}${lost} номинал ${g.nominalOf(s.unbanked)} · ×${String(num / den).replace('.', ',')}`
}

// Кнопки покупки на экране: надпись и нажимается ли
const rollBuyButtons = (d: Device) =>
  d.eval<{ text: string; disabled: boolean }[]>(
    `[...document.querySelectorAll('button.roll-buy')].filter((b) => b.offsetParent !== null).map((b) => ({ text: b.innerText.trim(), disabled: b.disabled }))`,
  )
// Значки бонусов над холстом (null — строки значков нет)
const rollBadges = (d: Device) =>
  d.eval<string[] | null>(`(() => {
    const row = document.querySelector('.roll-badges')
    return row ? [...row.querySelectorAll('.roll-badge')].map((b) => b.innerText.trim()) : null
  })()`)

// Забег с действующим щитом из записи: пауза (значки «Щит 3 с» и «Прыжок ×2») → «Продолжить» → отсчёт →
// забег: «Щит · 20» неактивна (щит действует), «Перо · 10» активна (несданного хватает), значок «Щит N с», снимок →
// «Пауза» — забег записан нынешней версией с бонусами
async function rollShield(d: Device, theme: Theme): Promise<void> {
  const { game, shield } = await rollSaves()
  await putRecord(d, 'game:roll', { stake: 0, state: shield.saved })
  await d.reload()
  await d.waitText('Катись, фишка')
  await openTile(d, 'Катись, фишка')
  await d.waitText(rollPauseText(shield.state))
  const bar = await rollBar(d)
  if (!bar.includes(rollCounters(game, shield.state))) throw new Error(`счётчики: «${bar}»`)
  const paused = await rollBadges(d)
  const left = `Щит ${Math.ceil(shield.state.shield / ROLL_STEPS_PER_SECOND)} с`
  if (!paused || !paused.includes(left) || !paused.includes('Прыжок ×2')) throw new Error(`значки на паузе: ${JSON.stringify(paused)}, а должно «${left}» и «Прыжок ×2»`)
  await rollPainted(d)
  await d.click('Продолжить')
  await waitTrue(d, `[...document.querySelectorAll('button.roll-buy-feather')].some((b) => !b.disabled)`, '«Перо · 10» активна после отсчёта')
  const buttons = await rollBuyButtons(d)
  const want = [
    { text: 'Щит · 20', disabled: true },
    { text: 'Перо · 10', disabled: false },
  ]
  if (JSON.stringify(buttons) !== JSON.stringify(want)) throw new Error(`кнопки покупки: ${JSON.stringify(buttons)}`)
  const badges = await rollBadges(d)
  if (!badges?.some((b) => /^Щит [123] с$/.test(b))) throw new Error(`значок щита: ${JSON.stringify(badges)}`)
  await d.shot(`${theme}-roll-06-bonusy`)
  await d.click('Пауза')
  await d.waitText('Забег на паузе')
  const saved = await getRecord<{ state: { rules: number; bonuses: boolean; steps: number } } | null>(d, 'game:roll')
  if (!saved || saved.state.rules !== ROLL_RULES || saved.state.bonuses !== true || saved.state.steps <= shield.saved.steps) {
    throw new Error(`на паузе забег с бонусами не записан: ${JSON.stringify(saved)}`)
  }
  await d.measure()
  await d.click('← Игры')
  await d.waitText('Кладоискатель')
}

// Холст во всю ширину колонки игры и не шире окна; кнопки под ним (замер вёрстки — d.measure); на 320, 360 и своей
async function rollFits(d: Device): Promise<void> {
  for (const width of fieldWidths(d)) {
    await d.setWidth(width)
    await d.fitsWidth()
    await d.layoutOk()
    const problems = await d.eval<string[]>(`(() => {
      const out = []
      const cv = document.querySelector('canvas.roll-canvas')
      if (!cv) return ['нет холста']
      const r = cv.getBoundingClientRect()
      const column = document.querySelector('h1').getBoundingClientRect()
      if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push('холст за краем окна: ' + Math.round(r.left) + '…' + Math.round(r.right))
      if (Math.abs(r.width - column.width) > 1) out.push('холст не во всю ширину колонки: ' + Math.round(r.width) + ' из ' + Math.round(column.width))
      if (r.height < 100) out.push('холст ниже 100 px: ' + Math.round(r.height))
      if (r.height > innerHeight) out.push('холст выше окна: ' + Math.round(r.height))
      if (Math.abs(r.height - r.width * ${ROLL_CANVAS_ASPECT}) > 1) out.push('высота холста ' + Math.round(r.height) + ', а не ' + ${ROLL_CANVAS_ASPECT} + ' ширины ' + Math.round(r.width))
      const dpr = devicePixelRatio || 1
      if (Math.abs(cv.width - Math.round(r.width * dpr)) > 1) out.push('холст нечёткий: ' + cv.width + ' точек на ' + Math.round(r.width) + ' px')
      const style = getComputedStyle(cv)
      if (style.touchAction !== 'none') out.push('у холста touch-action ' + style.touchAction)
      if (style.userSelect !== 'none' && style.webkitUserSelect !== 'none') out.push('холст выделяется')
      const bar = document.querySelector('.roll-bar').getBoundingClientRect()
      if (bar.bottom > r.top + 0.5) out.push('счётчики налезают на холст')
      for (const card of document.querySelectorAll('.roll-card')) {
        const edge = card.getBoundingClientRect()
        for (const b of card.querySelectorAll('button')) {
          const at = b.getBoundingClientRect()
          if (at.left < edge.left - 0.5 || at.right > edge.right + 0.5) out.push('«' + b.innerText.trim() + '» вышла из карточки')
        }
      }
      return out
    })()`)
    if (problems.length) throw new Error(`«Катись, фишка» при окне ${width} px:\n  ${problems.join('\n  ')}`)
  }
  await d.setWidth()
}

// Холст нарисован: не один цвет (стол, фишка, фон)
async function rollPainted(d: Device): Promise<void> {
  await waitTrue(
    d,
    `(() => {
      const cv = document.querySelector('canvas.roll-canvas')
      if (!cv || !cv.width) return false
      const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
      const seen = new Set()
      for (let i = 0; i < px.length; i += 4 * 97) seen.add(px[i] + ',' + px[i + 1] + ',' + px[i + 2])
      return seen.size > 5
    })()`,
    'холст нарисован',
  )
}

// Текст счётчиков над холстом
const rollBar = (d: Device) => d.eval<string>(`document.querySelector('.roll-bar').innerText.replace(/\\s+/g, ' ').trim()`)

// Забег на паузе из записи: положить запись, открыть игру — пауза, счётчики, строка паузы
async function rollPaused(d: Device): Promise<void> {
  const { game, paused } = await rollSaves()
  await putRecord(d, 'game:roll', { stake: 0, state: paused.saved })
  await d.reload()
  await d.waitText('Катись, фишка')
  await openTile(d, 'Катись, фишка')
  await d.waitText(rollPauseText(paused.state))
  const bar = await rollBar(d)
  if (!bar.includes(rollCounters(game, paused.state)) || !bar.includes(`Банк: ${chips(paused.state.bank).replace(/\s/g, ' ')}`)) throw new Error(`счётчики: «${bar}»`)
  await d.waitText('Продолжить')
  await d.waitText('Закончить забег')
  await d.waitText(`банк в кошелёк — ${rateWords(ROLL_BANK_RATE)}, несданное сгорит`)
  await rollPainted(d)
}

// «Продолжить» → отсчёт крупно поверх холста (с анимацией или без) → забег без нажатий до первой аварии →
// «Забег окончен», банк в кошелёк один к трём, рекорд — банк целиком в 'stats:roll' под ключом нынешних правил
// (Р-31); прежний рекорд old, если был, на месте
async function rollResume(d: Device, motion: boolean, before: number, old?: number): Promise<void> {
  const { game, paused } = await rollSaves()
  const { bank, unbanked } = paused.state
  const reward = rollReward(bank)
  await d.click('Продолжить')
  await d.waitFor('.roll-veil .roll-countdown')
  const count = await d.eval<{ text: string; animated: boolean }>(`(() => {
    const el = document.querySelector('.roll-veil .roll-countdown')
    return { text: el.innerText.trim(), animated: el.getAnimations().length > 0 }
  })()`)
  if (!/^[123]$/.test(count.text)) throw new Error(`отсчёт показывает «${count.text}»`)
  if (count.animated !== motion) throw new Error(motion ? 'у отсчёта нет анимации' : 'отсчёт с анимацией при «Уменьшить движение»')
  if (motion) await d.shot('night-roll-03-otschet', false)
  // Пока идёт отсчёт, «Разменять» не нажимается
  const cashOff = await d.eval<boolean>(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('Разменять')).disabled`)
  if (!cashOff) throw new Error('«Разменять» нажимается во время отсчёта')
  await d.waitText('Забег окончен')
  await d.waitText(`Банк: ${chips(bank)} → в кошелёк ${chips(reward)}`)
  // Сгорело — несданное на паузе и подобранное до аварии
  const burned = await d.eval<string>(`(/Сгорело несданного: (\\d+)/.exec(document.body.innerText) || [])[1] || ''`)
  if (!(Number(burned) >= unbanked)) throw new Error(`сгорело несданного «${burned}», а должно не меньше ${unbanked}`)
  await d.waitText('Рекорд без бонусов!')
  await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Ещё забег' && !b.disabled)`, '«Ещё забег»')
  const wallet = await getRecord<{ balance: number }>(d, 'wallet')
  if (wallet.balance !== before + reward) throw new Error(`фишек ${wallet.balance}, а должно ${before + reward}: банк ${bank} не пришёл в кошелёк один к трём`)
  await d.waitText(`Фишки: ${chips(before + reward)}`)
  if (await getRecord<unknown>(d, 'game:roll')) throw new Error('после итога запись забега осталась')
  const stats = await getRecord<{ played: number; best?: Record<string, number> } | null>(d, 'stats:roll')
  if (stats?.best?.[game.rollVariant(false)] !== bank || stats.best['без бонусов'] !== old) throw new Error(`рекорд в stats:roll: ${JSON.stringify(stats)}`)
}

// Открыть игру с записью забега save: пауза, счётчики — как в состоянии правил
async function rollOpenSave(d: Device, save: RollSave): Promise<void> {
  const { game } = await rollSaves()
  await putRecord(d, 'game:roll', { stake: 0, state: save.saved })
  await d.reload()
  await d.waitText('Катись, фишка')
  await openTile(d, 'Катись, фишка')
  await d.waitText(rollPauseText(save.state))
  const bar = await rollBar(d)
  if (!bar.includes(rollCounters(game, save.state))) throw new Error(`счётчики: «${bar}», а должно «${rollCounters(game, save.state)}»`)
  await rollPainted(d)
}

// Пауза → «Закончить забег» → главная
async function rollLeave(d: Device): Promise<void> {
  await d.click('Закончить забег')
  await d.waitText('Забег окончен')
  await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Ещё забег' && !b.disabled)`, '«Ещё забег»')
  await d.click('← Игры')
  await d.waitText('Кладоискатель')
}

// Есть ли на холсте у правого края знак «%» — по цвету его заливки (--roll-fog-sign)
const rollSign = (d: Device) =>
  d.eval<boolean>(`(() => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue('--roll-fog-sign').trim()
    const want = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
    const cv = document.querySelector('canvas.roll-canvas')
    const w = Math.round(cv.width * 0.15)
    const px = cv.getContext('2d').getImageData(cv.width - w, 0, w, cv.height).data
    let n = 0
    for (let i = 0; i < px.length; i += 4) if (want.every((v, k) => px[i + k] === v)) n++
    return n > 100
  })()`)

// Знак «%» до тумана и фишка в тумане с «−N» — снимки в гамме theme; suffix — для «Уменьшить движение»
async function rollFog(d: Device, theme: Theme, motion = true): Promise<void> {
  const { ahead, inside } = await rollSaves()
  const suffix = motion ? '' : '-bez-dvizheniya'
  await rollOpenSave(d, ahead)
  if (!(await rollSign(d))) throw new Error('перед туманом нет знака «%» у правого края холста')
  if (await d.eval<boolean>(`!!document.querySelector('.roll-loss b')`)) throw new Error('до тумана видно число потери')
  await d.shot(`${theme}-roll-09-znak${suffix}`)
  await rollLeave(d)
  await rollOpenSave(d, inside)
  if (await rollSign(d)) throw new Error('в тумане остался знак «%»')
  const animated = await d.eval<boolean>(`document.querySelector('.roll-loss b').classList.contains('anim-flash')`)
  if (animated !== motion) throw new Error(motion ? 'число потери без вспышки' : 'число потери со вспышкой при «Уменьшить движение»')
  await sleep(800) // вспышка числа
  await rollFits(d)
  await d.shot(`${theme}-roll-10-tuman${suffix}`)
}

// Въезд в туман вживую: число потери появилось — счётчики и холст на месте и той же высоты
async function rollFogEnter(d: Device): Promise<void> {
  const { enter } = await rollSaves()
  await rollOpenSave(d, enter)
  await d.click('Продолжить')
  const place = () =>
    d.eval<number[]>(`['.roll-bar', '.roll-badges', 'canvas.roll-canvas', '.roll-cash'].flatMap((s) => {
      const r = document.querySelector(s).getBoundingClientRect()
      return [Math.round(r.top), Math.round(r.height)]
    })`)
  await waitTrue(d, `[...document.querySelectorAll('button.roll-cash')].some((b) => !b.disabled)`, 'забег идёт')
  const before = await place()
  await waitTrue(d, `/^−\\d+$/.test(document.querySelector('.roll-loss b')?.innerText ?? '')`, 'число потери в тумане')
  const after = await place()
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`с числом потери экран прыгнул: ${before} → ${after}`)
  await d.click('Пауза')
  await d.waitText('Забег на паузе')
  await rollLeave(d)
}

// Полка (Р-33) на холсте: её доска нарисована и отличима от фона (кромка к небу — от 3 : 1), как и стол под ней
async function rollShelfSeen(d: Device): Promise<void> {
  const r = await d.eval<{ board: number; table: number; contrast: number }>(`(() => {
    const css = getComputedStyle(document.documentElement)
    const rgb = (name) => { const hex = css.getPropertyValue(name).trim(); return [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) }
    const lum = (c) => c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    const cv = document.querySelector('canvas.roll-canvas')
    const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
    const count = (want) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (want.every((v, k) => px[i + k] === v)) n++; return n / cv.width }
    const edge = rgb('--roll-shelf-edge')
    return { board: count(rgb('--roll-shelf')) + count(edge), table: count(rgb('--roll-table')), contrast: Math.min(ratio(edge, rgb('--roll-sky')), ratio(edge, rgb('--roll-sky-low'))) }
  })()`)
  // Доска — хотя бы полтора ряда точек на ширину холста, стол — много
  if (r.board < 1.5 || r.table < 20) throw new Error(`полка или стол не нарисованы: точек на ширину холста — ${r.board.toFixed(1)} и ${r.table.toFixed(1)}`)
  if (r.contrast < 3) throw new Error(`кромка полки сливается с фоном: контраст ${r.contrast.toFixed(2)}`)
}

// Полка впереди, фишка на полке над туманом, полка с горкой — на пределе скорости; на телефоне — ещё снимки 320 и 360 px
async function rollShelf(d: Device, theme: Theme): Promise<void> {
  const { shelf, over, hill } = await rollSaves()
  for (const [name, save] of [['14-polka', shelf], ['15-na-polke', over], ['16-polka-gorka', hill]] as const) {
    await rollOpenSave(d, save)
    await rollFits(d)
    for (const width of d.size.width < 600 ? [NARROW, 360] : []) {
      await d.setWidth(width)
      await d.shot(`${theme}-roll-${name}-${width}`, false)
      await rollShelfSeen(d)
    }
    await d.setWidth()
    await d.shot(`${theme}-roll-${name}`)
    await rollShelfSeen(d)
    await rollLeave(d)
  }
}

// Спрыгнуть с полки вживую: клавиша ↓ и свайп вниз по холсту — в записи забега есть «лечь», фишка — на столе
async function rollDrop(d: Device): Promise<void> {
  const { game, drop } = await rollSaves()
  for (const how of ['клавиша ↓', 'свайп']) {
    await rollOpenSave(d, drop)
    await d.click('Продолжить')
    await waitTrue(d, `[...document.querySelectorAll('button.roll-cash')].some((b) => !b.disabled)`, 'забег идёт')
    if (how === 'свайп') await d.swipeDown('canvas.roll-canvas', 60)
    else await d.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', cancelable: true }))`)
    await sleep(500)
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    const record = await getRecord<{ state: RollSave['saved'] } | null>(d, 'game:roll')
    const parsed = game.parseRoll(record?.state)
    const events = parsed?.log.slice(drop.saved.events.length).map(([, e]) => e)
    if (!parsed || !events?.includes('lie') || events.includes('down') !== (how === 'свайп')) throw new Error(`${how}: нажатия ${JSON.stringify(events)}`)
    if (parsed.state.floor !== 0 || parsed.state.y > 2) throw new Error(`${how}: фишка не спрыгнула с полки — этаж ${parsed.state.floor}, высота ${parsed.state.y}`)
    await rollLeave(d)
  }
}

// Подвал (Р-34) на холсте: пустота под столом и стол над ней нарисованы; мелочь, полосы фишки и кромка трещины отличимы от
// пустоты (от 3 : 1); crack — видны ещё и доски трещины
async function rollCellarSeen(d: Device, crack: boolean): Promise<void> {
  const r = await d.eval<{ cellar: number; table: number; boards: number; contrast: [string, number][] }>(`(() => {
    const css = getComputedStyle(document.documentElement)
    // Сборка сокращает #ffffff до #fff
    const long = (hex) => (hex.length === 4 ? '#' + [...hex.slice(1)].map((v) => v + v).join('') : hex)
    const rgb = (name) => { const hex = long(css.getPropertyValue(name).trim()); return [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) }
    const lum = (c) => c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    const cv = document.querySelector('canvas.roll-canvas')
    const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
    const count = (want) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (want.every((v, k) => px[i + k] === v)) n++; return n / cv.width }
    const names = ['--roll-coin', '--roll-chip-stripe', '--roll-crack-edge']
    return { cellar: count(rgb('--roll-cellar')), table: count(rgb('--roll-table')), boards: count(rgb('--roll-crack')), contrast: names.map((n) => [n, ratio(rgb(n), rgb('--roll-cellar'))]) }
  })()`)
  if (r.cellar < 5 || r.table < 15) throw new Error(`подвал или стол не нарисованы: точек на ширину холста — ${r.cellar.toFixed(1)} и ${r.table.toFixed(1)}`)
  if (crack && r.boards < 0.5) throw new Error(`доски трещины не нарисованы: ${r.boards.toFixed(2)} точки на ширину холста`)
  for (const [name, k] of r.contrast) if (k < 3) throw new Error(`${name} сливается с пустотой подвала: контраст ${k.toFixed(2)}`)
}

// Трещина впереди, люк впереди, фишка в подвале и на пандусе — на пределе скорости; на телефоне — ещё снимки 320 и 360 px
async function rollCellar(d: Device, theme: Theme): Promise<void> {
  const { crack, hatch, cellar, exit } = await rollSaves()
  for (const [name, save] of [['17-treshchina', crack], ['18-lyuk', hatch], ['19-v-podvale', cellar], ['21-pandus', exit]] as const) {
    await rollOpenSave(d, save)
    await rollFits(d)
    for (const width of d.size.width < 600 ? [NARROW, 360] : []) {
      await d.setWidth(width)
      await d.shot(`${theme}-roll-${name}-${width}`, false)
      await rollCellarSeen(d, save === crack)
    }
    await d.setWidth()
    await d.shot(`${theme}-roll-${name}`)
    await rollCellarSeen(d, save === crack)
    await rollLeave(d)
  }
}

// Проломить трещину вживую: пробел и сразу ↓, свайп вниз по холсту — трещина в снесённом, фишка в подвале
async function rollStrike(d: Device): Promise<void> {
  const { game, strike } = await rollSaves()
  for (const how of ['пробел и ↓', 'свайп']) {
    await rollOpenSave(d, strike)
    await d.click('Продолжить')
    await waitTrue(d, `[...document.querySelectorAll('button.roll-cash')].some((b) => !b.disabled)`, 'забег идёт')
    // До трещины — сколько не доехала при записи, и ещё чуть
    const track = game.makeTrack(strike.state.seed, true)
    const i = track.indexAt(strike.state.x)
    const wait = Math.max(0, track.start(i) + track.piece(i).cellar!.entry.x0 - strike.state.x) / game.speedOf(strike.state)
    await sleep(wait * 1000)
    if (how === 'свайп') await d.swipeDown('canvas.roll-canvas', 60)
    else {
      await d.eval(`for (const [type, code] of [['keydown', 'Space'], ['keydown', 'ArrowDown'], ['keyup', 'Space']]) window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }))`)
    }
    await sleep(450)
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    const record = await getRecord<{ state: RollSave['saved'] } | null>(d, 'game:roll')
    const parsed = game.parseRoll(record?.state)
    const events = parsed?.log.slice(strike.saved.events.length).map(([, e]) => e)
    if (!parsed || !events?.includes('down') || !events.includes('lie')) throw new Error(`${how}: нажатия ${JSON.stringify(events)}`)
    if (parsed.state.floor !== -1 || !parsed.state.smashed.includes(track.piece(i).cellar!.entry.id)) {
      throw new Error(`${how}: пол не проломлен — этаж ${parsed.state.floor}, высота ${parsed.state.y}, место ${parsed.state.x - track.start(i)}`)
    }
    if (how === 'свайп') await d.shot('night-roll-20-prolom')
    await rollLeave(d)
  }
}

// Цвет переменной name на холсте: точек на ширину холста — в долях ширины from…to
const rollInk = (d: Device, name: string, from = 0, to = 1) =>
  d.eval<number>(`(() => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()
    const want = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
    const cv = document.querySelector('canvas.roll-canvas')
    const x0 = Math.round(cv.width * ${from})
    const w = Math.round(cv.width * ${to}) - x0
    const px = cv.getContext('2d').getImageData(x0, 0, w, cv.height).data
    let n = 0
    for (let i = 0; i < px.length; i += 4) if (want.every((v, k) => px[i + k] === v)) n++
    return n / cv.width
  })()`)

// Монстры (Р-35): тень лопатки, лопатка рядом, догнала («−N»), разбилась над подвалом, знак кости, кость в кадре, задела —
// на 320, 360 и своей ширине; без motion — то же при «Уменьшить движение», только своя ширина
async function rollMonsters(d: Device, theme: Theme, motion = true): Promise<void> {
  const { shadow, chase, caught, crashed, sign, hopper, bitten } = await rollSaves()
  // Запись, какой цвет обязан быть на холсте и где, какого быть не должно
  const steps: [string, RollSave, [string, number, number] | null, string | null][] = [
    ['22-ten', shadow, null, '--roll-hopper'],
    ['23-lopatka', chase, ['--roll-shovel', 0, 0.25], '--roll-hopper'],
    ['24-dognala', caught, null, '--roll-shovel'],
    ['25-razbilas', crashed, ['--roll-shovel', 0, 1], null],
    ['26-znak-kosti', sign, ['--roll-hopper', 0.75, 1], '--roll-shovel'],
    ['27-kost', hopper, ['--roll-hopper', 0.3, 0.8], '--roll-shovel'],
    ['28-zadela', bitten, ['--roll-hopper', 0, 0.5], null],
  ]
  for (const [name, save, ink, none] of steps) {
    await rollOpenSave(d, save)
    const lost = await d.eval<string>(`document.querySelector('.roll-loss').innerText.trim()`)
    if (lost !== (save.state.lost > 0 ? `−${save.state.lost}` : '')) throw new Error(`${name}: число потери «${lost}», а забрано ${save.state.lost}`)
    if (motion) await sleep(save.state.lost > 0 ? 800 : 0) // вспышка числа
    await rollFits(d)
    for (const width of motion && d.size.width < 600 ? [NARROW, 360, null] : [null]) {
      await d.setWidth(width ?? undefined)
      if (width !== 360) await d.shot(`${theme}-roll-${name}${width ? `-${width}` : ''}${motion ? '' : '-bez-dvizheniya'}`, width === null)
      if (ink && (await rollInk(d, ...ink)) < 0.1) throw new Error(`${name}, ${width ?? 'своя ширина'}: на холсте нет цвета ${ink[0]}`)
      if (none && (await rollInk(d, none)) > 0) throw new Error(`${name}: два монстра сразу — на холсте ${none}`)
    }
    await rollLeave(d)
  }
}

// Лопатка вживую: «Продолжить» с лопаткой рядом, без нажатий — догнала: число потери появилось, экран не прыгнул
async function rollCaughtLive(d: Device): Promise<void> {
  const { chase } = await rollSaves()
  await rollOpenSave(d, chase)
  const place = () => d.eval<number>(`Math.round(document.querySelector('canvas.roll-canvas').getBoundingClientRect().height)`)
  const before = await place()
  await d.click('Продолжить')
  await waitTrue(d, `/^−\\d+$/.test(document.querySelector('.roll-loss b')?.innerText ?? '')`, 'лопатка догнала — число потери')
  if ((await place()) !== before) throw new Error('с числом потери холст сменил высоту')
  await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => ['Пауза', 'Ещё забег'].includes(b.innerText.trim()))`, 'забег идёт дальше')
  if (await d.eval<boolean>(`[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`)) {
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    await rollLeave(d)
  } else {
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  }
}

// Рамка «Сейфа» вокруг числа несданного (Р-36): есть, только пока он действует; к фону — от 3 : 1; без motion — без вспышки
async function rollFrameOk(d: Device, want: boolean, motion: boolean): Promise<void> {
  const r = await d.eval<{ frame: boolean; flash: boolean; width: string; contrast: number }>(`(() => {
    const el = document.querySelector('.roll-unbanked')
    const css = getComputedStyle(el)
    const rgb = (s) => (s.match(/[\\d.]+/g) || []).slice(0, 3).map(Number)
    const lum = (c) => c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const [x, y] = [lum(rgb(css.outlineColor)), lum(rgb(getComputedStyle(document.body).backgroundColor))].sort((p, q) => q - p)
    return { frame: css.outlineStyle === 'solid', flash: el.classList.contains('anim-flash'), width: css.outlineWidth, contrast: (x + 0.05) / (y + 0.05) }
  })()`)
  if (r.frame !== want) throw new Error(want ? 'под «Сейфом» нет рамки вокруг несданного' : 'рамка «Сейфа» без «Сейфа»')
  if (!want) return
  if (r.contrast < 3) throw new Error(`рамка «Сейфа» сливается с фоном: контраст ${r.contrast.toFixed(2)}`)
  if (r.flash !== motion) throw new Error(motion ? 'рамка «Сейфа» без вспышки' : 'рамка «Сейфа» со вспышкой при «Уменьшить движение»')
}

// Строка значков при любых трёх бонусах — одна на 360 px и шире; при пяти и шести на телефоне — не больше двух (на 320 — трёх),
// без налезания на холст, счётчики, холст и кнопки — всё ещё в окне (Р-36). Значки подставляются в строку на время замера —
// забег из записи такого набора не даёт
async function rollBadgeRows(d: Device, what: string): Promise<void> {
  const r = await d.eval<{ problems: string[]; rows: Record<number, number> }>(`(() => {
    const out = []
    const all = ['Щит 3 с', 'Перо 5 с', 'Магнит 6 с', 'Сейф ${ROLL_SAFE_SECONDS} с', 'Прыжок ×2', 'Фальшивка']
    const row = document.querySelector('.roll-badges')
    const stage = document.querySelector('.roll-stage')
    const [was, wasMore] = [[...row.childNodes], stage.classList.contains('roll-stage-more')]
    const rows = {}
    const measure = (names) => {
      row.replaceChildren(...names.map((name) => Object.assign(document.createElement('span'), { className: 'roll-badge', textContent: name })))
      stage.classList.toggle('roll-stage-more', names.length > 3)
      const at = [...row.children].map((b) => b.getBoundingClientRect())
      const lines = new Set(at.map((r) => Math.round(r.top))).size
      rows[names.length] = Math.max(rows[names.length] ?? 0, lines)
      const list = names.join(', ')
      if (at.some((r) => r.right > row.getBoundingClientRect().right + 0.5)) out.push('значки за краем строки: ' + list)
      if (at.some((r) => r.bottom > stage.getBoundingClientRect().top + 0.5)) out.push('значки налезают на холст: ' + list)
      if (names.length === 3 && innerWidth >= 360 && lines > 1) out.push('три значка в ' + lines + ' строки: ' + list + ' — ' + at.map((r) => Math.round(r.width)).join(' + ') + ' в ' + Math.round(row.clientWidth))
      if (names.length > 3 && lines > (innerWidth < 360 ? 3 : 2)) out.push('значков ' + names.length + ' — строк ' + lines)
      const bottom = Math.max(...[...document.querySelectorAll('.roll-game button')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect().bottom))
      const tall = bottom - document.querySelector('.roll-bar').getBoundingClientRect().top + 8
      if (tall > innerHeight + 0.5) out.push('со значками ' + list + ' счётчики, холст и кнопки — ' + Math.round(tall) + ' px при высоте окна ' + innerHeight)
    }
    for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) for (let c = b + 1; c < 6; c++) measure([all[a], all[b], all[c]])
    for (let k = 0; k < 6; k++) measure(all.filter((_, i) => i !== k))
    measure(all)
    row.replaceChildren(...was)
    stage.classList.toggle('roll-stage-more', wasMore)
    return { problems: out, rows }
  })()`)
  const at = await d.eval<string>(`innerWidth + ' × ' + innerHeight`)
  if (r.problems.length) throw new Error(`строка значков, окно ${at}, ${what}:\n  ${r.problems.join('\n  ')}`)
  console.log(`  окно ${at}, ${what}: строк значков при трёх, пяти и шести — ${r.rows[3]}, ${r.rows[5]}, ${r.rows[6]}`)
}

// Против монстров (Р-36): «Сейф» и «Фальшивка» на полке впереди — значок на холсте; оба действуют — значки над холстом и
// рамка вокруг несданного; под «Сейфом» в тумане — без «−N». На 320, 360 и своей ширине; без motion — рамка без вспышки
async function rollGuards(d: Device, theme: Theme, motion = true): Promise<void> {
  const { safeAhead, decoyAhead, guards, guarded } = await rollSaves()
  const steps: [string, RollSave, string | null][] = [
    ['29-seyf-na-polke', safeAhead, '--roll-safe-door'],
    ['30-falshivka-na-polke', decoyAhead, '--roll-decoy'],
    ['31-seyf-i-falshivka', guards, null],
    ['32-pod-seyfom-v-tumane', guarded, null],
  ]
  for (const [name, save, ink] of steps) {
    await rollOpenSave(d, save)
    const { safe, decoy, lost } = save.state
    const badges = (await rollBadges(d)) ?? []
    const seyf = badges.filter((b) => b.startsWith('Сейф'))
    if (seyf.join() !== (safe > 0 ? `Сейф ${Math.ceil(safe / ROLL_STEPS_PER_SECOND)} с` : '')) throw new Error(`${name}: значки ${JSON.stringify(badges)}, а «Сейфа» ${safe} шагов`)
    if (badges.includes('Фальшивка') !== decoy > 0) throw new Error(`${name}: значки ${JSON.stringify(badges)}, а «Фальшивок» ${decoy}`)
    if (save === guarded && lost > 0) throw new Error(`${name}: под «Сейфом» туман взял ${lost}`)
    await rollFrameOk(d, safe > 0, motion)
    if (motion) await sleep(800) // вспышка рамки
    await rollFits(d)
    for (const width of motion && d.size.width < 600 ? [NARROW, 360, null] : [null]) {
      await d.setWidth(width ?? undefined)
      if (width !== 360 || save === guards) await d.shot(`${theme}-roll-${name}${width ? `-${width}` : ''}${motion ? '' : '-bez-dvizheniya'}`, width === null)
      if (ink && (await rollInk(d, ink, 0.3, 0.8)) < 0.02) throw new Error(`${name}, ${width ?? 'своя ширина'}: на холсте нет значка (${ink})`)
    }
    await rollLeave(d)
  }
}

// «Сейф» вживую: «Продолжить» — секунды на значке идут, рамка на месте; «Пауза» — забег записан с ним
async function rollGuardsLive(d: Device): Promise<void> {
  const { game, guards } = await rollSaves()
  await rollOpenSave(d, guards)
  await d.click('Продолжить')
  const left = Math.ceil(guards.state.safe / ROLL_STEPS_PER_SECOND)
  await waitTrue(d, `[...document.querySelectorAll('.roll-badge')].some((b) => /^Сейф \\d+ с$/.test(b.innerText.trim()) && parseInt(b.innerText.trim().slice(5)) < ${left})`, '«Сейф» отсчитывает секунды')
  await rollFrameOk(d, true, true)
  await d.click('Пауза')
  await d.waitText('Забег на паузе')
  const record = await getRecord<{ state: RollSave['saved'] } | null>(d, 'game:roll')
  const state = game.parseRoll(record?.state)?.state
  if (!state || state.safe <= 0 || state.safe >= guards.state.safe || state.decoy !== 1) throw new Error(`на паузе «Сейф» ${state?.safe}, «Фальшивок» ${state?.decoy}`)
  await rollLeave(d)
}

// Окна замера «видно без прокрутки» (Р-32): три телефона и ноутбук; у широкого устройства — только своё
const ROLL_WINDOWS: [number, number][] = [
  [320, 568],
  [360, 640],
  [390, 844],
  [1366, 768],
]

// Счётчики, значки, холст и все кнопки игры — в окне целиком, как экран встал сам
async function rollFieldShown(d: Device, what: string): Promise<void> {
  const r = await d.eval<{ problems: string[]; canvas: string }>(`(() => {
    const out = []
    const check = (el, name) => {
      const r = el.getBoundingClientRect()
      if (r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push(name + ': ' + Math.round(r.top) + '…' + Math.round(r.bottom) + ' при высоте окна ' + innerHeight)
    }
    const cv = document.querySelector('canvas.roll-canvas')
    check(document.querySelector('.roll-bar'), 'счётчики')
    const badges = document.querySelector('.roll-badges')
    if (badges) check(badges, 'значки')
    check(cv, 'холст')
    const buttons = [...document.querySelectorAll('.roll-game button')].filter((b) => b.offsetParent !== null)
    if (buttons.length < 2) out.push('кнопок ' + buttons.length)
    for (const b of buttons) check(b, '«' + b.innerText.trim() + '»')
    const c = cv.getBoundingClientRect()
    if (c.height < c.width * 0.6 - 1) out.push('холст ниже 0,6 ширины')
    return { problems: out, canvas: Math.round(c.width) + ' × ' + Math.round(c.height) }
  })()`)
  const at = await d.eval<string>(`innerWidth + ' × ' + innerHeight`)
  if (r.problems.length) throw new Error(`не видно без прокрутки, окно ${at}, ${what}:\n  ${r.problems.join('\n  ')}`)
  console.log(`  окно ${at}, ${what}: видно без прокрутки, холст ${r.canvas}`)
}

// Замер на окнах: пауза из записи, отсчёт, забег, пауза кнопкой; потом новый забег — «Начать» сам прокручивает экран
async function rollWindows(d: Device): Promise<void> {
  const { shield } = await rollSaves()
  for (const [width, height] of d.size.width < 600 ? ROLL_WINDOWS : ROLL_WINDOWS.filter(([w]) => w === d.size.width)) {
    await d.setWindow(width, height)
    await rollOpenSave(d, shield)
    await rollFieldShown(d, 'пауза из записи')
    await d.click('Продолжить')
    await d.waitFor('.roll-veil .roll-countdown')
    await rollFieldShown(d, 'отсчёт')
    await waitTrue(d, `[...document.querySelectorAll('button.roll-cash')].some((b) => !b.disabled)`, 'забег идёт')
    await rollFieldShown(d, 'забег')
    await rollBadgeRows(d, 'забег')
    await d.layoutOk()
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    await rollFieldShown(d, 'пауза')
    await d.fitsWidth()
    await d.layoutOk()
    await rollLeave(d)
    await openTile(d, 'Катись, фишка')
    await d.waitText('Начать')
    await d.click('Начать')
    await waitTrue(d, `!!document.querySelector('button.roll-cash')`, 'новый забег идёт')
    await rollFieldShown(d, '«Начать»')
    await d.shot(`night-roll-13-okno-${width}x${height}`, false)
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    await rollLeave(d)
  }
  await d.setWidth()
}

// «Катись, фишка»: главная (плитка есть, «скоро» нет) → экран до забега → запись незаконченного забега — пауза
// (счётчики, строка паузы) → «Продолжить» — отсчёт → без нажатий до аварии — «Забег окончен», кошелёк вырос на
// треть банка, рекорд; туман (Р-32) — знак «%», «−N», итог, въезд вживую без прыжка экрана; «Полка» (Р-33) — впереди, над
// туманом, с горкой; спрыгнуть вживую; «Подвал» (Р-34) — трещина, люк, внизу; проломить вживую; монстры (Р-35) —
// тень, лопатка, «−N», обломки, знак и кость, догнала вживую («Сейф» и «Фальшивка» — rollGuardsAll); счётчики, холст и кнопки без прокрутки на четырёх окнах, строка значков при любых трёх и пяти; «Уменьшить движение» — отсчёт без анимации; запись прежних правил — сброс; пауза в трёх
// гаммах; замер на 320, 360 и своей ширине
async function roll(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Катись, фишка — главная', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    const tiles = await d.eval<{ roll: boolean; soon: boolean }>(`({
      roll: [...document.querySelectorAll('button.tile .tile-title')].some((e) => e.innerText.trim() === 'Катись, фишка'),
      soon: [...document.querySelectorAll('.tile')].some((e) => e.innerText.includes('скоро')),
    })`)
    if (!tiles.roll) throw new Error('нет плитки «Катись, фишка»')
    if (tiles.soon) throw new Error('на главной осталась плитка «скоро»')
    await d.measure()
  })
  await screen('Катись, фишка — до забега', size, async () => {
    await openTile(d, 'Катись, фишка')
    await d.waitText('Начать')
    const bar = await rollBar(d)
    if (bar !== 'Несданное: 0 номинал 5 · ×1 Банк: 0') throw new Error(`счётчики до забега: «${bar}»`)
    await rollPainted(d)
    await rollFits(d)
    await d.shot('night-roll-01-start')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  await screen('Катись, фишка — пауза из записи', size, async () => {
    await rollPaused(d)
    await rollFits(d)
    await d.shot('night-roll-02-pauza')
  })
  await screen('Катись, фишка — продолжить, отсчёт, авария', size, async () => {
    await rollResume(d, true, 1000)
    await d.measure()
    await d.shot('night-roll-04-itog')
  })
  await screen('Катись, фишка — «Ещё забег» и пауза кнопкой', size, async () => {
    await d.click('Ещё забег')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    await d.waitText('Разменять ×1')
    // Бонусы по умолчанию включены (Р-29): кнопки покупки есть, при нуле несданного — неактивны; строка значков есть
    const buttons = await rollBuyButtons(d)
    const want = [
      { text: 'Щит · 20', disabled: true },
      { text: 'Перо · 10', disabled: true },
    ]
    if (JSON.stringify(buttons) !== JSON.stringify(want)) throw new Error(`кнопки покупки при нуле несданного: ${JSON.stringify(buttons)}`)
    if ((await rollBadges(d)) === null) throw new Error('нет строки значков бонусов')
    await sleep(800)
    await rollFits(d)
    await d.shot('night-roll-05-zabeg')
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    const saved = await getRecord<{ state: { rules: number; steps: number; bonuses: boolean } } | null>(d, 'game:roll')
    if (!saved || saved.state.rules !== ROLL_RULES || saved.state.bonuses !== true || saved.state.steps < 1) throw new Error(`на паузе забег не записан: ${JSON.stringify(saved)}`)
    // Свёрнуто и снова — пауза стоит, отсчёт только по «Продолжить»
    await setHidden(d, true)
    await setHidden(d, false)
    await d.waitText('Забег на паузе')
    await d.click('Закончить забег')
    await d.waitText('Забег окончен')
    await d.waitText('Забег закончен с паузы')
    if (await d.eval<boolean>(`document.querySelector('.roll-card').innerText.includes('Забрали монстры')`)) throw new Error('в итоге «Забрали монстры», а их не было')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Ещё забег' && !b.disabled)`, '«Ещё забег»')
    if (await getRecord<unknown>(d, 'game:roll')) throw new Error('после «Закончить забег» запись забега осталась')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  await screen('Катись, фишка — бонусы выключены', size, async () => {
    await openTile(d, 'Катись, фишка')
    await d.waitText('Рекорды с бонусами и без — отдельно')
    const checked = () => d.eval<boolean>(`document.querySelector('.roll-check input').checked`)
    if (!(await checked())) throw new Error('галочка «Бонусы» снята по умолчанию')
    await d.click('Бонусы')
    if (await checked()) throw new Error('галочка «Бонусы» не снимается')
    await d.click('Начать')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    const settings = await getRecord<{ roll?: { bonuses?: boolean } } | null>(d, 'settings')
    if (settings?.roll?.bonuses !== false) throw new Error(`в settings нет выбора «без бонусов»: ${JSON.stringify(settings)}`)
    if ((await rollBuyButtons(d)).length) throw new Error('без бонусов есть кнопки покупки')
    if ((await rollBadges(d)) !== null) throw new Error('без бонусов есть строка значков')
    await sleep(500)
    await rollFits(d)
    await d.shot('night-roll-07-bez-bonusov')
    await d.click('Пауза')
    await d.waitText('Забег на паузе')
    const saved = await getRecord<{ state: { bonuses: boolean } } | null>(d, 'game:roll')
    if (saved?.state.bonuses !== false) throw new Error(`забег без бонусов записан как ${JSON.stringify(saved)}`)
    await d.click('Закончить забег')
    await d.waitText('Забег окончен')
    // Перезапуск — галочка снята, как выбрали
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
    await d.reload()
    await d.waitText('Катись, фишка')
    await openTile(d, 'Катись, фишка')
    await d.waitText('Начать')
    if (await checked()) throw new Error('после перезапуска галочка «Бонусы» снова стоит')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  await screen('Катись, фишка — бонусы: щит из записи', size, async () => {
    await rollShield(d, 'night')
  })
  await screen('Катись, фишка — туман «Инфляция»', size, async () => {
    await rollFog(d, 'night')
    // Итог — строкой, только если монстры забрали
    const { state } = (await rollSaves()).inside
    await d.click('Закончить забег')
    await d.waitText('Забег окончен')
    await d.waitText(`Забрали монстры: ${state.eaten}`)
    await d.waitText(`Сгорело несданного: ${state.unbanked}`)
    await d.measure()
    await d.shot('night-roll-11-itog-tuman')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
    await rollFogEnter(d)
    await d.reducedMotion(true)
    await rollFog(d, 'night', false)
    await rollLeave(d)
    await d.reducedMotion(false)
  })
  await screen('Катись, фишка — «Полка»', size, async () => {
    await rollShelf(d, 'night')
    await rollDrop(d)
  })
  await screen('Катись, фишка — «Подвал»', size, async () => {
    await rollCellar(d, 'night')
    await rollStrike(d)
  })
  await screen('Катись, фишка — монстры: лопатка и кость', size, async () => {
    await rollMonsters(d, 'night')
    await rollCaughtLive(d)
    await d.reducedMotion(true)
    await rollMonsters(d, 'night', false)
    await d.reducedMotion(false)
  })
  await screen('Катись, фишка — видно без прокрутки', size, async () => {
    await rollWindows(d)
  })
  await screen('Катись, фишка — «Уменьшить движение»', size, async () => {
    await d.reducedMotion(true)
    const { balance } = await getRecord<{ balance: number }>(d, 'wallet')
    // Рекорд прежних правил больше — забег по новым всё равно рекорд (Р-31)
    const old = (await rollSaves()).paused.state.bank + 1000
    await putRecord(d, 'stats:roll', { played: 1, best: { 'без бонусов': old } })
    await rollPaused(d)
    await rollResume(d, false, balance, old)
    await d.reducedMotion(false)
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  await screen('Катись, фишка — забег прежних правил сброшен', size, async () => {
    await putRecord(d, 'game:roll', { stake: 0, state: { rules: ROLL_RULES - 1, seed: 777, steps: 600, events: [], bonuses: true } })
    await d.reload()
    await d.waitText('Катись, фишка')
    await openTile(d, 'Катись, фишка')
    await d.waitText('Незаконченный забег был по прежним правилам — начните новый')
    await d.waitText('Начать')
    await rollFits(d)
    await d.shot('night-roll-08-prezhnie-pravila')
    // Новый забег перезаписывает прежнюю запись
    await d.click('Начать')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    await rollQuit(d)
    if (await getRecord<unknown>(d, 'game:roll')) throw new Error('после итога запись забега осталась')
    await d.click('← Игры')
    await d.waitText('Кладоискатель')
  })
  for (const [id, label] of THEMES) {
    if (id === 'night') continue
    await screen(`Катись, фишка — пауза, гамма ${label}`, size, async () => {
      await pickTheme(d, id, label)
      await rollPaused(d)
      await d.shot(`${id}-roll-02-pauza`)
      await d.click('← Игры')
      await d.waitText('Кладоискатель')
      await rollShield(d, id)
      await rollFog(d, id)
      await rollLeave(d)
      await rollShelf(d, id)
      await rollCellar(d, id)
      await rollMonsters(d, id)
    })
  }
}

// «Сейф» и «Фальшивка» (Р-36) — отдельным сценарием: roll и без них идёт почти десять минут. Значки на полке, над холстом и
// рамка вокруг несданного, туман без «−N» — в трёх гаммах; вживую; при «Уменьшить движение» — рамка без вспышки
async function rollGuardsAll(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Катись, фишка — «Сейф» и «Фальшивка»', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await rollGuards(d, 'night')
    await rollGuardsLive(d)
    await d.reducedMotion(true)
    await rollGuards(d, 'night', false)
    await d.reducedMotion(false)
  })
  for (const [id, label] of THEMES) {
    if (id === 'night') continue
    await screen(`Катись, фишка — «Сейф» и «Фальшивка», гамма ${label}`, size, async () => {
      await pickTheme(d, id, label)
      await rollGuards(d, id)
    })
  }
}

// Экран «Катись, фишка» после перезагрузки, двойное касание «Закончить забег» и слова правил (#70): забег дня едет ≈ 2 с →
// перезагрузка без «Паузы» — пауза там же (шагов в записи не меньше проеханного, счётчики те же) → «Закончить забег» и
// сразу второе касание в то же место, в «Бонусы» и в каждую кнопку карточки итога — ничего не изменилось; чуть
// позже «Бонусы» и «Ещё забег» работают; правила — «не сносит ничего» у лёгких
async function rollReload(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Катись, фишка — перезагрузка посреди забега', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
    await openTile(d, 'Катись, фишка')
    await rollDailyReady(d, 'Уровень дня')
    await d.click('Уровень дня')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, 'забег идёт («Пауза»)')
    await sleep(2000)
    if (await d.eval<boolean>(`document.body.innerText.includes('Забег окончен')`)) throw new Error('забег кончился раньше перезагрузки')
    const unbanked = async () => Number(/Несданное: (\d+)/.exec(await rollBar(d))?.[1])
    const before = await unbanked()
    await d.reload()
    await d.waitText('Забег на паузе')
    const after = await unbanked()
    const saved = await getRecord<{ state: { steps: number; daily?: { counted: boolean } } } | null>(d, 'game:roll')
    // Забег дня в зачёт тот же; проехали ≈ 2 с — не меньше секунды шагов
    if (!saved || saved.state.steps < ROLL_STEPS_PER_SECOND || saved.state.daily?.counted !== true) throw new Error(`после перезагрузки забег: ${JSON.stringify(saved)}`)
    if (after < before) throw new Error(`несданное после перезагрузки ${after}, а было ${before}`)
    console.log(`  перезагрузка: шагов ${saved.state.steps}, несданное ${before} → ${after}`)
    await d.shot('night-roll-20-perezagruzka')
  })
  await screen('Катись, фишка — «Закончить забег» двойным касанием', size, async () => {
    const problems = await d.eval<string[]>(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      const quit = [...document.querySelectorAll('.roll-card button')].find((b) => b.innerText.trim() === 'Закончить забег')
      quit.scrollIntoView({ block: 'center' })
      const r = quit.getBoundingClientRect()
      quit.click()
      await wait(150)
      const card = () => document.querySelector('.roll-card')
      const out = []
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (under) under.click()
      const box = card().querySelector('.roll-check input')
      const same = (what) => {
        if (!card().innerText.includes('Забег окончен')) out.push(what + ': карточка итога ушла')
        if (!box.checked) out.push(what + ': «Бонусы» снялась')
      }
      same('второе касание')
      box.click()
      box.closest('label').click()
      same('касание «Бонусы»')
      const names = [...card().querySelectorAll('button')].map((b) => b.innerText.trim())
      for (const b of card().querySelectorAll('button')) if (b.innerText.trim() !== 'Поделиться') b.click()
      await wait(50)
      same('касание кнопок')
      if (!names.includes('Ещё забег') || !names.some((n) => n.startsWith('Уровень дня'))) out.push('кнопки карточки: ' + names.join(', '))
      return out
    })()`)
    if (problems.length) throw new Error(`двойное касание: ${problems.join('; ')}`)
    await rollDailyReady(d, 'Уровень дня ✓')
    await sleep(600)
    await d.measure()
    await d.shot('night-roll-21-itog-dvoynoe')
    // Обычное касание чуть позже — работает
    const checked = () => d.eval<boolean>(`document.querySelector('.roll-check input').checked`)
    await d.click('Бонусы')
    if (await checked()) throw new Error('«Бонусы» не снимается обычным касанием')
    await d.click('Бонусы')
    if (!(await checked())) throw new Error('«Бонусы» не ставится обычным касанием')
  })
  await screen('Катись, фишка — слова правил', size, async () => {
    await rulesOpen(d, '«5» — несданное 0–19 · прыжок 100 % · не сносит ничего')
    const text = await d.eval<string>(`document.querySelector('details.help .help-body').innerText`)
    if (!/«25» — [^\n]* · не сносит ничего/.test(text) || / сносит ничего/.test(text.replaceAll('не сносит ничего', ''))) throw new Error('в правилах «сносит ничего»')
    await rulesFit(d)
    await d.shot('night-roll-22-pravila')
    await tap(d, 'details.help > summary')
    await d.click('Ещё забег')
    await waitTrue(d, `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Пауза')`, '«Ещё забег» работает')
  })
}

// ─── Карточка «Правила» (Р-27) ────────────────────────────────────────────────

// Игры и ключевая фраза правил каждой — её нет на экране, пока карточка свёрнута
const RULES_GAMES: [string, string, string][] = [
  ['roulette', 'Рулетка', 'одно зеро'],
  ['blackjack', 'Блэкджек', 'до 17'],
  ['treasure', 'Кладоискатель', 'до клада'],
  ['roll', 'Катись, фишка', 'сгорает'],
  ['coin', 'Монетка', 'Ребро'],
]

type RulesState = { open: boolean; text: string; height: number; lines: number; underTitle: boolean; turned: boolean } | null

async function rulesState(d: Device): Promise<RulesState> {
  return d.eval<RulesState>(`(() => {
    const card = document.querySelector('details.help')
    if (!card) return null
    const summary = card.querySelector(':scope > summary')
    const word = summary.querySelector('span')
    return {
      open: card.open,
      text: card.innerText.trim(),
      height: summary.getBoundingClientRect().height,
      lines: word.getClientRects().length,
      underTitle: document.querySelector('h1')?.nextElementSibling === card,
      turned: getComputedStyle(summary.querySelector('.help-arrow')).transform !== 'none',
    }
  })()`)
}

// Свёрнута: одна строка «Правила» под названием игры, не ниже 44 px, стрелка не повёрнута
async function rulesCollapsed(d: Device, title: string): Promise<void> {
  await d.waitFor('details.help > summary')
  const s = await rulesState(d)
  if (!s) throw new Error(`у «${title}» нет карточки «Правила»`)
  if (s.open) throw new Error('карточка «Правила» раскрыта при открытии игры')
  if (s.text !== 'Правила') throw new Error(`свёрнутая карточка показывает больше строки: «${s.text.slice(0, 80)}»`)
  if (s.height < 44) throw new Error(`строка «Правила» ниже 44 px: ${Math.round(s.height)}`)
  if (s.lines !== 1) throw new Error(`«Правила» не одной строкой: ${s.lines}`)
  if (!s.underTitle) throw new Error('карточка «Правила» не сразу под названием игры')
  if (s.turned) throw new Error('стрелка свёрнутой карточки повёрнута')
}

// Раскрыть касанием строки и дождаться ключевой фразы внутри карточки (на экране игры она может быть и так)
async function rulesOpen(d: Device, phrase: string): Promise<void> {
  await tap(d, 'details.help > summary')
  await waitTrue(d, `!!document.querySelector('details.help')?.open`, 'карточка «Правила» раскрылась')
  await waitTrue(
    d,
    `document.querySelector('details.help .help-body').innerText.includes(${JSON.stringify(phrase)})`,
    `в правилах «${phrase}»`,
  )
  await sleep(300) // поворот стрелки
  const s = await rulesState(d)
  if (!s?.turned) throw new Error('стрелка раскрытой карточки не повернулась')
}

// Раскрытая карточка в окне: правила не шире карточки, части внутри неё, карточка не шире колонки игры (h1);
// плюс общий замер страницы — на 320, 360 и своей ширине телефона или на своей широкого окна
async function rulesFit(d: Device): Promise<void> {
  for (const width of fieldWidths(d)) {
    await d.setWidth(width)
    await d.fitsWidth()
    await d.layoutOk()
    const problems = await d.eval<string[]>(`(() => {
      const out = []
      const card = document.querySelector('details.help')
      const box = card.getBoundingClientRect()
      const column = document.querySelector('h1').getBoundingClientRect().width
      if (box.width > column + 0.5) out.push('карточка шире колонки игры: ' + Math.round(box.width) + ' > ' + Math.round(column))
      const body = card.querySelector('.help-body')
      if (body.scrollWidth > body.clientWidth + 1) out.push('правила шире карточки: ' + body.scrollWidth + ' > ' + body.clientWidth)
      for (const el of card.querySelectorAll('summary, h3, p, li, table, td, .help-sample > *')) {
        if (el.offsetParent === null && el.tagName !== 'SUMMARY') continue
        const r = el.getBoundingClientRect()
        const name = '«' + el.innerText.trim().replace(/\\s+/g, ' ').slice(0, 40) + '»'
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.push(name + ': вышло из карточки')
        if (getComputedStyle(el).display !== 'inline' && el.scrollWidth > el.clientWidth + 1) out.push(name + ': надпись шире блока')
      }
      return out
    })()`)
    if (problems.length) throw new Error(`правила при окне ${width} px:\n  ${problems.join('\n  ')}`)
  }
  await d.setWidth()
}

// Каждая игра: свёрнута → касание — раскрыта, ключевая фраза, замер, снимок в трёх гаммах; «← Игры» и снова в игру —
// свёрнута; касание ещё раз — свернулась
async function rules(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Правила — главная', size, async () => {
    await d.goto()
    await d.waitText(`Фишки: ${CHIPS_1000}`)
  })
  for (const [id, label] of THEMES) {
    if (id !== 'night') {
      await screen(`Правила — гамма ${label}`, size, async () => {
        await pickTheme(d, id, label)
      })
    }
    for (const [game, title, phrase] of RULES_GAMES) {
      await screen(`Правила — ${title}, гамма ${label}`, size, async () => {
        await openTile(d, title)
        await rulesCollapsed(d, title)
        await rulesOpen(d, phrase)
        if (id === 'night') await rulesFit(d)
        await d.shot(`${id}-rules-${game}`)
        if (id === 'night') {
          // Снова касание — свернулась
          await tap(d, 'details.help > summary')
          await waitTrue(d, `!document.querySelector('details.help').open`, 'карточка свернулась')
          await rulesOpen(d, phrase)
        }
        await d.click('← Игры')
        await d.waitText('Кладоискатель')
        // Раскрыта или нет — не хранится: снова в игру — свёрнута
        await openTile(d, title)
        await rulesCollapsed(d, title)
        await d.click('← Игры')
        await d.waitText('Кладоискатель')
      })
    }
  }
}

type Scenario = { name: string; about: string; run: (cdp: Cdp, size: Size) => Promise<void> }

const SCENARIOS: Scenario[] = [
  { name: 'home', about: 'главная в трёх гаммах (гамма — через «Настройки»)', run: home },
  {
    name: 'coin',
    about:
      '«Монетка»: «Орёл» одним касанием, перезагрузка с брошенной монетой, «Назад», «Рискнуть ещё», «Забрать», старая запись; ребро из записи и карточка «Сессия» в трёх гаммах, «Забрать» после ребра (сессия и счёт «Статистики»), «Начать заново»; ребро на глазах (нули вместо случайности): снимок посреди, касание монеты, «Уменьшить движение»',
    run: coin,
  },
  {
    name: 'blackjack',
    about:
      'блэкджек: ставка (фишка летит), «Сдать» двойным касанием (карты летят), перезагрузка, «Хватит», итог, «Повторить ставку» при «Уменьшить движение», «Сессия» и «Журнал» после двух раундов, без «Анимаций», две руки после разделения, «Журнал» с раскрытым разделением в трёх гаммах, «Начать заново», сессия старше 2 ч',
    run: blackjack,
  },
  {
    name: 'roulette',
    about:
      'рулетка: ставки, окно «Ваши ставки», крупный план колеса (тап — итог), число рядом с фишкой, «Настройки стола», перезагрузка во время вращения, «Уменьшить движение»',
    run: roulette,
  },
  {
    name: 'treasure',
    about:
      '«Кладоискатель»: панель выбора, карта до раскопки (клетки ≥ 30 px на 320, 360, 390), четыре раскопки, норма, перезагрузка — та же карта, гаммы, одна подсказка в клетке (золотое, красное, пусто; контраст), партия прежних правил — сброс',
    run: treasure,
  },
  {
    name: 'treasure-choices',
    about:
      '«Кладоискатель»: большая карта с «Помощником» (клетки ≥ 24 px), «Подсказка», меню пометок, «Мина» защищает, «Новая карта», «На время»; бонусы — значки, компас, «Лопата» (мина обезврежена), «Миноискатель» (обводка), перезагрузка, гаммы',
    run: treasureChoices,
  },
  {
    name: 'daily',
    about:
      '«Уровень дня» «Кладоискателя»: кнопка на панели, карта дня с шапкой (зерно дня), перезагрузка — та же карта, итог в зачёт и «Поделиться» (navigator.share — текст и адрес), «Уровень дня ✓» в трёх гаммах, без navigator.share — «Скопировано», без буфера — поле, повтор без фишек и зачёта, запись дня из хранилища; «Катись, фишка» дня: «Уровень дня» над «Начать», забег с подписью дня (зерно дня, daily в записи), итог в зачёт — строка «банк N», «Поделиться» рядом с «Ещё забег», «Уровень дня ✓» в трёх гаммах, запись дня «без бонусов», повтор без фишек и зачёта',
    run: daily,
  },
  {
    name: 'stats',
    about:
      '«Статистика»: пустая, «Назад», после партий «Монетки» (лучшая серия, «Сегодня») в трёх гаммах; подробно (Р-25) — записи четырёх игр с counts, кошелёк с «пополнено», дни за 10 дней: все строки, график, замер на 320 и 360, три гаммы',
    run: stats,
  },
  {
    name: 'roll',
    about:
      '«Катись, фишка»: плитка на главной (без «скоро»), экран до забега, незаконченный забег из записи — пауза (счётчики, строка паузы), «Продолжить» — отсчёт, без нажатий до аварии — «Забег окончен», кошелёк и рекорд; «Ещё забег» (бонусы по умолчанию — кнопки «Щит · 20» и «Перо · 10» неактивны при нуле), «Пауза» (забег записан), «Закончить забег»; галочка «Бонусы» снята — кнопок и значков нет, выбор в settings и после перезапуска; забег с действующим щитом из записи — значки «Щит N с» и «Прыжок ×2», «Щит» неактивна, «Перо» активна; туман «Инфляция» — знак «%» до него, фишка в нём с «−N» (и при «Уменьшить движение»), «Съела инфляция: N» в итоге; «Полка» на пределе скорости — впереди, фишка на ней над туманом, с горкой под началом (и на 320 и 360), спрыгнуть клавишей ↓ и свайпом; «Подвал» на пределе скорости — трещина, люк, фишка внизу и на пандусе (и на 320 и 360), проломить пробелом и ↓ и свайпом; счётчики, холст и кнопки без прокрутки на 320×568, 360×640, 390×844 и 1366×768, три значка — одной строкой; «Уменьшить движение» (рекорд прежних правил больше — новый всё равно рекорд); забег прежних правил — сброс; пауза и щит в трёх гаммах; холст во всю колонку и не шире окна на 320, 360 и своей ширине',
    run: roll,
  },
  {
    name: 'roll-guards',
    about:
      '«Катись, фишка» против монстров (Р-36): «Сейф» и «Фальшивка» — значки на полке, над холстом и рамка вокруг несданного, туман без «−N», в трёх гаммах, на 320, 360 и своей ширине; вживую секунды идут; «Уменьшить движение» — рамка без вспышки',
    run: rollGuardsAll,
  },
  {
    name: 'roll-reload',
    about:
      '«Катись, фишка»: перезагрузка посреди забега дня — пауза там же; «Закончить забег» двойным касанием — на карточке итога ничего не меняется, обычное касание позже работает; в правилах — «не сносит ничего»',
    run: rollReload,
  },
  { name: 'settings', about: '«Настройки»: три гаммы, галочка «Анимации», перезапуск, «Назад»', run: settings },
  {
    name: 'feedback',
    about: '«Сообщить об ошибке или идее»: форма в трёх гаммах, «Что приложится», ответ 503 и «Свернуть», черновик, 201 двойным касанием',
    run: feedback,
  },
  {
    name: 'rules',
    about:
      'карточка «Правила» у пяти игр: свёрнута одной строкой под названием (≥ 44 px), касание — раскрыта с ключевой фразой, замер на 320, 360 и своей ширине, снимки в трёх гаммах; снова касание — свёрнута; «← Игры» и снова в игру — свёрнута',
    run: rules,
  },
]

// Имена из командной строки; неизвестное — ошибка со списком, до сборки
function choose(names: string[]): Scenario[] {
  const unknown = names.filter((name) => !SCENARIOS.some((s) => s.name === name))
  if (unknown.length) {
    const list = SCENARIOS.map((s) => `  ${s.name} — ${s.about}`).join('\n')
    throw new Error(`Нет такого сценария: ${unknown.join(', ')}. Есть:\n${list}`)
  }
  return names.length ? SCENARIOS.filter((s) => names.includes(s.name)) : SCENARIOS
}

async function main(): Promise<void> {
  const names = process.argv.slice(2)
  const chosen = choose(names)
  if (!names.length) await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  // Иконки — рядом со снимками: их тоже смотрят в отчёте
  await writeFile(join(OUT, 'icon-512.png'), hourglassIcon({ size: 512 }))
  await writeFile(join(OUT, 'maskable-512.png'), hourglassIcon({ size: 512, maskable: true }))
  console.log('Сборка сайта…')
  await build({ logLevel: 'warn' })

  const site = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' })
  const profile = await mkdtemp(join(tmpdir(), 'potehe-shots-'))
  let chrome: ChildProcess | null = null
  let cdp: Cdp | null = null
  try {
    const launched = await launchChrome(profile)
    chrome = launched.process
    cdp = await Cdp.connect(launched.url)
    for (const s of chosen) for (const size of SIZES) await s.run(cdp, size)
    console.log('Готово: снимки в', OUT)
  } finally {
    if (cdp) {
      await cdp.send('Browser.close').catch(() => undefined)
      cdp.close()
    }
    chrome?.kill('SIGKILL')
    await site.close()
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
