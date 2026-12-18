/**
 * Production build:
 *   1. Vite builds the React extension pages into dist/.
 *   2. esbuild bundles the service worker and content scripts as standalone
 *      IIFEs (content scripts cannot be ES modules).
 *   3. The manifest is written with the version from package.json.
 */
import { build as viteBuild } from 'vite';
import { build as esbuild } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

await viteBuild({ configFile: join(ROOT, 'vite.config.ts'), logLevel: 'warn' });

const common = {
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: true,
  legalComments: 'none',
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
};

await Promise.all([
  esbuild({ ...common, entryPoints: [join(ROOT, 'src/background/index.ts')], outfile: join(DIST, 'background.js') }),
  esbuild({ ...common, entryPoints: [join(ROOT, 'src/content/scanner.ts')], outfile: join(DIST, 'content/scanner.js') }),
  esbuild({ ...common, entryPoints: [join(ROOT, 'src/content/guard.ts')], outfile: join(DIST, 'content/guard.js') }),
]);

const manifest = JSON.parse(readFileSync(join(ROOT, 'src/manifest.json'), 'utf8'));
manifest.version = pkg.version;
writeFileSync(join(DIST, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`✓ Built AgentShield AI v${pkg.version} → dist/`);
