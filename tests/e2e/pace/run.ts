import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { statusLine } from '../board-page.ts';
import type { DemoKey } from '../real-server.ts';
import { address } from '../stack.ts';
import type { Boards } from './boards.ts';
import type { Step } from './steps.ts';
import { watch, type Watch } from './watch.ts';

export const patience = { timeout: 30_000 };

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Tools' });
const personButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `${name}, settings and sign out` });
export const card = (page: Page, name: string): Locator =>
  page.getByRole('link', { name, exact: true }).first();

interface Opened {
  readonly context: BrowserContext;
  readonly measure: Watch['measure'];
  readonly page: Page;
}

export interface RunOptions {
  readonly id: string;
  readonly names: Boards;
  /** Prepares and changes boards from outside of what is measured. */
  readonly helper: BrowserContext;
  readonly steps: Step[];
  readonly open: () => Promise<BrowserContext>;
}

/** A browser started anew, as every morning. */
async function start({ open, steps }: RunOptions): Promise<Opened> {
  const context = await open();
  const { measure } = await watch(context, address, steps);
  const page = await context.newPage();
  page.setDefaultTimeout(patience.timeout);
  return { context, measure, page };
}

/** The browser in which everything is measured, and the steps that several ways have in common. */
export class Run {
  readonly #options: RunOptions;
  #opened: Opened;

  private constructor(options: RunOptions, opened: Opened) {
    this.#options = options;
    this.#opened = opened;
  }

  static async begin(options: RunOptions): Promise<Run> {
    const opened = await start(options);
    await opened.context.clearCookies();
    return new Run(options, opened);
  }

  get id(): string {
    return this.#options.id;
  }

  get names(): Boards {
    return this.#options.names;
  }

  get helper(): BrowserContext {
    return this.#options.helper;
  }

  get context(): BrowserContext {
    return this.#opened.context;
  }

  get page(): Page {
    return this.#opened.page;
  }

  get measure(): Watch['measure'] {
    return this.#opened.measure;
  }

  /** Past the browser, whose own way of signing in is what gets measured. */
  async signInAs(person: DemoKey): Promise<void> {
    const response = await this.context.request.post('/auth/demo', {
      data: { person },
      headers: { origin: address },
    });
    expect(response.status()).toBe(200);
    await this.page.goto('/');
  }

  /** After a way that did not end, nothing in this browser can be trusted. */
  async startAgain(): Promise<void> {
    await this.context.close();
    this.#opened = await start(this.#options);
    await this.context.clearCookies();
  }

  async overview(person: string): Promise<void> {
    const { page } = this;
    await personButton(page, person).waitFor(patience);
    await card(page, this.names.small)
      .or(page.getByRole('article').first())
      .first()
      .waitFor(patience);
  }

  readonly boardIsThere = async (): Promise<void> => {
    await tools(this.page).waitFor(patience);
    await statusLine(this.page, 'Saved').first().waitFor(patience);
  };

  /** Until nothing more is asked for, so all pictures have arrived. */
  readonly quiet = (): Promise<void> => this.page.waitForLoadState('networkidle', patience);

  readonly toOverview = (): Promise<void> =>
    this.page.getByRole('link', { name: 'To the overview' }).click();

  async openMenu(person: string): Promise<void> {
    await personButton(this.page, person).click();
    await this.page.getByRole('button', { name: 'Sign out', exact: true }).waitFor(patience);
  }
}
