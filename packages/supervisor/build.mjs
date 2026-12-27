import { build } from 'esbuild';

// One self-contained file: copy it to the agents VM and run it with Node, no install needed.
await build({
  entryPoints: { 'ashlar-supervisor': 'src/main.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module';\nconst require = __cr(import.meta.url);",
  },
});
