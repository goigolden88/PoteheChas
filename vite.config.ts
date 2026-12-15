import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { hourglassIcon, ICONS } from './scripts/icons.ts'

// Источник: Magic_Fishki, main b54cce7 — vite.config.ts (иконки при сборке, версия сборки, настройка PWA);
// свои — адрес, имя, id манифеста и иконка. Копия, Ш-219 Штаба.
const BASE = '/PoteheChas/'
const VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version

// Версия сборки внизу главной: день сборки (UTC) и короткий хеш коммита — без запроса в сеть.
// Хеш — из GITHUB_SHA (выкладка), иначе из git; нет ни того, ни другого — «dev»
function buildCommit(): string {
  const sha = process.env.GITHUB_SHA
  if (sha) return sha.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
  } catch {
    return 'dev'
  }
}

// PNG-иконки рисуются при сборке (scripts/icons.ts) и в dev отдаются с сервера;
// apple-touch-icon — ссылкой в <head> для iPhone
function hourglassIcons(): Plugin {
  return {
    name: 'hourglass-icons',
    generateBundle() {
      for (const [fileName, spec] of Object.entries(ICONS)) {
        this.emitFile({ type: 'asset', fileName, source: hourglassIcon(spec) })
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].replace(BASE, '')
        const spec = name ? ICONS[name] : undefined
        if (!spec) return next()
        res.setHeader('Content-Type', 'image/png')
        res.end(hourglassIcon(spec))
      })
    },
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: BASE + 'apple-touch-icon.png' }, injectTo: 'head' }]
    },
  }
}

export default defineConfig({
  base: BASE,
  // Объявлены в src/build.d.ts
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __BUILD_COMMIT__: JSON.stringify(buildCommit()),
  },
  oxc: { jsx: { runtime: 'automatic' } },
  plugins: [
    hourglassIcons(),
    VitePWA({
      registerType: 'autoUpdate',
      // id постоянный и не меняется никогда: другой id — для Chrome другое приложение (Р-02).
      // Свой id и свой адрес манифеста — чтобы на одном адресе goigolden88.github.io приложение
      // ставилось отдельно от «Фишек» и ТоргСина (беда 17.10, Штаб)
      manifestFilename: 'potehe.webmanifest',
      manifest: {
        id: '/PoteheChas/potehe',
        name: 'Потехе час',
        short_name: 'Потехе час',
        description: 'Короткие игры на условные фишки: рулетка, блэкджек, «Кладоискатель», «Катись, фишка»',
        lang: 'ru',
        start_url: BASE + '?app=potehe',
        scope: BASE,
        display: 'standalone',
        background_color: '#15131f',
        theme_color: '#101217',
        icons: [
          { src: BASE + 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: BASE + 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: BASE + 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // ?app=potehe в адресе запуска не мешает взять index.html из кеша без сети
        // (первые два — значения Workbox по умолчанию)
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^app$/],
        navigateFallback: 'index.html',
      },
    }),
  ],
})
