import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { formsFor, hasReadSigns } from './text-forms';

const field = boardObject('text', {}, { id: 'f' });
const words = boardObject('text', { readAs: 'text' }, { id: 'w' });
const read = boardObject('text', { readAs: 'markdown' }, { id: 'm' });
const on = (): boolean => true;
const off = (): boolean => false;

it('with the plugin switched on should offer its form for every document', () => {
  expect(formsFor([words], on)).toEqual(['text', 'markdown', 'code']);
  expect(formsFor([words, read], on)).toEqual(['text', 'markdown', 'code']);
});

it('with only the plugin for code switched on should offer its form', () => {
  expect(formsFor([words], (plugin) => plugin === 'code')).toEqual(['text', 'code']);
});

it('with a text field should offer nothing, also beside a document', () => {
  expect(formsFor([field], on)).toEqual([]);
  expect(formsFor([field, read], on)).toEqual([]);
});

it('with the plugin switched off should still show the form a document has', () => {
  expect(formsFor([read], off)).toEqual(['text', 'markdown']);
});

it('with the plugin switched off should offer nothing for a document that only shows words', () => {
  expect(formsFor([words], off)).toEqual([]);
});

it('with the plugin switched off and both forms selected should only offer to show the words', () => {
  expect(formsFor([words, read], off)).toEqual(['text']);
});

it('with the plugin switched off should give the signs of a document no meaning', () => {
  expect(hasReadSigns(read, on)).toBe(true);
  expect(hasReadSigns(read, off)).toBe(false);
  expect(hasReadSigns(words, on)).toBe(false);
  expect(hasReadSigns(field, on)).toBe(false);
});
