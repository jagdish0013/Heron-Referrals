import bcrypt from 'bcryptjs';

import { env } from '../config/env.js';

const DUMMY_PASSWORD_HASH = bcrypt.hashSync('heron-dummy-constant-time-secret', 4);

export async function hashPassword(plainText: string): Promise<string> {
  return bcrypt.hash(plainText, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(plainText: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plainText, hash);
}

export async function performDummyPasswordCheck(plainText: string): Promise<void> {
  await bcrypt.compare(plainText, DUMMY_PASSWORD_HASH);
}
