import argon2 from 'argon2';

// argon2id — memory-hard, resistant to GPU/side-channel attacks; the modern
// default for password hashing. Defaults (64MB, t=3) are tuned by the library.
export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
