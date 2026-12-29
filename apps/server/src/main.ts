import { AccountPictures } from './account-pictures/account-pictures.ts';
import { createApp } from './app.ts';
import { createClock } from './clock.ts';
import { ConfigurationError, readConfiguration } from './config.ts';
import { Readiness } from './health/readiness.ts';
import { OpenIdClient } from './identity/openid-client.ts';
import { createLogger, describeError } from './log.ts';

const endingSignals = ['SIGTERM', 'SIGINT'];
const longestEndingMs = 25_000;
// Same relative place in the repository and in the image.
const webRoot = new URL('../../web/.output/public/', import.meta.url);

try {
  const { host, port, timeOffsetMs, oidc, ...configuration } = readConfiguration(process.env);
  const app = await createApp({
    ...configuration,
    clock: createClock(timeOffsetMs),
    webRoot,
    ...(oidc !== undefined && {
      oidc: {
        client: new OpenIdClient(oidc, configuration.publicOrigin),
        admittedGroup: oidc.admittedGroup,
        claims: oidc.claims,
        adminGroup: oidc.adminGroup,
        picture: oidc.picture,
      },
    }),
  });
  app.enableShutdownHooks(endingSignals, { useProcessExit: true });
  const readiness = app.get(Readiness);
  for (const signal of endingSignals) {
    process.once(signal, () => {
      // At once, because work that has begun can still take a while before the boards say goodbye.
      readiness.stop();
      limitEnding();
    });
  }
  if (oidc === undefined) await app.get(AccountPictures).placeDemoPortraits();
  await app.listen(port, host);
  createLogger().log('listening', { port });
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  createLogger().fatal('start failed', reason);
  // Connections and timers that are already open would keep the process alive.
  process.exit(1);
}

/** Unfinished work is repeated by the browsers, so ending late helps nobody. */
function limitEnding(): void {
  setTimeout(() => process.exit(1), longestEndingMs).unref();
}
