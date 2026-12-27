import { expect, it } from 'vitest';
import { criteriaIn, findUntested, parseRequirements } from './check-requirements.ts';

it('with a list of criteria should require each of them', () => {
  expect(parseRequirements('["NOT-01 AK1", "NOT-01 AK3"]')).toEqual(['NOT-01 AK1', 'NOT-01 AK3']);
});

it.each(['["NOT-01"]', '["NOT-01 AK1, AK2"]', '[1]', '{"NOT-01 AK1": true}'])(
  'with %s instead of a list of single criteria should fail',
  (content) => {
    expect(() => parseRequirements(content)).toThrow('may only contain names');
  },
);

it('with a criterion no title names should report it', () => {
  const findings = findUntested(
    ['NOT-01 AK1', 'NOT-01 AK3'],
    ["it('NOT-01 AK1: with a should b')"],
  );

  expect(findings).toEqual(['NOT-01 AK3 has no test']);
});

it('with several criteria in one title should count all of them', () => {
  expect(criteriaIn('NOT-01 AK1, AK2: with a should b')).toEqual(['NOT-01 AK1', 'NOT-01 AK2']);
});
