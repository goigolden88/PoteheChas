import { describe, expect, it } from 'vitest'
import { ROLL_NOMINALS } from './config'
import { smashText } from './help'

describe('слова правил «Катись, фишка»', () => {
  it('что сносит каждый номинал', () => {
    expect(ROLL_NOMINALS.map((n) => [n, smashText(n)])).toEqual([
      [5, 'не сносит ничего'],
      [25, 'не сносит ничего'],
      [100, 'сносит стопку карт в 1 этаж'],
      [500, expect.stringMatching(/^сносит стопки карт до 2 /)],
    ])
  })
})
