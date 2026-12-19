// contract:check = contract:verify + "pos only calls endpoints that exist in the pinned contract".
//  1. the vendored spec matches the lock file;
//  2. every method+path in contract/pos-endpoints.json exists in the spec
//     (entries in `knownGaps` are tolerated but must still be missing; remove them once the api has them);
//  3. every API path template found in src/app (non-spec files) is declared in pos-endpoints.json.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SPEC_FILE, SRC_DIR, USAGE_FILE } from './contract-lib.mjs';

const problems = [];
const warnings = [];

try {
  execFileSync(process.execPath, [join(import.meta.dirname, 'contract-verify.mjs')], { stdio: 'inherit' });
} catch {
  process.exit(1);
}

const spec = JSON.parse(readFileSync(SPEC_FILE, 'utf8'));
const usage = JSON.parse(readFileSync(USAGE_FILE, 'utf8'));
const normalize = (p) => p.replace(/\{[^}]*\}/g, '{}');
const key = (method, path) => `${method.toUpperCase()} ${normalize(path)}`;

const specOps = new Set();
for (const [path, item] of Object.entries(spec.paths ?? {})) {
  for (const method of Object.keys(item)) {
    if (['get', 'put', 'post', 'delete', 'patch', 'head', 'options'].includes(method)) {
      specOps.add(key(method, path));
    }
  }
}

const declared = new Set();
for (const { method, path } of usage.endpoints) {
  declared.add(key(method, path));
  if (!specOps.has(key(method, path))) {
    problems.push(`pos calls ${method} ${path}, which is not in the pinned contract.`);
  }
}
for (const { method, path, reason } of usage.knownGaps ?? []) {
  declared.add(key(method, path));
  if (specOps.has(key(method, path))) {
    problems.push(`${method} ${path} is now in the contract: move it from knownGaps to endpoints.`);
  } else {
    warnings.push(`known gap: ${method} ${path} (${reason})`);
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return full.endsWith('.ts') && !full.endsWith('.spec.ts') ? [full] : [];
  });
}

// Template literals starting with an API base: ${API_URL}/x, ${this.API_URL}/x, ${environment.apiUrl}/x, ${this.API_URL}/api/x
const apiTemplate = /`\$\{(?:this\.)?(?:API_URL|environment\.apiUrl)\}(\/[^`?]*)`/g;
const declaredPaths = new Set([...declared].map((k) => k.split(' ')[1]));
for (const file of walk(SRC_DIR)) {
  const text = readFileSync(file, 'utf8');
  const apiPrefixed = /(?:private|readonly)[^=\n]*API_URL\s*=\s*(`\$\{environment\.apiUrl\}\/api`|environment\.apiUrl)/.exec(text);
  const prefix = apiPrefixed && apiPrefixed[1].includes('/api') ? '/api' : '';
  for (const match of text.matchAll(apiTemplate)) {
    if (match[1] === '/api') continue; // the API_URL declaration itself
    const path = normalize(`${prefix}${match[1]}`.replace(/\$\{[^}]*\}/g, '{}'));
    if (!declaredPaths.has(path)) {
      problems.push(`${file.slice(SRC_DIR.length - 'src/app'.length)} calls ${path}, which is not declared in contract/pos-endpoints.json.`);
    }
  }
}

for (const w of warnings) console.warn(`contract:check WARNING: ${w}`);
if (problems.length > 0) {
  for (const p of [...new Set(problems)]) console.error(`contract:check FAILED: ${p}`);
  process.exit(1);
}
console.log(`contract:check OK (${usage.endpoints.length} endpoints used by pos exist in the pinned contract)`);
