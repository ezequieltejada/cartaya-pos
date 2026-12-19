// Offline check: the vendored spec matches the lock file.
import { readFileSync } from 'node:fs';
import { LOCK_FILE, SPEC_FILE, sha256 } from './contract-lib.mjs';

const lock = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
const actual = sha256(readFileSync(SPEC_FILE));
if (actual !== lock.sha256) {
  console.error(
    `contract:verify FAILED: contract/openapi.json sha256 ${actual} does not match contract.lock.json (${lock.sha256}). ` +
      'Run `bun run contract:update -- <sha>` instead of editing the spec by hand.'
  );
  process.exit(1);
}
console.log(`contract:verify OK (cartaya-api @ ${lock.sha})`);
