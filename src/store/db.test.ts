import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { DB_NAME, DB_VERSION, openStore } from './db'

describe('хранилище на устройстве', () => {
  it('пустое — нет значения; записанное читается после переоткрытия', async () => {
    const factory = new IDBFactory()
    const first = await openStore(factory)
    expect(await first.get('wallet')).toBeUndefined()
    await first.put('wallet', { balance: 1000, refills: 0 })
    first.close()

    const second = await openStore(factory)
    expect(await second.get('wallet')).toEqual({ balance: 1000, refills: 0 })
    await second.delete('wallet')
    expect(await second.get('wallet')).toBeUndefined()
    second.close()
  })

  it('несколько записей и удаление — одной транзакцией', async () => {
    const factory = new IDBFactory()
    const db = await openStore(factory)
    await db.put('game:coin', { stake: 50, state: { bet: 50 } })
    await db.batch({ put: { wallet: { balance: 1050, refills: 0 }, 'stats:coin': { played: 1 } }, delete: ['game:coin'] })
    db.close()

    const again = await openStore(factory)
    expect(await again.get('wallet')).toEqual({ balance: 1050, refills: 0 })
    expect(await again.get('stats:coin')).toEqual({ played: 1 })
    expect(await again.get('game:coin')).toBeUndefined()
    again.close()
  })

  it('одна запись не прошла — не применилась ни одна', async () => {
    const db = await openStore(new IDBFactory())
    await db.put('wallet', { balance: 1000, refills: 0 })
    // Функцию не сохранить в IndexedDB: вторая запись падает, первая откатывается
    await expect(
      db.batch({ put: { wallet: { balance: 950, refills: 0 }, 'game:coin': { state: () => 1 } } }),
    ).rejects.toBeDefined()
    expect(await db.get('wallet')).toEqual({ balance: 1000, refills: 0 })
    expect(await db.get('game:coin')).toBeUndefined()
    db.close()
  })

  it('база и версия схемы — постоянные', () => {
    expect(DB_NAME).toBe('potehe-chas')
    expect(DB_VERSION).toBe(1)
  })
})
