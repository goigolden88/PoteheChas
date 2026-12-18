// Отзыв из приложения (Р-26): тело запроса Воркеру отзывов, разбор ответа, можно ли отправить, черновик.
// Чистые функции; отправка (fetch) — в форме, src/screens/FeedbackCard.tsx. Данных игр здесь нет и быть не должно:
// кошелёк, ставки, статистика и рекорды в отзыв не идут
import { FEEDBACK_META_MAX, FEEDBACK_NAME_MAX, FEEDBACK_TEXT_MAX, FEEDBACK_TEXT_MIN } from './config'

export type FeedbackKind = 'bug' | 'wish' | 'idea'

// Кнопки вида — по порядку на экране; сначала выбрано «Пожелание»
export const FEEDBACK_KINDS: [FeedbackKind, string][] = [
  ['bug', 'Ошибка'],
  ['wish', 'Пожелание'],
  ['idea', 'Идея'],
]
export const FEEDBACK_KIND_DEFAULT: FeedbackKind = 'wish'

// Сведения, которые прикладываются сами: версия, сборка, экран, ширина окна, гамма, браузер
export type FeedbackMeta = Partial<Record<'version' | 'build' | 'screen' | 'width' | 'theme' | 'browser', string | number>>

// Тело запроса по договору Воркера
export type FeedbackBody = {
  app: 'potehe'
  kind: FeedbackKind
  text: string
  name?: string
  meta?: Record<string, string>
  trap: string
}

// Черновик формы: держится до удачной отправки
export type FeedbackDraft = { kind: FeedbackKind; text: string; name: string }

// Ключ черновика в localStorage (IndexedDB не трогается); стирается после 201
export const FEEDBACK_DRAFT_KEY = 'potehe.feedbackDraft'

export const isFeedbackKind = (raw: unknown): raw is FeedbackKind => raw === 'bug' || raw === 'wish' || raw === 'idea'

// «Отправить» доступна: в тексте без пробелов по краям не меньше 3 знаков (меньше Воркер не примет)
export const canSend = (text: string): boolean => text.trim().length >= FEEDBACK_TEXT_MIN

// Сведения, как они уйдут: строкой, каждая не длиннее 200 знаков; пустые не идут
export function feedbackMeta(meta: FeedbackMeta): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue
    const text = String(value).trim().slice(0, FEEDBACK_META_MAX)
    if (text) out[key] = text
  }
  return out
}

// Тело запроса: текст — без пробелов по краям и не длиннее 2000; подпись — до 60, пустая не идёт;
// сведений нет — нет и `meta`; поле-ловушка — как есть (у человека пустое)
export function feedbackBody(input: { kind: FeedbackKind; text: string; name: string; meta: FeedbackMeta; trap: string }): FeedbackBody {
  const body: FeedbackBody = { app: 'potehe', kind: input.kind, text: input.text.trim().slice(0, FEEDBACK_TEXT_MAX), trap: input.trap }
  const name = input.name.trim().slice(0, FEEDBACK_NAME_MAX)
  if (name) body.name = name
  const meta = feedbackMeta(input.meta)
  if (Object.keys(meta).length) body.meta = meta
  return body
}

export const FEEDBACK_SENT = 'Спасибо, отправлено'
export const FEEDBACK_LATER = 'Не получилось — попробуйте позже'

// Итог отправки: отправлено (поля очистить) / Воркер отказал со своим текстом / попробовать позже.
// Не отправлено — текст формы остаётся
export type FeedbackReply = { result: 'sent' | 'rejected' | 'later'; message: string }

// Разбор ответа: код (null — нет сети или отмена по времени) и тело JSON (не JSON — null)
export function feedbackReply(status: number | null, body: unknown): FeedbackReply {
  if (status === 201) return { result: 'sent', message: FEEDBACK_SENT }
  if (status === 400 || status === 413) {
    const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
    if (typeof error === 'string' && error.trim()) return { result: 'rejected', message: error.trim() }
  }
  return { result: 'later', message: FEEDBACK_LATER }
}

// Черновик из localStorage: нет или испорчен — пустой с видом по умолчанию
export function parseDraft(raw: string | null): FeedbackDraft {
  const empty: FeedbackDraft = { kind: FEEDBACK_KIND_DEFAULT, text: '', name: '' }
  if (!raw) return empty
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return empty
  }
  if (!value || typeof value !== 'object') return empty
  const v = value as Record<string, unknown>
  return {
    kind: isFeedbackKind(v.kind) ? v.kind : FEEDBACK_KIND_DEFAULT,
    text: typeof v.text === 'string' ? v.text.slice(0, FEEDBACK_TEXT_MAX) : '',
    name: typeof v.name === 'string' ? v.name.slice(0, FEEDBACK_NAME_MAX) : '',
  }
}
