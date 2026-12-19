// Stamps the short git commit hash into dist/version.js after tsc builds jody-mind.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch {
  // Outside a git checkout; keep 'unknown'.
}

writeFileSync(resolve(root, 'dist/version.js'), `export const BUILD_VERSION = ${JSON.stringify(commit)};\n`);
