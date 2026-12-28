import type { Page } from '@playwright/test';
import { answerOf, messageIn } from './answers.ts';
import { isRecord } from '../../scripts/json.ts';

const firstNames = [
  'Ada',
  'Bela',
  'Clara',
  'Dario',
  'Elif',
  'Fritz',
  'Greta',
  'Hanno',
  'Ilse',
  'Jaro',
];
const lastNames = [
  'Ahorn',
  'Birkner',
  'Clasen',
  'Drews',
  'Eichholz',
  'Falke',
  'Grund',
  'Hasel',
  'Immen',
  'Junker',
];
const colors = ['ocean', 'copper', 'violet'];

/** The lists of the server, to which more people come. */
function listed(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error('This is no list of people');
  return value;
}

interface Invented {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly label: null;
}

function person(number: number): Invented {
  const pick = (names: readonly string[], index: number): string =>
    names[index % names.length] ?? '';
  return {
    id: `00000000-0000-4000-9000-${String(number).padStart(12, '0')}`,
    name: `${pick(firstNames, number)} ${pick(lastNames, Math.floor(number / 10) + number)}`,
    color: pick(colors, number),
    label: null,
  };
}

/**
 * Lets a page believe that many more people are on the board or have access to it. They only exist
 * there, so the server would refuse to put them in charge. Has to begin before the board opens.
 */
export async function inventPeople(
  page: Page,
  board: string,
  { here, away }: { here: number; away: number },
): Promise<void> {
  const everybody = Array.from({ length: here + away }, (_, index) => person(index));
  const present = everybody.slice(0, here).map(({ id, name, color, label }) => ({
    connection: id,
    account: id,
    name,
    color,
    label,
    presence: { pointer: null, selection: [], writing: null, moving: null },
  }));
  await page.routeWebSocket('**/live', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      const message = messageIn(data);
      const { people } = message;
      socket.send(
        Array.isArray(people)
          ? JSON.stringify({ ...message, people: [...listed(people), ...present] })
          : data,
      );
    });
  });
  // Asked beforehand, because a test may end while a question of the page is still on its way.
  const response = await page.request.get(`/api/boards/${board}/people`);
  const known = await answerOf(response, isRecord);
  const answer = {
    people: [...listed(known['people']), ...everybody],
    assignable: [...listed(known['assignable']), ...everybody.map(({ id }) => id)],
  };
  await page.route(`**/api/boards/${board}/people`, (route) => route.fulfill({ json: answer }));
}
