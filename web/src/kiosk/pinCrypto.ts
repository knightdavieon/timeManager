import type { PinKey } from '../api';

/** Encrypts a PIN for the server (RSA-OAEP, SHA-256). Only the server can read the result. */
export async function encryptPin(pinKey: PinKey, pin: string): Promise<string> {
  const spki = Uint8Array.from(atob(pinKey.publicKey), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('spki', spki, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(pin));
  return btoa(String.fromCharCode(...new Uint8Array(sealed)));
}

/** A random UUID. `crypto.randomUUID` is missing on plain HTTP, where online punches must still work. */
export function newPunchId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
