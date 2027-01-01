import { expect, it, vi } from 'vitest';
import { computed } from 'vue';
import { knownCodes } from '../../i18n/inheritance';
import { pluralForms, pluralRule, pluralRules } from '../../i18n/plural-forms';
import type { Table } from './loaded-areas';
import { fillText, Messages, type MessagePorts } from './messages';

const table = (text: string) => () => Promise.resolve({ app: { name: text } });

function setUp(ports: Partial<MessagePorts> = {}) {
  const keep = vi.fn<MessagePorts['keep']>();
  const missing = vi.fn<MessagePorts['missing']>();
  const start = new Map([
    ['en', [table('Board'), () => Promise.resolve({ list: { empty: 'Nothing here' } })]],
    ['de', [table('Tafel')]],
  ]);
  return {
    keep,
    missing,
    messages: new Messages({ start, rules: pluralRules, keep, missing, ...ports }, 'en'),
  };
}

it.each([
  ['a value', 'Hello {name}', { name: 'Mira' }, 'Hello Mira'],
  ['spaces around the name', 'Hello { name }', { name: 'Mira' }, 'Hello Mira'],
  ['a number', '{count} votes', { count: 3 }, '3 votes'],
  ['the same value twice', '{name} and {name}', { name: 'Mira' }, 'Mira and Mira'],
  ['a value that looks like a place', '{name}', { name: '{count}' }, '{count}'],
  ['a value that is missing', 'Hello {name}', {}, 'Hello '],
  ['a value with markup', '{name}', { name: '<b>$&</b>' }, '<b>$&</b>'],
])('SPR-01: with %s should fill the text', (_case, text, values, filled) => {
  expect(fillText(text, values, pluralRule('en'))).toBe(filled);
});

const counts = [0, 1, 2, 5, 11, 21];

it.each([
  ['en', 'other one other other other other'],
  ['de', 'other one other other other other'],
  ['es', 'other one other other other other'],
  ['fr', 'one one other other other other'],
  ['hi', 'one one other other other other'],
  ['it', 'other one other other other other'],
  ['ja', 'other other other other other other'],
  ['pt', 'one one other other other other'],
  ['pt-PT', 'other one other other other other'],
  ['ru', 'many one few many many one'],
  ['zh-Hans', 'other other other other other other'],
  ['ar', 'zero one two few many many'],
])('SPR-01 AK3, AK5: with %s should take the form for each count', (language, taken) => {
  const text = pluralForms(language).join(' | ');
  const rule = pluralRule(language);

  expect(counts.map((count) => fillText(text, { count }, rule)).join(' ')).toBe(taken);
});

it('SPR-01 AK3: with every known language should be among those counted here', () => {
  expect(knownCodes).toHaveLength(12);
});

it('SPR-01 AK3: with a language that counts in another way should follow its own rule', async () => {
  const notes = () => Promise.resolve({ app: { notes: 'one | few | many | other' } });
  const { messages } = setUp({
    start: new Map([['ru', [notes]]]),
    rules: { ...pluralRules, ru: pluralRule('ru') },
  });
  await messages.loadStart('ru');

  const taken = counts.map((count) => messages.t('app.notes', { count }, 'ru'));
  expect(taken).toEqual(['many', 'one', 'few', 'many', 'many', 'one']);
});

it('with the artificial language should count like the source', async () => {
  const notes = () => Promise.resolve({ app: { notes: 'One note | {count} notes' } });
  const { messages } = setUp({ start: new Map([['qps', [notes]]]) });
  await messages.loadStart('qps');

  expect(counts.map((count) => messages.t('app.notes', { count }, 'qps'))).toEqual([
    '0 notes',
    'One note',
    '2 notes',
    '5 notes',
    '11 notes',
    '21 notes',
  ]);
});

it('SPR-01: with a key nobody has written should report it and show the key', async () => {
  const { messages, missing } = setUp();
  await messages.loadStart('en');

  expect([messages.te('app.name', 'en'), messages.te('app.other', 'en')]).toEqual([true, false]);
  expect(messages.t('app.other')).toBe('app.other');
  expect(missing).toHaveBeenCalledExactlyOnceWith('app.other', 'en');
});

