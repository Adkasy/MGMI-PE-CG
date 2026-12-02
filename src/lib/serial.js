import { randomBytes } from 'node:crypto';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateSerial() {
  // Each byte contributes five unbiased random bits: twelve symbols give 60 bits.
  const symbols = [...randomBytes(12)].map((byte) => alphabet[byte & 31]).join('');
  return `MG-${symbols.slice(0, 4)}-${symbols.slice(4, 8)}-${symbols.slice(8)}`;
}

export function normalizeSerial(value) {
  return value.trim().toUpperCase();
}
