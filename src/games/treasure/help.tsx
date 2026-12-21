// Правила «Кладоискателя» словами — карточка «Правила» на экране игры (Р-27). Клетки и значки — тем же видом,
// что на карте (классы .tr-cell и значки из screen.tsx); числа — из настроек игры (config.ts, rewards.ts):
// текст не врёт после подбора чисел. Правила — Р-10, Р-21, Р-22, Р-23 (одна подсказка, острова, бонусы), Р-30 (уровень дня)
import type { ReactNode } from 'react'
import { formatChips } from '../../wallet'
import { TREASURE_WIN, TREASURE_WIN_LARGE, TREASURE_WIN_SMALL } from '../rewards'
import {
  TREASURE_BLAST_PENALTY,
  TREASURE_BLAST_SECONDS,
  TREASURE_BONUSES_BY_AREA,
  TREASURE_HINT_MOVES,
  TREASURE_HINT_SECONDS,
  TREASURE_LIVES,
  TREASURE_SHOVEL_DIGS,
  TREASURE_SIZES,
} from './config'
import { DAILY_SETUP } from './island'
import { plural, type BonusKind } from './rules'
import { BonusMark, DefusedMark, Heart, MineDot, MineMark, PierMark, TreasureMark } from './screen'

const moves = (n: number) => `${n} ${plural(n, 'ход', 'хода', 'ходов')}`

// Клетка карты образцом: та же раскраска, что на карте, с подписью для чтения с экрана
function Cell({ kind, label, children }: { kind: string; label: string; children?: ReactNode }) {
  return (
    <span className={`tr-cell ${kind} help-cell`} role="img" aria-label={label}>
      {children}
    </span>
  )
}

// Строка таблицы: образец слева, пояснение справа
function Row({ sample, children }: { sample: ReactNode; children: ReactNode }) {
  return (
    <tr>
      <td className="help-sample">{sample}</td>
      <td>{children}</td>
    </tr>
  )
}

const BONUS_TEXT: [BonusKind, string, string][] = [
  ['shovel', 'Лопата', `кнопка «Лопата» под картой — следующие ${TREASURE_SHOVEL_DIGS} ${plural(TREASURE_SHOVEL_DIGS, 'раскопка', 'раскопки', 'раскопок')} без риска: мина под ними обезврежена`],
  ['detector', 'Миноискатель', 'кнопка «Миноискатель», затем касание любой клетки — мины в ней и в восьми соседних обведены'],
  ['compass', 'Компас', 'стрелка в клетке и строка под картой — в какой стороне ближайший клад'],
  ['heart', 'Сердце', `плюс жизнь, не больше ${TREASURE_LIVES}`],
]

