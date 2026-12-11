import { describe, it, expect } from 'vitest';
import { fuzzyScore } from '../src/ui/overlays';

describe('fuzzyScore', () => {
  it('prefers direct and word-start matches', () => {
    expect(fuzzyScore('new', 'New note')).toBeGreaterThan(fuzzyScore('new', 'Renew it'));
    expect(fuzzyScore('nn', 'New note')).toBeGreaterThan(0);
    expect(fuzzyScore('xyz', 'New note')).toBe(0);
    expect(fuzzyScore('', 'anything')).toBe(1);
  });
});
