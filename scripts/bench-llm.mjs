/**
 * Bundles eval/llm-bench.ts with esbuild and runs it in Node.
 * Forwards CLI args, e.g. `npm run bench:llm -- --limit 20`.
 */
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Inside node_modules so ESM resolution finds the installed SDK.
const dir = join(ROOT, 'node_modules', '.cache', 'agentshield-bench');
mkdirSync(dir, { recursive: true });
const outfile = join(dir, 'bench.mjs');
try {
  await build({
    entryPoints: [join(ROOT, 'eval/llm-bench.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    packages: 'external',
    // The bundle lives in a cache dir; keep results next to the source.
    define: { 'import.meta.url': JSON.stringify(new URL('../eval/llm-bench.ts', import.meta.url).href) },
    logLevel: 'warning',
  });
  const r = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], { stdio: 'inherit', cwd: ROOT });
  process.exitCode = r.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
