import { beforeEach, expect, it, vi } from 'vitest';
import { useTeamLogo, type TeamLogo } from './use-team-logo';

const picture = new Blob(['picture'], { type: 'image/webp' });
const file = new File(['photo'], 'logo.png');
const refused = vi.fn<(error: unknown) => void>();
const revokeObjectURL = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:logo', revokeObjectURL });
  return () => {
    vi.unstubAllGlobals();
  };
});

function chooseSlowly(): {
  readonly logo: TeamLogo;
  readonly prepared: PromiseWithResolvers<Blob>;
} {
  const prepared = Promise.withResolvers<Blob>();
  const logo = useTeamLogo({ prepare: () => prepared.promise, refused });
  logo.choose(file);
  return { logo, prepared };
}

it('ZUG-07 AK6: with the team saved while the logo is prepared should say so and go on afterwards', async () => {
  const { logo, prepared } = chooseSlowly();
  const ready = logo.whenReady();
  const during = logo.isWaiting.value;

  prepared.resolve(picture);

  expect(await ready).toBe(true);
  expect([during, logo.isWaiting.value]).toEqual([true, false]);
  expect(logo.chosen.value).toEqual({ blob: picture, address: 'blob:logo' });
});

it('with a second click while waiting should save only once', async () => {
  const { logo, prepared } = chooseSlowly();
  const both = Promise.all([logo.whenReady(), logo.whenReady()]);

  prepared.resolve(picture);

  expect(await both).toEqual([true, false]);
});

it('with the dialog closed while waiting should save nothing and keep no picture', async () => {
  const { logo, prepared } = chooseSlowly();
  const ready = logo.whenReady();
  logo.close();

  prepared.resolve(picture);

  expect(await ready).toBe(false);
  expect(logo.chosen.value).toBeUndefined();
});

it('ZUG-07 AK6: with a picture that cannot be used should not save and say why', async () => {
  const { logo, prepared } = chooseSlowly();
  const ready = logo.whenReady();
  const error = new Error('unreadable');

  prepared.reject(error);

  expect(await ready).toBe(false);
  expect(refused).toHaveBeenCalledExactlyOnceWith(error);
  expect(logo.isPreparing.value).toBe(false);
});

it('with no logo chosen should save at once', async () => {
  const logo = useTeamLogo({ prepare: () => Promise.resolve(picture), refused });

  expect(await logo.whenReady()).toBe(true);
});

it('with another logo chosen should let go of the one before', async () => {
  const logo = useTeamLogo({ prepare: () => Promise.resolve(picture), refused });
  logo.choose(file);
  await logo.whenReady();

  logo.remove();

  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:logo');
  expect(logo.chosen.value).toBeNull();
});
