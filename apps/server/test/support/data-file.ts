import { z } from 'zod';

/** What somebody gets who asks for their data. */
export interface DataFile {
  readonly data: Readonly<Record<string, unknown>>;
  readonly withoutAccess: { readonly missing: readonly string[]; readonly askAt: string };
  readonly whileHidden: { readonly missingIn: readonly string[]; readonly availableOnce: string };
  readonly withheld?: { readonly sections: readonly string[]; readonly availableAt: string };
}

export interface DataEvent {
  readonly at: string;
  readonly action: string;
  readonly isOwnAction: boolean;
  readonly isAffected: boolean;
  readonly before: unknown;
  readonly after: unknown;
}

// Whatever else is in the file stays, so that a test notices it.
export const dataFileSchema: z.ZodType<DataFile> = z.looseObject({
  data: z.record(z.string(), z.unknown()),
  withoutAccess: z.looseObject({ missing: z.array(z.string()), askAt: z.string() }),
  whileHidden: z.looseObject({ missingIn: z.array(z.string()), availableOnce: z.string() }),
  withheld: z
    .looseObject({ sections: z.array(z.string()), availableAt: z.string() })
    .exactOptional(),
});

const eventSchema: z.ZodType<DataEvent> = z.looseObject({
  at: z.string(),
  action: z.string(),
  isOwnAction: z.boolean(),
  isAffected: z.boolean(),
  before: z.unknown(),
  after: z.unknown(),
});
const administrationSchema = z.object({ events: z.array(eventSchema) });

/** What the administration has done, as the file tells it. */
export function eventsOf(body: unknown): readonly DataEvent[] {
  const { data } = dataFileSchema.parse(body);
  return administrationSchema.parse(data['administration']).events;
}

/** Where the administration gets the file about somebody. */
export function dataPathOf(account: string): string {
  return `/api/organization/accounts/${account}/data`;
}
