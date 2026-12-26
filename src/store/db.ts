// Хранилище на устройстве (Р-04): IndexedDB, база DB_NAME, одна таблица «ключ → значение».
// Ключи — по модели (docs/02-Архитектура.md, «Модель»): 'wallet', 'stats:<игра>', 'daily:<игра>:<ГГГГММДД>',
// 'settings', 'game:<игра>' — незаконченная партия, 'session:<игра>' — сессия игры, 'journal:<игра>' — последние
// раунды (Р-24). Только этот модуль ходит в IndexedDB.
// Схема версионируется с первого дня: новая версия — новый шаг в upgrade, старые шаги не меняются.
export const DB_NAME = 'potehe-chas'
export const DB_VERSION = 1
const STORE = 'kv'

// Несколько записей и удалений одной транзакцией: применяются все или ни одной
export type Batch = { put?: Record<string, unknown>; delete?: string[] }

export type Store = {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  batch(change: Batch): Promise<void>
  close(): void
}

// Шаги схемы по версиям: от oldVersion до DB_VERSION
function upgrade(db: IDBDatabase, oldVersion: number) {
  if (oldVersion < 1) db.createObjectStore(STORE)
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Ошибка хранилища'))
  })
}

// factory — для тестов (fake-indexeddb); в приложении — indexedDB браузера
export async function openStore(factory: IDBFactory = indexedDB): Promise<Store> {
  const request = factory.open(DB_NAME, DB_VERSION)
  request.onupgradeneeded = (event) => upgrade(request.result, event.oldVersion)
  const db = await done(request)
  const table = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE)
  return {
    get: async <T,>(key: string) => (await done(table('readonly').get(key))) as T | undefined,
    put: async (key, value) => {
      await done(table('readwrite').put(value, key))
    },
    delete: async (key) => {
      await done(table('readwrite').delete(key))
    },
    // Готово — когда транзакция завершилась целиком (complete), а не когда принят последний запрос.
    // Завершается явно (commit): запись, начатая при перезагрузке или закрытии страницы, иначе пропадает — браузер
    // выбрасывает незавершённую транзакцию. Старый браузер без commit — завершит сам, как раньше
    batch: (change) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('Ошибка хранилища'))
        try {
          const kv = tx.objectStore(STORE)
          for (const [key, value] of Object.entries(change.put ?? {})) kv.put(value, key)
          for (const key of change.delete ?? []) kv.delete(key)
          tx.commit?.()
        } catch (error) {
          // Значение не записать (например, не копируется) — откатить уже принятое
          tx.abort()
          reject(error)
        }
      }),
    close: () => db.close(),
  }
}

let shared: Promise<Store> | null = null

// Одно соединение на приложение
export function store(): Promise<Store> {
  shared ??= openStore()
  return shared
}
