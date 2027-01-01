/** The settings of the bundler, as far as they matter here. */
interface Settings {
  readonly css?: { devSourcemap?: boolean | undefined } | undefined;
}

/** Takes out what the framework still sets although the bundler has given it up and warns about it. */
export function withoutOldOptions(): {
  readonly name: string;
  readonly config: (settings: Settings) => void;
} {
  return {
    name: 'without-old-options',
    config: ({ css }) => {
      delete css?.devSourcemap;
    },
  };
}
