import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { ROLL_BLOCKS, ROLL_CANVAS_ASPECT, ROLL_LEVELS, ROLL_REACT_SECONDS, ROLL_SPEED_MAX, ROLL_SPEED_START, ROLL_VIEW_MIN } from './config'
import { makePiece, makeTrack, trackFrom } from './track'
import { cameraFor, groundAt, heroPose, LOOP_R, loopPath, screenX, screenY, spanFor, type Camera, type Focus } from './view'

// Самая широкая и самая высокая преграда на столе (в диаметрах)
const BLOCK_W = Math.max(...Object.values(ROLL_BLOCKS).map((b) => b.w)) / 10
const BLOCK_H = Math.max(...Object.values(ROLL_BLOCKS).map((b) => b.h)) / 10

const onTable = (speed: number, x = 40): Focus => ({ x, y: 0, top: 1, ground: 0, speed })

// Прямоугольник мира целиком в кадре
function inside(c: Camera, x0: number, x1: number, y0: number, y1: number): boolean {
  const eps = 1e-9
  return screenX(c, x0) >= -eps && screenX(c, x1) <= c.width + eps && screenY(c, y0) <= c.height + eps && screenY(c, y1) >= -eps
}

describe('камера «Катись, фишка»', () => {
  for (const speed of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
    for (const width of [320, 390, 1366]) {
      const height = Math.round(width * ROLL_CANVAS_ASPECT)
      it(`скорость ${speed}, холст ${width} px: фишка в левой трети, преграда на расстоянии реакции — в кадре`, () => {
        const f = onTable(speed)
        const c = cameraFor(f, width, height, null, 0)
        // Фишка целиком в кадре, её середина — в левой трети
        expect(inside(c, f.x - 0.5, f.x + 0.5, 0, 1)).toBe(true)
        expect(screenX(c, f.x)).toBeLessThanOrEqual(width / 3)
        // Преграда за путём реакции от передней кромки фишки — целиком в кадре, и по высоте тоже
        const x0 = f.x + 0.5 + speed * ROLL_REACT_SECONDS
        expect(inside(c, x0, x0 + BLOCK_W, 0, BLOCK_H)).toBe(true)
      })
    }
  }

  it('на скорости камера отъезжает: кадр шире', () => {
    expect(spanFor(ROLL_SPEED_MAX, 390)).toBeGreaterThan(spanFor(ROLL_SPEED_START, 390))
    expect(spanFor(ROLL_SPEED_START, 390)).toBeGreaterThanOrEqual(ROLL_VIEW_MIN)
  })

  it('разгон рывком: кадр сразу не уже нужного, сжимается плавно', () => {
    const slow = cameraFor(onTable(ROLL_SPEED_START), 390, 234, null, 0)
    const fast = cameraFor(onTable(ROLL_SPEED_MAX), 390, 234, slow, 1 / 60)
    expect(fast.span).toBeGreaterThanOrEqual(spanFor(ROLL_SPEED_MAX, 390))
    const back = cameraFor(onTable(ROLL_SPEED_START), 390, 234, fast, 1 / 60)
    expect(back.span).toBeLessThan(fast.span)
    expect(back.span).toBeGreaterThan(spanFor(ROLL_SPEED_START, 390))
  })

  it('по высоте — плавно за прыжком, но фишка всегда в кадре', () => {
    let c = cameraFor(onTable(ROLL_SPEED_START), 320, 192, null, 0)
    // Фишка резко высоко (трамплин): камера не успела — фишка всё равно в кадре
    const high: Focus = { x: 41, y: 6, top: 7, ground: 0, speed: ROLL_SPEED_START }
    c = cameraFor(high, 320, 192, c, 1 / 60)
    expect(inside(c, high.x - 0.5, high.x + 0.5, high.y, high.top)).toBe(true)
    // Дальше камера догоняет: стол — ближе к низу кадра на столе
    for (let k = 0; k < 120; k++) c = cameraFor(onTable(ROLL_SPEED_START, 42), 320, 192, c, 1 / 60)
    expect(inside(c, 41.5, 42.5, 0, 1)).toBe(true)
    expect(screenY(c, 0)).toBeGreaterThan(192 / 2)
  })
})

describe('петля на холсте', () => {
  it('путь непрерывен, начинается и кончается на столе, верх — на высоте круга', () => {
    const len = 12
    const start = loopPath(len, 0)
    const end = loopPath(len, 1)
    expect(start).toMatchObject({ dx: 0, y: 0.5 })
    expect(end.dx).toBeCloseTo(len)
    expect(end.y).toBeCloseTo(0.5)
    let prev = start
    let top = 0
    for (let k = 1; k <= 1000; k++) {
      const p = loopPath(len, k / 1000)
      expect(Math.hypot(p.dx - prev.dx, p.y - prev.y)).toBeLessThan(0.1)
      top = Math.max(top, p.y)
      prev = p
    }
    expect(top).toBeCloseTo(0.5 + 2 * LOOP_R, 2)
  })

  it('фишка в петле поворачивается без скачка на выходе (целые обороты за круг)', () => {
    const level = ROLL_LEVELS[ROLL_LEVELS.length - 1]
    const track = trackFrom((i) => makePiece(i, seeded(i + 1), level, 'loop', false))
    const p = track.piece(0)
    const loop = p.loop!
    const before = heroPose(track, { x: loop.x1 - 1e-6, y: 0, flat: 0 })
    const after = heroPose(track, { x: loop.x1 + 1e-6, y: 0, flat: 0 })
    const d = Math.abs(before.angle - after.angle) % (2 * Math.PI)
    expect(Math.min(d, 2 * Math.PI - d)).toBeLessThan(1e-3)
    expect(after.x).toBeCloseTo(before.x)
  })

  it('стол под фишкой: на разгоне — уровень стола', () => {
    expect(groundAt(makeTrack(7), 5)).toBe(0)
  })
})
