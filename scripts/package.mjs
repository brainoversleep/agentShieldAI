/** Zips dist/ into release/agentshield-ai-<version>.zip for the Chrome Web Store. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const out = join(ROOT, 'release', `agentshield-ai-${version}.zip`);
mkdirSync(join(ROOT, 'release'), { recursive: true });
rmSync(out, { force: true });
execFileSync('zip', ['-r', '-X', '-q', out, '.'], { cwd: join(ROOT, 'dist'), stdio: 'inherit' });
console.log(`✓ Packaged ${out}`);
