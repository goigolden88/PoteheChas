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

  it('база и версия схемы — постоянные', () => {
    expect(DB_NAME).toBe('potehe-chas')
    expect(DB_VERSION).toBe(1)
  })
})
