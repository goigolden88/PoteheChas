import { describe, expect, it } from 'vitest'
import { canSend, FEEDBACK_LATER, FEEDBACK_SENT, feedbackBody, feedbackMeta, feedbackReply, parseDraft } from './feedback'

const FULL_META = {
  version: '0.1.0',
  build: '2026-12-17 · e03d923',
  screen: 'settings',
  width: 390,
  theme: 'night',
  browser: 'Mozilla/5.0 (Linux; Android 14)',
}

describe('отзыв: тело запроса', () => {
  it('полное: app potehe, вид, текст и подпись без пробелов по краям, meta строками, trap как есть', () => {
    expect(feedbackBody({ kind: 'idea', text: '  Добавьте покер \n', name: ' Петя ', meta: FULL_META, trap: '' })).toEqual({
      app: 'potehe',
      kind: 'idea',
      text: 'Добавьте покер',
      name: 'Петя',
      meta: {
        version: '0.1.0',
        build: '2026-12-17 · e03d923',
        screen: 'settings',
        width: '390',
        theme: 'night',
        browser: 'Mozilla/5.0 (Linux; Android 14)',
      },
      trap: '',
    })
  })

  it('обрезка: текст — до 2000, подпись — до 60, каждое сведение — до 200', () => {
    const body = feedbackBody({ kind: 'bug', text: ' ' + 'а'.repeat(2500), name: 'я'.repeat(80), meta: { browser: 'x'.repeat(300) }, trap: '' })
    expect(body.text).toBe('а'.repeat(2000))
    expect(body.name).toBe('я'.repeat(60))
    expect(body.meta).toEqual({ browser: 'x'.repeat(200) })
  })

  it('пустая подпись и пустые сведения не идут; пустой meta — без поля meta', () => {
    const body = feedbackBody({ kind: 'wish', text: 'Текст', name: '   ', meta: { version: '', theme: undefined, screen: '  ' }, trap: '' })
    expect(body).toEqual({ app: 'potehe', kind: 'wish', text: 'Текст', trap: '' })
    expect('name' in body).toBe(false)
    expect('meta' in body).toBe(false)
    expect(feedbackBody({ kind: 'wish', text: 'Текст', name: '', meta: {}, trap: '' })).toEqual({ app: 'potehe', kind: 'wish', text: 'Текст', trap: '' })
  })

  it('частичный meta: только непустые поля', () => {
    expect(feedbackMeta({ version: '0.1.0', build: '', width: 0, theme: 'day' })).toEqual({ version: '0.1.0', width: '0', theme: 'day' })
  })

  it('поле-ловушка уходит как есть — решает Воркер', () => {
    expect(feedbackBody({ kind: 'bug', text: 'Текст', name: '', meta: {}, trap: 'http://spam' }).trap).toBe('http://spam')
  })

  it('данных игр в теле нет: только app, kind, text, name, meta, trap', () => {
    const body = feedbackBody({ kind: 'bug', text: 'Текст', name: 'Петя', meta: FULL_META, trap: '' })
    expect(Object.keys(body).sort()).toEqual(['app', 'kind', 'meta', 'name', 'text', 'trap'])
    expect(Object.keys(body.meta ?? {}).sort()).toEqual(['browser', 'build', 'screen', 'theme', 'version', 'width'])
  })
})

describe('отзыв: разбор ответа', () => {
  it('201 — отправлено', () => {
    expect(feedbackReply(201, { ok: true })).toEqual({ result: 'sent', message: FEEDBACK_SENT })
    expect(feedbackReply(201, null)).toEqual({ result: 'sent', message: FEEDBACK_SENT })
  })

  it('400 с error — текст Воркера', () => {
    expect(feedbackReply(400, { error: 'Слишком короткий текст' })).toEqual({ result: 'rejected', message: 'Слишком короткий текст' })
  })

  it('400 без тела или без текста — «попробуйте позже»', () => {
    expect(feedbackReply(400, null)).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(400, { error: '' })).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(400, { error: 42 })).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(400, 'не JSON')).toEqual({ result: 'later', message: FEEDBACK_LATER })
  })

  it('413 — текст Воркера', () => {
    expect(feedbackReply(413, { error: 'Слишком большой отзыв' })).toEqual({ result: 'rejected', message: 'Слишком большой отзыв' })
  })

  it('429, 502, 503, прочие коды — «попробуйте позже», даже с текстом Воркера', () => {
    expect(feedbackReply(429, null)).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(502, { error: 'Не получилось сохранить — попробуйте позже' })).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(503, { error: 'Отзывы пока не настроены' })).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(403, null)).toEqual({ result: 'later', message: FEEDBACK_LATER })
    expect(feedbackReply(200, { ok: true })).toEqual({ result: 'later', message: FEEDBACK_LATER })
  })

  it('нет сети или отмена по времени — «попробуйте позже»', () => {
    expect(feedbackReply(null, null)).toEqual({ result: 'later', message: FEEDBACK_LATER })
  })
})

describe('отзыв: можно ли отправить', () => {
  it('не меньше 3 знаков без пробелов по краям', () => {
    expect(canSend('')).toBe(false)
    expect(canSend('   ')).toBe(false)
    expect(canSend(' ок ')).toBe(false)
    expect(canSend('  ок!  ')).toBe(true)
    expect(canSend('а б')).toBe(true)
  })
})

describe('отзыв: черновик', () => {
  it('нет или испорчен — пустой, вид «Пожелание»', () => {
    const empty = { kind: 'wish', text: '', name: '' }
    expect(parseDraft(null)).toEqual(empty)
    expect(parseDraft('не JSON')).toEqual(empty)
    expect(parseDraft('42')).toEqual(empty)
    expect(parseDraft(JSON.stringify({ kind: 'poker', text: 5 }))).toEqual(empty)
  })

  it('сохранённый — как был, с пределами', () => {
    expect(parseDraft(JSON.stringify({ kind: 'bug', text: 'Текст', name: 'Петя' }))).toEqual({ kind: 'bug', text: 'Текст', name: 'Петя' })
    expect(parseDraft(JSON.stringify({ kind: 'idea', text: 'а'.repeat(2100), name: 'я'.repeat(70) }))).toEqual({
      kind: 'idea',
      text: 'а'.repeat(2000),
      name: 'я'.repeat(60),
    })
  })
})
