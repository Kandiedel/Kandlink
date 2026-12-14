import { describe, expect, it } from 'vitest';

import {
  checkAlias,
  codeAlphabet,
  generateCode,
  isGeneratedCode,
  isShortCode,
  normalizeAlias,
} from '../../src/index.ts';

describe('generated codes', () => {
  it('uses 57 characters without the look-alikes 0, O, 1, l and I', () => {
    expect(codeAlphabet).toHaveLength(57);
    expect(new Set(codeAlphabet).size).toBe(57);
    for (const lookAlike of ['0', 'O', '1', 'l', 'I']) {
      expect(codeAlphabet).not.toContain(lookAlike);
    }
  });

  it('creates 7 characters from the alphabet', () => {
    for (let run = 0; run < 200; run++) {
      const code = generateCode();
      expect(code).toHaveLength(7);
      expect(isGeneratedCode(code)).toBe(true);
    }
  });

  it('uses every character of the alphabet', () => {
    const seen = new Set<string>();
    for (let run = 0; run < 2000; run++) {
      for (const character of generateCode()) {
        seen.add(character);
      }
    }
    expect(seen.size).toBe(codeAlphabet.length);
  });

  it('takes its characters from the given random source', () => {
    expect(generateCode(() => 0)).toBe('2222222');
    expect(generateCode((size) => size - 1)).toBe('zzzzzzz');
  });

  it('recognizes codes and aliases', () => {
    expect(isGeneratedCode('k7xQp2m')).toBe(true);
    for (const value of ['k7xQp2', 'k7xQp2mm', 'k7xQp0m', 'k7xQplm', 'k7xQpIm']) {
      expect(isGeneratedCode(value)).toBe(false);
    }
    expect(isShortCode('my-launch')).toBe(true);
    expect(isShortCode('../etc')).toBe(false);
  });
});

describe('aliases', () => {
  it('normalizes case and surrounding spaces', () => {
    expect(normalizeAlias('  My-Launch ')).toBe('my-launch');
  });

  it.each(['abc', 'my-launch', 'a1b2', 'x'.repeat(50)])('accepts %s', (alias) => {
    expect(checkAlias(alias)).toBeUndefined();
  });

  it.each(['ab', 'x'.repeat(51), '-abc', 'abc-', 'a--b', 'my_launch', 'my launch', 'ünï'])(
    'refuses %s',
    (alias) => {
      expect(checkAlias(alias)).toBe('alias.invalid');
    },
  );

  it('refuses reserved names, including the ones passed in', () => {
    expect(checkAlias('admin')).toBe('alias.reserved');
    expect(checkAlias('healthz')).toBe('alias.reserved');
    expect(checkAlias('testbrand', new Set(['testbrand']))).toBe('alias.reserved');
  });
});
