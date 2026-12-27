interface HyphenLanguage {
  readonly hyphenateSync: (text: string, options?: { hyphenChar?: string }) => string;
}

declare module 'hyphen/de' {
  const language: HyphenLanguage;
  export default language;
}

declare module 'hyphen/en' {
  const language: HyphenLanguage;
  export default language;
}
