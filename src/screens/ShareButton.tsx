// «Поделиться» (Р-11, Р-30): строка итога и адрес приложения — одним текстом в чат.
// На телефоне — окно «Поделиться» (navigator.share); отказ пользователя — ничего. Нет его — копия в буфер
// и строка «Скопировано — вставьте в чат»; буфер недоступен — текст выделяемым полем «Скопируйте строку».
// Кнопка стоит в ряду .choices; children — остальные кнопки того же ряда (стоят перед ней). Стили — прежние.
import { useState, type ReactNode } from 'react'
import { shareText } from '../games/daily'

type Shown = 'none' | 'copied' | 'manual'

export function ShareButton({ line, children }: { line: string; children?: ReactNode }) {
  const [shown, setShown] = useState<Shown>('none')
  const text = shareText(line)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setShown('copied')
    } catch {
      setShown('manual')
    }
  }

  async function share() {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text })
      } catch (error) {
        // Отказ пользователя (закрыл окно) — ничего; окно не открылось по другой причине — копия в буфер
        if (!(error instanceof DOMException && error.name === 'AbortError')) await copy()
      }
      return
    }
    await copy()
  }

  return (
    <>
      <div className="choices">
        {children}
        <button type="button" className="big" onClick={() => void share()}>
          Поделиться
        </button>
      </div>
      {shown === 'copied' && (
        <p className="muted" role="status">
          Скопировано — вставьте в чат
        </p>
      )}
      {shown === 'manual' && (
        <label>
          <span className="field-label">Скопируйте строку</span>
          <textarea className="field" readOnly rows={4} value={text} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  )
}
