import type { Mark, Paragraph, ParagraphAttrs } from '../../../packages/model/src/index.ts';
import type { TextCase } from './cases.ts';

type Part = string | readonly [text: string, ...marks: Mark[]];

const bold: Mark = { type: 'bold' };
const italic: Mark = { type: 'italic' };
const underline: Mark = { type: 'underline' };
const strike: Mark = { type: 'strike' };
const brick: Mark = { type: 'color', attrs: { color: 'brick' } };
const blue: Mark = { type: 'color', attrs: { color: 'blue' } };
const link: Mark = { type: 'link', attrs: { href: 'https://example.org/' } };

function paragraph(parts: readonly Part[], attrs?: ParagraphAttrs): Paragraph {
  const nodes = parts.map((part) => (typeof part === 'string' ? ([part] as const) : part));
  return {
    type: 'paragraph',
    ...(attrs !== undefined && { attrs }),
    ...(nodes.length > 0 && {
      content: nodes.map(([text, ...marks]) => ({ type: 'text', text, marks })),
    }),
  };
}

function item(list: ParagraphAttrs['list'], level: number, ...parts: Part[]): Paragraph {
  return paragraph(parts, { list, level, ...(list === 'check' && { checked: level === 0 }) });
}

function textCase(name: string, box: TextCase['box'], ...content: Paragraph[]): TextCase {
  const paragraphs = content.map((entry) => (entry.content ?? []).map(({ text }) => text).join(''));
  return { name, box, language: 'de', paragraphs, content: { type: 'doc', content } };
}

const insurance = 'Haftpflichtversicherungsbescheinigung';

/** Looks and lists in every box, each look at least twice and next to every other. */
export const looks: readonly TextCase[] = [
  textCase('a bold word', 'note', paragraph(['Bitte ', ['heute', bold], ' abgeben'])),
  textCase('only bold', 'wide note', paragraph([['Alle Werkzeuge bis Freitag zurück', bold]])),
  textCase('an italic word', 'note', paragraph(['Das ', ['Leihwerk', italic], ' ist offen'])),
  textCase(
    'bold and italic overlapping',
    'free text',
    paragraph([
      'Bitte ',
      ['die ', bold],
      ['Regale ', bold, italic],
      ['prüfen', italic],
      ' und melden',
    ]),
  ),
  textCase('a long bold compound', 'note', paragraph(['Die ', [insurance, bold], ' abgeben'])),
  textCase(
    'a look within a word',
    'start',
    paragraph(['Haftpflicht', ['versicherungs', bold], 'bescheinigung und Schlüssel']),
  ),
  textCase('underlined', 'note', paragraph(['Bis ', ['Freitag um zehn', underline], ' Uhr'])),
  textCase('struck through', 'note', paragraph([['Säge ölen', strike], ' und aufräumen'])),
  textCase(
    'both lines at once',
    'free text',
    paragraph(['Preis ', ['zwanzig Euro', underline, strike], ' zehn Euro']),
  ),
  textCase('a link', 'wide note', paragraph(['Mehr dazu ', ['im Handbuch', link], ' nachlesen'])),
  textCase(
    'colours side by side',
    'note',
    paragraph([['AV', brick], ['AT', blue], ['To', brick], ' Ta', ['Va', blue]]),
  ),
  textCase(
    'a bold coloured link over two lines',
    'end',
    paragraph(['Anmeldung: ', ['Formular für neue Mitglieder', bold, brick, link]]),
  ),
  textCase(
    'emoji in bold text',
    'note',
    paragraph([
      ['Säge 🪚 zurück ', bold],
      ['✅ danke 👍🏽', bold, italic],
    ]),
  ),
  textCase(
    'a bulleted list',
    'note',
    item('bullet', 0, 'Kasse schließen'),
    item('bullet', 0, 'Licht aus'),
  ),
  textCase(
    'a list with levels',
    'free text',
    paragraph(['Aufbau']),
    item('number', 0, 'Tische holen'),
    item('number', 1, 'aus dem ', ['Keller', bold]),
    item('number', 1, 'aus der Werkstatt neben dem Eingang zum Hof und dem Lager'),
    item('number', 0, 'Stühle'),
  ),
  textCase(
    'a check list',
    'wide note',
    item('check', 0, ['Schlüssel ', strike], 'abgeben'),
    item('check', 1, 'Fenster ', ['alle', italic], ' schließen'),
    item('check', 0),
  ),
  textCase(
    'the deepest level in a small note',
    'note',
    item('bullet', 4, insurance),
    item('bullet', 0, 'Regal'),
  ),
  textCase(
    'a list after centred text',
    'start',
    paragraph([['Einkauf', bold]]),
    paragraph([]),
    item('bullet', 0, 'Schrauben ', ['M4', brick], ' und Dübel für die neuen Regale'),
  ),
  textCase('Arabic with a bold word', 'note', paragraph(['مرحبا ', ['بكم', bold], ' في الورشة'])),
  textCase(
    'an Arabic list',
    'wide note',
    item('bullet', 0, 'مرحبا بكم'),
    item('number', 0, 'شكرا'),
  ),
];
