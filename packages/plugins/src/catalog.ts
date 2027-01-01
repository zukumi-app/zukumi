// What the administration reads of each plugin before anybody loads it.
import code from './code/plugin.json' with { type: 'json' };
import markdown from './markdown/plugin.json' with { type: 'json' };

export const catalog = { code, markdown } as const;
