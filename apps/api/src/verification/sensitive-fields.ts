import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
const PREFIX = 'cpv1';
function key(): Buffer {
  const raw = process.env.STUDENT_ID_ENCRYPTION_KEY || '';
  let bytes: Buffer;
  try { bytes = Buffer.from(raw, 'base64url'); } catch { bytes = Buffer.alloc(0); }
  if (bytes.length !== 32) throw new ServiceUnavailableException('Student identity encryption is not configured');
  return bytes;
}
export function encryptStudentIdentifier(value: string): string {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [PREFIX, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
export function decryptStudentIdentifier(value: string): string {
  if (!value.startsWith(`${PREFIX}.`)) return value; // Compatibility for pre-encryption Stage 2B.1 rows; never write new plaintext.
  const [, ivText, tagText, bodyText] = value.split('.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(bodyText, 'base64url')), decipher.final()]).toString('utf8');
  } catch { throw new ServiceUnavailableException('Student identity data cannot be decrypted'); }
}
export function encryptExtractedFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, typeof value === 'string' ? encryptStudentIdentifier(value) : value]));
}
export function decryptExtractedFields(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const root = value as Record<string, unknown>;
  if (!root.fields || typeof root.fields !== 'object' || Array.isArray(root.fields)) return value;
  const fields = Object.fromEntries(Object.entries(root.fields as Record<string, unknown>).map(([name, field]) => [name, typeof field === 'string' ? decryptStudentIdentifier(field) : field]));
  return { ...root, fields };
}
