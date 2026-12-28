/** What all plugins say that change only the build for browsers and come before those of the framework. */
export interface BrowserPlugin {
  readonly name: string;
  readonly enforce: 'pre';
  readonly applyToEnvironment: (environment: { readonly name: string }) => boolean;
}
