// Выключатель анимаций (Р-17): галочка «Анимации» в «Настройках». Свой выбор человека главнее; не выбирал —
// включены, а при системном «Уменьшить движение» (prefers-reduced-motion: reduce) — выключены.
// Выбор живёт на этом телефоне в localStorage (MOTION_KEY, как гамма — potehe.theme): это не данные игр.
// Выключено — элементы сразу на местах, переворота и вспышки нет, итог тот же.
//
// Источник: Magic_Fishki, main c036a04 — src/screens/pokerStorage.ts, строки 198–209 (loadCardAnim), по
// описанию задачи #13 (сам файл исполнителю был недоступен). Копия приёма, Ш-219 Штаба.
export type Motion = 'on' | 'off'

export const MOTION_KEY = 'potehe.motion'

// Не 'on' и не 'off' (пусто, мусор) — не выбирал
export function parseMotion(raw: unknown): Motion | null {
  return raw === 'on' || raw === 'off' ? raw : null
}

// Идут ли анимации: выбор человека, а без него — по системе
export function motionOn(choice: Motion | null, reducedBySystem: boolean): boolean {
  return choice ? choice === 'on' : !reducedBySystem
}

export function loadMotionChoice(): Motion | null {
  try {
    return parseMotion(localStorage.getItem(MOTION_KEY))
  } catch {
    return null
  }
}

export function saveMotion(choice: Motion) {
  try {
    localStorage.setItem(MOTION_KEY, choice)
  } catch {
    // нет места или запрещено — выбор действует до закрытия
  }
  chosen = choice
}

// Выбор, сделанный с открытия приложения: действует, даже если запись в localStorage не прошла
let chosen: Motion | null = null

export function systemReducedMotion(): boolean {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

// Анимации на экране сейчас: спрашивают перед каждым полётом — выбор в «Настройках» действует сразу
export function motionEnabled(): boolean {
  return motionOn(chosen ?? loadMotionChoice(), systemReducedMotion())
}
