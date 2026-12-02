import { z } from 'zod';
import { normalizeSerial } from '../../lib/serial.js';
import { statuses } from './stateMachine.js';

const text = z.string().trim().min(1);
export const idSchema = z.string().uuid();
export const codeSchema = text;
// Unknown and mistyped serials must reach verification and be recorded as UNKNOWN.
export const serialSchema = text.transform(normalizeSerial);
export const batchSchema = z.object({
  sku: text, batchCode: text, quantity: z.number().int().min(1).max(5000),
  unitsPerCarton: z.number().int().min(1).max(5000),
  cartonsPerPallet: z.number().int().min(1).max(5000),
});
export const receiveSchema = z.object({ locationCode: text });
export const shipSchema = z.object({ distributorId: idSchema });
export const transitionSchema = z.object({ to: z.enum(statuses), actor: text, note: text.optional() });
export const verifySchema = z.object({
  serial: serialSchema, lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(), region: text.transform((v) => v.toUpperCase()).optional(),
  locationSource: z.enum(['GPS', 'IP', 'ADDRESS', 'DECLARED']).optional(), deviceId: text.optional(),
}).refine((input) => (input.lat === undefined) === (input.lng === undefined), {
  message: 'Provide both lat and lng.', path: ['lat'],
});
const money = z.union([z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), z.string().regex(/^\d+$/)])
  .transform((v) => BigInt(v).toString())
  .refine((v) => BigInt(v) <= 9223372036854775807n, 'Amount exceeds bigint range.');
export const testBuySchema = z.object({
  serial: serialSchema, foundRegion: text.transform((v) => v.toUpperCase()), marketplace: text,
  observedPriceIdr: money, listingUrl: z.string().url().optional(), note: text.optional(),
});
