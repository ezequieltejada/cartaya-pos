import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const ROOT = root;
export const CONTRACT_REPO = 'ezequieltejada/cartaya-api';
export const CONTRACT_PATH = 'openapi.json';
export const SPEC_FILE = join(root, 'contract/openapi.json');
export const LOCK_FILE = join(root, 'contract/contract.lock.json');
export const USAGE_FILE = join(root, 'contract/pos-endpoints.json');
export const SRC_DIR = join(root, 'src/app');

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}
