import { build } from 'esbuild';
import { rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await build({
  entryPoints: {
    main: 'src/main.ts',
    worker: 'src/worker/main.ts',
    'worker-healthcheck': 'src/worker/healthcheck.ts',
    migrate: 'src/db/migrate.ts',
    'reset-password': 'src/reset-password.ts',
    seed: 'src/db/seed.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: true,
  // Workspace packages ship TypeScript sources, so they are bundled; the rest stays in node_modules.
  plugins: [
    {
      name: 'external-dependencies',
      setup(context) {
        context.onResolve({ filter: /^[^./]/ }, ({ path, kind }) =>
          kind === 'entry-point' || path.startsWith('@ashlar/') || /^[a-zA-Z]:/.test(path)
            ? undefined
            : { path, external: true },
        );
      },
    },
  ],
});
