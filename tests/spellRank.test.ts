import { describe, it, expect } from 'vitest';
import { distance, rankSuggestions } from '../src/spell/rank';

describe('suggestion ranking', () => {
  it('counts a swap of neighbouring letters as one edit', () => {
    expect(distance('teh', 'the')).toBe(1);
    expect(distance('wrld', 'world')).toBe(1);
  });

  it('puts the likely fix first', () => {
    expect(rankSuggestions('wrld', ['weld', 'wild', 'world', 'wold'])[0]).toBe('world');
    expect(rankSuggestions('recieve', ['relieve', 'receive', 'recite'])[0]).toBe('receive');
    expect(rankSuggestions('Teh', ['eh', 'The', 'Tech'])[0]).toBe('The');
  });

  it('keeps nspell order when nothing tells them apart', () => {
    expect(rankSuggestions('xq', ['ab', 'cd'])).toEqual(['ab', 'cd']);
  });
});