export function TreasureRules() {
  const bonuses = TREASURE_BONUSES_BY_AREA.map((b) => b.count).join(' / ')
  const { small, medium, large } = TREASURE_SIZES
  return (
    <>
      <p>
        Цель — найти все клады за меньше ходов («На ходы») или быстрее («На время»). Карта — острова в море; копать можно
        сушу любого острова, клады — на разных островах, море не копается.
      </p>

      <h3>Что показывает раскопка</h3>
      <p>В клетке — одна подсказка:</p>
      <table className="help-table">
        <tbody>
          <Row
            sample={
              <Cell kind="dug gold" label="до клада 3">
                <span className="tr-num tr-gold-num">3</span>
              </Cell>
            }
          >
            Золотое число — «до клада»: шагов по горизонтали и вертикали до ближайшего клада (море не мешает). Рядом мин нет.
          </Row>
          <Row
            sample={
              <Cell kind="dug near" label="мин рядом: 1">
                <MineDot />
                <span className="tr-num tr-near-num">1</span>
              </Cell>
            }
          >
            Красное число с миной в углу — «мин рядом»: сколько мин в восьми клетках вокруг.
          </Row>
          <Row sample={<Cell kind="dug empty" label="пусто — подсказки нет" />}>
            Пусто — подсказки нет. Рядом может быть мина: часть клеток у мин немые.
          </Row>
          <Row
            sample={
              <Cell kind="dug chest found" label="клад найден">
                <TreasureMark />
              </Cell>
            }
          >
            Сундук — клад найден. Числа прежних раскопок пересчитываются на оставшиеся клады, изменившиеся подсвечены.
          </Row>
        </tbody>
      </table>

      <h3>Безопасно</h3>
      <table className="help-table">
        <tbody>
          <Row
            sample={
              <Cell kind="land pier" label="причал">
                <PierMark />
              </Cell>
            }
          >
            Причал — на каждом острове: он и клетки вокруг без мин.
          </Row>
        </tbody>
      </table>
      <ul>
        <li>Первая раскопка и восемь клеток вокруг — без мин.</li>
        <li>Клад и мина в одной клетке не лежат. Карту всегда можно пройти, не копая вслепую рядом с миной.</li>
      </ul>

      <h3>Жизни и подрыв</h3>
      <table className="help-table">
        <tbody>
          <Row
            sample={
              <Cell kind="dug blast" label="мина">
                <MineMark />
              </Cell>
            }
          >
            Подрыв — минус жизнь и +{moves(TREASURE_BLAST_PENALTY)} («На время» — +{TREASURE_BLAST_SECONDS} с).
          </Row>
          <Row
            sample={
              <span className="help-hearts" role="img" aria-label={`Жизни: ${TREASURE_LIVES}`}>
                {Array.from({ length: TREASURE_LIVES }, (_, i) => (
                  <Heart key={i} full />
                ))}
              </span>
            }
          >
            Жизней {TREASURE_LIVES}; кончились — партия проиграна, видны все клады и мины.
          </Row>
        </tbody>
      </table>
      <p className="muted">Мины на выбор до карты: «Нет», «Мало», «Много».</p>

      <h3>Бонусы</h3>
      <p>
        Спрятаны в клетках суши: на малой карте, средней и большой — {bonuses}. Найден — значок в углу раскопки. При минах «Нет»
        — только «Компас».
      </p>
      <table className="help-table">
        <tbody>
          {BONUS_TEXT.map(([kind, name, text]) => (
            <Row
              key={kind}
              sample={
                <Cell kind="dug bonus" label={`«${name}»`}>
                  <BonusMark kind={kind} arrow={kind === 'compass' ? 'ne' : null} />
                </Cell>
              }
            >
              <b>«{name}»</b> — {text}.
            </Row>
          ))}
          <Row
            sample={
              <Cell kind="dug defused" label="мина обезврежена лопатой">
                <MineMark />
                <DefusedMark />
              </Cell>
            }
          >
            Мина под «Лопатой» — обезврежена: жизнь цела, штрафа нет.
          </Row>
        </tbody>
      </table>

      <h3>Помощь</h3>
      <ul>
        <li>
          «Подсказка» — обводит клетку, где мины точно нет; цена +{moves(TREASURE_HINT_MOVES)} («На время» — +
          {TREASURE_HINT_SECONDS} с).
        </li>
        <li>
          «Помощник» — галочка до карты: тёмные клетки — клада нет, красная пунктирная рамка — тут может быть мина. Рекорды с
          ним — отдельно.
        </li>
        <li>Долгое касание клетки — пометка: «Тут нет», «Возможно тут», «Мина». Клетку с «Миной» касание не копает.</li>
      </ul>

      <h3>Счёт и награда</h3>
      <ul>
        <li>Ходы — раскопки, штрафы подрывов и цена подсказок.</li>
        <li>«Норма» — сколько ходов на этой карте понадобилось образцовому игроку, который копает только там, где мины точно нет.</li>
      </ul>
      <table className="help-table pay">
        <tbody>
          <tr>
            <td>
              Победа: малая {small.cols}×{small.rows}
            </td>
            <td>+{formatChips(TREASURE_WIN_SMALL)}</td>
          </tr>
          <tr>
            <td>
              средняя {medium.cols}×{medium.rows}
            </td>
            <td>+{formatChips(TREASURE_WIN)}</td>
          </tr>
          <tr>
            <td>
              большая {large.cols}×{large.rows}
            </td>
            <td>+{formatChips(TREASURE_WIN_LARGE)}</td>
          </tr>
          <tr>
            <td>«На ходы» не больше нормы — награда вдвое</td>
            <td>×2</td>
          </tr>
          <tr>
            <td>Проигрыш или брошенная карта</td>
            <td>0</td>
          </tr>
        </tbody>
      </table>
      <p className="muted">Своя карта — награда по площади.</p>

      <h3>Уровень дня</h3>
      <ul>
        <li>
          Кнопка «Уровень дня» на панели перед картой — одна карта на всех в этот день: {DAILY_SETUP.cols}×{DAILY_SETUP.rows},{' '}
          {DAILY_SETUP.treasures} {plural(DAILY_SETUP.treasures, 'клад', 'клада', 'кладов')}, мины «мало», на ходы, без
          «Помощника». Острова, клады и бонусы у друзей те же; мины ложатся от первой раскопки, поэтому норма у каждого своя.
        </li>
        <li>В зачёт — первая законченная партия дня (и проигранная, и брошенная): фишки и рекорд — как за обычную карту.</li>
        <li>Сыграли — кнопка «Уровень дня ✓». Повтор можно, но без фишек и рекорда: карта уже известна.</li>
        <li>
          «Поделиться» — строка с итогом и адресом приложения в чат: «Потехе час · Кладоискатель · 21.12 · 9 ходов (норма
          11)». На компьютере строка копируется — вставьте её в чат.
        </li>
      </ul>
    </>
  )
}
