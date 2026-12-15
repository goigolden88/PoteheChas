// Гамма всего приложения: «Ночь» (сначала), «Клуб» (зелень с золотом), «День» (светлая).
// Сами цвета — переменные в styles.css: «Ночь» — :root, остальные — [data-theme] на <html>.
// Хранится на этом телефоне в localStorage (THEME_KEY) — её читает скрипт в index.html до первой
// отрисовки, без вспышки чужой гаммы. null — не выбрано: «Ночь».
//
// Источник: Magic_Fishki, main b54cce7 — src/calc/theme.ts (Р-70 «Фишек», задачи #207, #208); копия, Ш-219 Штаба.
export type Theme = 'night' | 'club' | 'day'

export const THEME_DEFAULT: Theme = 'night'

// Ключ в localStorage; его же читает скрипт в index.html (тест сверяет)
export const THEME_KEY = 'potehe.theme'

export const THEME_LABELS: [Theme, string][] = [
  ['night', 'Ночь'],
  ['club', 'Клуб'],
  ['day', 'День'],
]

// <meta name="theme-color"> — фон гаммы (--bg); те же значения — в index.html (тест сверяет)
export const THEME_COLOR: Record<Theme, string> = {
  night: '#101217',
  club: '#0f1a15',
  day: '#eef1f4',
}

// Образец на кнопке выбора: половина — фон гаммы, половина — её главная кнопка (--accent)
export const THEME_ACCENT: Record<Theme, string> = {
  night: '#5b9dff',
  club: '#2e9e5b',
  day: '#14784a',
}

// Не из готовых (мусор, пусто) — не выбрано
export function parseTheme(raw: unknown): Theme | null {
  return raw === 'night' || raw === 'club' || raw === 'day' ? raw : null
}

export const themeOf = (choice: Theme | null): Theme => choice ?? THEME_DEFAULT
