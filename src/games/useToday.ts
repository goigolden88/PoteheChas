// Сегодня и его зачёт для выбора перед партией (Р-30) — общее для игр дня. Читается при каждом показе выбора, при
// возвращении в приложение и в полночь: панель, открытая со вчера, показывает сегодняшний день
import { useEffect, useState } from 'react'
import { loadDaily, type Daily } from './daily'
import { localDay, msToMidnight } from './stats'

// Местная дата и её зачёт (null — ещё не сыгран)
export type Today = { day: string; done: Daily | null }

// shown — выбор на экране; ответ null — ещё читается. Не прочиталось — как нет зачёта
export function useToday(game: string, shown: boolean): Today | null {
  const [today, setToday] = useState<Today | null>(null)
  useEffect(() => {
    if (!shown) return
    let asked = '' // день последнего чтения
    let turn = 0 // номер чтения: ответ прежнего не показывается
    let timer = 0
    const look = () => {
      const now = new Date()
      const day = localDay(now)
      clearTimeout(timer)
      timer = window.setTimeout(look, msToMidnight(now))
      // Тот же день — прежнее остаётся на экране, пока читается: кнопка не мигает
      if (day !== asked) setToday(null)
      asked = day
      const mine = ++turn
      const answer = (done: Daily | null) => {
        if (mine === turn) setToday({ day, done })
      }
      loadDaily(game, day).then(answer, () => answer(null))
    }
    const onVisibility = () => {
      if (!document.hidden) look()
    }
    look()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      turn = -1
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [game, shown])
  return today
}
