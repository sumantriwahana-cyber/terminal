import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, randomToken, sha256 } from '@/lib/auth/crypto';

describe('auth crypto', () => {
  it('hashes passwords with a per-hash salt and verifies them', async () => {
    const a = await hashPassword('Sup3r-Secret-Passphrase');
    const b = await hashPassword('Sup3r-Secret-Passphrase');
    expect(a).not.toBe(b);
    expect(await verifyPassword('Sup3r-Secret-Passphrase', a)).toBe(true);
    expect(await verifyPassword('wrong-password', a)).toBe(false);
  });

  it('issues opaque tokens and stores only their digest', () => {
    const token = randomToken(32);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(sha256(token)).toHaveLength(64);
    expect(sha256(token)).not.toBe(token);
  });
});
