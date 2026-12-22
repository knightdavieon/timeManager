import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { checkJwtSecret } from '../src/env';

const good = 'k'.repeat(32);

describe('checkJwtSecret', () => {
  it('rejects missing, short and placeholder secrets outside tests', () => {
    const example = readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
    const placeholder = /^JWT_SECRET="(.+)"$/m.exec(example)![1];
    for (const nodeEnv of [undefined, 'development', 'production']) {
      expect(() => checkJwtSecret(undefined, nodeEnv)).toThrow(/missing/);
      expect(() => checkJwtSecret('   ', nodeEnv)).toThrow(/missing/);
      expect(() => checkJwtSecret('s'.repeat(31), nodeEnv)).toThrow(/too short/);
      expect(() => checkJwtSecret(placeholder, nodeEnv)).toThrow(/placeholder/);
      expect(checkJwtSecret(good, nodeEnv)).toBe(good);
    }
  });

  it('does not put the secret in the error', () => {
    expect(() => checkJwtSecret('hunter2', 'production')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('hunter2') }),
    );
  });

  it('allows a short secret in tests', () => {
    expect(checkJwtSecret('short', 'test')).toBe('short');
  });
});
