import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@calo/core';
import { id } from '../i18n/id.ts';
import { en } from '../i18n/en.ts';

const VENDOR_NAMES = /(openai|anthropic|gemini|claude|gpt-\d|chatgpt|deepseek|mistral|llama|qwen)/i;

function leafKeys(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key)).sort();
}

describe('bilingual dictionaries', () => {
  it('has exactly the same leaf keys in ID and EN', () => {
    expect(leafKeys(en)).toEqual(leafKeys(id));
  });

  it('exports the same top-level groups', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(id).sort());
  });

  it('contains no vendor names', () => {
    for (const dict of [id, en]) {
      for (const [key, value] of Object.entries(dict)) {
        if (typeof value === 'string') expect(VENDOR_NAMES.test(value), key).toBe(false);
      }
      expect(VENDOR_NAMES.test(JSON.stringify(dict))).toBe(false);
    }
  });

  it('covers every core error code and flow message key', () => {
    for (const code of ERROR_CODES) {
      expect(id.errors).toHaveProperty(code);
      expect(en.errors).toHaveProperty(code);
    }
    expect(id.errors['flow.error.cycle']).toBeTruthy();
    expect(en.errors['flow.error.cycle']).toBeTruthy();
  });
});
