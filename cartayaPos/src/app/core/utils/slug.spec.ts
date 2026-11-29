import { isValidSlugFormat } from './slug';

describe('isValidSlugFormat', () => {
  it.each(['abc', 'cafe-central', 'a1b', '123', 'a-b-c', 'cafe-2-go'])('accepts %s', (slug) => {
    expect(isValidSlugFormat(slug)).toBe(true);
  });

  it('accepts exactly 3 characters (lower bound)', () => {
    expect(isValidSlugFormat('abc')).toBe(true);
  });

  it('accepts exactly 40 characters (upper bound)', () => {
    expect(isValidSlugFormat('a'.repeat(40))).toBe(true);
  });

  it('rejects 2 characters (too short)', () => {
    expect(isValidSlugFormat('ab')).toBe(false);
  });

  it('rejects 41 characters (too long)', () => {
    expect(isValidSlugFormat('a'.repeat(41))).toBe(false);
  });

  it('rejects the empty string', () => {
    expect(isValidSlugFormat('')).toBe(false);
  });

  it('rejects uppercase letters', () => {
    expect(isValidSlugFormat('Cafe')).toBe(false);
  });

  it('rejects a double hyphen', () => {
    expect(isValidSlugFormat('cafe--central')).toBe(false);
  });

  it('rejects a leading hyphen', () => {
    expect(isValidSlugFormat('-cafe')).toBe(false);
  });

  it('rejects a trailing hyphen', () => {
    expect(isValidSlugFormat('cafe-')).toBe(false);
  });

  it.each(['caf e', 'café', 'cafe_central', 'cafe.central', '@cafe'])('rejects %s', (slug) => {
    expect(isValidSlugFormat(slug)).toBe(false);
  });
});
