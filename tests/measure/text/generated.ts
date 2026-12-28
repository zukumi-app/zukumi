import type { TextCase } from './cases.ts';
import { keysOf } from '../../../packages/model/src/typed-object.ts';

const words = {
  de: 'Bitte die Werkzeuge bis Freitag zurück ins Regal räumen Leihschein Akkuschrauber Nachbarschaftshilfe Öffnungszeiten Haftpflichtversicherung Reservierungsbestätigung prüfen für über größer Straße Übergabe Jahreshauptversammlung Verantwortliche E-Mail-Verteiler 14:30 Uhr Samstag kaputt Säge und oder Ersatzteilbeschaffung Aufgabenverteilung',
  en: 'Please return the borrowed tools before Friday and check every reservation neighbourhood workshop responsibilities self-service opening hours battery-powered screwdriver don’t we’ll maintenance unfortunately spare parts volunteers shelf 2:30 pm organisation newsletter announcement',
  pl: 'Proszę oddać narzędzia do piątku i sprawdzić każdą rezerwację sąsiedzi wypożyczalnia świąteczne żółta wkrętarka źródło ćwiczenia półka łańcuch najprawdopodobniej niezapowiedziane odpowiedzialność ogłoszenie w o z godzina 14:30',
  tr: 'Lütfen ödünç alınan aletleri cuma gününe kadar geri getirin ve İstanbul ışık çalışma saatleri güncelleştirmelerimizdeki komşuluk değerlendirilmesi vidalama makinesi raf gönüllüler ağaç şehir sorumluluklarımız bugün 14:30',
} as const;
const emoji = '👍 🎉 👍🏽 👩‍👩‍👧 🇩🇪 ❤️ 1️⃣ 🏳️‍🌈 👨🏿‍🚀 😀 ✅ → ★ ☐'.split(' ');
const endings = [',', '.', '!', '?', ':', ' –', ';'];
const boxes = ['note', 'wide note', 'free text', 'start', 'end'] as const;
const languages = keysOf(words);

const START_VALUE = 20261223;
const COUNT = 200;
const MOST_WORDS = 60;

/** Repeatable numbers from 0 up to, but not including, the limit (mulberry32). */
function createDice(start: number): (limit: number) => number {
  let state = start;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * limit);
  };
}

function pick<T>(items: readonly T[], dice: (limit: number) => number): T {
  const item = items[dice(items.length)];
  if (item === undefined) throw new Error('Nothing to pick from.');
  return item;
}

/** Texts nobody chose: four languages, every second one with emoji, one to sixty words. */
function generate(): TextCase[] {
  const dice = createDice(START_VALUE);
  const writeText = (vocabulary: readonly string[], count: number, withEmoji: boolean): string => {
    let text = '';
    for (let word = 0; word < count; word += 1) {
      text += pick(vocabulary, dice);
      if (withEmoji && dice(5) === 0) text += pick(['', ' '], dice) + pick(emoji, dice);
      if (dice(8) === 0) text += pick(endings, dice);
      if (word < count - 1) text += dice(25) === 0 ? '\n' : ' ';
    }
    return text;
  };
  return Array.from({ length: COUNT }, (_, index): TextCase => {
    const language = languages[index % languages.length] ?? 'de';
    const withEmoji = Math.floor(index / languages.length) % 2 === 1;
    const count = 1 + dice(MOST_WORDS);
    const text = writeText(words[language].split(' '), count, withEmoji);
    return {
      name: `${String(index)} ${language}${withEmoji ? ' with emoji' : ''}, ${String(count)} words`,
      box: boxes[index % boxes.length] ?? 'note',
      language: language === 'en' ? 'en' : 'de',
      paragraphs: text.split('\n'),
    };
  });
}

export const generated: readonly TextCase[] = generate();
