import { countingTest } from '../e2e/coverage.ts';

const directory = process.env['ZUKUMI_COVERAGE'];

/**
 * The base of the tests here, except those that measure times, which counting would change. The
 * pages are another build than the app, so their counts lie apart.
 */
export const test = countingTest(directory === undefined ? undefined : `${directory}/measure`);
