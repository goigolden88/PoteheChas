// «Сообщить об ошибке или идее» внизу «Настроек» (Р-23): кнопка раскрывает на месте карточку с формой, без нового
// адреса; «Свернуть» — закрывает, черновик остаётся (и в localStorage — до удачной отправки). Отправка — POST
// Воркеру отзывов только по нажатию «Отправить»; другого запроса в сеть у приложения нет
import { useEffect, useId, useRef, useState } from 'react'
import { FEEDBACK_NAME_MAX, FEEDBACK_TEXT_MAX, FEEDBACK_TIMEOUT_MS, FEEDBACK_URL } from '../config'
import {
  canSend,
  FEEDBACK_DRAFT_KEY,
  FEEDBACK_KINDS,
  feedbackBody,
  feedbackMeta,
  feedbackReply,
  parseDraft,
  type FeedbackDraft,
  type FeedbackMeta,
  type FeedbackReply,
} from '../feedback'
import { themeOf } from '../theme'
import { loadThemeChoice } from './theme'

// Сведения сейчас: версия и сборка — как в строке версии на главной; экран; ширина окна; гамма; браузер
function metaNow(): FeedbackMeta {
  return {
    version: __APP_VERSION__,
    build: `${__BUILD_DATE__} · ${__BUILD_COMMIT__}`,
    screen: 'settings',
    width: innerWidth,
    theme: themeOf(loadThemeChoice()),
    browser: navigator.userAgent,
  }
}

const META_LABELS: [string, string][] = [
  ['version', 'Версия'],
  ['build', 'Сборка'],
  ['screen', 'Экран'],
  ['width', 'Ширина окна'],
  ['theme', 'Гамма'],
  ['browser', 'Браузер'],
]

function loadDraft(): FeedbackDraft {
  try {
    return parseDraft(localStorage.getItem(FEEDBACK_DRAFT_KEY))
  } catch {
    return parseDraft(null)
  }
}

function saveDraft(draft: FeedbackDraft | null) {
  try {
    if (draft && (draft.text || draft.name)) localStorage.setItem(FEEDBACK_DRAFT_KEY, JSON.stringify(draft))
    else localStorage.removeItem(FEEDBACK_DRAFT_KEY)
  } catch {
    // нет места или запрещено — черновик живёт, пока открыты «Настройки»
  }
}

// Отправить: код ответа и тело JSON; нет сети или 15 с без ответа — код null
async function post(body: unknown): Promise<{ status: number | null; data: unknown }> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), FEEDBACK_TIMEOUT_MS)
  try {
    const response = await fetch(FEEDBACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abort.signal,
    })
    const data: unknown = await response.json().catch(() => null)
    return { status: response.status, data }
  } catch {
    return { status: null, data: null }
  } finally {
    clearTimeout(timer)
  }
}

export function FeedbackCard() {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(loadDraft)
  const [trap, setTrap] = useState('')
  const [sending, setSending] = useState(false)
  const [reply, setReply] = useState<FeedbackReply | null>(null)
  const [meta, setMeta] = useState(() => feedbackMeta(metaNow()))
  const sendingRef = useRef(false) // двойное касание — один отзыв: флаг ставится до перерисовки
  const id = useId()

  useEffect(() => saveDraft(draft), [draft])

  const edit = (part: Partial<FeedbackDraft>) => {
    setDraft((d) => ({ ...d, ...part }))
    setReply(null)
  }

  const send = async () => {
    if (sendingRef.current || !canSend(draft.text)) return
    sendingRef.current = true
    setSending(true)
    setReply(null)
    const { status, data } = await post(feedbackBody({ ...draft, meta: metaNow(), trap }))
    const r = feedbackReply(status, data)
    if (r.result === 'sent') setDraft((d) => ({ ...d, text: '', name: '' }))
    setReply(r)
    sendingRef.current = false
    setSending(false)
  }

  if (!open) {
    return (
      <button type="button" className="big feedback-open" onClick={() => setOpen(true)}>
        Сообщить об ошибке или идее
      </button>
    )
  }

  return (
    <section className="card feedback" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Сообщить об ошибке или идее</h2>
      <div className="choices" role="group" aria-label="Вид отзыва">
        {FEEDBACK_KINDS.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className={draft.kind === kind ? 'big primary' : 'big'}
            aria-pressed={draft.kind === kind}
            onClick={() => edit({ kind })}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="field-label" htmlFor={`${id}-text`}>
        Текст отзыва
      </label>
      <textarea
        id={`${id}-text`}
        className="field"
        rows={5}
        maxLength={FEEDBACK_TEXT_MAX}
        value={draft.text}
        onChange={(e) => edit({ text: e.target.value })}
      />
      <p className="field-count muted" aria-live="polite">
        {draft.text.length} / {FEEDBACK_TEXT_MAX}
      </p>

      <label className="field-label" htmlFor={`${id}-name`}>
        Как вас подписать (по желанию)
      </label>
      <input
        id={`${id}-name`}
        className="field"
        type="text"
        maxLength={FEEDBACK_NAME_MAX}
        value={draft.name}
        onChange={(e) => edit({ name: e.target.value })}
      />

      {/* Ловушка для ботов: человек её не видит и не попадает в неё с клавиатуры — у него всегда пусто */}
      <div className="feedback-trap" aria-hidden="true">
        <input type="text" name="trap" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
      </div>

      <div className="choices">
        <button type="button" className="big primary" disabled={sending || !canSend(draft.text)} onClick={send}>
          {sending ? 'Отправляю…' : 'Отправить'}
        </button>
        <button type="button" className="big" onClick={() => setOpen(false)}>
          Свернуть
        </button>
      </div>

      <p role="status" className={`feedback-reply${reply ? (reply.result === 'sent' ? ' sent' : ' failed') : ''}`}>
        {reply?.message}
      </p>

      <p className="feedback-note muted">Отзыв увидит только разработчик. Не пишите паролей и личного.</p>

      <details className="feedback-meta" onToggle={(e) => e.currentTarget.open && setMeta(feedbackMeta(metaNow()))}>
        <summary>Что приложится</summary>
        <dl>
          {META_LABELS.filter(([key]) => meta[key]).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{meta[key]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  )
}
