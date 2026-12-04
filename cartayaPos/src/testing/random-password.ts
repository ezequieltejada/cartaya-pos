/**
 * Passwords for specs, generated per run so that no password-like literal lives in git.
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function randomPassword(length = 16): string {
  return Array.from({ length }, () => ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length))).join('');
}

/** A random password guaranteed to differ from `other` (e.g. a "wrong password"). */
export function differentPassword(other: string): string {
  let candidate = randomPassword(other.length);
  while (candidate === other) {
    candidate = randomPassword(other.length);
  }
  return candidate;
}
