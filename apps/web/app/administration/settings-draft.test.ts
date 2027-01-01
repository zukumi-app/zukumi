import type { Organization } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import {
  boundsOf,
  carryOver,
  changedSettings,
  draftOf,
  enteredSince,
  readDraft,
} from './settings-draft';

function organization(more: Partial<Organization> = {}): Organization {
  return {
    name: 'Werkhof',
    defaultLanguage: 'en',
    allowedDomains: ['example.org'],
    allowsGuests: true,
    longestLinkDays: 90,
    highestLinkRight: 'edit',
    allowsHidingPointer: true,
    plugins: { markdown: false, code: false },
    retention: { trashDays: 30, deletedObjectDays: 30, automaticVersionDays: 30 },
    quotas: { boardObjects: 20_000, boardMegabytes: 500, organizationMegabytes: 20_480 },
    version: 3,
    longerLinks: 0,
    ...more,
  };
}

it('VWC-02 AK1: with nothing entered should find no change', () => {
  const base = organization();

  expect(changedSettings(base, draftOf(base))).toEqual([]);
});

it('VWC-02 AK1: with some settings changed should send only those', () => {
  const base = organization();
  const draft = { ...draftOf(base), allowsGuests: false, 'retention.trashDays': ' 7 ' };

  expect(readDraft(base, draft)).toEqual({
    type: 'patch',
    patch: { allowsGuests: false, retention: { trashDays: 7 } },
  });
});

it('with hidden pointers no longer allowed should send only that', () => {
  const base = organization();

  expect(readDraft(base, { ...draftOf(base), allowsHidingPointer: false })).toEqual({
    type: 'patch',
    patch: { allowsHidingPointer: false },
  });
});

it('VWC-02 AK1: with domains in any form should send each once and in lower case', () => {
  const base = organization();
  const draft = { ...draftOf(base), allowedDomains: 'Example.org, example.net\n\nexample.org ' };

  expect(readDraft(base, draft)).toEqual({
    type: 'patch',
    patch: { allowedDomains: ['example.org', 'example.net'] },
  });
});

it('VWC-02 AK1: with all domains removed should allow every address', () => {
  const base = organization();

  expect(readDraft(base, { ...draftOf(base), allowedDomains: '' })).toEqual({
    type: 'patch',
    patch: { allowedDomains: [] },
  });
});

it.each(['', '0', '31', '2.5', '-1', 'seven'])(
  'VWC-05 AK2: with "%s" days in the trash should name the setting as invalid',
  (days) => {
    const base = organization();

    const result = readDraft(base, { ...draftOf(base), 'retention.trashDays': days });

    expect(result).toEqual({ type: 'invalid', settings: ['retention.trashDays'] });
  },
);

it('VWC-02 AK1: with several wrong values should name all of them in their order', () => {
  const base = organization();
  const draft = {
    ...draftOf(base),
    name: ' ',
    allowedDomains: 'no domain',
    longestLinkDays: '366',
  };

  expect(readDraft(base, draft)).toEqual({
    type: 'invalid',
    settings: ['name', 'allowedDomains', 'longestLinkDays'],
  });
});

it('VWC-05 AK2: with a limited setting should know its limits', () => {
  expect(boundsOf('retention.automaticVersionDays')).toEqual({ min: 7, max: 30 });
  expect(boundsOf('longestLinkDays')).toEqual({ min: 1, max: 365 });
});

it('VWC-02: with a change by somebody else should keep the own entries and take over the rest', () => {
  const base = organization();
  const draft = { ...draftOf(base), name: 'Hof', longestLinkDays: '' };
  const latest = organization({ allowsGuests: false, longestLinkDays: 14, version: 4 });

  const carried = carryOver(base, draft, latest);

  expect(carried).toEqual({ ...draftOf(latest), name: 'Hof', longestLinkDays: '' });
});

it('VWC-02 AK1: with something entered while saving should keep it as a change', () => {
  const sent = { ...draftOf(organization()), name: 'Hof' };
  const draft = { ...sent, 'retention.trashDays': '7' };
  const saved = organization({ name: 'Hof', version: 4 });

  const kept = enteredSince(sent, draft, saved);

  expect(kept).toEqual({ ...draftOf(saved), 'retention.trashDays': '7' });
  expect(changedSettings(saved, kept)).toEqual(['retention.trashDays']);
});

it('VWC-02 AK1: with something entered while saving should keep it as a change', () => {
  const sent = { ...draftOf(organization()), name: 'Hof' };
  const draft = { ...sent, 'retention.trashDays': '7' };
  const saved = organization({ name: 'Hof', version: 4 });

  const kept = enteredSince(sent, draft, saved);

  expect(kept).toEqual({ ...draftOf(saved), 'retention.trashDays': '7' });
  expect(changedSettings(saved, kept)).toEqual(['retention.trashDays']);
});
