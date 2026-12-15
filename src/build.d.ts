// Версия сборки: ставит vite.config.ts (define) при сборке и в тестах
declare const __APP_VERSION__: string // версия из package.json
declare const __BUILD_DATE__: string // день сборки, ГГГГ-ММ-ДД (UTC)
declare const __BUILD_COMMIT__: string // короткий хеш коммита или «dev»
