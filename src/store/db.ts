// Хранилище на устройстве (Р-04): IndexedDB, база DB_NAME, одна таблица «ключ → значение».
// Ключи — по модели (docs/02-Архитектура.md, «Модель»): 'wallet', 'stats:<игра>', 'daily:<игра>:<ГГГГММДД>',
// 'settings', 'game:<игра>' — незаконченная партия. Только этот модуль ходит в IndexedDB.
// Схема версионируется с первого дня: новая версия — новый шаг в upgrade, старые шаги не меняются.
export const DB_NAME = 'potehe-chas'
export const DB_VERSION = 1
const STORE = 'kv'

export type Store = {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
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
    close: () => db.close(),
  }
}

let shared: Promise<Store> | null = null

// Одно соединение на приложение
export function store(): Promise<Store> {
  shared ??= openStore()
  return shared
}
