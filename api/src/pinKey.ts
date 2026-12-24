import { constants, generateKeyPair, privateDecrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { prisma } from './db';

// 2048 bits keeps a full sync of 100 punches well under the 100kb body limit.
const KEY_BITS = 2048;

let creating: Promise<unknown> | undefined;

async function createKey() {
  const pair = await promisify(generateKeyPair)('rsa', {
    modulusLength: KEY_BITS,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  await prisma.pinKey.create({
    data: { publicKey: pair.publicKey.toString('base64'), privateKey: pair.privateKey },
  });
}

/** The public half of the key pair, creating the pair the first time. */
export async function getPinKey(): Promise<{ id: string; publicKey: string }> {
  const find = () =>
    prisma.pinKey.findFirst({ select: { id: true, publicKey: true }, orderBy: { createdAt: 'asc' } });
  const existing = await find();
  if (existing) return existing;
  // Shared by simultaneous first requests, which check again inside so that only one pair is made.
  creating ??= (async () => {
    if (!(await find())) await createKey();
  })().finally(() => {
    creating = undefined;
  });
  await creating;
  return (await find())!;
}

/** RSA-OAEP with SHA-256. Null if it cannot be decrypted; the reason is never logged. */
export function decryptPin(privateKey: string, encryptedPin: string): string | null {
  try {
    return privateDecrypt(
      { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(encryptedPin, 'base64'),
    ).toString('utf8');
  } catch {
    return null;
  }
}
