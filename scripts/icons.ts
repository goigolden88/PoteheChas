// Иконка «Потехе часа» — песочные часы на фишке: золотой обод с долями, тёмно-фиолетовое поле, часы с золотым
// песком. PNG рисуется при сборке, без сторонних библиотек: попиксельно, со сглаживанием, сжатие — zlib из Node.
// Тот же рисунок векторно — public/favicon.svg.
//
// Источник: Magic_Fishki, main b54cce7 — scripts/icons.ts (PNG-кодировщик, сглаживание, ICONS, маскируемая иконка);
// рисунок — свой (функция color). Копия, Ш-219 Штаба.
import { deflateSync } from 'node:zlib'

type RGB = [number, number, number]

// background_color манифеста — фон иконки и маскируемой иконки
const BACKGROUND: RGB = [21, 19, 31]
const GOLD: RGB = [231, 184, 74]
const CREAM: RGB = [245, 238, 220]
const FIELD: RGB = [58, 42, 110]
const GLASS: RGB = [104, 88, 160]

// Доля, до которой уменьшен рисунок в маскируемой иконке: круглая маска Android
// обрезает всё вне «безопасной зоны» (круг 0,8), рисунок остаётся в ней с запасом
const MASKABLE_SCALE = 0.8

// Песочные часы: две колбы-треугольника, сходятся в центре; крышки сверху и снизу
function inGlass(x: number, y: number): boolean {
  const ay = Math.abs(y)
  return ay <= 0.4 && Math.abs(x) <= 0.035 + (0.3 * ay) / 0.4
}

// Цвет точки; x, y — от −1 до 1 от центра, y — вниз. Фишка — в круге 0,78, вокруг — фон
function color(x: number, y: number, background: RGB): RGB {
  const r = Math.hypot(x, y)
  if (r > 0.78) return background
  if (r > 0.64) {
    // Обод: 8 золотых и 8 светлых долей, как у фишки
    const turn = (Math.atan2(y, x) / (2 * Math.PI) + 1 + 1 / 32) % 1
    return Math.floor(turn * 16) % 2 === 0 ? GOLD : CREAM
  }
  if (r > 0.6) return GOLD
  const ay = Math.abs(y)
  if (ay > 0.4 && ay <= 0.47 && Math.abs(x) <= 0.36) return CREAM // крышки
  if (inGlass(x, y)) {
    if (y > 0.18) return GOLD // песок внизу
    if (y < 0 && y > -0.2) return GOLD // остаток песка наверху, у горлышка
    if (Math.abs(x) < 0.02) return GOLD // струйка
    return GLASS
  }
  return FIELD
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

export type IconSpec = { size: number; maskable?: boolean }

// Квадратная PNG size×size, RGB; каждый пиксель — среднее 4×4 точек.
// Маскируемая — рисунок уменьшен до MASKABLE_SCALE в центре на фоне background_color
export function hourglassIcon({ size, maskable = false }: IconSpec): Buffer {
  const SS = 4
  const scale = maskable ? MASKABLE_SCALE : 1
  const row = 1 + size * 3
  const raw = Buffer.alloc(row * size)
  for (let py = 0; py < size; py++) {
    raw[py * row] = 0 // фильтр строки: без фильтра
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0]
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 2 - 1
          const y = ((py + (sy + 0.5) / SS) / size) * 2 - 1
          const c = color(x / scale, y / scale, BACKGROUND)
          sum[0] += c[0]
          sum[1] += c[1]
          sum[2] += c[2]
        }
      }
      const at = py * row + 1 + px * 3
      for (let i = 0; i < 3; i++) raw[at + i] = Math.round(sum[i] / (SS * SS))
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // бит на канал
  header[9] = 2 // RGB
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// Имя файла → сторона в пикселях и вид
export const ICONS: Record<string, IconSpec> = {
  'icon-192.png': { size: 192 },
  'icon-512.png': { size: 512 },
  'maskable-512.png': { size: 512, maskable: true },
  'apple-touch-icon.png': { size: 180 },
}
