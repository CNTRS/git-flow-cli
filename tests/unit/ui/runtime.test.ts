import { describe, expect, it } from 'bun:test';
import { isNonInteractive } from '../../../src/ui/runtime.js';

describe('isNonInteractive', () => {
  it('returns false only in interactive TTY without automation flags or CI', () => {
    expect(isNonInteractive({}, {}, true, true)).toBe(false);
  });

  it('returns true when --json or --yes is provided', () => {
    expect(isNonInteractive({ json: true }, {}, true, true)).toBe(true);
    expect(isNonInteractive({ yes: true }, {}, true, true)).toBe(true);
  });

  it('returns true when stdin or stdout is not a TTY', () => {
    expect(isNonInteractive({}, {}, false, true)).toBe(true);
    expect(isNonInteractive({}, {}, true, false)).toBe(true);
  });

  it('returns true when CI=true', () => {
    expect(isNonInteractive({}, { CI: 'true' }, true, true)).toBe(true);
    expect(isNonInteractive({}, { CI: 'false' }, true, true)).toBe(false);
  });
});
