import { ConfigurationError, readSetupConfiguration } from '../config.ts';

export interface KeeperConfiguration {
  readonly databaseUrl: string;
  /** The same place for the pictures as that of the server. */
  readonly mediaDirectory: string;
}

export function readKeeperConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): KeeperConfiguration {
  const { databaseUrl } = readSetupConfiguration(environment);
  const { MEDIA_DIRECTORY: mediaDirectory = '' } = environment;
  if (mediaDirectory === '') throw new ConfigurationError(['MEDIA_DIRECTORY']);
  return { databaseUrl, mediaDirectory };
}
