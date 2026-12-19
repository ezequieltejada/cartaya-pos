// Usage: bun run contract:update -- <commit-sha-or-ref>   (e.g. main)
// Vendors openapi.json from the private cartaya-api repo at that commit and writes the lock file.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { CONTRACT_PATH, CONTRACT_REPO, LOCK_FILE, SPEC_FILE, sha256 } from './contract-lib.mjs';

const ref = process.argv[2];
if (!ref) {
  console.error('Usage: bun run contract:update -- <commit-sha-or-ref>');
  process.exit(1);
}

function ghAvailable() {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const apiBase = `repos/${CONTRACT_REPO}`;

async function githubFetch(path, accept) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error('Neither `gh` is installed nor GITHUB_TOKEN is set; cannot read the private repo.');
  }
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${path} failed: ${response.status} ${response.statusText}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function fetchCommitSha() {
  if (ghAvailable()) {
    return execFileSync('gh', ['api', `${apiBase}/commits/${ref}`, '--jq', '.sha'], { encoding: 'utf8' }).trim();
  }
  const body = await githubFetch(`${apiBase}/commits/${ref}`, 'application/vnd.github+json');
  return JSON.parse(body.toString('utf8')).sha;
}

async function fetchSpec(sha) {
  const path = `${apiBase}/contents/${CONTRACT_PATH}?ref=${sha}`;
  if (ghAvailable()) {
    return execFileSync('gh', ['api', '-H', 'Accept: application/vnd.github.raw', path], {
      maxBuffer: 256 * 1024 * 1024,
    });
  }
  return githubFetch(path, 'application/vnd.github.raw');
}

const sha = await fetchCommitSha();
if (!/^[0-9a-f]{40}$/.test(sha)) {
  throw new Error(`Could not resolve "${ref}" to a full commit sha (got "${sha}").`);
}
const spec = await fetchSpec(sha);
JSON.parse(spec.toString('utf8')); // fail early if the payload is not JSON

writeFileSync(SPEC_FILE, spec);
const lock = {
  repo: CONTRACT_REPO,
  sha,
  path: CONTRACT_PATH,
  fetchedAt: new Date().toISOString(),
  sha256: sha256(spec),
};
writeFileSync(LOCK_FILE, `${JSON.stringify(lock, null, 2)}\n`);
console.log(`Vendored ${CONTRACT_PATH} @ ${sha} (sha256 ${lock.sha256})`);
console.log('Now run `bun run contract:check`; if it fails, update contract/pos-endpoints.json and the app.');
