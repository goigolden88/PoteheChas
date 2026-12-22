// «Катись, фишка»: ключи рекорда в 'stats:roll' (Р-29, Р-31). Отдельно от rules.ts — их читает «Статистика»
// (src/screens/statsLines.ts), а rules.ts сам зависит от неё через строку «Поделиться» (src/games/daily.ts)
import { ROLL_RECORD_RULES, ROLL_VARIANT_BONUSES, ROLL_VARIANT_PLAIN } from './config'

// Метка версии правил рекордов в конце ключа — тот же приём, что у «Кладоискателя» (Р-23)
const RULES_TAG = /\s#(\d+)$/

// Вариант рекорда по настройке забега: «с бонусами #2» / «без бонусов #2»
export const rollVariant = (bonuses: boolean): string => `${bonuses ? ROLL_VARIANT_BONUSES : ROLL_VARIANT_PLAIN} #${ROLL_RECORD_RULES}`

// Вариант рекорда для «Статистики»: нынешние правила — без метки; прежние (без метки или с прежней) — с пометкой
export function rollVariantLabel(key: string): string {
  const tag = RULES_TAG.exec(key)
  const bare = tag ? key.slice(0, tag.index) : key
  return tag && Number(tag[1]) === ROLL_RECORD_RULES ? bare : `${bare} (прежние правила)`
}
