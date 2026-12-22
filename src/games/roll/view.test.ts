import { describe, expect, it } from 'vitest'
import { seeded } from '../../random'
import { ROLL_BLOCKS, ROLL_CANVAS_ASPECT, ROLL_CELLAR,ROLL_JUMP_HEIGHT, ROLL_LEVELS, ROLL_REACT_SECONDS, ROLL_SHELF, ROLL_SPEED_MAX, ROLL_SPEED_START, ROLL_VIEW_HERO, ROLL_VIEW_MIN } from './config'
import { startRun } from './rules'
import { makePiece, makeTrack, trackFrom } from './track'
import { cameraFor, floorAt, fogWarning, groundAt, heroPose, LOOP_R, loopPath, screenX, screenY, spanFor, type Camera, type Focus } from './view'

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

  it('по высоте в кадре не меньше 11 диаметров — на холсте телефонов и компьютера (Р-32)', () => {
    for (const width of [288, 328, 358, 608]) {
      for (const speed of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
        const c = cameraFor(onTable(speed), width, width * ROLL_CANVAS_ASPECT, null, 0)
        expect(c.height / c.scale).toBeGreaterThanOrEqual(11)
      }
    }
  })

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

  it('на полке (Р-33) камера не прыгает: «стол» — стол под ней; прыжок с полки и стол — целиком в кадре', () => {
    const seed = 7
    const track = makeTrack(seed)
    const at = track.start(6) + track.piece(6).shelf!.x0 + 15
    expect(groundAt(track, at)).toBe(0)
    for (const speed of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
      for (const width of [288, 328, 358, 608]) {
        const height = width * ROLL_CANVAS_ASPECT
        const table = cameraFor(onTable(speed, at), width, height, null, 0)
        const y = ROLL_SHELF.h / 10
        // Верх полного прыжка с полки: 2,5 + 3,2 + сама фишка = 6,7
        for (const up of [0, ROLL_JUMP_HEIGHT]) {
          const c = cameraFor({ x: at, y: y + up, top: y + up + 1, ground: 0, speed }, width, height, table, 1 / 60)
          expect(c.bottom).toBeCloseTo(table.bottom, 9)
          expect(inside(c, at - 0.5, at + 0.5, 0, y + up + 1)).toBe(true)
        }
      }
    }
  })

  describe('подвал (Р-34)', () => {
    const track = makeTrack(7)
    const start = track.start(12)
    const cellar = track.piece(12).cellar!
    const D = ROLL_CELLAR.h / 10

    it('«стол» для камеры: на столе — уровень 0 и над трещиной, в подвале — его пол, на пандусе — пандус', () => {
      const at = (lx: number, floor: 0 | -1) => floorAt(track, { x: start + lx, floor })
      expect([cellar.entry.x0 - 2, cellar.entry.x0 + 1, cellar.ramp + 4].map((lx) => at(lx, 0))).toEqual([0, 0, 0])
      expect([cellar.entry.x0 + 1, cellar.ramp - 1].map((lx) => at(lx, -1))).toEqual([-D, -D])
      expect(at(cellar.ramp + 4, -1)).toBeCloseTo(-D / 2, 9)
      // Люк — дыра в столе: пока фишка на столе, камера не ныряет
      const hatched = trackFrom((i) => makePiece(i, seeded(i + 1), ROLL_LEVELS[3], 'cellar', false, true))
      expect(floorAt(hatched, { x: hatched.piece(0).cellar!.entry.x0 + 1, floor: 0 })).toBe(0)
    })

    it('со стола пол подвала виден и так; внизу прыжок кадр не качает, перекрытие над головой — в кадре', () => {
      for (const speed of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
        for (const width of [288, 328, 358, 608]) {
          const height = width * ROLL_CANVAS_ASPECT
          const table = cameraFor(onTable(speed), width, height, null, 0)
          expect(inside(table, 40, 41, -D, 0)).toBe(true)
          const low: Focus = { x: 40, y: -D, top: 1 - D, ground: -D, speed }
          const down = cameraFor(low, width, height, null, 0)
          for (const up of [0, ROLL_JUMP_HEIGHT]) {
            const c = cameraFor({ ...low, y: up - D, top: up - D + 1 }, width, height, down, 1 / 60)
            expect(c.bottom).toBeCloseTo(down.bottom, 9)
            // Перекрытие и преграды на нём, пол и сама фишка
            expect(inside(c, 39.5, 40.5, -D, Math.max(BLOCK_H, up - D + 1))).toBe(true)
          }
        }
      }
    })

    it('начало трещины видно не меньше чем за секунду', () => {
      for (const speed of [ROLL_SPEED_START, ROLL_SPEED_MAX]) {
        const c = cameraFor(onTable(speed, start + cellar.entry.x0 - speed), 288, 288 * ROLL_CANVAS_ASPECT, null, 0)
        expect(screenX(c, start + cellar.entry.x0 + 1)).toBeLessThanOrEqual(c.width)
      }
    })
  })
})

describe('знак «%» перед туманом (Р-32)', () => {
  // Стол 60 диаметров, туман — с 40-го; скорость старта — 8 в секунду, предупреждение — за 16 диаметров
  const withFog = (x1: number) =>
    trackFrom((index) => ({
      ...makePiece(index, seeded(1), ROLL_LEVELS[0], 'table', false),
      len: 60,
      ground: [{ x0: 0, x1: 60, y0: 0, y1: 0, pit: false }],
      blocks: [],
      fog: index === 1 ? { x0: 40, x1 } : null,
    }))
  const at = (x: number) => ({ ...startRun(1), x })
  const rightOf = (x: number) => x + spanFor(ROLL_SPEED_START, 358) * (1 - ROLL_VIEW_HERO)

  it('за 2 с пути — есть, раньше — нет; въехали — нет; за другим куском — тоже видит', () => {
    const track = withFog(58)
    const warned = (x: number) => fogWarning(track, at(x), rightOf(x))
    const x0 = 60 + 40
    expect([x0 - 17, x0 - 15.9, x0 - 9, x0 - 0.1, x0, x0 + 5, x0 + 30].map(warned)).toEqual([false, true, true, true, false, false, false])
    // На пределе скорости — раньше: 24 диаметра
    const fast = { ...at(x0 - 23), steps: 100_000 }
    expect(fogWarning(track, fast, fast.x + 14)).toBe(true)
    expect(fogWarning(track, { ...fast, x: x0 - 25 }, fast.x + 12)).toBe(false)
    // Туман — в следующем куске
    const near = trackFrom((index) => ({ ...withFog(58).piece(0), index, fog: index === 1 ? { x0: 2, x1: 20 } : null }))
    expect(fogWarning(near, at(55), rightOf(55))).toBe(true)
  })

  it('туман в кадре целиком — знака нет', () => {
    const short = withFog(47)
    const x = 60 + 40 - 2
    expect(rightOf(x)).toBeGreaterThan(60 + 47)
    expect(fogWarning(short, at(x), rightOf(x))).toBe(false)
    expect(fogWarning(short, at(x), 60 + 46)).toBe(true)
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
