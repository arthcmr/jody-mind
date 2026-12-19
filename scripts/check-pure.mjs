// The mind is pure: no network, DOM, storage or extension APIs outside the two folders that are
// allowed to reach out. This is the check that keeps it that way.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../src/', import.meta.url).pathname;
const NETWORK_OK = ['openrouter/', 'server/'];
const BANNED = [
  { re: /\bfetch\s*\(/, what: 'fetch', network: true },
  { re: /\bXMLHttpRequest\b|\bWebSocket\b/, what: 'network', network: true },
  { re: /\b(document|window|navigator)\.[A-Za-z_$]/, what: 'DOM' },
  { re: /\b(localStorage|sessionStorage|indexedDB)\b/, what: 'browser storage' },
  { re: /\bchrome\.(runtime|storage|tabs|identity)\b/, what: 'extension API' },
  { re: /\bDate\.now\s*\(/, what: 'Date.now (use the clock port)', network: true },
  { re: /\bMath\.random\s*\(/, what: 'Math.random' },
  { re: /\bprocess\.env\b/, what: 'process.env' },
  { re: /console\.(log|info|debug)\s*\(/, what: 'console output' },
];

const files = [];
const walk = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p); } };
walk(ROOT);

const problems = [];
for (const file of files) {
  const rel = relative(ROOT, file);
  const allowedNet = NETWORK_OK.some((d) => rel.startsWith(d));
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const code = line.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '').replace(/`[^`]*`|'[^']*'|"[^"]*"/g, '""');
    for (const b of BANNED) if (b.re.test(code) && !(b.network && allowedNet)) problems.push(`${rel}:${i + 1}  ${b.what}`);
  });
}
if (problems.length) { console.error(`Not pure:\n${problems.join('\n')}`); process.exit(1); }
console.log(`Pure: ${files.length} files checked.`);
