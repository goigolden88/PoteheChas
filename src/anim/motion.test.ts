import { describe, expect, it } from 'vitest'
import { MOTION_KEY, motionOn, parseMotion } from './motion'

describe('выбор анимаций: разбор', () => {
  it('«on» и «off» читаются как есть', () => {
    expect(parseMotion('on')).toBe('on')
    expect(parseMotion('off')).toBe('off')
  })

  it('пусто и мусор — не выбирал', () => {
    for (const raw of [null, undefined, '', 'On', 'yes', 'true', 'constructor', 1, true, {}, ['on']]) {
      expect(parseMotion(raw)).toBeNull()
    }
  })

  it('ключ — рядом с гаммой', () => {
    expect(MOTION_KEY).toBe('potehe.motion')
  })
})

describe('выбор анимаций: идут ли', () => {
  it('не выбирал — по системе: включены, а при «Уменьшить движение» — нет', () => {
    expect(motionOn(null, false)).toBe(true)
    expect(motionOn(null, true)).toBe(false)
  })

  it('свой выбор главнее системы', () => {
    expect(motionOn('on', true)).toBe(true)
    expect(motionOn('off', false)).toBe(false)
  })
})
