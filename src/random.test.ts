import { describe, expect, it } from 'vitest'
import { daySeed, randomBelow, seeded, shuffle } from './random'

describe('daySeed', () => {
  // Закреплённые значения (Р-30): одно и то же на любом устройстве и в любой версии приложения.
  // Не менять никогда — иначе у друзей на разных версиях разные карты дня
  it('закреплённые зёрна дней и игр', () => {
    expect(daySeed('20261221', 'treasure')).toBe(3356850016)
    expect(daySeed('20261222', 'treasure')).toBe(395799115)
    expect(daySeed('20261221', 'roll')).toBe(2647183714)
  })

  it('32 бита без знака; разные дни и игры — разные зёрна', () => {
    const seeds = new Set<number>()
    for (const game of ['treasure', 'roll']) {
      for (let d = 1; d <= 31; d++) {
        const seed = daySeed(`202612${String(d).padStart(2, '0')}`, game)
        expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffff_ffff).toBe(true)
        seeds.add(seed)
      }
    }
    expect(seeds.size).toBe(62)
  })
})

describe('shuffle', () => {
  it('те же элементы, каждый по разу; исходный массив не меняется', () => {
    const items = Array.from({ length: 52 }, (_, i) => i)
    const out = shuffle(items)
    expect(out).toHaveLength(52)
    expect([...out].sort((a, b) => a - b)).toEqual(items)
    expect(items).toEqual(Array.from({ length: 52 }, (_, i) => i))
  })

  it('одно зерно — один и тот же порядок; другое зерно — другой', () => {
    const items = Array.from({ length: 52 }, (_, i) => i)
    expect(shuffle(items, seeded(20261215))).toEqual(shuffle(items, seeded(20261215)))
    expect(shuffle(items, seeded(20261215))).not.toEqual(shuffle(items, seeded(20261216)))
  })

  it('пустой и из одного — как есть', () => {
    expect(shuffle([])).toEqual([])
    expect(shuffle(['A'])).toEqual(['A'])
  })
})

describe('randomBelow', () => {
  it('всегда 0…n−1 и попадает в каждое значение', () => {
    const random = seeded(7)
    const seen = new Set<number>()
    for (let i = 0; i < 600; i++) {
      const x = randomBelow(6, random)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(6)
      seen.add(x)
    }
    expect(seen.size).toBe(6)
  })

  it('отбрасывает хвост, где n не укладывается целиком', () => {
    // Первые четыре байта — 0xFFFFFFFF (за пределом для n = 3), следующие — 5
    const bytes = [0xff, 0xff, 0xff, 0xff, 0, 0, 0, 5]
    let at = 0
    const random = (b: Uint8Array<ArrayBuffer>) => {
      for (let i = 0; i < b.length; i++) b[i] = bytes[at++]
      return b
    }
    expect(randomBelow(3, random)).toBe(2)
  })
})
