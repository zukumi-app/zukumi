import { expect, it } from 'vitest';
import { readKeeperConfiguration } from './configuration.ts';

const environment = { DATABASE_URL: 'postgres://keeper@localhost/app', MEDIA_DIRECTORY: '/media' };

it('with an address and a directory should read both', () => {
  expect(readKeeperConfiguration(environment)).toEqual({
    databaseUrl: environment.DATABASE_URL,
    mediaDirectory: '/media',
  });
});

it.each([undefined, ''])('with the directory %j should refuse to start', (directory) => {
  const read = () => readKeeperConfiguration({ ...environment, MEDIA_DIRECTORY: directory });

  expect(read).toThrow('Invalid configuration: MEDIA_DIRECTORY');
});
