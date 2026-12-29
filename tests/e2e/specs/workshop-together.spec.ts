import { expect, type BrowserContext, type Page } from '@playwright/test';
import { clickObject, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const strip = (page: Page) => page.getByRole('region', { name: 'Workshop' });

/** Two people on one board. The entry decides which instances they reach. */
async function openTogether(
  signIn: (person: 'mira' | 'aylin') => Promise<BrowserContext>,
  baseURL: string | undefined,
  name: string,
): Promise<{ host: Page; other: Page }> {
  const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
  const board = await createBoard(mira, baseURL, name, aylin);
  const host = await openBoardPage(mira, board);
  // The empty board waits for a first note, which would count as writing.
  await writeNotes(host, 'Start');
  return { host, other: await openBoardPage(aylin, board) };
}

async function startTimer(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('button', { name: 'Start timer' }).click();
  await host.getByRole('button', { name: '5 minutes', exact: true }).click();
}

/** Shown time in seconds. */
async function secondsOn(page: Page): Promise<number> {
  const shown = (await strip(page).getByRole('timer').locator('[aria-hidden]').textContent()) ?? '';
  const [minutes = 0, seconds = 0] = shown.trim().split(':').map(Number);
  return minutes * 60 + seconds;
}

/** Middle of the shared note on the screen. */
async function placeOfNote(page: Page): Promise<{ x: number; y: number } | null> {
  const box = await page.getByRole('group', { name: /^Note, Straw: Start/ }).boundingBox();
  return box === null ? null : { x: Math.round(box.x), y: Math.round(box.y) };
}

async function moveView(page: Page): Promise<void> {
  const before = await placeOfNote(page);
  await page.mouse.move(400, 300);
  await page.mouse.wheel(150, 90);
  await expect.poll(() => placeOfNote(page)).not.toEqual(before);
}

/** When the note next stands somewhere else on this page. All pages share one clock. */
function nextPlaceOfNote(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const place = (): string => {
          const { x = 0, y = 0 } =
            document
              .querySelector('[data-area="canvas"] [role="group"]')
              ?.getBoundingClientRect() ?? {};
          return `${String(x)} ${String(y)}`;
        };
        const before = place();
        const look = (): void => {
          if (place() === before) requestAnimationFrame(look);
          else resolve(Date.now());
        };
        look();
      }),
  );
}

