import type { RichText } from '../../../packages/model/src/index.ts';

export interface TextCase {
  readonly name: string;
  readonly paragraphs: readonly string[];
  readonly box: 'note' | 'wide note' | 'free text' | 'start' | 'end' | 'narrow diamond';
  readonly language: 'en' | 'de';
  /** The same paragraphs with looks and lists. */
  readonly content?: RichText;
  /** Every line as it must appear in all browsers. Missing for scripts the board font lacks. */
  readonly lines?: readonly string[];
}

const long =
  'Am Samstag öffnet das Leihwerk Lindenau um zehn Uhr. Bitte bringt ausgeliehene Werkzeuge gereinigt zurück und tragt neue Reservierungen in die Liste am Eingang ein.';

export const cases: readonly TextCase[] = [
  {
    name: 'insurance sentence',
    box: 'note',
    language: 'de',
    paragraphs: ['Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben'],
    lines: ['Bitte die', 'Haftpflicht-', 'versicherungs-', 'bescheinigung bis', 'Freitag abgeben'],
  },
  {
    name: 'short text',
    box: 'note',
    language: 'de',
    paragraphs: ['Kasse schließen'],
    lines: ['Kasse', 'schließen'],
  },
  {
    name: 'one long compound',
    box: 'note',
    language: 'de',
    paragraphs: ['Donaudampfschifffahrtsgesellschaftskapitänsmützenhalterung'],
    lines: ['Donaudampf-', 'schifffahrts-', 'gesellschafts-', 'kapitäns-', 'mützenhalterung'],
  },
  {
    name: 'longest compound',
    box: 'note',
    language: 'de',
    paragraphs: ['Grundstücksverkehrsgenehmigungszuständigkeitsübertragungsverordnung'],
    lines: [
      'Grundstücks-',
      'verkehrs-',
      'genehmigungs-',
      'zuständigkeits-',
      'übertragungs-',
      'verordnung',
    ],
  },
  {
    name: 'long word in a narrow diamond',
    box: 'narrow diamond',
    language: 'de',
    paragraphs: ['Entscheidung'],
    lines: ['Entschei-', 'dung'],
  },
  {
    name: 'several compounds',
    box: 'note',
    language: 'de',
    paragraphs: ['Rechtsschutzversicherungsgesellschaften und Krankenversicherungskarten prüfen'],
    lines: [
      'Rechtsschutz-',
      'versicherungs-',
      'gesellschaften und',
      'Kranken-',
      'versicherungskarten',
      'prüfen',
    ],
  },
  {
    name: 'compounds in brackets',
    box: 'note',
    language: 'de',
    paragraphs: ['Raum (Betriebsratssitzungszimmer), „Arbeitsplatzbeschreibungen“ mitbringen!'],
    lines: [
      'Raum',
      '(Betriebsrats-',
      'sitzungszimmer),',
      '„Arbeitsplatz-',
      'beschreibungen“',
      'mitbringen!',
    ],
  },
  {
    name: 'several sentences',
    box: 'note',
    language: 'de',
    paragraphs: [long],
    lines: [
      'Am Samstag öffnet das',
      'Leihwerk Lindenau um',
      'zehn Uhr. Bitte bringt',
      'ausgeliehene Werkzeuge',
      'gereinigt zurück und tragt',
      'neue Reservierungen in',
      'die Liste am Eingang ein.',
    ],
  },
  {
    name: 'several sentences, wide',
    box: 'wide note',
    language: 'de',
    paragraphs: [long],
    lines: [
      'Am Samstag öffnet das Leihwerk',
      'Lindenau um zehn Uhr. Bitte',
      'bringt ausgeliehene Werkzeuge',
      'gereinigt zurück und tragt neue',
      'Reservierungen in die Liste am',
      'Eingang ein.',
    ],
  },
  {
    name: 'several sentences, free text',
    box: 'free text',
    language: 'de',
    paragraphs: [long],
    lines: [
      'Am Samstag öffnet das Leihwerk Lindenau',
      'um zehn Uhr. Bitte bringt ausgeliehene',
      'Werkzeuge gereinigt zurück und tragt neue',
      'Reservierungen in die Liste am Eingang ein.',
    ],
  },
  {
    name: 'more text than fits',
    box: 'note',
    language: 'de',
    paragraphs: [`${long} ${long} ${long}`],
    lines: [
      'Am Samstag öffnet das',
      'Leihwerk Lindenau um zehn',
      'Uhr. Bitte bringt ausgeliehene',
      'Werkzeuge gereinigt zurück',
      'und tragt neue Reservierungen',
      'in die Liste am Eingang ein. Am',
      'Samstag öffnet das Leihwerk',
      'Lindenau um zehn Uhr. Bitte',
      'bringt ausgeliehene',
      'Werkzeuge gereinigt zurück',
      'und tragt neue Reservierungen',
      'in die Liste am Eingang ein. Am',
      'Samstag öffnet das Leihwerk',
      'Lindenau um zehn Uhr. Bitte',
      'bringt ausgeliehene',
      'Werkzeuge gereinigt zurück',
      'und tragt neue Reservierungen',
      'in die Liste am Eingang ein.',
    ],
  },
  {
    name: 'empty paragraph in between',
    box: 'note',
    language: 'de',
    paragraphs: ['Einkauf', '', 'Schrauben und Holzleim'],
    lines: ['Einkauf', 'Schrauben', 'und Holzleim'],
  },
  {
    name: 'aligned to the start',
    box: 'start',
    language: 'de',
    paragraphs: ['Holz sortieren', 'Werkbank für die Nachbarschaftshilfe aufbauen'],
    lines: ['Holz sortieren', 'Werkbank für die', 'Nachbarschaftshilfe', 'aufbauen'],
  },
  {
    name: 'aligned to the end',
    box: 'end',
    language: 'de',
    paragraphs: ['Holz sortieren', 'Werkbank für die Nachbarschaftshilfe aufbauen'],
    lines: ['Holz sortieren', 'Werkbank für die', 'Nachbarschaftshilfe', 'aufbauen'],
  },
  {
    name: 'kerning and ligatures',
    box: 'note',
    language: 'de',
    paragraphs: ['AVATAR To. Ty, WAVE „Väter“ (fi ffl) 1.234,50 €'],
    lines: ['AVATAR To.', 'Ty, WAVE', '„Väter“ (fi ffl)', '1.234,50 €'],
  },
  {
    name: 'existing hyphens',
    box: 'note',
    language: 'de',
    paragraphs: ['E-Mail-Verteiler für das Nordrhein-Westfalen-Treffen – Montag-Nachmittag'],
    lines: [
      'E-Mail-Verteiler',
      'für das Nordrhein-',
      'Westfalen-Treffen',
      '– Montag-',
      'Nachmittag',
    ],
  },
  {
    name: 'several spaces',
    box: 'note',
    language: 'de',
    paragraphs: ['  Eins  zwei   drei    vier und fünf   '],
    lines: ['  Eins  zwei', 'drei    vier', 'und fünf'],
  },
  {
    name: 'decomposed umlauts',
    box: 'note',
    language: 'de',
    paragraphs: ['Übergrößen für die Gemütlichkeitsüberprüfungsausschüsse zählen'.normalize('NFD')],
    lines: ['Übergrößen für', 'die', 'Gemütlichkeits-', 'überprüfungs-', 'ausschüsse zählen'].map(
      (line) => line.normalize('NFD'),
    ),
  },
  {
    name: 'emoji sequences',
    box: 'note',
    language: 'de',
    paragraphs: ['Team 👩‍👩‍👧 sagt 👍🏽 und feiert 🎉 am Freitag'],
    lines: ['Team 👩‍👩‍👧', 'sagt 👍🏽 und', 'feiert 🎉 am', 'Freitag'],
  },
  {
    name: 'only emoji',
    box: 'note',
    language: 'de',
    paragraphs: ['🇩🇪🇵🇱🇨🇿🇹🇷 🏳️‍🌈 ❤️ 1️⃣ 2️⃣ 👨🏿‍🚀👩🏻‍💻'],
    lines: ['🇩🇪🇵🇱🇨🇿🇹🇷', '🏳️‍🌈 ❤️ 1️⃣ 2️⃣', '👨🏿‍🚀👩🏻‍💻'],
  },
  {
    name: 'many emoji without spaces',
    box: 'note',
    language: 'de',
    paragraphs: [
      '😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗☺️😚😙🥲😋😛😜🤪😝🤑🤗🤭🤫🤔🤐🤨😐😑😶😏😒🙄',
    ],
    lines: [
      '😀😃😄😁😆😅🤣',
      '😂🙂🙃😉😊😇🥰',
      '😍🤩😘😗☺️😚😙',
      '🥲😋😛😜🤪😝🤑',
      '🤗🤭🤫🤔🤐🤨😐',
      '😑😶😏😒🙄',
    ],
  },
  {
    name: 'English',
    box: 'note',
    language: 'en',
    paragraphs: ['Responsibilities for the neighbourhood collaboration workshop'],
    lines: ['Responsibilities', 'for the', 'neighbourhood', 'collaboration', 'workshop'],
  },
  {
    name: 'Russian',
    box: 'wide note',
    language: 'de',
    paragraphs: ['Пожалуйста, проверьте инструменты перед возвратом в мастерскую'],
  },
  {
    name: 'Russian in large letters',
    box: 'note',
    language: 'de',
    paragraphs: ['Клей и дерево'],
  },
  {
    name: 'Greek in large letters',
    box: 'note',
    language: 'de',
    paragraphs: ['αβγδ λπω και ξύλο'],
  },
  {
    name: 'Polish',
    box: 'note',
    language: 'de',
    paragraphs: ['Zażółć gęślą jaźń i przygotuj świąteczne zaproszenia dla sąsiadów'],
    lines: ['Zażółć gęślą', 'jaźń i przygotuj', 'świąteczne', 'zaproszenia dla', 'sąsiadów'],
  },
  {
    name: 'Czech',
    box: 'note',
    language: 'de',
    paragraphs: ['Příliš žluťoučký kůň úpěl ďábelské ódy na nejneobhospodařovávatelnějším poli'],
    lines: [
      'Příliš žluťoučký',
      'kůň úpěl ďábelské',
      'ódy na',
      'nejneobhospo-',
      'dařovávatelnějším',
      'poli',
    ],
  },
  {
    name: 'Turkish',
    box: 'note',
    language: 'en',
    paragraphs: ['İstanbul’da ışık: Çekoslovakyalılaştıramadıklarımızdanmışsınızcasına'],
    lines: [
      'İstanbul’da ışık:',
      'Çekoslo-',
      'vakyalılaştıra-',
      'madıklarımızdan-',
      'mışsınızcasına',
    ],
  },
  {
    name: 'web address',
    box: 'note',
    language: 'de',
    paragraphs: [
      'https://leihwerk-lindenau.example/werkzeuge/akkuschrauber?ausleihe=2027-01-15&ort=lindenau',
    ],
    lines: [
      'https://leihwerk-',
      'lindenau.example/',
      'werkzeuge/akkusc',
      'hrauber?ausleihe=',
      '2027-01-',
      '15&ort=lindenau',
    ],
  },
  {
    name: 'one character repeated',
    box: 'note',
    language: 'de',
    paragraphs: ['m'.repeat(120)],
    lines: [
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmm',
      'mmmmmmmm',
    ],
  },
  {
    name: 'Arabic',
    box: 'note',
    language: 'de',
    paragraphs: ['يرجى تسليم شهادة التأمين قبل يوم الجمعة'],
  },
  {
    name: 'Arabic with Latin and digits',
    box: 'note',
    language: 'de',
    paragraphs: ['الاجتماع مع Lindenau في الساعة 14:30 يوم الجمعة'],
  },
  {
    name: 'Arabic with emoji',
    box: 'note',
    language: 'de',
    paragraphs: ['شكرا 🎉 جزيلا 👍🏽 للجميع في الحي'],
  },
  {
    name: 'Arabic with Russian and emoji',
    box: 'wide note',
    language: 'de',
    paragraphs: ['شكرا Клей и дерево 🎉 дом جزيلا 👍🏽 ★ للجميع'],
  },
  {
    name: 'Hebrew with Greek and emoji',
    box: 'note',
    language: 'de',
    paragraphs: ['תודה 🎉 αβγδ λπω 👍🏽'],
  },
  {
    name: 'Arabic and Russian with emoji within German',
    box: 'wide note',
    language: 'de',
    paragraphs: ['Danke 🎉 Пожалуйста, مرحبا 👍🏽 بكم 🇩🇪 спасибо'],
  },
  {
    name: 'Arabic within German',
    box: 'note',
    language: 'de',
    paragraphs: ['Herzlich willkommen, مرحبا بكم جميعا an alle Nachbarn'],
  },
  {
    name: 'Hebrew',
    box: 'note',
    language: 'de',
    paragraphs: ['נא להגיש את אישור הביטוח עד יום שישי'],
  },
  { name: 'symbols', box: 'note', language: 'de', paragraphs: ['→ ✓ ☐ ★ © ™ ½ № ≤ 5 m²'] },
];

/**
 * Browsers kern kana in the document and on the canvas differently, and the board font has none.
 * Only the lines agree.
 */
export const japanese: TextCase = {
  name: 'Japanese',
  box: 'note',
  language: 'de',
  paragraphs: ['金曜日までに保険証明書を提出してください。よろしくお願いします。'],
};
