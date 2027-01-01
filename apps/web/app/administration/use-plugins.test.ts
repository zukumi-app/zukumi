import type { Organization } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { refreshSession } from '../session/session';
import { changeOrganization, loadOrganization } from './routes';
import { usePlugins, type Plugins } from './use-plugins';

vi.mock('./routes');
vi.mock('../session/session');

const organization = (isOn: boolean, version: number): Organization => ({
  name: 'Werkhof',
  defaultLanguage: 'de',
  allowedDomains: [],
  allowsGuests: true,
  longestLinkDays: 90,
  highestLinkRight: 'edit',
  allowsHidingPointer: true,
  plugins: { markdown: isOn, code: false },
  retention: { trashDays: 30, deletedObjectDays: 30, automaticVersionDays: 30 },
  quotas: { boardObjects: 20_000, boardMegabytes: 500, organizationMegabytes: 20_480 },
  version,
  longerLinks: 0,
});
const on = { plugins: { markdown: true } };

beforeEach(() => {
  vi.resetAllMocks();
});

async function loaded(): Promise<Plugins> {
  vi.mocked(loadOrganization).mockResolvedValueOnce(organization(false, 3));
  const plugins = usePlugins();
  await plugins.load();
  return plugins;
}

it('with a plugin switched on should save only that and use it here at once', async () => {
  const plugins = await loaded();
  vi.mocked(changeOrganization).mockResolvedValueOnce(organization(true, 4));

  await plugins.choose('markdown', true);

  expect(changeOrganization).toHaveBeenCalledExactlyOnceWith(on, 3);
  expect(refreshSession).toHaveBeenCalledOnce();
  expect(plugins.isOn('markdown')).toBe(true);
});

it('with another setting changed meanwhile should switch the plugin all the same', async () => {
  const plugins = await loaded();
  vi.mocked(changeOrganization)
    .mockRejectedValueOnce(new ApiError('version_mismatch'))
    .mockResolvedValueOnce(organization(true, 8));
  vi.mocked(loadOrganization).mockResolvedValueOnce(organization(false, 7));

  await plugins.choose('markdown', true);

  expect(changeOrganization).toHaveBeenLastCalledWith(on, 7);
  expect(plugins.isOn('markdown')).toBe(true);
  expect(plugins.problem.value).toBeNull();
});

it('with a refusal should leave the switch as it was and say why', async () => {
  const plugins = await loaded();
  const refusal = new ApiError('forbidden');
  vi.mocked(changeOrganization).mockRejectedValueOnce(refusal);

  await plugins.choose('markdown', true);

  expect(plugins.isOn('markdown')).toBe(false);
  expect(plugins.problem.value).toBe(refusal);
  expect(plugins.saving.value).toBeNull();
});