it('with another table added should keep the texts next to it', async () => {
  const { messages } = setUp();
  await messages.loadStart('en');

  messages.add('en', { app: { title: 'Title' } });

  expect([messages.t('app.name'), messages.t('app.title')]).toEqual(['Board', 'Title']);
});

it('SPR-02 AK3: with another language should show its texts at once and remember it', async () => {
  const { messages, keep } = setUp();
  await messages.loadStart('en');
  const shown = computed(() => messages.t('app.name'));
  expect(shown.value).toBe('Board');

  await messages.setLocale('de');

  expect(shown.value).toBe('Tafel');
  expect(messages.locale.value).toBe('de');
  expect(keep).toHaveBeenCalledExactlyOnceWith('de');
});

it('SPR-02 AK1: with a language only suggested should show it without remembering it', async () => {
  const { messages, keep } = setUp();

  await messages.suggestLocale('de');

  expect(messages.t('app.name')).toBe('Tafel');
  expect(keep).not.toHaveBeenCalled();
});

it('with a language named should take the text from there', async () => {
  const { messages } = setUp();
  await Promise.all([messages.loadStart('en'), messages.loadStart('de')]);

  expect(messages.t('app.name', {}, 'de')).toBe('Tafel');
});

it('SPR-02 AK5: with the first texts not arriving should stay in the language and try again later', async () => {
  const load = vi.fn(table('Tafel')).mockRejectedValueOnce(new Error('offline'));
  const { messages, keep } = setUp({ start: new Map([['de', [load]]]) });

  await expect(messages.setLocale('de')).rejects.toThrow('offline');
  expect(messages.locale.value).toBe('en');
  expect(keep).not.toHaveBeenCalled();

  await messages.setLocale('de');
  expect(messages.t('app.name')).toBe('Tafel');
});

it('SPR-01: with a language without texts should say so', async () => {
  await expect(setUp().messages.loadStart('nl')).rejects.toThrow('no texts in nl');
});

it('SPR-02 AK3: with two languages chosen quickly should show the last one, whichever arrives first', async () => {
  const slow = Promise.withResolvers<Table>();
  const start = new Map([
    ['de', [() => slow.promise]],
    ['en', [table('Board')]],
  ]);
  const { messages, keep } = setUp({ start });

  const former = messages.setLocale('de');
  await messages.setLocale('en');
  slow.resolve({ app: { name: 'Tafel' } });
  await former;

  expect(messages.locale.value).toBe('en');
  expect(keep).toHaveBeenCalledExactlyOnceWith('en');
});

it('SPR-02 AK5: with further texts arriving should look again only for those', async () => {
  const { messages } = setUp();
  await messages.loadStart('en');
  const look = vi.fn((key: string) => messages.t(key));
  const [shown, awaited] = [computed(() => look('app.name')), computed(() => look('later.name'))];
  expect([shown.value, awaited.value]).toEqual(['Board', 'later.name']);
  look.mockClear();

  messages.add('en', { later: { name: 'Settings' } });

  expect([shown.value, awaited.value]).toEqual(['Board', 'Settings']);
  expect(look).toHaveBeenCalledExactlyOnceWith('later.name');
});

it('SPR-02 AK5: with other texts still on their way should wait before it shows the language', async () => {
  const others = Promise.withResolvers<undefined>();
  const { messages } = setUp();

  const shown = messages.setLocale('de', () => others.promise);
  await messages.loadStart('de');
  expect(messages.locale.value).toBe('en');

  others.resolve(undefined);
  await shown;
  expect(messages.locale.value).toBe('de');
});

it('SPR-02 AK3: with the same language chosen twice should show it for the first one already', async () => {
  const others = Promise.withResolvers<undefined>();
  const { messages } = setUp();

  const first = messages.setLocale('de');
  const second = messages.setLocale('de', () => others.promise);
  await first;
  expect(messages.locale.value).toBe('de');

  others.resolve(undefined);
  await second;
});
