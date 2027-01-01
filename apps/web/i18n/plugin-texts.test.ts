import { languages } from '@zukumi/model';
import { catalog } from '@zukumi/plugins/catalog';
import { expect, it } from 'vitest';

it.each(Object.entries(catalog))(
  'with the plugin %s should say in every language what it does',
  (_name, { description }) => {
    expect(Object.keys(description)).toEqual(expect.arrayContaining([...languages]));
  },
);
