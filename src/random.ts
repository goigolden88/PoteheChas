// Случайность игр (Р-03): по умолчанию — криптослучайность устройства (crypto.getRandomValues);
// для «уровня дня» и тестов — генератор по зерну (seeded). Правила игр получают её параметром.
//
// Источник: Magic_Fishki, main b54cce7 — тип RandomBytes из src/poker/tokens.ts:5,
// shuffle и randomBelow из src/poker/game.ts:85–103 (копия, Ш-219 Штаба). Генератор по зерну — свой.

// Наполнить массив случайными байтами и вернуть его (как crypto.getRandomValues)
export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>

export const cryptoRandom: RandomBytes = (b) => crypto.getRandomValues(b)

// Фишер–Йейтс на криптослучайности; random — для тестов и уровня дня
export function shuffle<T>(items: T[], random: RandomBytes = cryptoRandom): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1, random)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// Равномерно 0…n−1: числа из хвоста, где n не укладывается целиком, отбрасываются
export function randomBelow(n: number, random: RandomBytes = cryptoRandom): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n
  for (;;) {
    const b = random(new Uint8Array(4))
    const x = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0
    if (x < limit) return x % n
  }
}

// Зерно уровня дня (Р-11, Р-30): 32 бита из местной даты «ГГГГММДД» и id игры — FNV-1a по строке
// '<день>:<игра>' ('20261221:treasure'), только целыми операциями: одно и то же на любом устройстве.
// Значения закреплены тестом и не меняются никогда — иначе у друзей на разных версиях разные карты
export function daySeed(day: string, game: string): number {
  const text = `${day}:${game}`
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return h
}

// Генератор по зерну (mulberry32): одно зерно — одна и та же последовательность байтов на любом
// устройстве. Не для секретов — только для повторяемых раскладов (уровень дня, тесты)
export function seeded(seed: number): RandomBytes {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
  return (bytes) => {
    for (let i = 0; i < bytes.length; i += 4) {
      const x = next()
      for (let k = 0; k < 4 && i + k < bytes.length; k++) bytes[i + k] = (x >>> (24 - 8 * k)) & 0xff
    }
    return bytes
  }
}