if (needsServer) {
  test('WRK-03 AK2: with a timer started by one person should run for the other as well', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Same time');

    await startTimer(host);

    await expect(strip(other).getByRole('timer')).toBeVisible();
    const [here, there] = await Promise.all([secondsOn(host), secondsOn(other)]);
    expect(Math.abs(here - there)).toBeLessThanOrEqual(1);
  });

  test('WRK-03 AK1: with one more minute should give it to the other as well', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'More time');
    await startTimer(host);
    await expect(strip(other).getByRole('timer')).toContainText(/^(5:00|4:\d\d)/);

    await strip(host).getByRole('button', { name: '+1 minute' }).click();

    await expect.poll(() => secondsOn(other)).toBeGreaterThan(300);
  });

  test('WRK-03 AK3: with the timer ended should show and announce it to the other', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'End for all');
    await startTimer(host);
    await expect(strip(other).getByRole('timer')).toBeVisible();

    await strip(host).getByRole('button', { name: 'End', exact: true }).click();

    await expect(strip(other).getByText('Time is up')).toBeVisible();
    await expect(other.locator('[aria-live]').filter({ hasText: 'Time is up.' })).toHaveCount(1);
  });

  test('WRK-01 AK1: with only selected people allowed to facilitate should take the menu from others', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Only some');
    const menuOf = (page: Page) => page.getByRole('button', { name: 'Workshop', exact: true });
    const dialog = host.getByRole('dialog', { name: 'Who may facilitate?' });
    await expect(menuOf(other)).toBeVisible();
    await menuOf(host).click();
    await host.getByRole('button', { name: 'Who may facilitate …' }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Aylin Torun' })).not.toBeChecked();
    await expectAccessible(host, true);
    await dialog.getByRole('radio', { name: 'Only selected people' }).click();

    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(menuOf(other)).toHaveCount(0);
    await expect(menuOf(host)).toBeVisible();
  });

  test('WRK-01 AK1: with somebody named should let them facilitate and still know the choice later', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Named');
    const dialog = host.getByRole('dialog', { name: 'Who may facilitate?' });
    const open = async (): Promise<void> => {
      await host.getByRole('button', { name: 'Workshop', exact: true }).click();
      await host.getByRole('button', { name: 'Who may facilitate …' }).click();
    };
    await open();
    await dialog.getByRole('radio', { name: 'Only selected people' }).click();
    await dialog.getByRole('checkbox', { name: 'Aylin Torun' }).click();

    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(host.getByText('Your choice applies from now on.')).toBeVisible();
    await host.reload();
    await open();
    await expect(dialog.getByRole('radio', { name: 'Only selected people' })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Aylin Torun' })).toBeChecked();
    await expect(other.getByRole('button', { name: 'Workshop', exact: true })).toBeVisible();
  });

  test('WRK-02 AK1: with a new brief should show it to the other at once', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'New task');
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('textbox', { name: 'Instructions' }).fill('Collect ideas for the yard');

    await host.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(strip(other).getByText('Collect ideas for the yard')).toBeVisible();
  });

  test('ZUS-03 AK1: with a person followed should show their view until the own input', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Follow');
    const before = await placeOfNote(host);
    await other.getByRole('button', { name: '2 people here, show all' }).click();
    await other.getByRole('button', { name: 'Follow Mira Sandhoff' }).click();
    await host.mouse.move(400, 300);
    await host.mouse.wheel(150, 90);
    await expect.poll(() => placeOfNote(host)).not.toEqual(before);
    const there = await placeOfNote(host);
    await expect.poll(() => placeOfNote(other)).toEqual(there);

    await other.mouse.move(400, 300);
    await other.mouse.wheel(0, 40);

    await expect(other.getByText('You are following Mira Sandhoff.')).toHaveCount(0);
  });

  test('ZUS-03 AK2: with everybody called should show them the place at once, and lead back', async ({
    signIn,
    baseURL,
  }, testInfo) => {
    const { host, other } = await openTogether(signIn, baseURL, 'To me');
    await moveView(host);
    const before = await placeOfNote(other);
    const arrival = nextPlaceOfNote(other);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    const everybody = host.getByRole('button', { name: 'Bring everyone to me' });
    // It only takes the focus once the other person is known here.
    await expect(everybody).toBeEnabled();
    await everybody.focus();

    const calledAt = Date.now();
    await host.keyboard.press('Enter');

    const elapsed = (await arrival) - calledAt;
    testInfo.annotations.push({
      type: 'milliseconds until the others see it',
      description: String(elapsed),
    });
    // Generous for a crowded machine. A warning beforehand would take far longer.
    expect(elapsed).toBeLessThan(1_500);
    // The view glides there, so it has to come to rest first.
    await expect.poll(() => placeOfNote(other)).toEqual(await placeOfNote(host));
    await expect(host.getByText('You have brought everyone to you.')).toBeVisible();
    await expect(other.getByText('Mira Sandhoff has brought everyone together.')).toBeVisible();
    await other.getByRole('button', { name: 'Go back' }).click();
    await expect.poll(() => placeOfNote(other)).toEqual(before);
  });

  test('BAR-08 AK1: with a person followed and everybody called should have no violation', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Accessible');
    await other.getByRole('button', { name: '2 people here, show all' }).click();
    await other.getByRole('button', { name: 'Follow Mira Sandhoff' }).click();
    await expect(other.getByText('You are following Mira Sandhoff.')).toBeVisible();
    await expectAccessible(other);

    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Bring everyone to me' }).click();

    await expect(other.getByText('Mira Sandhoff has brought everyone together.')).toBeVisible();
    await expectAccessible(other);
  });

  test('ZFL-01 AK4, ZUS-03 AK2: with somebody turning the wheel should leave them there and offer the way', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Turning');
    await moveView(host);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    // Goes on by itself, however long the call takes.
    await other.evaluate(() => {
      const canvas = document.querySelector('[data-area="canvas"]');
      const turn = (): void => {
        canvas?.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 1, bubbles: true, cancelable: true }),
        );
      };
      turn();
      setInterval(turn, 100);
    });

    await host.getByRole('button', { name: 'Bring everyone to me' }).click();

    await expect(other.getByRole('button', { name: 'Go to the group' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Go back' })).toHaveCount(0);
  });

  test('ZUS-03 AK3, ZFL-02 AK4: with somebody coming later should start them where the moderator is', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Later');
    await startTimer(host);
    await host.keyboard.press('Escape');
    await moveView(host);
    const address = other.url();
    await other.close();

    const later = await other.context().newPage();
    await later.goto(address);

    await expect.poll(() => placeOfNote(later)).toEqual(await placeOfNote(host));
  });

  test('WRK-01 AK2: with somebody arriving while the menu is open should move no button in it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Steady', aylin);
    const host = await openBoardPage(mira, board);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    const summon = host.getByRole('button', { name: 'Bring everyone to me' });
    const agenda = host.getByRole('button', { name: 'Prepare agenda' });
    await expect(summon).toBeDisabled();
    const before = await agenda.boundingBox();

    await openBoardPage(aylin, board);

    await expect(summon).toBeEnabled();
    expect(await agenda.boundingBox()).toEqual(before);
  });

  test('ZUS-03 AK2: with somebody typing should leave them there and offer the way', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL, 'Typing');
    await moveView(host);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await clickObject(other, 'Note, Straw: Start');
    const before = await placeOfNote(other);
    await other.keyboard.type(' now');

    await host.getByRole('button', { name: 'Bring everyone to me' }).click();

    await other.getByRole('button', { name: 'Go to the group' }).waitFor();
    expect(await placeOfNote(other)).toEqual(before);
    await other.getByRole('button', { name: 'Go to the group' }).click();
    await expect.poll(() => placeOfNote(other)).toEqual(await placeOfNote(host));
  });
}
