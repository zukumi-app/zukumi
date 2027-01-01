import { defineConfig } from 'rolldown';
import manifest from './package.json' with { type: 'json' };

const external = Object.keys(manifest.dependencies);

// Workspace packages ship TypeScript sources, so they are bundled. Installed packages stay external.
export default defineConfig({
  input: [
    'src/main.ts',
    'src/migrate.ts',
    'src/keeper.ts',
    'src/pictures.ts',
    'src/backup.ts',
    'src/recovery.ts',
    'src/owner.ts',
    'src/test-mail.ts',
    'src/watch.ts',
    'src/media/image-process.ts',
  ],
  platform: 'node',
  external: (id) => external.some((name) => id === name || id.startsWith(`${name}/`)),
  output: { dir: 'dist', cleanDir: true, sourcemap: true },
});
