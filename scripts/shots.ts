// Снимки экранов для отчёта PR: npm run shots.
// Собирает сайт (vite build), поднимает vite preview (порт 4173) и ведёт Chrome без окна по сценариям ниже:
// у каждого размера своё хранилище (отдельный контекст браузера). Chrome — по DevTools-протоколу (обычный
// --screenshot не умеет нажимать кнопки), без сторонних библиотек.
// Размеры: 390 × 844 (телефон) и 1366 × 768 (ноутбук); на телефоне — ещё проверка ширины 320 px: страница
// не шире окна (иначе сбой). Гамма выбирается касанием на экране, как у человека: «Ночь», «Клуб», «День».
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
import { build, preview } from 'vite'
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

  private metrics(height: number, width = this.size.width): Promise<unknown> {
    return this.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }, this.session)
  }

  // Окно другой ширины — на время замера; без числа — снова своя
  async setWidth(width = this.size.width): Promise<void> {
    await this.metrics(this.size.height, width)
    await sleep(300)
  }

  // Страница не шире окна: на узком телефоне нет прокрутки вбок
  async fitsWidth(): Promise<void> {
    const [page, view] = await this.eval<[number, number]>('[document.documentElement.scrollWidth, innerWidth]')
    if (page > view) throw new Error(`страница шире окна: ${page} px при окне ${view} px`)
  }

  // Снимок страницы целиком: длинная вытягивается на время снимка во всю высоту
  async shot(file: string): Promise<void> {
    await sleep(400) // перерисовка
    const height = await this.eval<number>('Math.max(document.documentElement.scrollHeight, innerHeight)')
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

// Главная в каждой гамме: гамма — касанием кнопки «Оформления», как у человека
async function home(cdp: Cdp, size: Size): Promise<void> {
  const d = await Device.open(cdp, size)
  await screen('Главная', size, async () => {
    await d.goto()
    await d.waitText('Потехе час')
    await d.waitFor('.playing-card')
    if (size.width < 600) {
      await d.setWidth(NARROW)
      await d.fitsWidth()
      await d.setWidth()
    }
    for (const [id, label] of THEMES) {
      if (id !== 'night') {
        await d.click(label)
        await d.waitFor(`html[data-theme="${id}"]`)
      }
      await d.shot(`${id}-01-glavnaya`)
    }
  })
}

type Scenario = { name: string; about: string; run: (cdp: Cdp, size: Size) => Promise<void> }

const SCENARIOS: Scenario[] = [{ name: 'home', about: 'главная в трёх гаммах', run: home }]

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
